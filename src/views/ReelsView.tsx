import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Plus,
  Clapperboard,
  ChevronUp,
  ChevronDown,
  Edit3,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocialGraph } from '../hooks/useSocialGraph';
import { extractReadableFirestoreError } from '../lib/firestoreError';
import {
  subscribeToPostLikeStatus,
  subscribeToPublicFeed,
  toggleLikePost,
} from '../services/postService';
import { CreateContentType, FirestorePost, LocalDraft } from '../types/vybe';
import { formatDuration } from '../utils/media';

interface ReelsViewProps {
  drafts: LocalDraft[];
  onStartCreate: (type: CreateContentType) => void;
  onOpenDraft: (draft: LocalDraft) => void;
  onOpenProfile: (uid: string) => void;
  onOpenPostDetail: (post: FirestorePost) => void;
  onSharePost: (post: FirestorePost) => void;
  onOpenAuthModal: () => void;
}

type ReelStageItem =
  | {
      kind: 'published';
      id: string;
      videoUrl: string;
      post: FirestorePost;
    }
  | {
      kind: 'draft';
      id: string;
      videoUrl: string;
      durationSec?: number;
      fileName: string;
      draft: LocalDraft;
    };

const REELS_BACKDROP = '/src/assets/images/vybe_ice_reels_backdrop_1796390328757.jpg';

export const ReelsView: React.FC<ReelsViewProps> = ({
  drafts,
  onStartCreate,
  onOpenDraft,
  onOpenProfile,
  onOpenPostDetail,
  onSharePost,
  onOpenAuthModal,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const { savedPostIdSet, toggleSave } = useSocialGraph();

  const [publishedVideoPosts, setPublishedVideoPosts] = useState<FirestorePost[]>([]);
  const [liked, setLiked] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) {
      setPublishedVideoPosts([]);
      return;
    }
    const unsub = subscribeToPublicFeed(30, (posts) => {
      const vids = posts
        .filter((p) => p.mediaTypes.includes('video') && p.mediaUrls.length > 0)
        .sort((a, b) => b.createdAt - a.createdAt);
      setPublishedVideoPosts(vids);
    });
    return unsub;
  }, [firebaseUser]);

  const stageItems = useMemo<ReelStageItem[]>(() => {
    const published: ReelStageItem[] = [];
    publishedVideoPosts.forEach((post) => {
      const vidIndex = post.mediaTypes.findIndex((t) => t === 'video');
      const videoUrl = post.mediaUrls[vidIndex >= 0 ? vidIndex : 0];
      if (videoUrl) {
        published.push({ kind: 'published', id: post.id, videoUrl, post });
      }
    });

    const localDraftItems: ReelStageItem[] = [];
    drafts.forEach((d) => {
      if (d.type !== 'reel') return;
      const vid = d.media.find((m) => m.kind === 'video' && Boolean(m.previewUrl));
      if (vid?.previewUrl) {
        localDraftItems.push({
          kind: 'draft',
          id: `draft_${d.id}`,
          videoUrl: vid.previewUrl,
          durationSec: vid.durationSec,
          fileName: vid.name,
          draft: d,
        });
      }
    });

    return [...published, ...localDraftItems];
  }, [publishedVideoPosts, drafts]);

  const [activeIdx, setActiveIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentItem = stageItems[activeIdx];

  useEffect(() => {
    if (activeIdx >= stageItems.length && stageItems.length > 0) {
      setActiveIdx(0);
    }
  }, [stageItems.length, activeIdx]);

  useEffect(() => {
    if (!currentItem || currentItem.kind !== 'published' || !firebaseUser) {
      setLiked(false);
      return;
    }
    return subscribeToPostLikeStatus(currentItem.post.id, firebaseUser.uid, setLiked);
  }, [currentItem?.id, currentItem?.kind, firebaseUser]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentItem?.videoUrl) return;
    setProgress(0);
    if (isPlaying) {
      video.play().catch(() => setIsPlaying(false));
    }
  }, [currentItem?.videoUrl, isPlaying]);

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  };

  const handleToggleReelLike = async (post: FirestorePost) => {
    if (!firebaseUser || !profile) {
      onOpenAuthModal();
      return;
    }
    if (!isEmailVerified) {
      setActionError('Verify your email address before liking Reels.');
      return;
    }
    setActionError(null);
    try {
      await toggleLikePost(post.id, firebaseUser.uid, liked, {
        actorProfile: profile,
        postAuthorId: post.authorId,
      });
    } catch (err) {
      setActionError(extractReadableFirestoreError(err, 'Could not update like.'));
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-96px)] w-full items-center justify-center lg:min-h-[100dvh] lg:px-8 lg:py-6">
      <div className="flex w-full max-w-5xl flex-col items-center justify-center gap-6 lg:flex-row lg:items-stretch">
        {/* Vertical 9:16 Reels Stage */}
        <section
          aria-label="Reels video stage"
          className="relative h-[calc(100dvh-94px)] w-full overflow-hidden bg-[#080F1D] lg:aspect-[9/16] lg:h-[min(86dvh,780px)] lg:w-auto lg:rounded-3xl lg:border lg:border-[#72D5FF]/20 lg:shadow-2xl"
        >
          {currentItem ? (
            <>
              <video
                ref={videoRef}
                key={currentItem.id}
                src={currentItem.videoUrl}
                muted={isMuted}
                loop
                playsInline
                onClick={togglePlayback}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.duration > 0) {
                    setProgress((v.currentTime / v.duration) * 100);
                  }
                }}
                className="h-full w-full cursor-pointer object-cover"
              />

              {/* Top Controls Scrim */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-[#080F1D]/80 via-[#080F1D]/25 to-transparent p-4 pt-safe">
                <span className="font-display text-base font-semibold text-[#F5FAFF]">
                  {currentItem.kind === 'published' ? 'Reels' : 'Reels Preview'}
                </span>
                <div className="pointer-events-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/65 text-white backdrop-blur-md transition-colors hover:bg-[#17263D] cursor-pointer"
                  >
                    {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayback}
                    aria-label={isPlaying ? 'Pause video' : 'Play video'}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/65 text-white backdrop-blur-md transition-colors hover:bg-[#17263D] cursor-pointer"
                  >
                    {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              {/* Right-Side Interactive Reel Actions */}
              {currentItem.kind === 'published' && (
                <div className="absolute bottom-24 right-3 z-20 flex flex-col items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleReelLike(currentItem.post)}
                    aria-label={liked ? 'Unlike reel' : 'Like reel'}
                    className="flex flex-col items-center gap-1 text-white cursor-pointer"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/70 backdrop-blur-md">
                      <Heart
                        className={`h-5 w-5 ${
                          liked ? 'fill-[#00CFFF] text-[#00CFFF]' : 'text-white'
                        }`}
                      />
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      {currentItem.post.likesCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPostDetail(currentItem.post)}
                    aria-label="Open comments"
                    className="flex flex-col items-center gap-1 text-white cursor-pointer"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/70 backdrop-blur-md">
                      <MessageCircle className="h-5 w-5" />
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      {currentItem.post.commentsCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSharePost(currentItem.post)}
                    aria-label="Share reel"
                    className="flex flex-col items-center gap-1 text-white cursor-pointer"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/70 backdrop-blur-md">
                      <Share2 className="h-5 w-5" />
                    </span>
                    <span className="text-[10px] font-semibold">Share</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!firebaseUser || !profile) {
                        onOpenAuthModal();
                        return;
                      }
                      setActionError(null);
                      void toggleSave(currentItem.post.id).catch((err) =>
                        setActionError(extractReadableFirestoreError(err, 'Could not save reel.'))
                      );
                    }}
                    aria-label="Save reel"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[#72D5FF]/25 bg-[#101C30]/70 text-white backdrop-blur-md cursor-pointer"
                  >
                    <Bookmark
                      className={`h-5 w-5 ${
                        savedPostIdSet.has(currentItem.post.id)
                          ? 'fill-[#00CFFF] text-[#00CFFF]'
                          : 'text-white'
                      }`}
                    />
                  </button>
                </div>
              )}

              {actionError && (
                <div className="absolute left-4 right-16 top-16 z-20 rounded-xl border border-red-400/35 bg-red-950/85 px-3 py-2 text-xs text-red-100 backdrop-blur-md">
                  {actionError}
                </div>
              )}

              {/* Center Pause Indicator */}
              {!isPlaying && (
                <button
                  type="button"
                  onClick={togglePlayback}
                  aria-label="Resume playback"
                  className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#72D5FF]/35 bg-[#101C30]/75 text-white backdrop-blur-md cursor-pointer"
                >
                  <Play className="h-7 w-7 translate-x-0.5" />
                </button>
              )}

              {/* Bottom Metadata Overlay + Progress */}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#080F1D]/92 via-[#080F1D]/60 to-transparent p-5 pr-16">
                {currentItem.kind === 'published' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenProfile(currentItem.post.authorId)}
                      className="flex items-center gap-2.5 text-left group cursor-pointer"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#17263D] ring-1 ring-[#72D5FF]/40">
                        {currentItem.post.authorPhotoURL ? (
                          <img
                            src={currentItem.post.authorPhotoURL}
                            alt={currentItem.post.authorDisplayName}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="font-display text-xs font-bold text-[#72D5FF]">
                            {currentItem.post.authorDisplayName.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#72D5FF] group-hover:underline">
                        @{currentItem.post.authorUsername}
                      </span>
                    </button>
                    {currentItem.post.caption && (
                      <p className="mt-2 line-clamp-2 text-sm font-medium text-[#F5FAFF]">
                        {currentItem.post.caption}
                      </p>
                    )}
                    {currentItem.post.hashtags.length > 0 && (
                      <p className="mt-1 text-xs text-[#00CFFF]">
                        {currentItem.post.hashtags.join(' · ')}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs font-medium text-[#72D5FF]">
                      Local Draft Preview ·{' '}
                      {currentItem.durationSec ? formatDuration(currentItem.durationSec) : 'Video'}
                    </p>
                    <p className="mt-1 line-clamp-2 text-sm font-medium text-[#F5FAFF]">
                      {currentItem.draft.caption || currentItem.fileName}
                    </p>
                    {currentItem.draft.hashtags.length > 0 && (
                      <p className="mt-1 text-xs text-[#00CFFF]">
                        {currentItem.draft.hashtags.join(' · ')}
                      </p>
                    )}
                  </>
                )}

                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#1677FF] via-[#00CFFF] to-[#72D5FF] transition-[width] duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  {currentItem.kind === 'draft' && (
                    <button
                      type="button"
                      onClick={() => onOpenDraft(currentItem.draft)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#72D5FF]/25 bg-[#17263D]/70 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-[#20334D] cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                  {stageItems.length > 1 && (
                    <div className="flex items-center gap-1 lg:hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveIdx((prev) => (prev - 1 + stageItems.length) % stageItems.length)
                        }
                        aria-label="Previous reel"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17263D]/80 text-white cursor-pointer"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveIdx((prev) => (prev + 1) % stageItems.length)}
                        aria-label="Next reel"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17263D]/80 text-white cursor-pointer"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="relative flex h-full w-full flex-col justify-between">
              {!backdropFailed ? (
                <img
                  src={REELS_BACKDROP}
                  alt="Deep obsidian midnight blue liquid glass backdrop with floating ice crystals"
                  referrerPolicy="no-referrer"
                  onError={() => setBackdropFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-b from-[#080F1D] via-[#101C30] to-[#0B2948]" />
              )}
              <div
                className="absolute inset-0 bg-gradient-to-b from-[#080F1D]/60 via-[#080F1D]/30 to-[#080F1D]/85"
                aria-hidden="true"
              />

              {/* Top Label */}
              <div className="relative z-10 flex items-center justify-between p-5 pt-safe">
                <h1 className="font-display text-lg font-bold text-[#F5FAFF]">Reels</h1>
                <button
                  type="button"
                  onClick={() => onStartCreate('reel')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl border border-[#72D5FF]/30 bg-[#17263D]/70 px-3.5 text-xs font-semibold text-[#F5FAFF] backdrop-blur-md transition-colors hover:bg-[#20334D] cursor-pointer"
                >
                  <Plus className="h-4 w-4 text-[#00CFFF]" />
                  <span>Upload</span>
                </button>
              </div>

              {/* Center Empty Stage Message */}
              <div className="relative z-10 mx-auto max-w-xs px-6 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl border border-[#72D5FF]/25 bg-[#17263D]/75 text-[#00CFFF] backdrop-blur-lg">
                  <Clapperboard className="h-7 w-7" />
                </div>
                <h2 className="mt-5 text-xl font-bold text-[#F5FAFF]">
                  Vertical Short-Video Stage
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#F5FAFF]/85">
                  No short videos have been published yet. Upload a vertical video in Create Studio
                  to share it with the community.
                </p>
                <button
                  type="button"
                  onClick={() => onStartCreate('reel')}
                  className="vybe-gradient-action mt-6 inline-flex min-h-[48px] items-center gap-2 rounded-2xl px-6 text-sm font-semibold text-white transition-transform active:scale-[0.98] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Upload a Reel</span>
                </button>
              </div>

              {/* Bottom Spec Note */}
              <div className="relative z-10 p-5 text-center">
                <p className="text-xs text-[#98B2D1]">
                  9:16 Vertical Player · Live Firestore video feed
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Desktop Side Control Column */}
        <aside className="hidden w-80 flex-col justify-between lg:flex">
          <div className="vybe-glass rounded-3xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold">Reels Controls</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                Switch between published community Reels and local video drafts.
              </p>
            </div>

            {stageItems.length > 1 && (
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setActiveIdx((prev) => (prev - 1 + stageItems.length) % stageItems.length)
                  }
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#1677FF]/16 bg-white/75 text-xs font-semibold hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] cursor-pointer"
                >
                  <ChevronUp className="h-4 w-4" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIdx((prev) => (prev + 1) % stageItems.length)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[#1677FF]/16 bg-white/75 text-xs font-semibold hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] cursor-pointer"
                >
                  <ChevronDown className="h-4 w-4" />
                  <span>Next</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onStartCreate('reel')}
              className="vybe-gradient-action flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white transition-transform active:scale-[0.98] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Upload New Reel</span>
            </button>
          </div>

          <div className="vybe-glass rounded-3xl p-5 space-y-2">
            <p className="text-xs font-semibold">Reels in Stage</p>
            <p className="font-mono text-2xl font-bold tabular-nums text-[#1677FF] dark:text-[#72D5FF]">
              {stageItems.length}
            </p>
            <p className="text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
              {publishedVideoPosts.length} published ·{' '}
              {stageItems.length - publishedVideoPosts.length} local draft
              {stageItems.length - publishedVideoPosts.length === 1 ? '' : 's'}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
