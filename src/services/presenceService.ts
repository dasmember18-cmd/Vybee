import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { UserPresence } from '../types/vybe';
import { mapTimestampToMs } from './userService';

const PRESENCE_STALE_MS = 95_000;

export function isPresenceCurrentlyOnline(presence: UserPresence | null): boolean {
  if (!presence || !presence.showStatus || !presence.online) return false;
  return Date.now() - presence.updatedAt < PRESENCE_STALE_MS;
}

export function formatLastSeenLabel(presence: UserPresence | null): string {
  if (!presence || !presence.showStatus) {
    return 'Activity status hidden';
  }
  if (isPresenceCurrentlyOnline(presence)) {
    return 'Online now';
  }
  const diffMs = Math.max(0, Date.now() - presence.lastSeenAt);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Last seen just now';
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Last seen ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Last seen yesterday';
  if (diffDays < 7) return `Last seen ${diffDays}d ago`;
  return `Last seen ${new Date(presence.lastSeenAt).toLocaleDateString()}`;
}

export async function updateMyPresence(
  uid: string,
  online: boolean,
  showStatus: boolean
): Promise<void> {
  const path = `presence/${uid}`;
  try {
    await setDoc(doc(db, 'presence', uid), {
      uid,
      online: Boolean(showStatus && online),
      showStatus: Boolean(showStatus),
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Presence updates should never crash the app; log structured context in console
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Swallowed intentionally after diagnostic log
    }
  }
}

export function subscribeToUserPresence(
  targetUid: string,
  onUpdate: (presence: UserPresence | null) => void
): () => void {
  const path = `presence/${targetUid}`;
  return onSnapshot(
    doc(db, 'presence', targetUid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const d = snapshot.data() as Record<string, unknown>;
      onUpdate({
        uid: String(d.uid ?? targetUid),
        online: Boolean(d.online),
        showStatus: Boolean(d.showStatus ?? true),
        lastSeenAt: mapTimestampToMs(d.lastSeenAt),
        updatedAt: mapTimestampToMs(d.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}
