import React, { useState } from 'react';
import {
  ArrowLeft,
  Moon,
  Sun,
  Monitor,
  Shield,
  Bell,
  Smartphone,
  Database,
  Check,
  User as UserIcon,
  LogIn,
  LogOut,
  Edit3,
  Loader2,
  AlertCircle,
  Ban,
} from 'lucide-react';
import { AppPreferences, VYBE_PLATFORM_CONFIG } from '../types/vybe';
import { ThemePreference, useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useMessaging } from '../context/MessagingContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../lib/firebase';
import { unblockUser } from '../services/blockReportService';
import { savePrivateSettings } from '../services/userService';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';

interface SettingsViewProps {
  preferences: AppPreferences;
  onUpdatePreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
  onBack: () => void;
  onOpenAuthModal: () => void;
  onOpenProfileEditor: () => void;
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  id,
  label,
  description,
  checked,
  onChange,
}) => (
  <div className="flex items-center justify-between gap-4 py-3.5">
    <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">{description}</p>
    </label>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked
          ? 'bg-gradient-to-r from-[#1677FF] to-[#00CFFF]'
          : 'bg-[#1677FF]/20 dark:bg-[#72D5FF]/20'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  preferences,
  onUpdatePreferences,
  onBack,
  onOpenAuthModal,
  onOpenProfileEditor,
}) => {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const { firebaseUser, profile, isEmailVerified, logout } = useAuth();
  const { blocks } = useMessaging();
  const isOnline = useOnlineStatus();

  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [unblockingUid, setUnblockingUid] = useState<string | null>(null);

  const [notifPermission, setNotifPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await window.Notification.requestPermission();
      setNotifPermission(result);
    } catch {
      // Ignore permission rejection
    }
  };

  const applyAndSyncPreference = async (
    updater: (prev: AppPreferences) => AppPreferences
  ) => {
    const nextPrefs = updater(preferences);
    onUpdatePreferences(() => nextPrefs);
    setSyncStatus(null);
    setSyncError(null);

    if (firebaseUser && profile && isEmailVerified) {
      setSyncingCloud(true);
      try {
        await savePrivateSettings({
          uid: firebaseUser.uid,
          email: firebaseUser.email ?? '',
          preferences: nextPrefs,
          isPrivateAccount: nextPrefs.privateAccount,
          hasExistingProfile: true,
        });
        setSyncStatus('Synced to Cloud Firestore');
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Failed to sync settings.');
      } finally {
        setSyncingCloud(false);
      }
    }
  };

  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    detail: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'dark',
      label: 'Dark',
      detail: 'Deep navy obsidian glass & electric cyan',
      icon: Moon,
    },
    {
      id: 'light',
      label: 'Light',
      detail: 'Ice-crystal blue & frosted white glass',
      icon: Sun,
    },
    {
      id: 'system',
      label: 'System',
      detail: 'Follows device appearance automatically',
      icon: Monitor,
    },
  ];

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Profile"
          className="vybe-glass flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl transition-colors hover:bg-white dark:hover:bg-[#20334D] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Privacy</h1>
          <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
            Account session, appearance, PWA install, and synced privacy controls
          </p>
        </div>
      </div>

      {/* 0. Account Session Card */}
      <section className="vybe-glass rounded-3xl p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#1677FF]/15 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF]">
              {profile?.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <UserIcon className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold">
                {firebaseUser
                  ? profile
                    ? `${profile.displayName} (@${profile.username})`
                    : 'Signed in — Profile Incomplete'
                  : 'Not Signed In'}
              </h2>
              <p className="mt-0.5 truncate text-xs text-[#4D6687] dark:text-[#98B2D1]">
                {firebaseUser
                  ? `${firebaseUser.email ?? 'Authenticated'} · ${
                      isEmailVerified ? 'Verified email' : 'Verification pending'
                    } · Private to you`
                  : 'Sign in with Google or Email to sync your profile and private settings.'}
              </p>
            </div>
          </div>

          {firebaseUser ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#1677FF]/16 bg-white/75 px-4 text-xs font-semibold hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{profile ? 'Edit Profile' : 'Finish Setup'}</span>
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 text-xs font-semibold text-red-700 hover:bg-red-500/15 dark:text-red-300 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="vybe-gradient-action inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In / Register</span>
            </button>
          )}
        </div>
      </section>

      {/* 1. Appearance & Theme Switching */}
      <section className="vybe-glass rounded-3xl p-6">
        <div>
          <h2 className="text-base font-semibold">Appearance</h2>
          <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
            Active theme: {resolvedTheme === 'dark' ? 'Dark' : 'Light'} · Remembered on this device
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {themeOptions.map((option) => {
            const Icon = option.icon;
            const active = preference === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setPreference(option.id)}
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#1677FF] bg-[#1677FF]/10 dark:border-[#00CFFF] dark:bg-[#00CFFF]/12'
                    : 'border-[#1677FF]/12 bg-white/70 hover:bg-white dark:border-[#72D5FF]/14 dark:bg-[#101C30]/65 dark:hover:bg-[#17263D]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Icon
                    className={`h-5 w-5 ${
                      active
                        ? 'text-[#1677FF] dark:text-[#00CFFF]'
                        : 'text-[#4D6687] dark:text-[#98B2D1]'
                    }`}
                  />
                  {active && <Check className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />}
                </div>
                <span className="mt-3 text-sm font-semibold">{option.label}</span>
                <span className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  {option.detail}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. PWA & Future Android Packaging */}
      <section className="vybe-glass rounded-3xl p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">App Installation &amp; Mobile Readiness</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                Mode: {isStandalone ? 'Installed Standalone PWA' : 'Browser'} · Network:{' '}
                {isOnline ? 'Online' : 'Offline'} · Target Android ID:{' '}
                <span className="font-mono">{VYBE_PLATFORM_CONFIG.androidPackageName}</span>
              </p>
            </div>
          </div>

          <PWAInstallButton showUnavailableHint />
        </div>
      </section>

      {/* 3. Privacy Controls */}
      <section className="vybe-glass rounded-3xl p-6">
        <div className="flex items-center justify-between gap-3 pb-1">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-[#1677FF] dark:text-[#72D5FF]" />
            <h2 className="text-base font-semibold">Privacy &amp; Messaging Controls</h2>
          </div>
          {syncingCloud ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#1677FF] dark:text-[#00CFFF]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Syncing...</span>
            </span>
          ) : syncStatus ? (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>{syncStatus}</span>
            </span>
          ) : null}
        </div>
        <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
          {firebaseUser && profile
            ? 'Stored securely in your owner-only Firestore private settings document.'
            : 'Saved on this device; sign in to sync across your devices.'}
        </p>

        {syncError && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{syncError}</span>
          </div>
        )}

        <div className="mt-3 divide-y divide-[#1677FF]/12 dark:divide-[#72D5FF]/12">
          <ToggleRow
            id="pref-private-account"
            label="Private Account"
            description="Require manual follow request approval before others can view your posts and stories."
            checked={profile ? profile.isPrivate : preferences.privateAccount}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({ ...prev, privateAccount: next }))
            }
          />
          <ToggleRow
            id="pref-online-status"
            label="Show Online Activity"
            description="Allow people in your conversations to see when you are currently active."
            checked={preferences.showOnlineStatus}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({ ...prev, showOnlineStatus: next }))
            }
          />

          <div className="py-4">
            <p className="text-sm font-medium">Who can message you</p>
            <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
              Protects your inbox from unsolicited direct messages.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#E8F1FC] p-1 dark:bg-[#101C30]">
              {(
                [
                  { id: 'everyone', label: 'Everyone' },
                  { id: 'followers', label: 'Followers' },
                  { id: 'nobody', label: 'Nobody' },
                ] as const
              ).map((opt) => {
                const active = preferences.messagePrivacy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      void applyAndSyncPreference((prev) => ({ ...prev, messagePrivacy: opt.id }))
                    }
                    className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                        : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Notification Preferences */}
      <section className="vybe-glass rounded-3xl p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
            <div>
              <h2 className="text-base font-semibold">Notifications</h2>
              <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
                Browser permission: {notifPermission} · Real-time Firestore &amp; browser alerts active
              </p>
            </div>
          </div>

          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={handleRequestNotifications}
              className="min-h-[42px] rounded-2xl border border-[#1677FF]/25 bg-[#1677FF]/10 px-4 text-xs font-semibold text-[#1677FF] hover:bg-[#1677FF]/15 dark:border-[#72D5FF]/20 dark:bg-[#17263D] dark:text-[#72D5FF] whitespace-nowrap cursor-pointer"
            >
              Allow Browser Alerts
            </button>
          )}
        </div>

        <div className="mt-3 divide-y divide-[#1677FF]/12 dark:divide-[#72D5FF]/12">
          <ToggleRow
            id="notif-followers"
            label="New followers & follow requests"
            description="Alerts when someone follows you or requests access."
            checked={preferences.notifications.followers}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({
                ...prev,
                notifications: { ...prev.notifications, followers: next },
              }))
            }
          />
          <ToggleRow
            id="notif-likes"
            label="Likes"
            description="Alerts when someone likes your posts or Reels."
            checked={preferences.notifications.likes}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({
                ...prev,
                notifications: { ...prev.notifications, likes: next },
              }))
            }
          />
          <ToggleRow
            id="notif-comments"
            label="Comments"
            description="Alerts for new comments and replies on your content."
            checked={preferences.notifications.comments}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({
                ...prev,
                notifications: { ...prev.notifications, comments: next },
              }))
            }
          />
          <ToggleRow
            id="notif-messages"
            label="Direct messages"
            description="Alerts for new one-to-one messages."
            checked={preferences.notifications.messages}
            onChange={(next) =>
              void applyAndSyncPreference((prev) => ({
                ...prev,
                notifications: { ...prev.notifications, messages: next },
              }))
            }
          />
        </div>
      </section>

      {/* 5. Blocked Users */}
      {firebaseUser && (
        <section className="vybe-glass rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <Ban className="h-5 w-5 text-red-500" />
            <h2 className="text-base font-semibold">Blocked Accounts</h2>
          </div>
          {blocks.blockedByMe.length === 0 ? (
            <p className="mt-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
              You have not blocked any users. Blocked accounts cannot message you.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {blocks.blockedByMe.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#1677FF]/14 bg-white/70 px-4 py-2.5 dark:border-[#72D5FF]/14 dark:bg-[#101C30]/75"
                >
                  <span className="truncate font-mono text-xs">{b.blockedId}</span>
                  <button
                    type="button"
                    disabled={unblockingUid === b.blockedId}
                    onClick={async () => {
                      setUnblockingUid(b.blockedId);
                      try {
                        await unblockUser(firebaseUser.uid, b.blockedId);
                      } finally {
                        setUnblockingUid(null);
                      }
                    }}
                    className="rounded-xl border border-[#1677FF]/16 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-red-500/10 dark:border-[#72D5FF]/16 dark:bg-[#17263D] cursor-pointer"
                  >
                    {unblockingUid === b.blockedId ? 'Unblocking...' : 'Unblock'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 6. Connected Firebase Backend Info */}
      <section className="vybe-glass rounded-3xl p-6">
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
          <h2 className="text-base font-semibold">Firebase Backend — Real-Time Messaging Active</h2>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
          Connected to Firebase Authentication, Cloud Firestore, and Firebase Storage with
          split-collection PII protection and deployed security rules.
        </p>
        <p className="mt-3 font-mono text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
          Project: {FIREBASE_PROJECT_ID} · Database: {FIREBASE_DATABASE_ID} · Collections: users ·
          chats · presence · blocks · notifications
        </p>
      </section>
    </div>
  );
};
