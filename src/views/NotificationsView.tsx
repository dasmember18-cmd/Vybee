import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Heart,
  Lock,
  LogIn,
  MessageCircle,
  Settings,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMessaging } from '../context/MessagingContext';
import {
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';
import { ActiveView, NotificationRecord } from '../types/vybe';

interface NotificationsViewProps {
  onNavigate: (view: ActiveView) => void;
  onOpenAuthModal: () => void;
  onOpenChatFromNotification?: (chatId: string) => void;
  onOpenProfile?: (uid: string) => void;
  onOpenPostById?: (postId: string) => void;
}

type NotifFilter = 'all' | 'follows' | 'interactions' | 'messages';

function describeNotification(item: NotificationRecord): string {
  switch (item.type) {
    case 'message':
      return 'sent you a message';
    case 'follow':
      return 'started following you';
    case 'like':
      return 'liked your post';
    case 'comment':
      return 'commented on your post';
    default:
      return 'interacted with you';
  }
}

function formatNotifTime(ms: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString();
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  onNavigate,
  onOpenAuthModal,
  onOpenChatFromNotification,
  onOpenProfile,
  onOpenPostById,
}) => {
  const { firebaseUser } = useAuth();
  const { notifications, unreadNotificationsCount } = useMessaging();
  const [filter, setFilter] = useState<NotifFilter>('all');
  const [permission, setPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const requestPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const next = await window.Notification.requestPermission();
      setPermission(next);
    } catch {
      // Ignore permission rejection
    }
  };

  const filtered = useMemo(() => {
    if (filter === 'all') return notifications;
    if (filter === 'follows') return notifications.filter((n) => n.type === 'follow');
    if (filter === 'interactions') {
      return notifications.filter((n) => n.type === 'like' || n.type === 'comment');
    }
    return notifications.filter((n) => n.type === 'message');
  }, [notifications, filter]);

  if (!firebaseUser) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold">Sign in to view notifications</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Your real-time message alerts and activity notices are protected by Firebase
            Authentication.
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

  const filters: Array<{ id: NotifFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'follows', label: 'Follows' },
    { id: 'interactions', label: 'Reactions & Likes' },
    { id: 'messages', label: 'Messages' },
  ];

  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Live alerts for messages and social activity.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {unreadNotificationsCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllNotificationsRead(unreadIds)}
              className="vybe-glass inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 text-xs font-semibold hover:bg-white dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
            >
              <CheckCheck className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
              <span>Mark all read</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="vybe-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-semibold hover:bg-white dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
          >
            <Settings className="h-4 w-4" />
            <span>Preferences</span>
          </button>
        </div>
      </div>

      {permission === 'default' && (
        <div className="vybe-glass flex flex-col items-start justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5 text-xs">
            <Bell className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
            <span>Enable browser notifications to get real-time alerts when messages arrive.</span>
          </div>
          <button
            type="button"
            onClick={requestPermission}
            className="vybe-gradient-action shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Enable Alerts
          </button>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Notification filter"
        className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1"
      >
        {filters.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(item.id)}
              className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'vybe-gradient-action text-white'
                  : 'vybe-glass text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
            <Bell className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold">You are all caught up</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
            New message alerts and activity updates appear here in real time.
          </p>
        </section>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const Icon =
              item.type === 'message'
                ? MessageCircle
                : item.type === 'follow'
                  ? UserPlus
                  : Heart;

            return (
              <div
                key={item.id}
                onClick={() => {
                  if (!item.read) void markNotificationRead(item.id);
                  if (item.type === 'message' && item.chatId && onOpenChatFromNotification) {
                    onOpenChatFromNotification(item.chatId);
                  } else if (
                    (item.type === 'like' || item.type === 'comment') &&
                    item.messageId &&
                    onOpenPostById
                  ) {
                    onOpenPostById(item.messageId);
                  } else if (item.actorId && onOpenProfile) {
                    onOpenProfile(item.actorId);
                  }
                }}
                className={`vybe-glass flex items-center gap-3.5 rounded-2xl p-4 transition-colors cursor-pointer ${
                  !item.read
                    ? 'border-[#1677FF]/35 bg-[#1677FF]/[0.07] dark:border-[#00CFFF]/35 dark:bg-[#00CFFF]/[0.08]'
                    : ''
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!item.read) void markNotificationRead(item.id);
                    if (item.actorId) onOpenProfile?.(item.actorId);
                  }}
                  aria-label={`View ${item.actorDisplayName}'s profile`}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-sm font-bold text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF] cursor-pointer"
                >
                  {item.actorPhotoURL ? (
                    <img
                      src={item.actorPhotoURL}
                      alt={item.actorDisplayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    item.actorDisplayName.charAt(0).toUpperCase()
                  )}
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#1677FF] shadow-sm dark:bg-[#17263D] dark:text-[#00CFFF]">
                    <Icon className="h-3 w-3" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!item.read) void markNotificationRead(item.id);
                        if (item.actorId) onOpenProfile?.(item.actorId);
                      }}
                      className="font-semibold hover:text-[#1677FF] dark:hover:text-[#72D5FF] cursor-pointer"
                    >
                      {item.actorDisplayName}
                    </button>{' '}
                    <span className="text-[#4D6687] dark:text-[#98B2D1]">
                      {describeNotification(item)}
                    </span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                    @{item.actorUsername} · {formatNotifTime(item.createdAt)}
                  </p>
                </div>

                {!item.read && (
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF]" />
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteNotification(item.id);
                  }}
                  aria-label="Delete notification"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#4D6687] hover:bg-red-500/12 hover:text-red-600 dark:text-[#98B2D1] dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
