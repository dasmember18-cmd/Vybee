import React from 'react';
import {
  Home,
  Compass,
  Search,
  Plus,
  Clapperboard,
  User,
  Bell,
  MessageCircle,
  Settings,
  Sun,
  Moon,
} from 'lucide-react';
import { ActiveView, NavDestination } from '../../types/vybe';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useMessaging } from '../../context/MessagingContext';
import { VybeLogo } from '../ui/VybeLogo';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface NavigationShellProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  onOpenCreateMenu: () => void;
  draftsCount: number;
  children: React.ReactNode;
}

interface BottomNavItem {
  id: NavDestination;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const FLOATING_NAV_ITEMS: BottomNavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'messages', label: 'Chats', icon: MessageCircle },
  { id: 'explore', label: 'Discover', icon: Compass },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'profile', label: 'Profile', icon: User },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeView,
  onNavigate,
  onOpenCreateMenu,
  draftsCount,
  children,
}) => {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { profile } = useAuth();
  const { totalUnreadMessages, unreadNotificationsCount } = useMessaging();
  const isImmersiveMobileReels = activeView === 'reels';

  const desktopPrimaryItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badge?: number;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'messages', label: 'Chats', icon: MessageCircle, badge: totalUnreadMessages },
    { id: 'explore', label: 'Discover', icon: Compass },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'reels', label: 'Reels', icon: Clapperboard },
    {
      id: 'profile',
      label: profile ? `@${profile.username}` : 'Profile',
      icon: User,
      badge: draftsCount > 0 ? draftsCount : undefined,
    },
  ];

  return (
    <div className="relative min-h-[100dvh] w-full text-[#14243B] dark:text-[#F5FAFF]">
      <div className="vybe-ambient-canvas" aria-hidden="true" />

      {/* Desktop Left Liquid Glass Sidebar */}
      <aside
        aria-label="Primary navigation"
        className="vybe-glass-nav fixed inset-y-0 left-0 z-40 hidden w-64 flex-col justify-between border-r px-4 py-6 lg:flex xl:w-72"
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1677FF] dark:focus-visible:outline-[#00CFFF] cursor-pointer"
              aria-label="VYBE Home"
            >
              <VybeLogo size="md" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenCreateMenu}
            className="vybe-gradient-action flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold text-white transition-transform duration-150 active:scale-[0.98] whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-5 w-5 shrink-0" strokeWidth={2.5} />
            <span>Create</span>
          </button>

          <nav className="space-y-1.5" aria-label="Main destinations">
            {desktopPrimaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              const isProfile = item.id === 'profile';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[46px] w-full items-center justify-between rounded-2xl px-4 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#1677FF]/12 text-[#1677FF] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:bg-[#00CFFF]/14 dark:text-[#F5FAFF] dark:shadow-[inset_0_1px_0_rgba(114,213,255,0.2)]'
                      : 'text-[#4D6687] hover:bg-[#1677FF]/[0.06] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/[0.08] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    {isProfile && profile ? (
                      profile.photoURL ? (
                        <img
                          src={profile.photoURL}
                          alt={profile.displayName}
                          referrerPolicy="no-referrer"
                          className={`h-6 w-6 shrink-0 rounded-full object-cover ring-2 ${
                            isActive
                              ? 'ring-[#1677FF] dark:ring-[#00CFFF]'
                              : 'ring-[#1677FF]/30 dark:ring-[#72D5FF]/35'
                          }`}
                        />
                      ) : (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#1677FF] to-[#00CFFF] text-[11px] font-bold text-white">
                          {profile.displayName.charAt(0).toUpperCase()}
                        </span>
                      )
                    ) : (
                      <Icon
                        className={`h-5 w-5 shrink-0 ${
                          isActive ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''
                        }`}
                        strokeWidth={isActive ? 2.3 : 1.9}
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="space-y-1.5 border-t border-[#1677FF]/12 pt-5 dark:border-[#72D5FF]/12">
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-current={activeView === 'notifications' ? 'page' : undefined}
              className={`flex min-h-[44px] w-full items-center justify-between gap-3.5 rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'notifications'
                  ? 'bg-[#1677FF]/12 text-[#1677FF] font-semibold dark:bg-[#00CFFF]/14 dark:text-[#F5FAFF]'
                  : 'text-[#4D6687] hover:bg-[#1677FF]/[0.06] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/[0.08] dark:hover:text-[#F5FAFF]'
              }`}
            >
              <span className="flex items-center gap-3.5">
                <Bell
                  className={`h-5 w-5 shrink-0 ${
                    activeView === 'notifications' ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''
                  }`}
                  strokeWidth={1.9}
                />
                <span>Notifications</span>
              </span>
              {unreadNotificationsCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              aria-current={activeView === 'settings' ? 'page' : undefined}
              className={`flex min-h-[44px] w-full items-center gap-3.5 rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'settings'
                  ? 'bg-[#1677FF]/12 text-[#1677FF] font-semibold dark:bg-[#00CFFF]/14 dark:text-[#F5FAFF]'
                  : 'text-[#4D6687] hover:bg-[#1677FF]/[0.06] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/[0.08] dark:hover:text-[#F5FAFF]'
              }`}
            >
              <Settings
                className={`h-5 w-5 shrink-0 ${
                  activeView === 'settings' ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''
                }`}
                strokeWidth={1.9}
              />
              <span>Settings</span>
            </button>
          </div>
        </div>

        <div className="space-y-3 border-t border-[#1677FF]/12 pt-4 dark:border-[#72D5FF]/12">
          <PWAInstallButton fullWidth />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
            className="flex min-h-[44px] w-full items-center justify-between rounded-2xl border border-[#1677FF]/14 bg-white/75 px-4 py-2.5 text-sm font-medium text-[#14243B] transition-colors hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#17263D]/70 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              {resolvedTheme === 'dark' ? (
                <Moon className="h-4 w-4 text-[#72D5FF]" />
              ) : (
                <Sun className="h-4 w-4 text-[#1677FF]" />
              )}
              <span>{resolvedTheme === 'dark' ? 'Dark Glass' : 'Light Crystal'}</span>
            </span>
            <span className="text-xs text-[#4D6687] dark:text-[#98B2D1]">Switch</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Liquid Glass Header */}
      {!isImmersiveMobileReels && (
        <header className="vybe-glass-nav pt-safe sticky top-0 z-30 flex h-[54px] items-center justify-between border-b px-4 lg:hidden">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="VYBE Home"
            className="flex min-h-[44px] items-center cursor-pointer"
          >
            <VybeLogo size="sm" />
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenCreateMenu}
              aria-label="Create post, story, or reel"
              className="vybe-gradient-action mr-1 inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold text-white transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              <span>Create</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#14243B] transition-colors hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-[19px] w-[19px] text-[#72D5FF]" strokeWidth={1.9} />
              ) : (
                <Moon className="h-[19px] w-[19px] text-[#1677FF]" strokeWidth={1.9} />
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label="Notifications"
              className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors cursor-pointer ${
                activeView === 'notifications'
                  ? 'bg-[#1677FF]/12 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]'
                  : 'text-[#14243B] hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12'
              }`}
            >
              <Bell className="h-[19px] w-[19px]" strokeWidth={1.9} />
              {unreadNotificationsCount > 0 && (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-1 font-mono text-[9px] font-bold tabular-nums text-white">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          </div>
        </header>
      )}

      {/* Main Responsive Content Region */}
      <main
        className={`relative z-10 min-h-[calc(100dvh-54px)] lg:min-h-[100dvh] lg:pl-64 xl:pl-72 ${
          isImmersiveMobileReels ? 'pb-[94px] lg:pb-0' : 'pb-[104px] lg:pb-10'
        }`}
      >
        {children}
      </main>

      {/* Mobile Floating Liquid Glass Bottom Navigation Pill — 5 Evenly Spaced Sections */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <nav
          aria-label="Floating bottom navigation"
          className="vybe-floating-pill pointer-events-auto mx-auto grid h-[64px] max-w-[440px] grid-cols-5 items-center gap-1 rounded-[28px] px-1.5"
        >
          {FLOATING_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            const isChats = item.id === 'messages';
            const isProfile = item.id === 'profile';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                className={`relative flex h-[50px] flex-col items-center justify-center gap-1 rounded-[22px] transition-all duration-150 active:scale-95 cursor-pointer ${
                  isActive
                    ? 'bg-[#1677FF]/14 text-[#1677FF] dark:bg-[#00CFFF]/16 dark:text-[#72D5FF]'
                    : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                }`}
              >
                <span className="relative flex items-center justify-center">
                  {isProfile ? (
                    profile?.photoURL ? (
                      <img
                        src={profile.photoURL}
                        alt={profile.displayName}
                        referrerPolicy="no-referrer"
                        className={`h-[22px] w-[22px] rounded-full object-cover ${
                          isActive
                            ? 'ring-2 ring-[#1677FF] dark:ring-[#00CFFF]'
                            : 'ring-1 ring-[#1677FF]/25 dark:ring-[#72D5FF]/30'
                        }`}
                      />
                    ) : profile ? (
                      <span
                        className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-[10px] font-bold text-white ${
                          isActive
                            ? 'bg-gradient-to-br from-[#1677FF] to-[#00CFFF] ring-2 ring-[#72D5FF]/50'
                            : 'bg-[#20334D] dark:bg-[#1677FF]/60'
                        }`}
                      >
                        {profile.displayName.charAt(0).toUpperCase()}
                      </span>
                    ) : (
                      <Icon
                        className={`h-[20px] w-[20px] ${
                          isActive ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''
                        }`}
                        strokeWidth={isActive ? 2.4 : 1.9}
                      />
                    )
                  ) : (
                    <Icon
                      className={`h-[20px] w-[20px] ${
                        isActive ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''
                      }`}
                      strokeWidth={isActive ? 2.4 : 1.9}
                    />
                  )}

                  {isChats && totalUnreadMessages > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-1 font-mono text-[9px] font-bold tabular-nums text-white shadow-sm">
                      {totalUnreadMessages > 9 ? '9+' : totalUnreadMessages}
                    </span>
                  )}
                </span>

                <span
                  className={`text-[10px] leading-none tracking-tight whitespace-nowrap ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
