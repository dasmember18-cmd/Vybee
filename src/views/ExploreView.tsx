import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Clock,
  Hash,
  Users,
  Grid,
  Plus,
  Clapperboard,
  Image as ImageIcon,
  LogIn,
  Loader2,
  MessageCircle,
  UserCheck,
  UserPlus,
  Heart,
  Play,
} from 'lucide-react';
import {
  ActiveView,
  CreateContentType,
  FirestorePost,
  LocalDraft,
} from '../types/vybe';
import { useAuth } from '../context/AuthContext';
import { useSocialGraph } from '../hooks/useSocialGraph';
import { extractReadableFirestoreError } from '../lib/firestoreError';
import { subscribeToPublicFeed } from '../services/postService';
import {
  FirestoreUserProfile,
  searchPublicProfiles,
} from '../services/userService';

interface ExploreViewProps {
  mode?: 'discover' | 'search';
  initialQuery?: string;
  drafts: LocalDraft[];
  onNavigate?: (view: ActiveView) => void;
  onStartCreate: (type: CreateContentType, initialHashtag?: string) => void;
  onOpenDraft: (draft: LocalDraft) => void;
  onOpenAuthModal: () => void;
  onStartChatWithUser?: (user: FirestoreUserProfile) => void;
  onOpenProfile: (uid: string) => void;
  onOpenPostDetail: (post: FirestorePost) => void;
}

const EXPLORE_IMAGE = '/src/assets/images/vybe_ice_explore_banner_1796390327021.jpg';
const RECENT_SEARCHES_KEY = 'vybe_recent_searches_v1';

const CATEGORIES = [
  { id: 'all', label: 'All', tag: '' },
  { id: 'photography', label: 'Photography', tag: '#photography' },
  { id: 'motion', label: 'Short Video', tag: '#reels' },
  { id: 'design', label: 'Design', tag: '#design' },
  { id: 'music', label: 'Music', tag: '#music' },
  { id: 'travel', label: 'Travel', tag: '#travel' },
  { id: 'architecture', label: 'Architecture', tag: '#architecture' },
] as const;

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  mode = 'discover',
  initialQuery = '',
  drafts,
  onNavigate,
  onStartCreate,
  onOpenDraft,
  onOpenAuthModal,
  onStartChatWithUser,
  onOpenProfile,
  onOpenPostDetail,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const { followingIds, busyFollowUids, toggleFollow } = useSocialGraph();
  const [query, setQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);
  const [bannerFailed, setBannerFailed] = useState(false);

  const [matchingUsers, setMatchingUsers] = useState<FirestoreUserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  const [discoverPosts, setDiscoverPosts] = useState<FirestorePost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (mode === 'search') {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [mode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recentSearches));
    } catch {
      // Ignore storage error
    }
  }, [recentSearches]);

  // Search public profiles + exact @username lookup in Firestore
  useEffect(() => {
    if (!firebaseUser) {
      setMatchingUsers([]);
      setLoadingUsers(false);
      return;
    }

    let cancelled = false;
    setLoadingUsers(true);
    const delay = query.trim() ? 180 : 0;

    const timer = window.setTimeout(() => {
      searchPublicProfiles(query, 60)
        .then((list) => {
          if (cancelled) return;
          const byUid = new Map<string, FirestoreUserProfile>();
          list.forEach((u) => byUid.set(u.uid, u));
          if (profile && !byUid.has(profile.uid)) {
            const q = query.trim().toLowerCase().replace(/^@/, '');
            if (
              !q ||
              profile.username.toLowerCase().includes(q) ||
              profile.displayName.toLowerCase().includes(q)
            ) {
              byUid.set(profile.uid, profile);
            }
          }
          setMatchingUsers(Array.from(byUid.values()));
        })
        .catch((err) => {
          console.warn('Could not search VYBE accounts:', err);
        })
        .finally(() => {
          if (!cancelled) setLoadingUsers(false);
        });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [firebaseUser, query, profile]);

  // Subscribe to public posts for Discover Grid + Trending Hashtags
  useEffect(() => {
    if (!firebaseUser) {
      setDiscoverPosts([]);
      setLoadingPosts(false);
      return;
    }
    setLoadingPosts(true);
    const unsub = subscribeToPublicFeed(
      36,
      (posts) => {
        setDiscoverPosts(posts.sort((a, b) => b.createdAt - a.createdAt));
        setLoadingPosts(false);
      },
      () => {
        setLoadingPosts(false);
      }
    );
    return unsub;
  }, [firebaseUser]);

  const handleSubmitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    setRecentSearches((prev) => [cleaned, ...prev.filter((item) => item !== cleaned)].slice(0, 6));
  };

  const removeRecent = (term: string) => {
    setRecentSearches((prev) => prev.filter((item) => item !== term));
  };

  const activeCategoryObj = CATEGORIES.find((c) => c.id === activeCategory) ?? CATEGORIES[0];

  const trendingHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    discoverPosts.forEach((post) => {
      post.hashtags.forEach((tag) => {
        const clean = tag.toLowerCase();
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag, count]) => ({ tag, count }));
  }, [discoverPosts]);

  const matchingPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const categoryTag = activeCategoryObj.tag.toLowerCase();

    return discoverPosts.filter((post) => {
      const matchesCategory =
        !categoryTag ||
        (activeCategory === 'motion' && post.mediaTypes.includes('video')) ||
        post.hashtags.some((h) => h.toLowerCase() === categoryTag) ||
        post.caption.toLowerCase().includes(categoryTag.slice(1));

      const qNoAt = q.replace(/^@/, '');
      const matchesQuery =
        !q ||
        post.caption.toLowerCase().includes(q) ||
        post.hashtags.some((h) => h.toLowerCase().includes(q)) ||
        post.authorUsername.toLowerCase().includes(qNoAt) ||
        post.authorDisplayName.toLowerCase().includes(qNoAt);

      return matchesCategory && matchesQuery;
    });
  }, [discoverPosts, query, activeCategory, activeCategoryObj]);

  const matchingDrafts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const categoryTag = activeCategoryObj.tag.toLowerCase();

    return drafts.filter((draft) => {
      const matchesCategory =
        !categoryTag ||
        draft.hashtags.includes(categoryTag) ||
        draft.caption.toLowerCase().includes(categoryTag.slice(1));
      const matchesQuery =
        !q ||
        draft.caption.toLowerCase().includes(q) ||
        draft.hashtags.some((h) => h.includes(q)) ||
        draft.type.includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [drafts, query, activeCategoryObj]);

  const isSearchMode = mode === 'search';

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      {/* Header & Search Input */}
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {isSearchMode ? 'Search' : 'Discover'}
            </h1>
            <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
              {isSearchMode
                ? 'Find VYBE accounts by @username, display name, or search #hashtags and posts.'
                : 'Explore VYBE creators, trending tags, and visual posts.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {onNavigate && !isSearchMode && (
              <button
                type="button"
                onClick={() => onNavigate('reels')}
                className="vybe-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#1677FF] hover:bg-white dark:text-[#72D5FF] dark:hover:bg-[#20334D] cursor-pointer"
              >
                <Clapperboard className="h-4 w-4" />
                <span>Open Reels Stage</span>
              </button>
            )}
            <span className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
              {firebaseUser ? 'Live Firestore directory' : 'Sign in to browse accounts'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmitSearch} className="relative">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search @usernames, display names, or #hashtags..."
            aria-label="Search VYBE"
            className="vybe-glass min-h-[52px] w-full rounded-2xl pl-12 pr-12 text-sm text-[#14243B] placeholder:text-[#4D6687]/80 focus:border-[#1677FF] focus:outline-none dark:text-[#F5FAFF] dark:placeholder:text-[#98B2D1]/80 dark:focus:border-[#00CFFF]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>

        {/* Recent Searches */}
        {recentSearches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#4D6687] dark:text-[#98B2D1]">
              <Clock className="h-3.5 w-3.5" />
              <span>Recent</span>
            </span>
            {recentSearches.map((term) => (
              <span
                key={term}
                className="inline-flex items-center rounded-xl border border-[#1677FF]/14 bg-white/75 text-xs font-medium text-[#14243B] dark:border-[#72D5FF]/16 dark:bg-[#17263D]/70 dark:text-[#F5FAFF]"
              >
                <button
                  type="button"
                  onClick={() => setQuery(term)}
                  className="px-2.5 py-1.5 hover:text-[#1677FF] dark:hover:text-[#00CFFF] cursor-pointer"
                >
                  {term}
                </button>
                <button
                  type="button"
                  onClick={() => removeRecent(term)}
                  aria-label={`Remove ${term} from recent searches`}
                  className="pr-2 text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setRecentSearches([])}
              className="ml-auto text-xs font-medium text-[#4D6687] hover:text-[#1677FF] dark:text-[#98B2D1] dark:hover:text-[#00CFFF] cursor-pointer"
            >
              Clear history
            </button>
          </div>
        )}

        {/* Interactive Category Filter Bar */}
        <div
          role="tablist"
          aria-label="Explore categories"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1"
        >
          {CATEGORIES.map((category) => {
            const active = activeCategory === category.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(category.id)}
                className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'vybe-gradient-action text-white'
                    : 'vybe-glass text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                }`}
              >
                {category.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Real Firestore Public Accounts Directory & Search Results */}
      <section className="vybe-glass rounded-3xl p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="text-base font-semibold">
              {query.trim() ? 'Matching People' : 'People on VYBE'}
            </h2>
          </div>
          {firebaseUser && !loadingUsers && (
            <span className="font-mono text-xs tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
              {matchingUsers.length} account{matchingUsers.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {!firebaseUser ? (
          <div className="mt-4 flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#1677FF]/14 bg-white/60 p-4 sm:flex-row sm:items-center dark:border-[#72D5FF]/14 dark:bg-[#101C30]/60">
            <p className="text-sm text-[#4D6687] dark:text-[#98B2D1]">
              Sign in to search and open profiles of VYBE creators.
            </p>
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="vybe-gradient-action inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In</span>
            </button>
          </div>
        ) : loadingUsers ? (
          <div className="mt-5 flex items-center gap-2.5 text-sm text-[#4D6687] dark:text-[#98B2D1]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
            <span>Searching VYBE accounts...</span>
          </div>
        ) : matchingUsers.length === 0 ? (
          <p className="mt-4 text-sm text-[#4D6687] dark:text-[#98B2D1]">
            {query.trim()
              ? `No VYBE accounts match "${query.trim()}".`
              : 'No public VYBE profiles are registered yet.'}
          </p>
        ) : (
          <>
            {followError && (
              <p className="mt-3 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-200">
                {followError}
              </p>
            )}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {matchingUsers.map((person) => {
                const isOtherUser = Boolean(firebaseUser && person.uid !== firebaseUser.uid);
                const isFollowing = followingIds.has(person.uid);
                const isBusyFollow = busyFollowUids.has(person.uid);

                return (
                  <div
                    key={person.uid}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenProfile(person.uid)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProfile(person.uid);
                      }
                    }}
                    className="group flex items-center gap-3.5 rounded-2xl border border-[#1677FF]/14 bg-white/75 p-3.5 text-left transition-colors hover:border-[#1677FF]/35 hover:bg-white dark:border-[#72D5FF]/14 dark:bg-[#101C30]/70 dark:hover:border-[#00CFFF]/35 dark:hover:bg-[#17263D] cursor-pointer"
                  >
                    <div className="vybe-story-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-full p-[2px]">
                      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] dark:bg-[#080F1D]">
                        {person.photoURL ? (
                          <img
                            src={person.photoURL}
                            alt={person.displayName}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="font-display text-base font-bold text-[#1677FF] dark:text-[#72D5FF]">
                            {person.displayName.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold group-hover:text-[#1677FF] dark:group-hover:text-[#72D5FF]">
                        {person.displayName}
                      </p>
                      <p className="truncate font-mono text-xs text-[#1677FF] dark:text-[#72D5FF]">
                        @{person.username}
                      </p>
                      {person.bio && (
                        <p className="mt-0.5 truncate text-xs text-[#4D6687] dark:text-[#98B2D1]">
                          {person.bio}
                        </p>
                      )}
                    </div>
                    {isOtherUser && (
                      <div
                        className="flex shrink-0 items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {profile && isEmailVerified && (
                          <button
                            type="button"
                            disabled={isBusyFollow}
                            onClick={() => {
                              setFollowError(null);
                              void toggleFollow(person.uid).catch((err) =>
                                setFollowError(
                                  extractReadableFirestoreError(
                                    err,
                                    'Could not update follow status.'
                                  )
                                )
                              );
                            }}
                            title={
                              isFollowing
                                ? `Unfollow @${person.username}`
                                : `Follow @${person.username}`
                            }
                            aria-label={
                              isFollowing
                                ? `Following ${person.displayName}`
                                : `Follow ${person.displayName}`
                            }
                            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                              isFollowing
                                ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                                : 'border-[#1677FF]/18 bg-white/80 text-[#14243B] hover:bg-white dark:border-[#72D5FF]/18 dark:bg-[#17263D] dark:text-[#F5FAFF]'
                            }`}
                          >
                            {isBusyFollow ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : isFollowing ? (
                              <UserCheck className="h-4 w-4" />
                            ) : (
                              <UserPlus className="h-4 w-4" />
                            )}
                          </button>
                        )}
                        {onStartChatWithUser && (
                          <button
                            type="button"
                            onClick={() => onStartChatWithUser(person)}
                            title={`Message @${person.username}`}
                            aria-label={`Message ${person.displayName}`}
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#1677FF]/25 bg-[#1677FF]/12 text-[#1677FF] hover:bg-[#1677FF]/20 dark:border-[#00CFFF]/28 dark:bg-[#00CFFF]/14 dark:text-[#72D5FF] cursor-pointer"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Curated Ice-Crystal Editorial Spotlight */}
      {!isSearchMode && (
        <section className="relative overflow-hidden rounded-3xl border border-[#1677FF]/18 bg-[#080F1D] dark:border-[#72D5FF]/18">
          <div className="relative aspect-[16/9] sm:aspect-[24/9] w-full">
            {!bannerFailed ? (
              <img
                src={EXPLORE_IMAGE}
                alt="Frosted ice-crystal liquid glass panels illuminated with electric blue and cyan light"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-r from-[#080F1D] via-[#101C30] to-[#0B2948]" />
            )}
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#080F1D]/92 via-[#080F1D]/45 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7">
              <p className="text-xs font-medium text-[#72D5FF]">
                Discover Channel · {activeCategoryObj.label}
              </p>
              <h2 className="mt-1 max-w-xl text-xl font-bold text-[#F5FAFF] sm:text-2xl">
                {query.trim()
                  ? `Searching "${query.trim()}" in ${activeCategoryObj.label}`
                  : activeCategory === 'all'
                    ? 'Built for real creators and chronological discovery'
                    : `${activeCategoryObj.label} on VYBE`}
              </h2>
              <div className="mt-3.5">
                <button
                  type="button"
                  onClick={() =>
                    onStartCreate(
                      activeCategory === 'motion' ? 'reel' : 'post',
                      activeCategoryObj.tag || undefined
                    )
                  }
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl border border-[#72D5FF]/30 bg-[#17263D]/70 px-4 py-2 text-xs font-semibold text-[#F5FAFF] backdrop-blur-md transition-colors hover:bg-[#20334D]/90 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-4 w-4 text-[#00CFFF]" />
                  <span>
                    {activeCategoryObj.tag
                      ? `Share with ${activeCategoryObj.tag}`
                      : 'Create a new post'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Trending Hashtags from Live Firestore Posts */}
      {firebaseUser && trendingHashtags.length > 0 && (
        <section className="vybe-glass rounded-3xl p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <Hash className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="text-base font-semibold">Trending Hashtags</h2>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            {trendingHashtags.map((item) => (
              <button
                key={item.tag}
                type="button"
                onClick={() => setQuery(item.tag)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1677FF]/18 bg-white/75 px-3 py-1.5 text-xs font-semibold text-[#1677FF] transition-colors hover:bg-[#1677FF]/10 dark:border-[#72D5FF]/18 dark:bg-[#101C30]/75 dark:text-[#72D5FF] dark:hover:bg-[#17263D] cursor-pointer"
              >
                <span>{item.tag}</span>
                <span className="font-mono text-[10px] text-[#4D6687] dark:text-[#98B2D1]">
                  {item.count}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Live Discover Posts Grid */}
      {firebaseUser && (
        <section className="vybe-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Grid className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
              <h2 className="text-base font-semibold">
                {query.trim() ? 'Matching Posts' : 'Discover Posts'}
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
              {matchingPosts.length} post{matchingPosts.length === 1 ? '' : 's'}
            </span>
          </div>

          {loadingPosts ? (
            <div className="flex items-center gap-2.5 py-6 text-sm text-[#4D6687] dark:text-[#98B2D1]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
              <span>Loading community posts...</span>
            </div>
          ) : matchingPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#1677FF]/18 p-6 text-center dark:border-[#72D5FF]/18">
              <p className="text-sm text-[#4D6687] dark:text-[#98B2D1]">
                {query.trim() || activeCategory !== 'all'
                  ? 'No published posts match your filter yet.'
                  : 'No public posts have been shared yet.'}
              </p>
              <button
                type="button"
                onClick={() => onStartCreate('post', activeCategoryObj.tag || undefined)}
                className="vybe-gradient-action mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Post</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {matchingPosts.map((post) => {
                const firstUrl = post.mediaUrls[0];
                const firstType = post.mediaTypes[0] ?? 'image';
                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => onOpenPostDetail(post)}
                    className="group relative aspect-square overflow-hidden rounded-2xl bg-[#080F1D] text-left cursor-pointer"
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
                    <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-[#080F1D]/85 via-transparent to-[#080F1D]/30 p-3 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="truncate font-mono text-[11px] font-semibold text-[#72D5FF]">
                        @{post.authorUsername}
                      </span>
                      <div className="flex items-center gap-3 text-xs font-semibold text-white">
                        <span className="inline-flex items-center gap-1">
                          <Heart className="h-3.5 w-3.5 fill-white" />
                          {post.likesCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {post.commentsCount}
                        </span>
                      </div>
                    </div>
                    {firstType === 'video' && (
                      <span className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#080F1D]/70 text-[#72D5FF]">
                        <Play className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Matching Local Drafts */}
      {matchingDrafts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Matching Local Drafts</h2>
            <span className="font-mono text-xs tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
              {matchingDrafts.length} result{matchingDrafts.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {matchingDrafts.map((draft) => {
              const thumb = draft.media[0]?.previewUrl ?? draft.media[0]?.persistedThumbnailDataUrl;
              return (
                <button
                  key={draft.id}
                  type="button"
                  onClick={() => onOpenDraft(draft)}
                  className="vybe-glass group overflow-hidden rounded-2xl text-left transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-[#E8F1FC] dark:bg-[#101C30]">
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
                          <Clapperboard className="h-7 w-7 text-[#00AFCB] dark:text-[#00CFFF]" />
                        ) : (
                          <ImageIcon className="h-7 w-7 text-[#1677FF] dark:text-[#72D5FF]" />
                        )}
                      </div>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="truncate text-xs font-semibold">
                      {draft.caption.trim() || `Untitled ${draft.type}`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                      Local {draft.type} draft
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
