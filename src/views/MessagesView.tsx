import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Flag,
  Forward,
  Loader2,
  LogIn,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Reply,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCalls } from '../context/CallContext';
import { useMessaging } from '../context/MessagingContext';
import { extractReadableFirestoreError } from '../lib/firestoreError';
import { formatVoiceDurationLabel, VOICE_MAX_DURATION_SEC } from '../lib/validation';
import {
  buildReplyPreviewForMessage,
  deleteMessageForMe,
  getOtherParticipantId,
  getOrCreateChatThread,
  markChatAsRead,
  sendMessage,
  sendVoiceMessage,
  subscribeToChatMessages,
  unsendMessageForEveryone,
} from '../services/chatService';
import {
  formatLastSeenLabel,
  isPresenceCurrentlyOnline,
  subscribeToUserPresence,
} from '../services/presenceService';
import { fetchPublicProfiles, FirestoreUserProfile } from '../services/userService';
import {
  ActiveView,
  CallSessionRecord,
  ChatMessageRecord,
  ChatReplyPreview,
  ChatThread,
  UserPresence,
} from '../types/vybe';
import { BlockReportModal } from '../components/messages/BlockReportModal';
import { ForwardMessageModal } from '../components/messages/ForwardMessageModal';
import { MessageActionSheet } from '../components/messages/MessageActionSheet';
import { VoiceMessagePlayer } from '../components/messages/VoiceMessagePlayer';

interface MessagesViewProps {
  onNavigate: (view: ActiveView) => void;
  onOpenAuthModal: () => void;
  onOpenProfile?: (uid: string) => void;
  pendingPeer?: FirestoreUserProfile | null;
  pendingChatId?: string | null;
  onConsumePendingTarget?: () => void;
}

type TimelineItem =
  | { kind: 'message'; id: string; createdAt: number; message: ChatMessageRecord }
  | { kind: 'call'; id: string; createdAt: number; call: CallSessionRecord };

function formatMessageTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatThreadTime(ms: number): string {
  if (!ms) return '';
  const now = new Date();
  const d = new Date(ms);
  if (now.toDateString() === d.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: 'short' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function describeCallSummary(call: CallSessionRecord, myUid: string): {
  label: string;
  missedOrDeclined: boolean;
  isIncoming: boolean;
} {
  const isIncoming = call.calleeId === myUid;
  const kindLabel = call.callType === 'video' ? 'Video call' : 'Voice call';

  switch (call.status) {
    case 'calling':
    case 'ringing':
      return { label: `${kindLabel} · ${call.status}...`, missedOrDeclined: false, isIncoming };
    case 'connected':
      return { label: `${kindLabel} · In progress`, missedOrDeclined: false, isIncoming };
    case 'ended':
      return {
        label: `${kindLabel} · ${formatVoiceDurationLabel(call.durationSec)}`,
        missedOrDeclined: false,
        isIncoming,
      };
    case 'declined':
      return {
        label: isIncoming ? `Declined ${kindLabel.toLowerCase()}` : `${kindLabel} declined`,
        missedOrDeclined: true,
        isIncoming,
      };
    case 'missed':
      return {
        label: isIncoming ? `Missed ${kindLabel.toLowerCase()}` : `${kindLabel} · No answer`,
        missedOrDeclined: true,
        isIncoming,
      };
    case 'canceled':
      return {
        label: `Canceled ${kindLabel.toLowerCase()}`,
        missedOrDeclined: false,
        isIncoming,
      };
    default:
      return { label: kindLabel, missedOrDeclined: false, isIncoming };
  }
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  onNavigate,
  onOpenAuthModal,
  onOpenProfile,
  pendingPeer,
  pendingChatId,
  onConsumePendingTarget,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const {
    chats,
    chatsLoading,
    chatsError,
    blocks,
    setActiveOpenChatId,
    retryChats,
  } = useMessaging();
  const { callHistory, isJoining: isJoiningCall, startCall } = useCalls();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [optimisticChat, setOptimisticChat] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [threadRetryNonce, setThreadRetryNonce] = useState(0);

  const [peerPresence, setPeerPresence] = useState<UserPresence | null>(null);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<FirestoreUserProfile[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [startingChatUid, setStartingChatUid] = useState<string | null>(null);

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Message actions state (reply, long-press menu, forward, delete, unsend, swipe)
  const [replyingTo, setReplyingTo] = useState<ChatReplyPreview | null>(null);
  const [actionMessage, setActionMessage] = useState<ChatMessageRecord | null>(null);
  const [actionBusy, setActionBusy] = useState<'delete' | 'unsend' | null>(null);
  const [forwardMessage, setForwardMessage] = useState<ChatMessageRecord | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [swipeState, setSwipeState] = useState<{ messageId: string; offsetX: number } | null>(
    null
  );

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceUploadPercent, setVoiceUploadPercent] = useState<number | null>(null);

  const [moderationModal, setModerationModal] = useState<{
    open: boolean;
    mode: 'block' | 'report';
  }>({ open: false, mode: 'block' });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const messageRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Gesture & recording refs
  const longPressTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<{
    messageId: string;
    startX: number;
    startY: number;
    isHorizontalSwipe: boolean;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const discardRecordingRef = useRef<boolean>(false);
  const prevChatIdRef = useRef<string | null>(null);

  const selectedChat = useMemo(
    () =>
      chats.find((c) => c.id === selectedChatId) ??
      (optimisticChat && optimisticChat.id === selectedChatId ? optimisticChat : null),
    [chats, selectedChatId, optimisticChat]
  );

  const peerUid = useMemo(() => {
    if (!selectedChat || !firebaseUser) return '';
    return getOtherParticipantId(selectedChat.participantIds, firebaseUser.uid);
  }, [selectedChat, firebaseUser]);

  const peerMeta = useMemo(() => {
    if (!selectedChat || !peerUid) return null;
    return (
      selectedChat.participantMeta[peerUid] ?? {
        username: 'vybe_user',
        displayName: 'VYBE User',
        photoURL: '',
      }
    );
  }, [selectedChat, peerUid]);

  const stopRecordingResources = useCallback((discard: boolean) => {
    discardRecordingRef.current = discard;
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors
      }
    }
    if (discard) {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      setIsRecordingVoice(false);
      setRecordingSeconds(0);
    }
  }, []);

  useEffect(() => {
    setActiveOpenChatId(selectedChatId);
    return () => setActiveOpenChatId(null);
  }, [selectedChatId, setActiveOpenChatId]);

  useEffect(() => {
    if (prevChatIdRef.current !== selectedChatId) {
      prevChatIdRef.current = selectedChatId;
      setReplyingTo(null);
      setActionMessage(null);
      stopRecordingResources(true);
    }
  }, [selectedChatId, stopRecordingResources]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      stopRecordingResources(true);
    };
  }, [stopRecordingResources]);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    if (!firebaseUser || !profile || !isEmailVerified) return;

    if (pendingChatId) {
      setSelectedChatId(pendingChatId);
      onConsumePendingTarget?.();
      return;
    }

    if (pendingPeer && pendingPeer.uid !== profile.uid) {
      let cancelled = false;
      getOrCreateChatThread(profile, pendingPeer)
        .then((thread) => {
          if (!cancelled) {
            setOptimisticChat(thread);
            setSelectedChatId(thread.id);
            setComposerError(null);
            onConsumePendingTarget?.();
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setComposerError(
              extractReadableFirestoreError(err, 'Could not open conversation.')
            );
            onConsumePendingTarget?.();
          }
        });
      return () => {
        cancelled = true;
      };
    }
  }, [firebaseUser, profile, isEmailVerified, pendingPeer, pendingChatId, onConsumePendingTarget]);

  useEffect(() => {
    if (!selectedChatId || !firebaseUser) {
      setMessages([]);
      setMessagesLoading(false);
      setThreadError(null);
      return;
    }
    setMessagesLoading(true);
    setThreadError(null);
    const unsub = subscribeToChatMessages(
      selectedChatId,
      firebaseUser.uid,
      (list) => {
        setMessages(list);
        setMessagesLoading(false);
        setThreadError(null);
      },
      (errMessage) => {
        setThreadError(errMessage);
        setMessagesLoading(false);
      }
    );
    return unsub;
  }, [selectedChatId, firebaseUser, threadRetryNonce]);

  useEffect(() => {
    if (!peerUid) {
      setPeerPresence(null);
      return;
    }
    return subscribeToUserPresence(peerUid, setPeerPresence);
  }, [peerUid]);

  useEffect(() => {
    if (!selectedChat || !firebaseUser) return;
    if (document.visibilityState === 'visible') {
      void markChatAsRead(selectedChat, messages, firebaseUser.uid);
    }
  }, [selectedChat, messages, firebaseUser]);

  const visibleMessages = useMemo(() => {
    if (!firebaseUser) return [];
    return messages.filter((msg) => !msg.deletedFor?.[firebaseUser.uid]);
  }, [messages, firebaseUser]);

  const threadCalls = useMemo(() => {
    if (!selectedChatId) return [];
    return callHistory.filter((c) => c.chatId === selectedChatId);
  }, [callHistory, selectedChatId]);

  const timelineItems = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...visibleMessages.map((message) => ({
        kind: 'message' as const,
        id: `msg_${message.id}`,
        createdAt: message.createdAt,
        message,
      })),
      ...threadCalls.map((call) => ({
        kind: 'call' as const,
        id: `call_${call.id}`,
        createdAt: call.createdAt,
        call,
      })),
    ];
    return items.sort((a, b) => a.createdAt - b.createdAt);
  }, [visibleMessages, threadCalls]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [timelineItems.length, selectedChatId]);

  useEffect(() => {
    if (!newChatOpen || !firebaseUser) return;
    let cancelled = false;
    setLoadingDirectory(true);
    fetchPublicProfiles(50)
      .then((list) => {
        if (!cancelled) {
          setDirectoryUsers(list.filter((u) => u.uid !== firebaseUser.uid));
        }
      })
      .catch(() => {
        if (!cancelled) setDirectoryUsers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDirectory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [newChatOpen, firebaseUser]);

  const filteredChats = useMemo(() => {
    if (!firebaseUser) return [];
    const q = searchTerm.trim().toLowerCase().replace(/^@/, '');
    if (!q) return chats;
    return chats.filter((chat) => {
      const otherId = getOtherParticipantId(chat.participantIds, firebaseUser.uid);
      const meta = chat.participantMeta[otherId];
      return (
        meta?.displayName.toLowerCase().includes(q) ||
        meta?.username.toLowerCase().includes(q) ||
        chat.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [chats, searchTerm, firebaseUser]);

  const filteredDirectory = useMemo(() => {
    const q = directorySearch.trim().toLowerCase().replace(/^@/, '');
    return directoryUsers.filter((u) => {
      if (blocks.blockedByMeIds.has(u.uid) || blocks.blockedMeIds.has(u.uid)) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      );
    });
  }, [directoryUsers, directorySearch, blocks]);

  const blockedUnionIds = useMemo(() => {
    const set = new Set<string>();
    blocks.blockedByMeIds.forEach((id) => set.add(id));
    blocks.blockedMeIds.forEach((id) => set.add(id));
    return set;
  }, [blocks]);

  const isBlockedByMe = Boolean(peerUid && blocks.blockedByMeIds.has(peerUid));
  const isBlockedByPeer = Boolean(peerUid && blocks.blockedMeIds.has(peerUid));
  const isConversationBlocked = isBlockedByMe || isBlockedByPeer;

  const handleStartChatWith = async (target: FirestoreUserProfile) => {
    if (!profile) return;
    setStartingChatUid(target.uid);
    setComposerError(null);
    try {
      const thread = await getOrCreateChatThread(profile, target);
      setOptimisticChat(thread);
      setNewChatOpen(false);
      setDirectorySearch('');
      setSelectedChatId(thread.id);
    } catch (err) {
      setComposerError(
        extractReadableFirestoreError(err, 'Unable to start conversation.')
      );
    } finally {
      setStartingChatUid(null);
    }
  };

  const handleSelectReply = useCallback(
    (msg: ChatMessageRecord) => {
      if (!firebaseUser || !profile) return;
      const senderName =
        msg.senderId === firebaseUser.uid
          ? profile.displayName
          : peerMeta?.displayName || 'VYBE User';
      setReplyingTo(buildReplyPreviewForMessage(msg, senderName));
      window.setTimeout(() => composerInputRef.current?.focus(), 40);
    },
    [firebaseUser, profile, peerMeta]
  );

  const handleScrollToMessage = useCallback((messageId: string) => {
    const target = messageRowRefs.current[messageId];
    if (!target) {
      setStatusNotice('Original message is not available in this view.');
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMessageId(messageId);
    window.setTimeout(() => {
      setHighlightedMessageId((curr) => (curr === messageId ? null : curr));
    }, 1400);
  }, []);

  const handleCopyMessage = useCallback(async (msg: ChatMessageRecord) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setStatusNotice('Message copied to clipboard.');
    } catch {
      setComposerError('Could not copy message text.');
    }
  }, []);

  const handleDeleteForMe = useCallback(
    async (msg: ChatMessageRecord) => {
      if (!selectedChat || !firebaseUser) return;
      setActionBusy('delete');
      try {
        await deleteMessageForMe({
          chatId: selectedChat.id,
          messageId: msg.id,
          myUid: firebaseUser.uid,
        });
        setActionMessage(null);
        setStatusNotice('Message deleted for you.');
      } catch (err) {
        setComposerError(extractReadableFirestoreError(err, 'Unable to delete message.'));
      } finally {
        setActionBusy(null);
      }
    },
    [selectedChat, firebaseUser]
  );

  const handleUnsendForEveryone = useCallback(
    async (msg: ChatMessageRecord) => {
      if (!selectedChat || !firebaseUser) return;
      setActionBusy('unsend');
      try {
        await unsendMessageForEveryone({
          chat: selectedChat,
          message: msg,
          allMessages: messages,
          myUid: firebaseUser.uid,
        });
        setActionMessage(null);
        setStatusNotice('Message unsent for everyone.');
      } catch (err) {
        setComposerError(extractReadableFirestoreError(err, 'Unable to unsend message.'));
      } finally {
        setActionBusy(null);
      }
    },
    [selectedChat, messages, firebaseUser]
  );

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat || !profile || !peerUid || isConversationBlocked) return;
    const trimmed = draftText.trim();
    if (!trimmed) return;

    setSending(true);
    setComposerError(null);
    try {
      await sendMessage({
        chat: selectedChat,
        senderProfile: profile,
        recipientUid: peerUid,
        text: trimmed,
        replyTo: replyingTo,
      });
      setDraftText('');
      setReplyingTo(null);
    } catch (err) {
      setComposerError(extractReadableFirestoreError(err, 'Failed to send message.'));
    } finally {
      setSending(false);
    }
  };

  const finalizeAndSendRecording = useCallback(
    async (mimeType: string) => {
      if (discardRecordingRef.current) return;
      const chunks = audioChunksRef.current;
      audioChunksRef.current = [];

      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;

      const elapsed = Math.max(1, Math.round((Date.now() - recordStartedAtRef.current) / 1000));
      setIsRecordingVoice(false);
      setRecordingSeconds(0);

      if (!selectedChat || !profile || !peerUid || chunks.length === 0) {
        return;
      }

      const audioBlob = new Blob(chunks, { type: mimeType || 'audio/webm' });
      if (audioBlob.size === 0) {
        setComposerError('Recorded audio was empty. Please try again.');
        return;
      }

      setSending(true);
      setVoiceUploadPercent(0);
      setComposerError(null);
      try {
        await sendVoiceMessage({
          chat: selectedChat,
          senderProfile: profile,
          recipientUid: peerUid,
          audioBlob,
          mimeType: mimeType || audioBlob.type || 'audio/webm',
          durationSec: elapsed,
          replyTo: replyingTo,
          onUploadProgress: (pct) => setVoiceUploadPercent(pct),
        });
        setReplyingTo(null);
      } catch (err) {
        setComposerError(extractReadableFirestoreError(err, 'Failed to send voice message.'));
      } finally {
        setVoiceUploadPercent(null);
        setSending(false);
      }
    },
    [selectedChat, profile, peerUid, replyingTo]
  );

  const handleStartVoiceRecording = async () => {
    if (!selectedChat || !profile || !peerUid || isConversationBlocked || sending) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setComposerError('Voice recording is not supported in this browser.');
      return;
    }

    setComposerError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = pickSupportedAudioMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      recordStartedAtRef.current = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        void finalizeAndSendRecording(recorder.mimeType || preferredMime || 'audio/webm');
      };

      recorder.start(250);
      setIsRecordingVoice(true);
      setRecordingSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordingSeconds(secs);
        if (secs >= VOICE_MAX_DURATION_SEC) {
          stopRecordingResources(false);
        }
      }, 400);
    } catch (err) {
      setComposerError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access to record voice messages.'
          : 'Unable to access microphone for voice recording.'
      );
    }
  };

  const handleSendVoiceRecording = () => {
    stopRecordingResources(false);
  };

  const handleCancelVoiceRecording = () => {
    stopRecordingResources(true);
  };

  // Pointer gesture handlers for swipe-right to reply + long-press action sheet
  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleMessagePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    msg: ChatMessageRecord
  ) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, [role="slider"], a')) {
      return;
    }

    clearLongPressTimer();
    gestureRef.current = {
      messageId: msg.id,
      startX: e.clientX,
      startY: e.clientY,
      isHorizontalSwipe: false,
    };

    longPressTimerRef.current = window.setTimeout(() => {
      if (gestureRef.current?.messageId === msg.id && !gestureRef.current.isHorizontalSwipe) {
        gestureRef.current = null;
        setActionMessage(msg);
      }
    }, 420);
  };

  const handleMessagePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    msg: ChatMessageRecord
  ) => {
    const g = gestureRef.current;
    if (!g || g.messageId !== msg.id) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.hypot(dx, dy) > 8) {
      clearLongPressTimer();
    }

    if (!g.isHorizontalSwipe && dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      g.isHorizontalSwipe = true;
    }

    if (g.isHorizontalSwipe) {
      const clamped = Math.min(64, Math.max(0, dx));
      setSwipeState({ messageId: msg.id, offsetX: clamped });
    }
  };

  const handleMessagePointerEnd = (msg: ChatMessageRecord) => {
    clearLongPressTimer();
    const g = gestureRef.current;
    gestureRef.current = null;
    if (g?.messageId === msg.id && g.isHorizontalSwipe && swipeState?.offsetX && swipeState.offsetX >= 42) {
      handleSelectReply(msg);
    }
    setSwipeState(null);
  };

  // Auth Gate
  if (!firebaseUser) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
            <MessageCircle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold">Sign in to access Chats</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Direct conversations require a signed-in VYBE account.
          </p>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="vybe-gradient-action mt-6 inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-white cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Sign In / Register</span>
          </button>
        </section>
      </div>
    );
  }

  if (!isEmailVerified || !profile) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold">Complete account setup to message</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Verify your email and claim your unique @username in your profile to start chatting.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="vybe-gradient-action mt-6 inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-white cursor-pointer"
          >
            Go to Profile Setup
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-2 py-3 sm:px-6 lg:px-8 lg:py-6">
      {composerError && !selectedChat && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-200"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{composerError}</span>
          </span>
          <button
            type="button"
            onClick={() => setComposerError(null)}
            aria-label="Dismiss error"
            className="rounded-lg p-1 hover:bg-[#1677FF]/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="vybe-glass grid h-[calc(100dvh-166px)] min-h-[480px] grid-cols-1 overflow-hidden rounded-3xl lg:h-[calc(100dvh-88px)] lg:grid-cols-12">
        {/* Left Column: Conversation List */}
        <aside
          className={`flex min-h-0 flex-col border-[#1677FF]/12 lg:col-span-5 lg:border-r dark:border-[#72D5FF]/14 ${
            selectedChatId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="border-b border-[#1677FF]/12 p-4 dark:border-[#72D5FF]/14">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-bold tracking-tight">Chats</h1>
                <p className="text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                  Real-time messaging & calling
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen((prev) => !prev)}
                className="vybe-gradient-action inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>New Chat</span>
              </button>
            </div>

            <div className="relative mt-3">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search conversations..."
                aria-label="Search conversations"
                className="min-h-[42px] w-full rounded-2xl border border-[#1677FF]/14 bg-white/75 pl-10 pr-9 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/14 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg hover:bg-[#1677FF]/10 dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* New Chat Picker Panel */}
          {newChatOpen && (
            <div className="border-b border-[#1677FF]/12 bg-[#1677FF]/[0.06] p-3.5 dark:border-[#72D5FF]/14 dark:bg-[#101C30]/75">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Start New Chat</p>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(false)}
                  className="text-xs text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <input
                type="search"
                value={directorySearch}
                onChange={(e) => setDirectorySearch(e.target.value)}
                placeholder="Filter @username or name..."
                className="mt-2 min-h-[38px] w-full rounded-xl border border-[#1677FF]/14 bg-white/85 px-3 text-xs text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/14 dark:bg-[#17263D] dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
              />
              <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                {loadingDirectory ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Loading accounts...</span>
                  </div>
                ) : filteredDirectory.length === 0 ? (
                  <p className="py-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    No matching public VYBE accounts found.
                  </p>
                ) : (
                  filteredDirectory.map((person) => (
                    <button
                      key={person.uid}
                      type="button"
                      disabled={startingChatUid === person.uid}
                      onClick={() => void handleStartChatWith(person)}
                      className="flex w-full items-center gap-2.5 rounded-xl bg-white/80 p-2 text-left transition-colors hover:bg-white dark:bg-[#17263D]/80 dark:hover:bg-[#20334D] cursor-pointer"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-xs font-bold text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF]">
                        {person.photoURL ? (
                          <img
                            src={person.photoURL}
                            alt={person.displayName}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          person.displayName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{person.displayName}</p>
                        <p className="truncate font-mono text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                          @{person.username}
                        </p>
                      </div>
                      {startingChatUid === person.uid && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Conversations List */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {chatsLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                <span>Loading conversations...</span>
              </div>
            ) : chatsError ? (
              <div className="mx-1 my-4 space-y-3 rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-center text-xs text-red-700 dark:text-red-200">
                <div className="flex flex-col items-center gap-2">
                  <AlertCircle className="h-5 w-5" />
                  <p>{chatsError}</p>
                </div>
                <button
                  type="button"
                  onClick={retryChats}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 font-semibold text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : filteredChats.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <p className="text-sm font-medium">
                  {searchTerm.trim()
                    ? `No conversations matching "${searchTerm.trim()}"`
                    : 'No conversations yet'}
                </p>
                <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  Tap New Chat to start a direct conversation.
                </p>
              </div>
            ) : (
              filteredChats.map((chat) => {
                const otherId = getOtherParticipantId(chat.participantIds, firebaseUser.uid);
                const meta = chat.participantMeta[otherId] ?? {
                  username: 'vybe_user',
                  displayName: 'VYBE User',
                  photoURL: '',
                };
                const unread = chat.unreadCounts[firebaseUser.uid] ?? 0;
                const active = chat.id === selectedChatId;

                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      setSelectedChatId(chat.id);
                      setComposerError(null);
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#1677FF]/24 bg-[#1677FF]/12 dark:border-[#00CFFF]/28 dark:bg-[#00CFFF]/14'
                        : 'border-transparent hover:bg-[#1677FF]/[0.06] dark:hover:bg-[#72D5FF]/[0.08]'
                    }`}
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-sm font-bold text-[#1677FF] ring-1 ring-[#1677FF]/20 dark:bg-[#00CFFF]/15 dark:text-[#72D5FF] dark:ring-[#72D5FF]/25">
                      {meta.photoURL ? (
                        <img
                          src={meta.photoURL}
                          alt={meta.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        meta.displayName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold">{meta.displayName}</p>
                        <span className="shrink-0 font-mono text-[10px] text-[#4D6687] dark:text-[#98B2D1]">
                          {formatThreadTime(chat.lastMessageAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p
                          className={`truncate text-xs ${
                            unread > 0
                              ? 'font-semibold text-[#14243B] dark:text-[#F5FAFF]'
                              : 'text-[#4D6687] dark:text-[#98B2D1]'
                          }`}
                        >
                          {chat.lastMessageText || 'Say hello to start chatting'}
                        </p>
                        {unread > 0 && (
                          <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Column: Active Thread */}
        <section
          className={`flex min-h-0 flex-col lg:col-span-7 ${
            selectedChatId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedChat || !peerMeta ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
                <MessageCircle className="h-7 w-7" />
              </div>
              <h2 className="mt-5 text-xl font-semibold">Real-Time Messaging</h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                Select a conversation or start a new chat to message or call friends in real time.
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-xs font-semibold text-white cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                <span>Start New Chat</span>
              </button>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <header className="flex items-center justify-between gap-2 border-b border-[#1677FF]/12 px-3.5 py-3 dark:border-[#72D5FF]/14">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedChatId(null)}
                    aria-label="Back to conversations"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-[#1677FF]/10 lg:hidden dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => peerUid && onOpenProfile?.(peerUid)}
                    className="group flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-sm font-bold text-[#1677FF] ring-1 ring-[#1677FF]/25 dark:bg-[#00CFFF]/15 dark:text-[#72D5FF] dark:ring-[#72D5FF]/30">
                      {peerMeta.photoURL ? (
                        <img
                          src={peerMeta.photoURL}
                          alt={peerMeta.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        peerMeta.displayName.charAt(0).toUpperCase()
                      )}
                      {isPresenceCurrentlyOnline(peerPresence) && (
                        <span
                          title="Online now"
                          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#17263D]"
                        />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-bold group-hover:text-[#1677FF] dark:group-hover:text-[#72D5FF]">
                          {peerMeta.displayName}
                        </p>
                        <span className="hidden truncate font-mono text-xs text-[#4D6687] sm:inline dark:text-[#98B2D1]">
                          @{peerMeta.username}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                        {formatLastSeenLabel(peerPresence)}
                      </p>
                    </div>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={isConversationBlocked || isJoiningCall}
                    onClick={() =>
                      void startCall({
                        calleeUid: peerUid,
                        calleeMeta: peerMeta,
                        callType: 'voice',
                      })
                    }
                    title="Voice Call"
                    aria-label="Start voice call"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[#1677FF] transition-colors hover:bg-[#1677FF]/12 disabled:opacity-40 dark:text-[#72D5FF] dark:hover:bg-[#72D5FF]/14 cursor-pointer"
                  >
                    <Phone className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isConversationBlocked || isJoiningCall}
                    onClick={() =>
                      void startCall({
                        calleeUid: peerUid,
                        calleeMeta: peerMeta,
                        callType: 'video',
                      })
                    }
                    title="Video Call"
                    aria-label="Start video call"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[#1677FF] transition-colors hover:bg-[#1677FF]/12 disabled:opacity-40 dark:text-[#72D5FF] dark:hover:bg-[#72D5FF]/14 cursor-pointer"
                  >
                    <Video className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setModerationModal({ open: true, mode: 'block' })}
                    title={isBlockedByMe ? 'Unblock User' : 'Block User'}
                    aria-label={isBlockedByMe ? 'Unblock User' : 'Block User'}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      isBlockedByMe
                        ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                        : 'text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12'
                    }`}
                  >
                    <Ban className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setModerationModal({ open: true, mode: 'report' })}
                    title="Report User"
                    aria-label="Report User"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                  >
                    <Flag className="h-4 w-4" />
                  </button>
                </div>
              </header>

              {/* Status Feedback Toast */}
              {statusNotice && (
                <div className="border-b border-[#1677FF]/10 bg-[#1677FF]/10 px-4 py-1.5 text-center text-[11px] font-medium text-[#1677FF] dark:border-[#72D5FF]/14 dark:bg-[#00CFFF]/10 dark:text-[#72D5FF]">
                  {statusNotice}
                </div>
              )}

              {/* Messages & Call History Timeline */}
              <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3">
                {messagesLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Loading messages...</span>
                  </div>
                ) : threadError ? (
                  <div className="mx-auto my-8 max-w-md space-y-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-center text-xs text-red-700 dark:text-red-200">
                    <div className="flex flex-col items-center gap-2">
                      <AlertCircle className="h-5 w-5" />
                      <p className="font-medium">Unable to load messages</p>
                      <p className="opacity-90">{threadError}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setThreadRetryNonce((n) => n + 1)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 font-semibold text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : timelineItems.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    Say hello to {peerMeta.displayName}!
                  </p>
                ) : (
                  timelineItems.map((item) => {
                    if (item.kind === 'call') {
                      const call = item.call;
                      const summary = describeCallSummary(call, firebaseUser.uid);
                      return (
                        <div key={item.id} className="flex justify-center py-1">
                          <div
                            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] ${
                              summary.missedOrDeclined
                                ? 'border-red-500/25 bg-red-500/10 text-red-600 dark:text-red-300'
                                : 'border-[#1677FF]/15 bg-white/75 text-[#4D6687] dark:border-[#72D5FF]/16 dark:bg-[#17263D]/80 dark:text-[#98B2D1]'
                            }`}
                          >
                            {call.callType === 'video' ? (
                              <Video className="h-3.5 w-3.5" />
                            ) : summary.missedOrDeclined ? (
                              <PhoneMissed className="h-3.5 w-3.5" />
                            ) : summary.isIncoming ? (
                              <PhoneIncoming className="h-3.5 w-3.5" />
                            ) : (
                              <PhoneOutgoing className="h-3.5 w-3.5" />
                            )}
                            <span className="font-medium">{summary.label}</span>
                            <span className="font-mono opacity-75">
                              · {formatMessageTime(call.createdAt)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const msg = item.message;
                    const isMine = msg.senderId === firebaseUser.uid;
                    const swipeOffset =
                      swipeState?.messageId === msg.id ? swipeState.offsetX : 0;
                    const isHighlighted = highlightedMessageId === msg.id;

                    return (
                      <div
                        key={item.id}
                        ref={(el) => {
                          messageRowRefs.current[msg.id] = el;
                        }}
                        onPointerDown={(e) => handleMessagePointerDown(e, msg)}
                        onPointerMove={(e) => handleMessagePointerMove(e, msg)}
                        onPointerUp={() => handleMessagePointerEnd(msg)}
                        onPointerCancel={() => handleMessagePointerEnd(msg)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setActionMessage(msg);
                        }}
                        className={`group relative flex items-center gap-1.5 select-none touch-pan-y ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {/* Swipe-to-Reply Visual Indicator */}
                        {swipeOffset > 8 && (
                          <div
                            style={{ opacity: Math.min(1, swipeOffset / 42) }}
                            className="pointer-events-none flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1677FF]/15 text-[#1677FF] dark:bg-[#00CFFF]/20 dark:text-[#72D5FF]"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </div>
                        )}

                        {isMine && (
                          <button
                            type="button"
                            onClick={() => setActionMessage(msg)}
                            aria-label="Message actions"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#4D6687] opacity-0 transition group-hover:opacity-100 focus:opacity-100 hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        )}

                        <div
                          style={
                            swipeOffset > 0
                              ? { transform: `translateX(${swipeOffset}px)` }
                              : undefined
                          }
                          className={`max-w-[85%] rounded-3xl px-4 py-2.5 text-sm shadow-sm transition-transform duration-150 sm:max-w-[75%] ${
                            isMine
                              ? 'vybe-gradient-action text-white rounded-br-lg'
                              : 'border border-[#1677FF]/14 bg-white/90 text-[#14243B] rounded-bl-lg shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] dark:border-[#72D5FF]/16 dark:bg-[#20334D]/92 dark:text-[#F5FAFF] dark:shadow-[inset_0_1px_0_rgba(245,250,255,0.12)]'
                          } ${isHighlighted ? 'ring-2 ring-[#00CFFF] ring-offset-2 dark:ring-offset-[#101C30]' : ''}`}
                        >
                          {msg.forwarded && (
                            <p
                              className={`mb-1 flex items-center gap-1 text-[10px] italic ${
                                isMine ? 'text-white/80' : 'text-[#4D6687] dark:text-[#98B2D1]'
                              }`}
                            >
                              <Forward className="h-3 w-3" />
                              <span>Forwarded</span>
                            </p>
                          )}

                          {msg.replyTo && (
                            <button
                              type="button"
                              onClick={() => handleScrollToMessage(msg.replyTo!.messageId)}
                              className={`mb-2 block w-full rounded-2xl border-l-2 px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                                isMine
                                  ? 'border-white/75 bg-black/15 text-white hover:bg-black/22'
                                  : 'border-[#1677FF] bg-[#1677FF]/[0.08] text-[#14243B] hover:bg-[#1677FF]/14 dark:border-[#00CFFF] dark:bg-[#101C30]/75 dark:text-[#F5FAFF]'
                              }`}
                            >
                              <p className="truncate text-[10px] font-bold opacity-90">
                                {msg.replyTo.senderDisplayName}
                              </p>
                              <p className="truncate text-[11px] opacity-85">
                                {msg.replyTo.messageType === 'voice' ? '🎤 ' : ''}
                                {msg.replyTo.previewText}
                              </p>
                            </button>
                          )}

                          {msg.messageType === 'voice' && msg.audioUrl ? (
                            <VoiceMessagePlayer
                              messageId={msg.id}
                              audioUrl={msg.audioUrl}
                              durationSec={msg.audioDurationSec}
                              isMine={isMine}
                            />
                          ) : (
                            <p className="select-text whitespace-pre-wrap break-words leading-relaxed">
                              {msg.text}
                            </p>
                          )}

                          <div
                            className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                              isMine ? 'text-white/85' : 'text-[#4D6687] dark:text-[#98B2D1]'
                            }`}
                          >
                            <span className="font-mono">{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.seenAtMs > 0 ? (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[#E0F7FF]"
                                  aria-label="Read"
                                >
                                  <CheckCheck className="h-3.5 w-3.5" />
                                  <span>Read</span>
                                </span>
                              ) : (
                                <span
                                  className="inline-flex items-center gap-0.5 opacity-85"
                                  aria-label="Sent"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Sent</span>
                                </span>
                              ))}
                          </div>
                        </div>

                        {!isMine && (
                          <button
                            type="button"
                            onClick={() => setActionMessage(msg)}
                            aria-label="Message actions"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#4D6687] opacity-0 transition group-hover:opacity-100 focus:opacity-100 hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Area */}
              <footer className="border-t border-[#1677FF]/12 p-3 dark:border-[#72D5FF]/14">
                {composerError && (
                  <div className="mb-2.5 flex items-center justify-between gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-200">
                    <span className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{composerError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setComposerError(null)}
                      className="rounded-lg p-1 hover:bg-[#1677FF]/10 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {replyingTo && (
                  <div className="mb-2.5 flex items-center justify-between gap-2 rounded-2xl border-l-4 border-[#1677FF] bg-[#1677FF]/[0.07] px-3 py-2 text-xs dark:border-[#00CFFF] dark:bg-[#00CFFF]/10">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#1677FF] dark:text-[#72D5FF]">
                        Replying to {replyingTo.senderDisplayName}
                      </p>
                      <p className="truncate text-[#4D6687] dark:text-[#98B2D1]">
                        {replyingTo.messageType === 'voice' ? '🎤 ' : ''}
                        {replyingTo.previewText}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      aria-label="Cancel reply"
                      className="rounded-lg p-1 text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {voiceUploadPercent !== null && (
                  <div className="mb-2.5 rounded-2xl border border-[#1677FF]/18 bg-[#1677FF]/[0.06] px-3 py-2 text-xs dark:border-[#72D5FF]/18 dark:bg-[#00CFFF]/10">
                    <div className="flex items-center justify-between font-medium">
                      <span>Sending voice message...</span>
                      <span className="font-mono">{voiceUploadPercent}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#1677FF]/15 dark:bg-white/10">
                      <div
                        style={{ width: `${voiceUploadPercent}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] transition-all"
                      />
                    </div>
                  </div>
                )}

                {isConversationBlocked ? (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs">
                    <span className="text-red-700 dark:text-red-200">
                      {isBlockedByMe
                        ? `You blocked @${peerMeta.username}. Unblock them to resume messaging.`
                        : `You cannot send messages in this conversation.`}
                    </span>
                    {isBlockedByMe && (
                      <button
                        type="button"
                        onClick={() => setModerationModal({ open: true, mode: 'block' })}
                        className="shrink-0 rounded-xl bg-red-600 px-3 py-1.5 font-semibold text-white cursor-pointer"
                      >
                        Unblock
                      </button>
                    )}
                  </div>
                ) : isRecordingVoice ? (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/[0.08] px-3.5 py-2">
                    <div className="flex items-center gap-2.5 text-sm font-medium text-red-600 dark:text-red-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                      <span className="font-mono tabular-nums">
                        Recording {formatVoiceDurationLabel(recordingSeconds)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCancelVoiceRecording}
                        aria-label="Cancel voice recording"
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-500/25 px-3 text-xs font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSendVoiceRecording}
                        aria-label="Send voice message"
                        className="vybe-gradient-action inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSendText} className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void handleStartVoiceRecording()}
                      title="Record voice message"
                      aria-label="Record voice message"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#1677FF]/16 bg-white/80 text-[#1677FF] transition hover:bg-[#1677FF]/10 disabled:opacity-45 dark:border-[#72D5FF]/18 dark:bg-[#101C30]/85 dark:text-[#72D5FF] dark:hover:bg-[#72D5FF]/15 cursor-pointer"
                    >
                      <Mic className="h-4 w-4" />
                    </button>

                    <input
                      ref={composerInputRef}
                      type="text"
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Write a message..."
                      disabled={sending}
                      className="min-h-[44px] flex-1 rounded-2xl border border-[#1677FF]/16 bg-white/85 px-4 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/85 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                    />

                    <button
                      type="submit"
                      disabled={sending || !draftText.trim()}
                      aria-label="Send message"
                      className="vybe-gradient-action flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-2xl px-4 text-white disabled:opacity-45 cursor-pointer"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </form>
                )}
              </footer>
            </>
          )}
        </section>
      </div>

      {/* Block / Report Modal */}
      {peerUid && peerMeta && (
        <BlockReportModal
          open={moderationModal.open}
          mode={moderationModal.mode}
          onClose={() => setModerationModal((prev) => ({ ...prev, open: false }))}
          myUid={firebaseUser.uid}
          targetUid={peerUid}
          targetName={peerMeta.displayName}
          targetUsername={peerMeta.username}
          isBlocked={isBlockedByMe}
          chatId={selectedChat?.id}
        />
      )}

      {/* Long-press / Context Message Action Sheet */}
      <MessageActionSheet
        message={actionMessage}
        isMine={Boolean(actionMessage && actionMessage.senderId === firebaseUser.uid)}
        busyAction={actionBusy}
        onClose={() => {
          if (!actionBusy) setActionMessage(null);
        }}
        onReply={handleSelectReply}
        onForward={(msg) => setForwardMessage(msg)}
        onCopy={(msg) => void handleCopyMessage(msg)}
        onDeleteForMe={(msg) => void handleDeleteForMe(msg)}
        onUnsendForEveryone={(msg) => void handleUnsendForEveryone(msg)}
      />

      {/* Forward Message Modal */}
      <ForwardMessageModal
        message={forwardMessage}
        senderProfile={profile}
        chats={chats}
        blockedIds={blockedUnionIds}
        onClose={() => setForwardMessage(null)}
        onForwardedToChat={() => {
          setStatusNotice('Message forwarded.');
        }}
      />
    </div>
  );
};
