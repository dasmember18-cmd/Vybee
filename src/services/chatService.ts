import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  extractReadableFirestoreError,
  handleFirestoreError,
  OperationType,
} from '../lib/firestoreError';
import {
  DISPLAY_NAME_MAX,
  formatVoiceDurationLabel,
  LAST_MESSAGE_PREVIEW_MAX,
  MESSAGE_TEXT_MAX,
  REPLY_PREVIEW_MAX,
  validateChatMessageText,
  validateVoiceDuration,
} from '../lib/validation';
import {
  ChatMessageRecord,
  ChatParticipantMeta,
  ChatReplyPreview,
  ChatThread,
} from '../types/vybe';
import { createMetadataNotification } from './notificationService';
import { FirestoreUserProfile, mapTimestampToMs } from './userService';
import { uploadVoiceMessageAudio } from './voiceUploadService';

export function getCanonicalChatId(uidA: string, uidB: string): string {
  const sorted = [uidA, uidB].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `${sorted[0]}_${sorted[1]}`;
}

export function getSortedParticipants(uidA: string, uidB: string): [string, string] {
  const sorted = [uidA, uidB].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return [sorted[0], sorted[1]];
}

export function getOtherParticipantId(participantIds: string[], myUid: string): string {
  return participantIds[0] === myUid ? participantIds[1] : participantIds[0];
}

export function isLegacyChatData(data: Record<string, unknown>): boolean {
  return (
    'lastMessageCiphertext' in data ||
    'typingUntil' in data ||
    !('lastMessageText' in data)
  );
}

function mapChatThreadDoc(id: string, d: Record<string, unknown>): ChatThread {
  const participantIds = Array.isArray(d.participantIds)
    ? d.participantIds.map(String)
    : [];

  return {
    id: String(d.id ?? id),
    participantIds,
    participantMeta: (d.participantMeta as Record<string, ChatParticipantMeta>) ?? {},
    unreadCounts: (d.unreadCounts as Record<string, number>) ?? {},
    lastMessageId: String(d.lastMessageId ?? ''),
    lastMessageSenderId: String(d.lastMessageSenderId ?? ''),
    lastMessageText: typeof d.lastMessageText === 'string' ? d.lastMessageText : '',
    lastMessageAt: mapTimestampToMs(d.lastMessageAt),
    createdAt: mapTimestampToMs(d.createdAt),
    updatedAt: mapTimestampToMs(d.updatedAt),
  };
}

function mapReplyPreview(raw: unknown): ChatReplyPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const messageId = typeof r.messageId === 'string' ? r.messageId : '';
  const senderId = typeof r.senderId === 'string' ? r.senderId : '';
  const senderDisplayName =
    typeof r.senderDisplayName === 'string' ? r.senderDisplayName : '';
  const previewText = typeof r.previewText === 'string' ? r.previewText : '';
  const messageType = r.messageType === 'voice' ? 'voice' : 'text';
  if (!messageId || !senderId || !senderDisplayName || !previewText) return null;
  return {
    messageId,
    senderId,
    senderDisplayName,
    previewText,
    messageType,
  };
}

function mapChatMessageDoc(id: string, d: Record<string, unknown>): ChatMessageRecord | null {
  const text = typeof d.text === 'string' ? d.text : '';
  if (!text) {
    return null;
  }

  const deletedForRaw = d.deletedFor;
  let deletedFor: Record<string, boolean> | undefined;
  if (deletedForRaw && typeof deletedForRaw === 'object') {
    deletedFor = {};
    for (const [k, v] of Object.entries(deletedForRaw as Record<string, unknown>)) {
      if (v === true) deletedFor[k] = true;
    }
  }

  const messageType = d.messageType === 'voice' ? 'voice' : 'text';

  return {
    id: String(d.id ?? id),
    chatId: String(d.chatId ?? ''),
    participantIds: Array.isArray(d.participantIds) ? d.participantIds.map(String) : [],
    senderId: String(d.senderId ?? ''),
    recipientId: String(d.recipientId ?? ''),
    text,
    seenAtMs: Number(d.seenAtMs ?? 0),
    createdAt: mapTimestampToMs(d.createdAt),
    updatedAt: mapTimestampToMs(d.updatedAt),
    messageType,
    audioUrl: typeof d.audioUrl === 'string' ? d.audioUrl : undefined,
    audioMimeType: typeof d.audioMimeType === 'string' ? d.audioMimeType : undefined,
    audioDurationSec:
      typeof d.audioDurationSec === 'number' ? d.audioDurationSec : undefined,
    replyTo: mapReplyPreview(d.replyTo),
    forwarded: Boolean(d.forwarded),
    deletedFor,
  };
}

function buildCompactPreviewText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, LAST_MESSAGE_PREVIEW_MAX);
}

export function buildReplyPreviewForMessage(
  msg: ChatMessageRecord,
  senderDisplayName: string
): ChatReplyPreview {
  const cleanName = (senderDisplayName.trim() || 'VYBE User').slice(0, DISPLAY_NAME_MAX);
  const rawPreview =
    msg.messageType === 'voice'
      ? `Voice message (${formatVoiceDurationLabel(msg.audioDurationSec ?? 1)})`
      : msg.text;
  const cleanPreview =
    rawPreview.trim().replace(/\s+/g, ' ').slice(0, REPLY_PREVIEW_MAX) || 'Message';

  return {
    messageId: msg.id,
    senderId: msg.senderId,
    senderDisplayName: cleanName,
    previewText: cleanPreview,
    messageType: msg.messageType === 'voice' ? 'voice' : 'text',
  };
}

function sanitizeReplyPreview(reply?: ChatReplyPreview | null): ChatReplyPreview | undefined {
  if (!reply || !reply.messageId || !reply.senderId) return undefined;
  const senderDisplayName =
    reply.senderDisplayName.trim().slice(0, DISPLAY_NAME_MAX) || 'VYBE User';
  const previewText =
    reply.previewText.trim().replace(/\s+/g, ' ').slice(0, REPLY_PREVIEW_MAX) || 'Message';
  return {
    messageId: reply.messageId,
    senderId: reply.senderId,
    senderDisplayName,
    previewText,
    messageType: reply.messageType === 'voice' ? 'voice' : 'text',
  };
}

export async function cleanLegacyChatThreadIfNeeded(
  chatId: string,
  participantIds: string[]
): Promise<boolean> {
  if (participantIds.length !== 2) return false;
  const chatRef = doc(db, 'chats', chatId);
  const snap = await getDocFromServer(chatRef);
  if (!snap.exists()) return false;

  const data = snap.data() as Record<string, unknown>;
  if (!isLegacyChatData(data)) return false;

  await updateDoc(chatRef, {
    typingUntil: deleteField(),
    lastMessageType: deleteField(),
    lastMessageCiphertext: deleteField(),
    lastMessageIv: deleteField(),
    lastMessageEphemeralPubJwk: deleteField(),
    lastMessageSenderKeyBox: deleteField(),
    lastMessageKeyVersion: deleteField(),
    lastMessageCounter: deleteField(),
    lastMessageId: '',
    lastMessageSenderId: '',
    lastMessageText: '',
    lastMessageAt: serverTimestamp(),
    unreadCounts: {
      [participantIds[0]]: 0,
      [participantIds[1]]: 0,
    },
    updatedAt: serverTimestamp(),
  });
  return true;
}

export async function getOrCreateChatThread(
  myProfile: FirestoreUserProfile,
  peerProfile: FirestoreUserProfile
): Promise<ChatThread> {
  if (!myProfile.uid || !peerProfile.uid || myProfile.uid === peerProfile.uid) {
    throw new Error('Cannot open a chat with yourself.');
  }

  const participants = getSortedParticipants(myProfile.uid, peerProfile.uid);
  const chatId = `${participants[0]}_${participants[1]}`;
  const chatRef = doc(db, 'chats', chatId);

  try {
    const existingSnap = await getDoc(chatRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (isLegacyChatData(existingData)) {
        await cleanLegacyChatThreadIfNeeded(chatId, participants);
        const refreshed = await getDocFromServer(chatRef);
        if (refreshed.exists()) {
          return mapChatThreadDoc(
            refreshed.id,
            refreshed.data() as Record<string, unknown>
          );
        }
      }
      return mapChatThreadDoc(existingSnap.id, existingData);
    }

    const myMeta: ChatParticipantMeta = {
      username: myProfile.username,
      displayName: myProfile.displayName,
      photoURL: myProfile.photoURL ?? '',
    };
    const peerMeta: ChatParticipantMeta = {
      username: peerProfile.username,
      displayName: peerProfile.displayName,
      photoURL: peerProfile.photoURL ?? '',
    };

    const initialDoc = {
      id: chatId,
      participantIds: participants,
      participantMeta: {
        [myProfile.uid]: myMeta,
        [peerProfile.uid]: peerMeta,
      },
      unreadCounts: {
        [participants[0]]: 0,
        [participants[1]]: 0,
      },
      lastMessageId: '',
      lastMessageSenderId: '',
      lastMessageText: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(chatRef, initialDoc);
    } catch (writeErr) {
      const code =
        typeof writeErr === 'object' && writeErr !== null && 'code' in writeErr
          ? String((writeErr as { code?: unknown }).code)
          : '';
      const msg = writeErr instanceof Error ? writeErr.message.toLowerCase() : '';
      if (code === 'permission-denied' || msg.includes('missing or insufficient permissions')) {
        await auth.currentUser?.getIdToken(true);
        await setDoc(chatRef, initialDoc);
      } else {
        throw writeErr;
      }
    }

    return {
      ...initialDoc,
      lastMessageAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code === 'permission-denied' || msg.includes('missing or insufficient permissions')) {
      try {
        const [blockedByMe, blockedMe] = await Promise.all([
          getDoc(doc(db, 'blocks', `${myProfile.uid}_${peerProfile.uid}`)),
          getDoc(doc(db, 'blocks', `${peerProfile.uid}_${myProfile.uid}`)),
        ]);
        if (blockedByMe.exists() || blockedMe.exists()) {
          throw new Error(
            `Cannot start chat with @${peerProfile.username} because a block is active between you.`
          );
        }
      } catch (blockErr) {
        if (blockErr instanceof Error && blockErr.message.includes('block is active')) {
          throw blockErr;
        }
      }
      throw new Error(
        `Cannot start chat with @${peerProfile.username} — recipient restricts direct messages to followers or disabled message requests.`
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `chats/${chatId}`);
  }
}

export function subscribeToUserChats(
  myUid: string,
  onUpdate: (chats: ChatThread[]) => void,
  onError?: (errorMessage: string) => void
): () => void {
  const q = query(
    collection(db, 'chats'),
    where('participantIds', 'array-contains', myUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      try {
        const threads = snapshot.docs
          .map((d) => mapChatThreadDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
        onUpdate(threads);
      } catch (err) {
        onError?.(extractReadableFirestoreError(err, 'Failed to load conversations.'));
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'chats');
      } catch (wrapped) {
        onError?.(extractReadableFirestoreError(wrapped, 'Unable to load conversations.'));
      }
    }
  );
}

export function subscribeToChatMessages(
  chatId: string,
  myUid: string,
  onUpdate: (messages: ChatMessageRecord[]) => void,
  onError?: (errorMessage: string) => void
): () => void {
  const path = `chats/${chatId}/messages`;
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    where('participantIds', 'array-contains', myUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      try {
        const records = snapshot.docs
          .map((d) => mapChatMessageDoc(d.id, d.data() as Record<string, unknown>))
          .filter((msg): msg is ChatMessageRecord => msg !== null)
          .sort((a, b) => a.createdAt - b.createdAt);
        onUpdate(records);
      } catch (err) {
        onError?.(extractReadableFirestoreError(err, 'Unable to load messages.'));
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(extractReadableFirestoreError(wrapped, 'Unable to load messages.'));
      }
    }
  );
}

async function ensureVerifiedParentChat(params: {
  chat: ChatThread;
  senderProfile: FirestoreUserProfile;
  recipientUid: string;
}): Promise<{ senderUid: string; canonicalChatId: string; participants: [string, string] }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in to send messages.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Please verify your email address before sending messages.');
  }
  if (currentUser.uid !== params.senderProfile.uid) {
    throw new Error('Authenticated user does not match sender profile.');
  }
  if (!params.recipientUid || params.recipientUid === currentUser.uid) {
    throw new Error('Invalid conversation recipient.');
  }

  const participants = getSortedParticipants(currentUser.uid, params.recipientUid);
  const canonicalChatId = `${participants[0]}_${participants[1]}`;
  if (params.chat.id !== canonicalChatId) {
    throw new Error('Conversation ID does not match participants.');
  }

  const chatRef = doc(db, 'chats', canonicalChatId);
  const serverChatSnap = await getDocFromServer(chatRef);
  if (!serverChatSnap.exists()) {
    const peerMeta = params.chat.participantMeta?.[params.recipientUid] ?? {
      username: 'vybe_user',
      displayName: 'VYBE User',
      photoURL: '',
    };
    try {
      await setDoc(chatRef, {
        id: canonicalChatId,
        participantIds: participants,
        participantMeta: {
          [currentUser.uid]: {
            username: params.senderProfile.username,
            displayName: params.senderProfile.displayName,
            photoURL: params.senderProfile.photoURL ?? '',
          },
          [params.recipientUid]: {
            username: peerMeta.username,
            displayName: peerMeta.displayName,
            photoURL: peerMeta.photoURL ?? '',
          },
        },
        unreadCounts: {
          [participants[0]]: 0,
          [participants[1]]: 0,
        },
        lastMessageId: '',
        lastMessageSenderId: '',
        lastMessageText: '',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `chats/${canonicalChatId}`);
    }
  } else {
    const serverData = serverChatSnap.data() as Record<string, unknown>;
    if (isLegacyChatData(serverData)) {
      await cleanLegacyChatThreadIfNeeded(canonicalChatId, participants);
    }
  }

  return { senderUid: currentUser.uid, canonicalChatId, participants };
}

export async function sendMessage(params: {
  chat: ChatThread;
  senderProfile: FirestoreUserProfile;
  recipientUid: string;
  text: string;
  replyTo?: ChatReplyPreview | null;
  forwarded?: boolean;
}): Promise<string> {
  const textErr = validateChatMessageText(params.text);
  if (textErr) throw new Error(textErr);

  const { senderUid, canonicalChatId, participants } = await ensureVerifiedParentChat(params);

  const cleanText = params.text.trim().slice(0, MESSAGE_TEXT_MAX);
  const previewText = buildCompactPreviewText(cleanText);
  const chatRef = doc(db, 'chats', canonicalChatId);
  const messageRef = doc(collection(db, 'chats', canonicalChatId, 'messages'));
  const messageId = messageRef.id;

  const cleanReply = sanitizeReplyPreview(params.replyTo);
  const messagePayload: Record<string, unknown> = {
    id: messageId,
    chatId: canonicalChatId,
    participantIds: participants,
    senderId: senderUid,
    recipientId: params.recipientUid,
    text: cleanText,
    seenAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanReply) {
    messagePayload.replyTo = cleanReply;
  }
  if (params.forwarded) {
    messagePayload.forwarded = true;
  }

  const batch = writeBatch(db);
  batch.set(messageRef, messagePayload);
  batch.update(chatRef, {
    lastMessageId: messageId,
    lastMessageSenderId: senderUid,
    lastMessageText: previewText,
    lastMessageAt: serverTimestamp(),
    [`unreadCounts.${senderUid}`]: 0,
    [`unreadCounts.${params.recipientUid}`]: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `chats/${canonicalChatId}/messages/${messageId}`
    );
  }

  void createMetadataNotification({
    recipientId: params.recipientUid,
    actor: params.senderProfile,
    type: 'message',
    chatId: canonicalChatId,
    messageId,
  });

  return messageId;
}

export async function sendVoiceMessage(params: {
  chat: ChatThread;
  senderProfile: FirestoreUserProfile;
  recipientUid: string;
  audioBlob: Blob;
  mimeType: string;
  durationSec: number;
  replyTo?: ChatReplyPreview | null;
  onUploadProgress?: (percent: number) => void;
}): Promise<string> {
  const safeDuration = Math.max(1, Math.min(300, Math.round(params.durationSec)));
  const durationErr = validateVoiceDuration(safeDuration);
  if (durationErr) throw new Error(durationErr);

  const { senderUid, canonicalChatId, participants } = await ensureVerifiedParentChat(params);

  const uploaded = await uploadVoiceMessageAudio({
    chatId: canonicalChatId,
    senderUid,
    audioBlob: params.audioBlob,
    mimeType: params.mimeType,
    onProgress: params.onUploadProgress,
  });

  const durationLabel = formatVoiceDurationLabel(safeDuration);
  const voiceText = `Voice message (${durationLabel})`;
  const chatRef = doc(db, 'chats', canonicalChatId);
  const messageRef = doc(collection(db, 'chats', canonicalChatId, 'messages'));
  const messageId = messageRef.id;

  const cleanReply = sanitizeReplyPreview(params.replyTo);
  const messagePayload: Record<string, unknown> = {
    id: messageId,
    chatId: canonicalChatId,
    participantIds: participants,
    senderId: senderUid,
    recipientId: params.recipientUid,
    text: voiceText,
    messageType: 'voice',
    audioUrl: uploaded.audioUrl,
    audioMimeType: uploaded.audioMimeType.slice(0, 100),
    audioDurationSec: safeDuration,
    seenAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanReply) {
    messagePayload.replyTo = cleanReply;
  }

  const batch = writeBatch(db);
  batch.set(messageRef, messagePayload);
  batch.update(chatRef, {
    lastMessageId: messageId,
    lastMessageSenderId: senderUid,
    lastMessageText: buildCompactPreviewText(voiceText),
    lastMessageAt: serverTimestamp(),
    [`unreadCounts.${senderUid}`]: 0,
    [`unreadCounts.${params.recipientUid}`]: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `chats/${canonicalChatId}/messages/${messageId}`
    );
  }

  void createMetadataNotification({
    recipientId: params.recipientUid,
    actor: params.senderProfile,
    type: 'message',
    chatId: canonicalChatId,
    messageId,
  });

  return messageId;
}

export async function forwardMessageToPeer(params: {
  fromMessage: ChatMessageRecord;
  senderProfile: FirestoreUserProfile;
  targetPeer: FirestoreUserProfile;
}): Promise<string> {
  const targetChat = await getOrCreateChatThread(params.senderProfile, params.targetPeer);

  if (params.fromMessage.messageType === 'voice' && params.fromMessage.audioUrl) {
    const { senderUid, canonicalChatId, participants } = await ensureVerifiedParentChat({
      chat: targetChat,
      senderProfile: params.senderProfile,
      recipientUid: params.targetPeer.uid,
    });

    const safeDuration = Math.max(
      1,
      Math.min(300, Math.round(params.fromMessage.audioDurationSec ?? 1))
    );
    const voiceText = `Voice message (${formatVoiceDurationLabel(safeDuration)})`;
    const chatRef = doc(db, 'chats', canonicalChatId);
    const messageRef = doc(collection(db, 'chats', canonicalChatId, 'messages'));
    const messageId = messageRef.id;

    const batch = writeBatch(db);
    batch.set(messageRef, {
      id: messageId,
      chatId: canonicalChatId,
      participantIds: participants,
      senderId: senderUid,
      recipientId: params.targetPeer.uid,
      text: voiceText,
      messageType: 'voice',
      audioUrl: params.fromMessage.audioUrl,
      audioMimeType: (params.fromMessage.audioMimeType ?? 'audio/webm').slice(0, 100),
      audioDurationSec: safeDuration,
      forwarded: true,
      seenAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(chatRef, {
      lastMessageId: messageId,
      lastMessageSenderId: senderUid,
      lastMessageText: buildCompactPreviewText(voiceText),
      lastMessageAt: serverTimestamp(),
      [`unreadCounts.${senderUid}`]: 0,
      [`unreadCounts.${params.targetPeer.uid}`]: increment(1),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void createMetadataNotification({
      recipientId: params.targetPeer.uid,
      actor: params.senderProfile,
      type: 'message',
      chatId: canonicalChatId,
      messageId,
    });
    return targetChat.id;
  }

  await sendMessage({
    chat: targetChat,
    senderProfile: params.senderProfile,
    recipientUid: params.targetPeer.uid,
    text: params.fromMessage.text,
    forwarded: true,
  });

  return targetChat.id;
}

export async function deleteMessageForMe(params: {
  chatId: string;
  messageId: string;
  myUid: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.myUid) {
    throw new Error('You must be signed in to manage messages.');
  }

  const msgRef = doc(db, 'chats', params.chatId, 'messages', params.messageId);
  try {
    await updateDoc(msgRef, {
      [`deletedFor.${params.myUid}`]: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `chats/${params.chatId}/messages/${params.messageId}`
    );
  }
}

export async function unsendMessageForEveryone(params: {
  chat: ChatThread;
  message: ChatMessageRecord;
  allMessages: ChatMessageRecord[];
  myUid: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.myUid) {
    throw new Error('You must be signed in to unsend messages.');
  }
  if (params.message.senderId !== params.myUid) {
    throw new Error('You can only unsend your own messages.');
  }

  const chatRef = doc(db, 'chats', params.chat.id);
  const msgRef = doc(db, 'chats', params.chat.id, 'messages', params.message.id);
  const batch = writeBatch(db);
  batch.delete(msgRef);

  // If this was the chat thread's lastMessageId, rewind or clear thread preview atomically
  if (
    params.chat.lastMessageId === params.message.id &&
    params.chat.lastMessageSenderId === params.myUid
  ) {
    const remaining = params.allMessages
      .filter((m) => m.id !== params.message.id)
      .sort((a, b) => b.createdAt - a.createdAt);
    const prev = remaining[0];
    const otherUid = getOtherParticipantId(params.chat.participantIds, params.myUid);
    const existingOtherUnread = params.chat.unreadCounts[otherUid] ?? 0;
    const nextOtherUnread =
      params.message.seenAtMs === 0 && existingOtherUnread > 0
        ? existingOtherUnread - 1
        : existingOtherUnread;

    batch.update(chatRef, {
      lastMessageId: prev ? prev.id : '',
      lastMessageSenderId: prev ? prev.senderId : '',
      lastMessageText: prev
        ? buildCompactPreviewText(
            prev.messageType === 'voice'
              ? `Voice message (${formatVoiceDurationLabel(prev.audioDurationSec ?? 1)})`
              : prev.text
          )
        : '',
      [`unreadCounts.${otherUid}`]: nextOtherUnread,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `chats/${params.chat.id}/messages/${params.message.id}`
    );
  }
}

export async function markChatAsRead(
  chat: ChatThread,
  messages: ChatMessageRecord[],
  myUid: string
): Promise<void> {
  const unseen = messages.filter((m) => m.recipientId === myUid && m.seenAtMs === 0);
  const myUnread = chat.unreadCounts[myUid] ?? 0;
  if (unseen.length === 0 && myUnread === 0) return;

  try {
    const migrated = await cleanLegacyChatThreadIfNeeded(chat.id, chat.participantIds);
    const now = Math.floor(Date.now());
    const batch = writeBatch(db);
    let hasOps = false;

    for (const msg of unseen.slice(-40)) {
      batch.update(doc(db, 'chats', chat.id, 'messages', msg.id), {
        seenAtMs: now,
        updatedAt: serverTimestamp(),
      });
      hasOps = true;
    }

    if (!migrated && myUnread > 0) {
      batch.update(doc(db, 'chats', chat.id), {
        [`unreadCounts.${myUid}`]: 0,
        updatedAt: serverTimestamp(),
      });
      hasOps = true;
    }

    if (hasOps) {
      await batch.commit();
    }
  } catch {
    // Non-fatal read receipt update
  }
}
