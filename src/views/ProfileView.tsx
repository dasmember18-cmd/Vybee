import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  Settings,
  Grid,
  Clapperboard,
  Bookmark,
  FileEdit,
  LogIn,
  LogOut,
  Plus,
  Trash2,
  Image as ImageIcon,
  Edit3,
  Lock,
  Globe,
  ShieldAlert,
  Heart,
  MessageCircle,
  Play,
  Sparkles,
  Eye,
} from 'lucide-react';
import {
  ActiveView,
  CreateContentType,
  FirestorePost,
  LocalDraft,
  VybeStoryRecord,
} from '../types/vybe';
import { useAuth } from '../context/AuthContext';
import { useSocialGraph } from '../hooks/useSocialGraph';
import { fetchPostsByIds, subscribeToUserPosts } from '../services/postService';
import { subscribeToUserActiveStories } from '../services/storyService';
import { FirestoreUserProfile } from '../services/userService';
import { Skeleton } from '../components/ui/Skeleton';
import { FollowListMode } from '../components/social/FollowListModal';

interface ProfileViewProps {
  drafts: LocalDraft[];
  initialTab?: ProfileTab;
  onNavigate: (view: ActiveView) => void;
  onStartCreate: (type: CreateContentType) => void;
  onOpenDraft: (draft: LocalDraft) => void;
  onDeleteDraft: (id: string) => void;
  onOpenAuthModal: (mode?: 'login' | 'register') => void;
  onOpenProfileEditor: () => void;
  onOpenFollowList: (mode: FollowListMode, user: FirestoreUserProfile) => void;
  onOpenPostDetail: (post: FirestorePost) => void;
  onOpenUserStories: (authorId: string, stories: VybeStoryRecord[]) => void;
}

export type ProfileTab = 'posts' | 'reels' | 'saved' | 'drafts';

export const ProfileView: React.FC<ProfileViewProps> = ({
  drafts,
  initialTab = 'posts',
  onNavigate,
  onStartCreate,
  onOpenDraft,
  onDeleteDraft,
  onOpenAuthModal,
  onOpenProfileEditor,
  onOpenFollowList,
  onOpenPostDetail,
  onOpenUserStories,
}) => {
  const {
    firebaseUser,
    profile,
    authReady,
    profileLoading,
    isEmailVerified,
    logout,
  } = useAuth();
  const { savedPostIds } = useSocialGraph();

  const [activeTab, setActiveTab] = useState<ProfileTab>(
    drafts.length > 0 && initialTab === 'drafts' ? 'drafts' : initialTab
  );
  const [signingOut, setSigningOut] = useState(false);

  const [ownPosts, setOwnPosts] = useState<FirestorePost[]>([]);
  const [savedPosts, setSavedPosts] = useState<FirestorePost[]>([]);
  const [ownStories, setOwnStories] = useState<VybeStoryRecord[]>([]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      setOwnPosts([]);
      setOwnStories([]);
      return;
    }

    const unsubPosts = subscribeToUserPosts(
      profile.uid,
      firebaseUser.uid,
      60,
      setOwnPosts
    );
    const unsubStories = subscribeToUserActiveStories(
      profile.uid,
      firebaseUser.uid,
      setOwnStories
    );

    return () => {
      unsubPosts();
      unsubStories();
    };
  }, [firebaseUser, profile?.uid]);

  useEffect(() => {
    if (!firebaseUser || savedPostIds.length === 0) {
      setSavedPosts([]);
      return;
    }
    let cancelled = false;
    void fetchPostsByIds(savedPostIds).then((list) => {
      if (!cancelled) setSavedPosts(list);
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, savedPostIds]);

  const ownReels = useMemo(
    () => ownPosts.filter((p) => p.mediaTypes.includes('video')),
    [ownPosts]
  );

  const totalLikesReceived = useMemo(
    () => ownPosts.reduce((sum, p) => sum + p.likesCount, 0),
    [ownPosts]
  );

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const tabs: Array<{
    id: ProfileTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'posts', label: 'Posts', icon: Grid, count: ownPosts.length },
    { id: 'reels', label: 'Reels', icon: Clapperboard, count: ownReels.length },
    { id: 'saved', label: 'Saved', icon: Bookmark, count: savedPosts.length },
    { id: 'drafts', label: 'Drafts', icon: FileEdit, count: drafts.length },
  ];

  const renderPostGrid = (list: FirestorePost[]) => (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {list.map((post) => {
        const firstUrl = post.mediaUrls[0];
        const firstType = post.mediaTypes[0] ?? 'image';
        return (
          <button
            key={post.id}
            type="button"
            onClick={() => onOpenPostDetail(post)}
            className="vybe-glass group relative aspect-square overflow-hidden rounded-2xl bg-[#080F1D] text-left cursor-pointer"
          >
            {firstType === 'video' ? (
              <video
                src={firstUrl}
                muted
                playsInline
                preload="metadata"
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={firstUrl}
                alt={post.caption || `Post by @${post.authorUsername}`}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            )}
            <div className="absolute inset-0 flex items-end justify-between bg-gradient-to-t from-[#080F1D]/80 via-transparent to-transparent p-3 opacity-0 transition-opacity group-hover:opacity-100">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-white">
                <Heart className="h-3.5 w-3.5 fill-white" />
                {post.likesCount}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-white">
                <MessageCircle className="h-3.5 w-3.5" />
                {post.commentsCount}
              </span>
            </div>
            {firstType === 'video' && (
              <span className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#080F1D]/70 text-[#72D5FF]">
                <Play className="h-3.5 w-3.5" />
              </span>
            )}
            {post.visibility === 'private' && (
              <span
                title="Only Me"
                className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#080F1D]/70 text-[#98B2D1]"
              >
                <Lock className="h-3 w-3" />
              </span>
            )}
          </button>
        );
      })}
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      {/* Ice-Crystal Frosted Profile Header Card */}
      <section className="vybe-glass rounded-3xl p-6 sm:p-8">
        {!authReady || profileLoading ? (
          <div className="flex items-center gap-5" aria-busy="true">
            <Skeleton className="h-20 w-20 rounded-full shrink-0 sm:h-24 sm:w-24" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-5 w-44 rounded-lg" />
              <Skeleton className="h-3.5 w-32 rounded-lg" />
              <Skeleton className="h-3.5 w-64 rounded-lg" />
            </div>
          </div>
        ) : firebaseUser && profile ? (
          <>
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-5">
                <button
                  type="button"
                  onClick={() => {
                    if (ownStories.length > 0) {
                      onOpenUserStories(profile.uid, ownStories);
                    } else {
                      onStartCreate('story');
                    }
                  }}
                  aria-label={
                    ownStories.length > 0
                      ? 'Watch your active 24h stories'
                      : `${profile.displayName}'s profile avatar`
                  }
                  className="vybe-story-ring relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full p-[3px] transition-transform hover:scale-[1.03] sm:h-24 sm:w-24 cursor-pointer"
                >
                  <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] text-[#1677FF] dark:bg-[#080F1D] dark:text-[#72D5FF]">
                    {profile.photoURL ? (
                      <img
                        src={profile.photoURL}
                        alt={`${profile.displayName}'s profile avatar`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-3xl font-bold">
                        {profile.displayName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  {ownStories.length > 0 && (
                    <span className="absolute -bottom-1 rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-2 py-0.5 text-[10px] font-bold text-white shadow">
                      {ownStories.length} Story
                    </span>
                  )}
                </button>

                <div className="min-w-0">
                  <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">
                    {profile.displayName}
                  </h1>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                    <span className="font-mono text-[#1677FF] dark:text-[#72D5FF]">
                      @{profile.username}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-xs">
                      {profile.isPrivate ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          <span>Private</span>
                        </>
                      ) : (
                        <>
                          <Globe className="h-3.5 w-3.5" />
                          <span>Public</span>
                        </>
                      )}
                    </span>
                  </p>
                  {profile.bio ? (
                    <p className="mt-2 max-w-md whitespace-pre-line text-sm leading-relaxed text-[#14243B]/90 dark:text-[#F5FAFF]/90">
                      {profile.bio}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                      Add a short bio so people know what you share on VYBE.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:flex-col sm:items-stretch">
                <button
                  type="button"
                  onClick={onOpenProfileEditor}
                  className="vybe-gradient-action inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Edit Profile</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/16 bg-white/75 px-4 text-xs font-semibold text-[#14243B] transition-colors hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
                  >
                    <Settings className="h-4 w-4" />
                    <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={handleLogout}
                    aria-label="Sign out"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 text-xs font-semibold text-red-700 transition-colors hover:bg-red-500/15 dark:text-red-300 whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{signingOut ? 'Signing out...' : 'Log Out'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Tabular Profile Metrics: Posts, Likes, Clickable Followers & Following */}
            <div className="mt-6 grid grid-cols-4 divide-x divide-[#1677FF]/12 border-t border-[#1677FF]/12 pt-5 dark:divide-[#72D5FF]/12 dark:border-[#72D5FF]/12">
              <div className="px-2 text-center sm:px-3 sm:text-left">
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {Math.max(profile.postsCount, ownPosts.length)}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">Posts</p>
              </div>
              <div className="px-2 text-center sm:px-3 sm:text-left">
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {totalLikesReceived}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">Likes</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenFollowList('followers', profile)}
                className="px-2 text-center transition-colors hover:text-[#1677FF] sm:px-3 sm:text-left dark:hover:text-[#72D5FF] cursor-pointer"
              >
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {profile.followersCount}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1] underline decoration-[#1677FF]/30 underline-offset-2">
                  Followers
                </p>
              </button>
              <button
                type="button"
                onClick={() => onOpenFollowList('following', profile)}
                className="px-2 text-center transition-colors hover:text-[#1677FF] sm:px-3 sm:text-left dark:hover:text-[#72D5FF] cursor-pointer"
              >
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {profile.followingCount}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1] underline decoration-[#1677FF]/30 underline-offset-2">
                  Following
                </p>
              </button>
            </div>
          </>
        ) : firebaseUser && !profile ? (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#1677FF]/15 text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#00CFFF]">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight">
                  {isEmailVerified ? 'Finish creating your profile' : 'Verify your email address'}
                </h1>
                <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                  {isEmailVerified
                    ? 'You are signed in. Claim your unique @username to activate your Firestore profile.'
                    : `Signed in as ${firebaseUser.email}. Verify your email to unlock your VYBE profile.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <span>{isEmailVerified ? 'Claim Username' : 'Verify Email'}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 text-xs font-semibold text-red-700 dark:text-red-300 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-5">
                <div className="vybe-story-ring flex h-20 w-20 shrink-0 items-center justify-center rounded-full p-[3px] sm:h-24 sm:w-24">
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-[#E8F1FC] text-[#1677FF] dark:bg-[#080F1D] dark:text-[#72D5FF]">
                    <User className="h-9 w-9 sm:h-10 sm:w-10" strokeWidth={1.8} />
                  </div>
                </div>

                <div className="min-w-0">
                  <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                    Sign in to VYBE
                  </h1>
                  <p className="mt-0.5 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                    Firebase Authentication · Cloud Firestore Profiles
                  </p>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                    Sign in with Google or register with email to claim your unique username,
                    share photos, videos, stories, and chat in real time.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:flex-col sm:items-stretch">
                <button
                  type="button"
                  onClick={() => onOpenAuthModal('login')}
                  className="vybe-gradient-action inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Sign In / Register</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/16 bg-white/75 px-5 text-sm font-semibold text-[#14243B] transition-colors hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                  <span>Settings &amp; Theme</span>
                </button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 divide-x divide-[#1677FF]/12 border-t border-[#1677FF]/12 pt-5 dark:divide-[#72D5FF]/12 dark:border-[#72D5FF]/12">
              <div className="px-3 text-center sm:text-left">
                <p className="font-mono text-xl font-bold tabular-nums">0</p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">Posts</p>
              </div>
              <div className="px-3 text-center sm:text-left">
                <p className="font-mono text-xl font-bold tabular-nums">0</p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">Followers</p>
              </div>
              <div className="px-3 text-center sm:text-left">
                <p className="font-mono text-xl font-bold tabular-nums">0</p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">Following</p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Own Active 24h Stories Strip */}
      {firebaseUser && profile && ownStories.length > 0 && (
        <section className="vybe-glass rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
              <h2 className="text-sm font-semibold">Your Active Stories (24h)</h2>
            </div>
            <button
              type="button"
              onClick={() => onStartCreate('story')}
              className="text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
            >
              + Add Story
            </button>
          </div>
          <div className="no-scrollbar mt-3 flex items-center gap-3 overflow-x-auto pb-1">
            {ownStories.map((story) => (
              <button
                key={story.id}
                type="button"
                onClick={() => onOpenUserStories(profile.uid, ownStories)}
                className="relative h-28 w-20 shrink-0 overflow-hidden rounded-2xl border border-[#1677FF]/25 bg-[#080F1D] cursor-pointer"
              >
                {story.mediaType === 'video' ? (
                  <video
                    src={story.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={story.mediaUrl}
                    alt={story.caption || 'Story'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-[#080F1D]/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                  <Eye className="h-2.5 w-2.5 text-[#72D5FF]" />
                  {story.viewsCount}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Profile Content Tabs */}
      <div
        role="tablist"
        aria-label="Profile content sections"
        className="vybe-glass grid grid-cols-4 gap-1 rounded-2xl p-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-2 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'vybe-gradient-action text-white'
                  : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="font-mono text-[11px] tabular-nums opacity-90">
                  ({tab.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      {activeTab === 'drafts' ? (
        drafts.length === 0 ? (
          <section className="vybe-glass rounded-3xl p-8 text-center">
            <FileEdit className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="mt-4 text-lg font-semibold">No local drafts saved yet</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4D6687] dark:text-[#98B2D1]">
              Use Create Studio to prepare and save media drafts locally.
            </p>
            <button
              type="button"
              onClick={() => onStartCreate('post')}
              className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Create a Draft</span>
            </button>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {drafts.map((draft) => {
              const thumb = draft.media[0]?.previewUrl ?? draft.media[0]?.persistedThumbnailDataUrl;
              return (
                <article
                  key={draft.id}
                  className="vybe-glass flex flex-col overflow-hidden rounded-3xl"
                >
                  <button
                    type="button"
                    onClick={() => onOpenDraft(draft)}
                    className="group relative aspect-[4/3] w-full overflow-hidden bg-[#E8F1FC] text-left dark:bg-[#101C30] cursor-pointer"
                  >
                    {thumb && draft.media[0]?.kind === 'image' ? (
                      <img
                        src={thumb}
                        alt={draft.caption || draft.media[0].name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        {draft.type === 'reel' ? (
                          <Clapperboard className="h-8 w-8 text-[#00AFCB] dark:text-[#00CFFF]" />
                        ) : (
                          <ImageIcon className="h-8 w-8 text-[#1677FF] dark:text-[#72D5FF]" />
                        )}
                      </div>
                    )}
                  </button>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <p className="text-xs font-medium text-[#1677FF] dark:text-[#72D5FF]">
                        {draft.type.charAt(0).toUpperCase() + draft.type.slice(1)} ·{' '}
                        {draft.media.length} media ·{' '}
                        {new Date(draft.updatedAt).toLocaleDateString()}
                      </p>
                      <p className="mt-1.5 line-clamp-2 text-sm font-medium">
                        {draft.caption.trim() || 'No caption added'}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#1677FF]/12 pt-3 dark:border-[#72D5FF]/12">
                      <button
                        type="button"
                        onClick={() => onOpenDraft(draft)}
                        className="min-h-[40px] rounded-xl px-3 text-xs font-semibold text-[#1677FF] hover:bg-[#1677FF]/10 dark:text-[#72D5FF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                      >
                        Resume editing
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDraft(draft.id)}
                        aria-label="Delete draft"
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#4D6687] hover:bg-red-500/10 hover:text-red-600 dark:text-[#98B2D1] dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : activeTab === 'posts' ? (
        ownPosts.length > 0 ? (
          renderPostGrid(ownPosts)
        ) : (
          <section className="vybe-glass rounded-3xl p-8 text-center">
            <Grid className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="mt-4 text-lg font-semibold">No published posts yet</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4D6687] dark:text-[#98B2D1]">
              Share photos or videos from Create Studio and they will appear on your profile grid.
            </p>
            <button
              type="button"
              onClick={() => onStartCreate('post')}
              className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Publish First Post</span>
            </button>
          </section>
        )
      ) : activeTab === 'reels' ? (
        ownReels.length > 0 ? (
          renderPostGrid(ownReels)
        ) : (
          <section className="vybe-glass rounded-3xl p-8 text-center">
            <Clapperboard className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="mt-4 text-lg font-semibold">No published Reels yet</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4D6687] dark:text-[#98B2D1]">
              Upload a short video in Create Studio to publish your first Reel.
            </p>
            <button
              type="button"
              onClick={() => onStartCreate('reel')}
              className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Upload Reel</span>
            </button>
          </section>
        )
      ) : savedPosts.length > 0 ? (
        renderPostGrid(savedPosts)
      ) : (
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <Bookmark className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
          <h2 className="mt-4 text-lg font-semibold">No saved posts yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Bookmark any post from Home or Discover to keep it organized here.
          </p>
        </section>
      )}
    </div>
  );
};
