import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Compass,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  FolderOpen,
  Clapperboard,
  Image as ImageIcon,
  LogIn,
  Edit3,
  User as UserIcon,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { DocumentSnapshot } from 'firebase/firestore';
import {
  ActiveView,
  CreateContentType,
  FirestorePost,
  LocalDraft,
  VYBE_PLATFORM_CONFIG,
  VybeStoryRecord,
} from '../types/vybe';
import { useTheme, ThemePreference } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useSocialGraph } from '../hooks/useSocialGraph';
import { fetchMorePublicPosts, subscribeToPublicFeed } from '../services/postService';
import {
  fetchViewedStoryIdSet,
  subscribeToActivePublicStories,
  subscribeToUserActiveStories,
} from '../services/storyService';
import { FeedCardSkeleton } from '../components/ui/Skeleton';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { PostCard } from '../components/social/PostCard';
import { StoryAuthorGroup } from '../components/social/StoryViewerModal';

interface HomeViewProps {
  drafts: LocalDraft[];
  viewedStoryIds: Set<string>;
  onNavigate: (view: ActiveView) => void;
  onStartCreate: (type: CreateContentType, initialHashtag?: string) => void;
  onOpenDraft: (draft: LocalDraft) => void;
  onOpenAuthModal: () => void;
  onOpenProfileEditor: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenPostDetail: (post: FirestorePost) => void;
  onSharePost: (post: FirestorePost) => void;
  onSearchTag: (tag: string) => void;
  onOpenStoryViewer: (groups: StoryAuthorGroup[], initialAuthorId: string) => void;
}

const HERO_IMAGE = '/src/assets/images/vybe_ice_prism_hero_1796390328274.jpg';

export const HomeView: React.FC<HomeViewProps> = ({
  drafts,
  viewedStoryIds,
  onNavigate,
  onStartCreate,
  onOpenDraft,
  onOpenAuthModal,
  onOpenProfileEditor,
  onOpenProfile,
  onOpenPostDetail,
  onSharePost,
  onSearchTag,
  onOpenStoryViewer,
}) => {
  const [feedMode, setFeedMode] = useState<'for-you' | 'following'>('for-you');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const { preference, setPreference } = useTheme();
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const { followingIds, savedPostIdSet, busySavePostIds, toggleSave } = useSocialGraph();

  // Live Firestore Posts
  const [feedPosts, setFeedPosts] = useState<FirestorePost[]>([]);
  const [extraPosts, setExtraPosts] = useState<FirestorePost[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [lastCursor, setLastCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Live 24h Stories
  const [publicStories, setPublicStories] = useState<VybeStoryRecord[]>([]);
  const [ownStories, setOwnStories] = useState<VybeStoryRecord[]>([]);
  const [remoteViewedIds, setRemoteViewedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!firebaseUser) {
      setFeedPosts([]);
      setExtraPosts([]);
      setFeedLoading(false);
      setFeedError(null);
      setLastCursor(null);
      setHasMorePosts(false);
      return;
    }

    setFeedLoading(true);
    setFeedError(null);
    setExtraPosts([]);

    const unsub = subscribeToPublicFeed(
      15,
      (posts, cursor, more) => {
        setFeedPosts(posts);
        setLastCursor(cursor);
        setHasMorePosts(more);
        setFeedLoading(false);
        setIsRefreshing(false);
        setFeedError(null);
      },
      (errMsg) => {
        setFeedError(errMsg);
        setFeedLoading(false);
        setIsRefreshing(false);
      }
    );

    return unsub;
  }, [firebaseUser, refreshNonce]);

  useEffect(() => {
    if (!firebaseUser) {
      setPublicStories([]);
      setOwnStories([]);
      setRemoteViewedIds(new Set());
      return;
    }

    const unsubPublic = subscribeToActivePublicStories(firebaseUser.uid, setPublicStories);
    const unsubOwn = subscribeToUserActiveStories(
      firebaseUser.uid,
      firebaseUser.uid,
      setOwnStories
    );

    return () => {
      unsubPublic();
      unsubOwn();
    };
  }, [firebaseUser, refreshNonce]);

  const allActiveStories = useMemo(() => {
    const byId = new Map<string, VybeStoryRecord>();
    ownStories.forEach((s) => byId.set(s.id, s));
    publicStories.forEach((s) => byId.set(s.id, s));
    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  }, [ownStories, publicStories]);

  useEffect(() => {
    if (!firebaseUser || allActiveStories.length === 0) return;
    const otherStoryIds = allActiveStories
      .filter((s) => s.authorId !== firebaseUser.uid)
      .map((s) => s.id);
    if (otherStoryIds.length === 0) return;

    let cancelled = false;
    void fetchViewedStoryIdSet(otherStoryIds, firebaseUser.uid).then((set) => {
      if (!cancelled) setRemoteViewedIds(set);
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, allActiveStories]);

  const combinedViewedIds = useMemo(() => {
    const merged = new Set(remoteViewedIds);
    viewedStoryIds.forEach((id) => merged.add(id));
    return merged;
  }, [remoteViewedIds, viewedStoryIds]);

  const storyGroups = useMemo<StoryAuthorGroup[]>(() => {
    const map = new Map<string, StoryAuthorGroup>();
    for (const story of allActiveStories) {
      const existing = map.get(story.authorId);
      if (existing) {
        existing.stories.push(story);
      } else {
        map.set(story.authorId, {
          authorId: story.authorId,
          authorUsername: story.authorUsername,
          authorDisplayName: story.authorDisplayName,
          authorPhotoURL: story.authorPhotoURL,
          stories: [story],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (firebaseUser) {
        if (a.authorId === firebaseUser.uid && b.authorId !== firebaseUser.uid) return -1;
        if (b.authorId === firebaseUser.uid && a.authorId !== firebaseUser.uid) return 1;
      }
      const aUnviewed = a.stories.some((s) => !combinedViewedIds.has(s.id));
      const bUnviewed = b.stories.some((s) => !combinedViewedIds.has(s.id));
      if (aUnviewed && !bUnviewed) return -1;
      if (!aUnviewed && bUnviewed) return 1;
      const aLatest = a.stories[a.stories.length - 1]?.createdAt ?? 0;
      const bLatest = b.stories[b.stories.length - 1]?.createdAt ?? 0;
      return bLatest - aLatest;
    });
  }, [allActiveStories, firebaseUser, combinedViewedIds]);

  const myStoryGroup = useMemo(
    () => (firebaseUser ? storyGroups.find((g) => g.authorId === firebaseUser.uid) ?? null : null),
    [storyGroups, firebaseUser]
  );

  const otherStoryGroups = useMemo(
    () => (firebaseUser ? storyGroups.filter((g) => g.authorId !== firebaseUser.uid) : storyGroups),
    [storyGroups, firebaseUser]
  );

  const allFeedPosts = useMemo(() => {
    const byId = new Map<string, FirestorePost>();
    feedPosts.forEach((p) => byId.set(p.id, p));
    extraPosts.forEach((p) => byId.set(p.id, p));
    return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [feedPosts, extraPosts]);

  const visiblePosts = useMemo(() => {
    if (feedMode === 'for-you') return allFeedPosts;
    if (!firebaseUser) return [];
    return allFeedPosts.filter(
      (post) => followingIds.has(post.authorId) || post.authorId === firebaseUser.uid
    );
  }, [allFeedPosts, feedMode, followingIds, firebaseUser]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setRefreshNonce((n) => n + 1);
    window.setTimeout(() => {
      setIsRefreshing(false);
    }, 650);
  };

  const handleLoadMore = async () => {
    if (!lastCursor || loadingMore || !hasMorePosts) return;
    setLoadingMore(true);
    try {
      const next = await fetchMorePublicPosts(lastCursor, 12);
      setExtraPosts((prev) => [...prev, ...next.posts]);
      setLastCursor(next.lastDoc);
      setHasMorePosts(next.hasMore);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Unable to load older posts.');
    } finally {
      setLoadingMore(false);
    }
  };

  const themeChoices: Array<{
    id: ThemePreference;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dark', label: 'Dark', icon: Moon },
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'system', label: 'System', icon: Monitor },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      <div className="grid grid-cols-1 gap-7 xl:grid-cols-12">
        {/* Primary Feed Column */}
        <div className="space-y-6 xl:col-span-8">
          {/* Stories Rail */}
          <section aria-label="Stories" className="vybe-glass rounded-3xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-4 pb-3.5">
              <h2 className="text-sm font-semibold tracking-tight">Stories</h2>
              <button
                type="button"
                onClick={() => onStartCreate('story')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Story (24h)</span>
              </button>
            </div>

            <div className="no-scrollbar flex items-center gap-4 overflow-x-auto pb-1">
              {/* Current User Story Bubble */}
              <div className="relative flex shrink-0 flex-col items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (myStoryGroup && firebaseUser) {
                        onOpenStoryViewer(storyGroups, firebaseUser.uid);
                      } else {
                        onStartCreate('story');
                      }
                    }}
                    className="group focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1677FF] dark:focus-visible:outline-[#00CFFF] cursor-pointer"
                    aria-label={myStoryGroup ? 'View your active story' : 'Add a story'}
                  >
                    <span
                      className={`flex h-16 w-16 items-center justify-center rounded-full p-[2.5px] transition-transform duration-150 group-hover:scale-[1.03] group-active:scale-95 ${
                        myStoryGroup
                          ? 'vybe-story-ring'
                          : 'border-2 border-dashed border-[#1677FF]/35 dark:border-[#72D5FF]/35'
                      }`}
                    >
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] text-[#1677FF] dark:bg-[#080F1D] dark:text-[#72D5FF]">
                        {profile?.photoURL ? (
                          <img
                            src={profile.photoURL}
                            alt={profile.displayName}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Plus className="h-6 w-6" strokeWidth={2.2} />
                        )}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCreate('story')}
                    aria-label="Upload new story"
                    title="Upload new story"
                    className="vybe-gradient-action absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full text-white ring-2 ring-white dark:ring-[#101C30] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
                <span className="max-w-[74px] truncate text-xs font-medium text-[#14243B] dark:text-[#F5FAFF]">
                  {myStoryGroup ? 'Your Story' : profile ? `@${profile.username}` : 'Your Story'}
                </span>
              </div>

              {/* Other Creators' Active 24h Stories */}
              {otherStoryGroups.length > 0 ? (
                otherStoryGroups.map((group) => {
                  const hasUnviewed = group.stories.some((s) => !combinedViewedIds.has(s.id));
                  return (
                    <button
                      key={group.authorId}
                      type="button"
                      onClick={() => onOpenStoryViewer(storyGroups, group.authorId)}
                      className="group flex shrink-0 flex-col items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1677FF] dark:focus-visible:outline-[#00CFFF] cursor-pointer"
                    >
                      <span
                        className={`flex h-16 w-16 items-center justify-center rounded-full p-[2.5px] transition-transform duration-150 group-hover:scale-[1.03] group-active:scale-95 ${
                          hasUnviewed
                            ? 'vybe-story-ring'
                            : 'border-2 border-[#4D6687]/35 dark:border-[#98B2D1]/35'
                        }`}
                      >
                        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] text-[#1677FF] dark:bg-[#080F1D] dark:text-[#72D5FF]">
                          {group.authorPhotoURL ? (
                            <img
                              src={group.authorPhotoURL}
                              alt={group.authorDisplayName}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="font-display text-lg font-bold">
                              {group.authorDisplayName.charAt(0).toUpperCase()}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="max-w-[74px] truncate text-xs font-medium text-[#14243B] dark:text-[#F5FAFF]">
                        @{group.authorUsername}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="flex flex-1 items-center rounded-2xl border border-dashed border-[#1677FF]/20 bg-white/55 px-4 py-3.5 dark:border-[#72D5FF]/18 dark:bg-[#101C30]/55">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#14243B] dark:text-[#F5FAFF]">
                      {firebaseUser
                        ? 'No active community stories right now'
                        : 'Sign in to watch 24-hour stories'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                      {firebaseUser
                        ? 'Stories automatically expire after 24 hours. Share the first moment!'
                        : 'Sign in to watch stories, view reactions, and post your own 24h moments.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Ice-Crystal Brand Showcase Canvas */}
          <section className="relative overflow-hidden rounded-3xl border border-[#1677FF]/18 bg-[#080F1D] shadow-xl dark:border-[#72D5FF]/18">
            <div className="relative aspect-[16/9] sm:aspect-[21/9] w-full">
              {!heroImgFailed ? (
                <img
                  src={HERO_IMAGE}
                  alt="VYBE ice-crystal prism refracting electric blue and cyan light"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-[#080F1D] via-[#101C30] to-[#0B2948]" />
              )}
              <div
                className="absolute inset-0 bg-gradient-to-t from-[#080F1D]/92 via-[#080F1D]/48 to-[#080F1D]/15"
                aria-hidden="true"
              />
              <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7">
                <p className="text-xs font-medium text-[#72D5FF]">
                  {VYBE_PLATFORM_CONFIG.appName} · {VYBE_PLATFORM_CONFIG.tagline}
                </p>
                <h1 className="mt-1.5 max-w-xl text-2xl font-bold tracking-tight text-[#F5FAFF] sm:text-3xl">
                  A luminous home for photography, stories, and real-time connection.
                </h1>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {!firebaseUser ? (
                    <button
                      type="button"
                      onClick={onOpenAuthModal}
                      className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>Sign In / Join VYBE</span>
                    </button>
                  ) : !profile ? (
                    <button
                      type="button"
                      onClick={onOpenProfileEditor}
                      className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>{isEmailVerified ? 'Claim Your Username' : 'Verify Email'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onStartCreate('post')}
                      className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Create Post</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('explore')}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-[#72D5FF]/30 bg-[#17263D]/65 px-5 py-2.5 text-sm font-semibold text-[#F5FAFF] backdrop-blur-md transition-colors hover:bg-[#20334D]/85 whitespace-nowrap cursor-pointer"
                  >
                    <Compass className="h-4 w-4 text-[#00CFFF]" />
                    <span>Discover</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Feed Mode Control Bar */}
          <div className="flex items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Feed view"
              className="vybe-glass inline-flex items-center gap-1 rounded-2xl p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={feedMode === 'for-you'}
                onClick={() => setFeedMode('for-you')}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  feedMode === 'for-you'
                    ? 'vybe-gradient-action text-white'
                    : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                }`}
              >
                For You
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={feedMode === 'following'}
                onClick={() => setFeedMode('following')}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  feedMode === 'following'
                    ? 'vybe-gradient-action text-white'
                    : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                }`}
              >
                Following
              </button>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              aria-label="Refresh feed"
              className="vybe-glass inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-4 text-xs font-semibold text-[#14243B] transition-colors hover:bg-white dark:text-[#F5FAFF] dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 text-[#1677FF] dark:text-[#00CFFF] ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>

          {/* Live Firestore Feed */}
          {!firebaseUser ? (
            <section className="vybe-glass rounded-3xl p-6 sm:p-8">
              <div className="max-w-lg">
                <h2 className="text-xl font-semibold tracking-tight">
                  Sign in to view the community feed
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                  Sign in with Google or email to view posts, like, comment, follow creators,
                  watch 24-hour stories, and chat in real time.
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={onOpenAuthModal}
                    className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white cursor-pointer"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Sign In / Register</span>
                  </button>
                </div>
              </div>
            </section>
          ) : feedLoading || isRefreshing ? (
            <div className="space-y-5" aria-busy="true" aria-label="Loading feed">
              <FeedCardSkeleton />
              <FeedCardSkeleton />
            </div>
          ) : feedError ? (
            <section className="vybe-glass rounded-3xl border border-red-500/25 p-6 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-red-500" />
              <h2 className="mt-3 text-base font-semibold">Unable to load feed</h2>
              <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">{feedError}</p>
              <button
                type="button"
                onClick={handleRefresh}
                className="vybe-gradient-action mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Try Again</span>
              </button>
            </section>
          ) : visiblePosts.length === 0 ? (
            <section className="vybe-glass rounded-3xl p-6 sm:p-8">
              <div className="max-w-lg">
                <Sparkles className="h-7 w-7 text-[#1677FF] dark:text-[#00CFFF]" />
                <h2 className="mt-3 text-xl font-semibold tracking-tight">
                  {feedMode === 'following'
                    ? 'Your Following feed is quiet'
                    : 'No published posts yet'}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                  {feedMode === 'following'
                    ? 'Follow creators in Discover or Search to see their latest photos and videos here.'
                    : 'Share the first photo or video post with the VYBE community using Create Studio.'}
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onStartCreate('post')}
                    className="vybe-gradient-action inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Post</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('explore')}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-[#1677FF]/18 bg-white/75 px-4 py-2.5 text-sm font-semibold text-[#14243B] hover:bg-white dark:border-[#72D5FF]/18 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] cursor-pointer"
                  >
                    <Compass className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Browse Creators</span>
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <div className="space-y-5">
              {visiblePosts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  saved={savedPostIdSet.has(post.id)}
                  busySave={busySavePostIds.has(post.id)}
                  onOpenProfile={onOpenProfile}
                  onOpenDetail={onOpenPostDetail}
                  onShare={onSharePost}
                  onToggleSave={toggleSave}
                  onSearchTag={onSearchTag}
                  onOpenAuthModal={onOpenAuthModal}
                />
              ))}

              {hasMorePosts && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="vybe-glass inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-6 text-xs font-semibold hover:bg-white dark:hover:bg-[#20334D] cursor-pointer"
                  >
                    {loadingMore && <Loader2 className="h-4 w-4 animate-spin text-[#1677FF]" />}
                    <span>{loadingMore ? 'Loading more...' : 'Load older posts'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Real Local Drafts Preview */}
          {drafts.length > 0 && (
            <section className="vybe-glass rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">Saved Local Drafts</h2>
                  <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    Stored on this device · Open to publish anytime
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="min-h-[40px] px-3 text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] whitespace-nowrap cursor-pointer"
                >
                  View all ({drafts.length})
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {drafts.slice(0, 4).map((draft) => {
                  const thumb = draft.media[0]?.previewUrl ?? draft.media[0]?.persistedThumbnailDataUrl;
                  return (
                    <button
                      key={draft.id}
                      type="button"
                      onClick={() => onOpenDraft(draft)}
                      className="flex items-center gap-3.5 rounded-2xl border border-[#1677FF]/14 bg-white/70 p-3 text-left transition-colors hover:bg-white dark:border-[#72D5FF]/14 dark:bg-[#101C30]/70 dark:hover:bg-[#20334D] cursor-pointer"
                    >
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#E8F1FC] dark:bg-[#080F1D]">
                        {thumb && draft.media[0]?.kind === 'image' ? (
                          <img
                            src={thumb}
                            alt={draft.media[0].name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : draft.type === 'reel' ? (
                          <Clapperboard className="h-5 w-5 text-[#00AFCB] dark:text-[#00CFFF]" />
                        ) : (
                          <ImageIcon className="h-5 w-5 text-[#1677FF] dark:text-[#72D5FF]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {draft.caption.trim() || `Untitled ${draft.type}`}
                        </p>
                        <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                          {draft.type.charAt(0).toUpperCase() + draft.type.slice(1)} ·{' '}
                          {draft.media.length} file{draft.media.length === 1 ? '' : 's'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Desktop Contextual Rail */}
        <aside className="hidden space-y-5 xl:col-span-4 xl:block">
          {/* Account Card */}
          <div className="vybe-glass rounded-3xl p-5">
            {firebaseUser && profile ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="flex w-full items-center gap-3.5 text-left group cursor-pointer"
                >
                  <div className="vybe-story-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-full p-[2px]">
                    <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] dark:bg-[#080F1D]">
                      {profile.photoURL ? (
                        <img
                          src={profile.photoURL}
                          alt={profile.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="font-display text-base font-bold text-[#1677FF] dark:text-[#72D5FF]">
                          {profile.displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold group-hover:text-[#1677FF] dark:group-hover:text-[#72D5FF]">
                      {profile.displayName}
                    </p>
                    <p className="truncate font-mono text-xs text-[#1677FF] dark:text-[#72D5FF]">
                      @{profile.username}
                    </p>
                  </div>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onOpenProfileEditor}
                    className="min-h-[40px] rounded-xl border border-[#1677FF]/16 bg-white/75 px-3 text-xs font-semibold hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] cursor-pointer"
                  >
                    Edit Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('profile')}
                    className="min-h-[40px] rounded-xl bg-[#1677FF]/12 px-3 text-xs font-semibold text-[#1677FF] hover:bg-[#1677FF]/18 dark:bg-[#00CFFF]/15 dark:text-[#72D5FF] dark:hover:bg-[#00CFFF]/22 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1">
                      <UserIcon className="h-3.5 w-3.5" />
                      View Profile
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold">
                  {firebaseUser ? 'Complete Profile Setup' : 'Join VYBE'}
                </h2>
                <p className="text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                  {firebaseUser
                    ? 'Claim your unique username and save your profile in Cloud Firestore.'
                    : 'Sign in with Google or Email to create your profile and persist your session.'}
                </p>
                <button
                  type="button"
                  onClick={firebaseUser ? onOpenProfileEditor : onOpenAuthModal}
                  className="vybe-gradient-action flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{firebaseUser ? 'Finish Setup' : 'Sign In / Register'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Appearance Switcher */}
          <div className="vybe-glass rounded-3xl p-5">
            <h2 className="text-sm font-semibold">Appearance</h2>
            <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">
              Switch seamlessly between dark obsidian and ice-crystal glass.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#E8F1FC] p-1 dark:bg-[#101C30]">
              {themeChoices.map((choice) => {
                const Icon = choice.icon;
                const active = preference === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => setPreference(choice.id)}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                        : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#1677FF] dark:text-[#00CFFF]' : ''}`} />
                    <span>{choice.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Local Drafts Quick Card */}
          <div className="vybe-glass rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Workspace Drafts</h2>
              <span className="font-mono text-sm font-medium tabular-nums text-[#1677FF] dark:text-[#72D5FF]">
                {drafts.length}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
              Prepare media drafts locally with automatic compression ready to publish anytime.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/16 bg-white/75 px-4 text-xs font-semibold text-[#14243B] transition-colors hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] cursor-pointer"
              >
                <FolderOpen className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
                <span>Manage Local Drafts</span>
              </button>
            </div>
          </div>

          {/* PWA & Android Preparation Card */}
          <div className="vybe-glass rounded-3xl p-5">
            <h2 className="text-sm font-semibold">Installable Web App</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
              Configured with Web App Manifest, offline service worker caching, and mobile-first layout ({VYBE_PLATFORM_CONFIG.androidPackageName}).
            </p>
            <div className="mt-4">
              <PWAInstallButton fullWidth showUnavailableHint />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
