import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { NotificationKind, NotificationRecord } from '../types/vybe';
import { FirestoreUserProfile, mapTimestampToMs } from './userService';

export async function createMetadataNotification(params: {
  recipientId: string;
  actor: Pick<FirestoreUserProfile, 'uid' | 'username' | 'displayName' | 'photoURL'>;
  type: NotificationKind;
  chatId?: string;
  messageId?: string;
}): Promise<void> {
  if (!params.recipientId || !params.actor.uid || params.recipientId === params.actor.uid) {
    return;
  }
  const notifRef = doc(collection(db, 'notifications'));
  const safeDisplayName =
    (params.actor.displayName?.trim() || params.actor.username || 'VYBE Member').slice(0, 60);
  const safePhotoURL = (params.actor.photoURL ?? '').trim().slice(0, 1000);
  try {
    await setDoc(notifRef, {
      id: notifRef.id,
      recipientId: params.recipientId,
      actorId: params.actor.uid,
      actorUsername: params.actor.username,
      actorDisplayName: safeDisplayName,
      actorPhotoURL: safePhotoURL,
      type: params.type,
      chatId: params.chatId ?? '',
      messageId: params.messageId ?? '',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, `notifications/${notifRef.id}`);
    } catch {
      // Non-fatal notification write
    }
  }
}

export function subscribeToNotifications(
  myUid: string,
  onUpdate: (items: NotificationRecord[]) => void
): () => void {
  const q = query(collection(db, 'notifications'), where('recipientId', '==', myUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id ?? d.id),
            recipientId: String(data.recipientId ?? ''),
            actorId: String(data.actorId ?? ''),
            actorUsername: String(data.actorUsername ?? ''),
            actorDisplayName: String(data.actorDisplayName ?? ''),
            actorPhotoURL: String(data.actorPhotoURL ?? ''),
            type: (data.type as NotificationKind) ?? 'message',
            chatId: String(data.chatId ?? ''),
            messageId: String(data.messageId ?? ''),
            read: Boolean(data.read),
            createdAt: mapTimestampToMs(data.createdAt),
          } satisfies NotificationRecord;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(unreadIds: string[]): Promise<void> {
  if (unreadIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of unreadIds.slice(0, 450)) {
    batch.update(doc(db, 'notifications', id), { read: true });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${notificationId}`);
  }
}

export function triggerBrowserChatNotification(params: {
  title: string;
  body: string;
  tag?: string;
}): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;
  try {
    new window.Notification(params.title, {
      body: params.body,
      tag: params.tag,
      icon: '/icons/icon-192.png',
    });
  } catch {
    // Ignore browser notification errors on unsupported contexts
  }
}
