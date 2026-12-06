import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { BlockStateSnapshot, subscribeToBlocks } from '../services/blockReportService';
import { subscribeToUserChats } from '../services/chatService';
import {
  subscribeToNotifications,
  triggerBrowserChatNotification,
} from '../services/notificationService';
import { updateMyPresence } from '../services/presenceService';
import { AppPreferences, ChatThread, NotificationRecord } from '../types/vybe';

interface MessagingContextValue {
  chats: ChatThread[];
  chatsLoading: boolean;
  chatsError: string | null;
  notifications: NotificationRecord[];
  totalUnreadMessages: number;
  unreadNotificationsCount: number;
  blocks: BlockStateSnapshot;
  activeOpenChatId: string | null;
  setActiveOpenChatId: (chatId: string | null) => void;
  retryChats: () => void;
}

const EMPTY_BLOCKS: BlockStateSnapshot = {
  blockedByMe: [],
  blockedByMeIds: new Set<string>(),
  blockedMeIds: new Set<string>(),
};

const MessagingContext = createContext<MessagingContextValue | null>(null);

export const MessagingProvider: React.FC<{
  preferences: AppPreferences;
  children: React.ReactNode;
}> = ({ preferences, children }) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [chatsRetryNonce, setChatsRetryNonce] = useState(0);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [blocks, setBlocks] = useState<BlockStateSnapshot>(EMPTY_BLOCKS);
  const [activeOpenChatId, setActiveOpenChatId] = useState<string | null>(null);

  const activeChatIdRef = useRef<string | null>(null);
  activeChatIdRef.current = activeOpenChatId;

  const seenChatMessageIdsRef = useRef<Set<string>>(new Set());
  const initialChatsLoadedRef = useRef(false);

  const isEligible = Boolean(firebaseUser && profile && isEmailVerified);

  const retryChats = useCallback(() => {
    setChatsRetryNonce((n) => n + 1);
  }, []);

  // 1. Real-time online/last-seen presence heartbeat respecting user preference
  useEffect(() => {
    if (!isEligible || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const showStatus = preferences.showOnlineStatus;

    const pushStatus = (isVisible: boolean) => {
      void updateMyPresence(uid, isVisible && showStatus, showStatus);
    };

    pushStatus(typeof document === 'undefined' ? true : document.visibilityState === 'visible');

    const interval = window.setInterval(() => {
      const visible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
      pushStatus(visible);
    }, 45_000);

    const onVisibilityChange = () => {
      pushStatus(document.visibilityState === 'visible');
    };

    const onPageHide = () => {
      void updateMyPresence(uid, false, showStatus);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      void updateMyPresence(uid, false, showStatus);
    };
  }, [isEligible, firebaseUser, preferences.showOnlineStatus]);

  // 2. Subscribe to real-time chats, notifications, and block list
  useEffect(() => {
    if (!isEligible || !firebaseUser) {
      setChats([]);
      setNotifications([]);
      setBlocks(EMPTY_BLOCKS);
      setChatsLoading(false);
      setChatsError(null);
      seenChatMessageIdsRef.current.clear();
      initialChatsLoadedRef.current = false;
      return;
    }

    const uid = firebaseUser.uid;
    setChatsLoading(true);
    setChatsError(null);

    const unsubChats = subscribeToUserChats(
      uid,
      (nextChats) => {
        setChats(nextChats);
        setChatsLoading(false);
        setChatsError(null);

        nextChats.forEach((chat) => {
          const unread = chat.unreadCounts[uid] ?? 0;
          if (
            unread > 0 &&
            chat.lastMessageId &&
            chat.lastMessageSenderId &&
            chat.lastMessageSenderId !== uid &&
            initialChatsLoadedRef.current &&
            !seenChatMessageIdsRef.current.has(chat.lastMessageId) &&
            preferences.notifications.messages &&
            (document.visibilityState !== 'visible' || activeChatIdRef.current !== chat.id)
          ) {
            const senderMeta = chat.participantMeta[chat.lastMessageSenderId];
            triggerBrowserChatNotification({
              title: senderMeta?.displayName || 'New message',
              body: chat.lastMessageText || 'Sent you a message on VYBE',
              tag: `vybe_chat_${chat.id}`,
            });
          }
          if (chat.lastMessageId) {
            seenChatMessageIdsRef.current.add(chat.lastMessageId);
          }
        });

        initialChatsLoadedRef.current = true;
      },
      (errMessage) => {
        setChatsError(errMessage);
        setChatsLoading(false);
      }
    );

    const unsubNotifications = subscribeToNotifications(uid, setNotifications);
    const unsubBlocks = subscribeToBlocks(uid, setBlocks);

    return () => {
      unsubChats();
      unsubNotifications();
      unsubBlocks();
    };
  }, [isEligible, firebaseUser, preferences.notifications.messages, chatsRetryNonce]);

  const totalUnreadMessages = useMemo(() => {
    if (!firebaseUser) return 0;
    return chats.reduce((sum, chat) => sum + (chat.unreadCounts[firebaseUser.uid] ?? 0), 0);
  }, [chats, firebaseUser]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo<MessagingContextValue>(
    () => ({
      chats,
      chatsLoading,
      chatsError,
      notifications,
      totalUnreadMessages,
      unreadNotificationsCount,
      blocks,
      activeOpenChatId,
      setActiveOpenChatId,
      retryChats,
    }),
    [
      chats,
      chatsLoading,
      chatsError,
      notifications,
      totalUnreadMessages,
      unreadNotificationsCount,
      blocks,
      activeOpenChatId,
      retryChats,
    ]
  );

  return <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>;
};

export function useMessaging(): MessagingContextValue {
  const ctx = useContext(MessagingContext);
  if (!ctx) {
    throw new Error('useMessaging must be used within a MessagingProvider');
  }
  return ctx;
}
