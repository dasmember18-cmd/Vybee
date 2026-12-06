import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { REPORT_DETAILS_MAX, validateReportDetails } from '../lib/validation';
import { BlockRecord, ReportReason } from '../types/vybe';
import { mapTimestampToMs } from './userService';

export interface BlockStateSnapshot {
  blockedByMe: BlockRecord[];
  blockedByMeIds: Set<string>;
  blockedMeIds: Set<string>;
}

export async function blockUser(myUid: string, targetUid: string): Promise<void> {
  if (!myUid || !targetUid || myUid === targetUid) {
    throw new Error('Cannot block this user.');
  }
  const blockId = `${myUid}_${targetUid}`;
  const path = `blocks/${blockId}`;
  try {
    await setDoc(doc(db, 'blocks', blockId), {
      blockerId: myUid,
      blockedId: targetUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unblockUser(myUid: string, targetUid: string): Promise<void> {
  if (!myUid || !targetUid) return;
  const blockId = `${myUid}_${targetUid}`;
  const path = `blocks/${blockId}`;
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToBlocks(
  myUid: string,
  onUpdate: (snapshot: BlockStateSnapshot) => void
): () => void {
  let byMe: BlockRecord[] = [];
  let againstMeIds = new Set<string>();

  const emit = () => {
    onUpdate({
      blockedByMe: byMe,
      blockedByMeIds: new Set(byMe.map((b) => b.blockedId)),
      blockedMeIds: new Set(againstMeIds),
    });
  };

  const qByMe = query(collection(db, 'blocks'), where('blockerId', '==', myUid));
  const qAgainstMe = query(collection(db, 'blocks'), where('blockedId', '==', myUid));

  const unsub1 = onSnapshot(
    qByMe,
    (snap) => {
      byMe = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            blockerId: String(data.blockerId ?? ''),
            blockedId: String(data.blockedId ?? ''),
            createdAt: mapTimestampToMs(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'blocks');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsub2 = onSnapshot(
    qAgainstMe,
    (snap) => {
      const next = new Set<string>();
      snap.docs.forEach((d) => {
        const blockerId = String(d.data().blockerId ?? '');
        if (blockerId) next.add(blockerId);
      });
      againstMeIds = next;
      emit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'blocks');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  return () => {
    unsub1();
    unsub2();
  };
}

export async function submitAbuseReport(params: {
  reporterId: string;
  reportedUserId: string;
  chatId?: string;
  messageId?: string;
  reason: ReportReason;
  details: string;
}): Promise<void> {
  if (!params.reporterId || !params.reportedUserId || params.reporterId === params.reportedUserId) {
    throw new Error('Invalid report target.');
  }
  const detailsErr = validateReportDetails(params.details);
  if (detailsErr) throw new Error(detailsErr);

  const reportRef = doc(collection(db, 'reports'));
  const path = `reports/${reportRef.id}`;

  try {
    await setDoc(reportRef, {
      id: reportRef.id,
      reporterId: params.reporterId,
      reportedUserId: params.reportedUserId,
      chatId: params.chatId ?? '',
      messageId: params.messageId ?? '',
      reason: params.reason,
      details: params.details.trim().slice(0, REPORT_DETAILS_MAX),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
