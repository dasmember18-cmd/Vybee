import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clapperboard,
  Globe,
  Grid,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  Play,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useSocialGraph } from '../hooks/useSocialGraph';
import { db } from '../lib/firebase';
import { extractReadableFirestoreError } from '../lib/firestoreError';
import { subscribeToUserPosts } from '../services/postService';
import { subscribeToUserActiveStories } from '../services/storyService';
import { FirestoreUserProfile, mapUserDoc } from '../services/userService';
import { FirestorePost, VybeStoryRecord } from '../types/vybe';
import { Skeleton } from '../components/ui/Skeleton';
import { FollowListMode } from '../components/social/FollowListModal';

interface PublicProfileViewProps {
  targetUid: string;
  onBack: () => void;
  onStartChatWithUser: (user: FirestoreUserProfile) => void;
  onOpenAuthModal: () => void;
  onOpenFollowList: (mode: FollowListMode, user: FirestoreUserProfile) => void;
  onOpenPostDetail: (post: FirestorePost) => void;
  onOpenUserStories: (authorId: string, stories: VybeStoryRecord[]) => void;
}

export const PublicProfileView: React.FC<PublicProfileViewProps> = ({
  targetUid,
  onBack,
  onStartChatWithUser,
  onOpenAuthModal,
  onOpenFollowList,
  onOpenPostDetail,
  onOpenUserStories,
}) => {
  const { firebaseUser, profile: myProfile, isEmailVerified } = useAuth();
  const { followingIds, busyFollowUids, toggleFollow } = useSocialGraph();

  const [userProfile, setUserProfile] = useState<FirestoreUserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [posts, setPosts] = useState<FirestorePost[]>([]);
  const [stories, setStories] = useState<VybeStoryRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'videos'>('posts');
  const [followError, setFollowError] = useState<string | null>(null);

  useEffect(() => {
    setFollowError(null);
    if (!targetUid || !firebaseUser) {
      setLoadingProfile(false);
      setUserProfile(null);
      return;
    }

    setLoadingProfile(true);
    setProfileError(null);

    const unsub = onSnapshot(
      doc(db, 'users', targetUid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(mapUserDoc(snap.data() as Record<string, unknown>));
        } else {
          setUserProfile(null);
          setProfileError('Profile not found.');
        }
        setLoadingProfile(false);
      },
      (err) => {
        setUserProfile(null);
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'permission-denied') {
          setProfileError(
            'This account is private. Only approved followers can view their full profile.'
          );
        } else {
          setProfileError(
            extractReadableFirestoreError(err, 'This account is private or unavailable.')
          );
        }
        setLoadingProfile(false);
      }
    );

    return unsub;
  }, [targetUid, firebaseUser]);

  useEffect(() => {
    if (!targetUid || !firebaseUser) {
      setPosts([]);
      setStories([]);
      return;
    }

    const unsubPosts = subscribeToUserPosts(
      targetUid,
      firebaseUser.uid,
      60,
      setPosts
    );
    const unsubStories = subscribeToUserActiveStories(
      targetUid,
      firebaseUser.uid,
      setStories
    );

    return () => {
      unsubPosts();
      unsubStories();
    };
  }, [targetUid, firebaseUser]);

  const videoPosts = useMemo(
    () => posts.filter((p) => p.mediaTypes.includes('video')),
    [posts]
  );

  const totalLikesReceived = useMemo(
    () => posts.reduce((sum, p) => sum + p.likesCount, 0),
    [posts]
  );

  const displayedPosts = activeTab === 'videos' ? videoPosts : posts;
  const isFollowing = followingIds.has(targetUid);
  const isBusyFollow = busyFollowUids.has(targetUid);

  if (!firebaseUser) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          className="vybe-glass mb-4 inline-flex min-h-[40px] items-center gap-2 rounded-2xl px-3.5 text-xs font-semibold cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>
        <section className="vybe-glass rounded-3xl p-8 text-center">
          <Lock className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
          <h1 className="mt-4 text-xl font-bold">Sign in to view profiles</h1>
          <p className="mt-2 text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Sign in to explore member profiles, posts, stories, and followers.
          </p>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center rounded-2xl px-5 text-sm font-semibold text-white cursor-pointer"
          >
            Sign In / Register
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="vybe-glass inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 text-xs font-semibold hover:bg-white dark:hover:bg-[#20334D] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
          <span>Back</span>
        </button>
        {userProfile && (
          <span className="font-mono text-xs text-[#4D6687] dark:text-[#98B2D1]">
            @{userProfile.username}
          </span>
        )}
      </div>

      {/* Profile Header */}
      <section className="vybe-glass rounded-3xl p-6 sm:p-8">
        {loadingProfile ? (
          <div className="flex items-center gap-5">
            <Skeleton className="h-20 w-20 rounded-full shrink-0 sm:h-24 sm:w-24" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-5 w-44 rounded-lg" />
              <Skeleton className="h-3.5 w-32 rounded-lg" />
              <Skeleton className="h-3.5 w-64 rounded-lg" />
            </div>
          </div>
        ) : !userProfile ? (
          <div className="py-8 text-center">
            <ShieldAlert className="mx-auto h-9 w-9 text-[#1677FF] dark:text-[#00CFFF]" />
            <h1 className="mt-3 text-lg font-bold">Profile Unavailable</h1>
            <p className="mt-1.5 text-sm text-[#4D6687] dark:text-[#98B2D1]">
              {profileError || 'This profile is private or does not exist.'}
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-5">
                <button
                  type="button"
                  disabled={stories.length === 0}
                  onClick={() => {
                    if (stories.length > 0) {
                      onOpenUserStories(userProfile.uid, stories);
                    }
                  }}
                  className={`relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full p-[3px] sm:h-24 sm:w-24 ${
                    stories.length > 0
                      ? 'vybe-story-ring cursor-pointer transition-transform hover:scale-[1.03]'
                      : 'border-2 border-[#1677FF]/20 dark:border-[#72D5FF]/25 cursor-default'
                  }`}
                  aria-label={
                    stories.length > 0
                      ? `View @${userProfile.username}'s active stories`
                      : userProfile.displayName
                  }
                >
                  <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] text-[#1677FF] dark:bg-[#080F1D] dark:text-[#72D5FF]">
                    {userProfile.photoURL ? (
                      <img
                        src={userProfile.photoURL}
                        alt={userProfile.displayName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-3xl font-bold">
                        {userProfile.displayName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  {stories.length > 0 && (
                    <span className="absolute -bottom-1 rounded-full bg-gradient-to-r from-[#1677FF] to-[#00CFFF] px-2 py-0.5 text-[10px] font-bold text-white shadow">
                      {stories.length} Story
                    </span>
                  )}
                </button>

                <div className="min-w-0">
                  <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">
                    {userProfile.displayName}
                  </h1>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                    <span className="font-mono text-[#1677FF] dark:text-[#72D5FF]">
                      @{userProfile.username}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-xs">
                      {userProfile.isPrivate ? (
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
                  {userProfile.bio && (
                    <p className="mt-2 max-w-md whitespace-pre-line text-sm leading-relaxed text-[#14243B]/90 dark:text-[#F5FAFF]/90">
                      {userProfile.bio}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:flex-col sm:items-stretch">
                {myProfile && isEmailVerified && myProfile.uid !== userProfile.uid ? (
                  <button
                    type="button"
                    disabled={isBusyFollow}
                    onClick={() => {
                      setFollowError(null);
                      void toggleFollow(userProfile.uid).catch((err) =>
                        setFollowError(
                          extractReadableFirestoreError(err, 'Could not update follow status.')
                        )
                      );
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      isFollowing
                        ? 'border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                        : 'vybe-gradient-action text-white'
                    }`}
                  >
                    {isBusyFollow ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isFollowing ? (
                      <>
                        <UserCheck className="h-4 w-4" />
                        <span>Following</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-4 w-4" />
                        <span>Follow</span>
                      </>
                    )}
                  </button>
                ) : null}

                {myProfile?.uid !== userProfile.uid && (
                  <button
                    type="button"
                    onClick={() => onStartChatWithUser(userProfile)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/18 bg-white/75 px-5 text-sm font-semibold text-[#14243B] hover:bg-white dark:border-[#72D5FF]/18 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] whitespace-nowrap cursor-pointer"
                  >
                    <MessageCircle className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Message</span>
                  </button>
                )}
              </div>
            </div>

            {followError && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-200">
                <span>{followError}</span>
                <button
                  type="button"
                  onClick={() => setFollowError(null)}
                  aria-label="Dismiss error"
                  className="shrink-0 rounded-lg p-0.5 hover:bg-red-500/15 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Stats Row: Posts, Likes, Clickable Followers, Clickable Following */}
            <div className="mt-6 grid grid-cols-4 divide-x divide-[#1677FF]/12 border-t border-[#1677FF]/12 pt-5 dark:divide-[#72D5FF]/12 dark:border-[#72D5FF]/12">
              <div className="px-2 text-center sm:px-3 sm:text-left">
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {Math.max(userProfile.postsCount, posts.length)}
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
                onClick={() => onOpenFollowList('followers', userProfile)}
                className="px-2 text-center transition-colors hover:text-[#1677FF] sm:px-3 sm:text-left dark:hover:text-[#72D5FF] cursor-pointer"
              >
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {userProfile.followersCount}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1] underline decoration-[#1677FF]/30 underline-offset-2">
                  Followers
                </p>
              </button>
              <button
                type="button"
                onClick={() => onOpenFollowList('following', userProfile)}
                className="px-2 text-center transition-colors hover:text-[#1677FF] sm:px-3 sm:text-left dark:hover:text-[#72D5FF] cursor-pointer"
              >
                <p className="font-mono text-lg font-bold tabular-nums sm:text-xl">
                  {userProfile.followingCount}
                </p>
                <p className="mt-0.5 text-xs text-[#4D6687] dark:text-[#98B2D1] underline decoration-[#1677FF]/30 underline-offset-2">
                  Following
                </p>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Active 24h Stories Strip */}
      {userProfile && stories.length > 0 && (
        <section className="vybe-glass rounded-3xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
              <h2 className="text-sm font-semibold">Active Stories (24h)</h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenUserStories(userProfile.uid, stories)}
              className="text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
            >
              Watch all ({stories.length})
            </button>
          </div>
          <div className="no-scrollbar mt-3 flex items-center gap-3 overflow-x-auto pb-1">
            {stories.map((story) => (
              <button
                key={story.id}
                type="button"
                onClick={() => onOpenUserStories(userProfile.uid, stories)}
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
                <span className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#080F1D]/70 text-[#72D5FF]">
                  <Play className="h-3 w-3" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Posts / Videos Tabs */}
      {userProfile && (
        <>
          <div
            role="tablist"
            aria-label="Profile media"
            className="vybe-glass grid grid-cols-2 gap-1 rounded-2xl p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'posts'}
              onClick={() => setActiveTab('posts')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'posts'
                  ? 'vybe-gradient-action text-white'
                  : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
              }`}
            >
              <Grid className="h-4 w-4" />
              <span>Posts ({posts.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'videos'}
              onClick={() => setActiveTab('videos')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'videos'
                  ? 'vybe-gradient-action text-white'
                  : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
              }`}
            >
              <Clapperboard className="h-4 w-4" />
              <span>Videos &amp; Reels ({videoPosts.length})</span>
            </button>
          </div>

          {displayedPosts.length === 0 ? (
            <section className="vybe-glass rounded-3xl p-8 text-center">
              <h2 className="text-base font-semibold">
                {activeTab === 'videos' ? 'No videos published yet' : 'No posts published yet'}
              </h2>
              <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                When @{userProfile.username} shares photos or videos, they appear here.
              </p>
            </section>
          ) : (
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {displayedPosts.map((post) => {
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
                        alt={post.caption || `Post by @${userProfile.username}`}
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
                  </button>
                );
              })}
            </section>
          )}
        </>
      )}
    </div>
  );
};
