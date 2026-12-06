import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  MessageCircle,
  Play,
  Share2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import {
  deleteOwnPost,
  subscribeToPostLikeStatus,
  toggleLikePost,
} from '../../services/postService';
import { FirestorePost } from '../../types/vybe';

interface PostCardProps {
  post: FirestorePost;
  saved: boolean;
  busySave?: boolean;
  onOpenProfile: (uid: string) => void;
  onOpenDetail: (post: FirestorePost) => void;
  onShare: (post: FirestorePost) => void;
  onToggleSave: (postId: string) => Promise<void>;
  onSearchTag?: (tag: string) => void;
  onOpenAuthModal: () => void;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  saved,
  busySave = false,
  onOpenProfile,
  onOpenDetail,
  onShare,
  onToggleSave,
  onSearchTag,
  onOpenAuthModal,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const [mediaIdx, setMediaIdx] = useState(0);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [togglingLike, setTogglingLike] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setLikesCount(post.likesCount);
  }, [post.likesCount]);

  useEffect(() => {
    if (!firebaseUser) {
      setLiked(false);
      return;
    }
    return subscribeToPostLikeStatus(post.id, firebaseUser.uid, setLiked);
  }, [post.id, firebaseUser]);

  const mediaTotal = post.mediaUrls.length;
  const safeIdx = Math.min(mediaIdx, Math.max(0, mediaTotal - 1));
  const activeUrl = post.mediaUrls[safeIdx];
  const activeType = post.mediaTypes[safeIdx] ?? 'image';
  const isOwnPost = firebaseUser?.uid === post.authorId;

  const handleToggleLike = async () => {
    if (!firebaseUser || !profile) {
      onOpenAuthModal();
      return;
    }
    if (!isEmailVerified) {
      setActionError('Verify your email address before liking posts.');
      return;
    }
    if (togglingLike) return;
    const prevLiked = liked;
    setLiked(!prevLiked);
    setLikesCount((c) => Math.max(0, c + (prevLiked ? -1 : 1)));
    setTogglingLike(true);
    setActionError(null);
    try {
      await toggleLikePost(post.id, firebaseUser.uid, prevLiked, {
        actorProfile: profile,
        postAuthorId: post.authorId,
      });
    } catch (err) {
      setLiked(prevLiked);
      setLikesCount((c) => Math.max(0, c + (prevLiked ? 1 : -1)));
      setActionError(extractReadableFirestoreError(err, 'Could not update like.'));
    } finally {
      setTogglingLike(false);
    }
  };

  const handleDelete = async () => {
    if (!isOwnPost || deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteOwnPost(post);
    } catch (err) {
      setActionError(extractReadableFirestoreError(err, 'Could not delete post.'));
      setDeleting(false);
    }
  };

  return (
    <article className="vybe-glass overflow-hidden rounded-3xl">
      {/* Author Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <button
          type="button"
          onClick={() => onOpenProfile(post.authorId)}
          className="group flex min-w-0 items-center gap-3 text-left cursor-pointer"
        >
          <div className="vybe-story-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-[2px]">
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] dark:bg-[#080F1D]">
              {post.authorPhotoURL ? (
                <img
                  src={post.authorPhotoURL}
                  alt={post.authorDisplayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-sm font-bold text-[#1677FF] dark:text-[#72D5FF]">
                  {post.authorDisplayName.charAt(0).toUpperCase()}
                </span>
              )}
            </div>
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold group-hover:text-[#1677FF] dark:group-hover:text-[#72D5FF]">
              {post.authorDisplayName}
            </p>
            <p className="truncate font-mono text-xs text-[#4D6687] dark:text-[#98B2D1]">
              @{post.authorUsername} · {formatRelativeTime(post.createdAt)}
            </p>
          </div>
        </button>

        {isOwnPost && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete post"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4D6687] hover:bg-red-500/10 hover:text-red-600 dark:text-[#98B2D1] dark:hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {confirmDelete && (
        <div className="flex items-center justify-between gap-2 border-y border-red-500/20 bg-red-500/10 px-4 py-2.5 text-xs">
          <span className="font-medium text-red-700 dark:text-red-200">
            Delete this post permanently?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="rounded-xl bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-xl px-2.5 py-1 font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Media Stage */}
      {activeUrl && (
        <div className="relative aspect-[4/3] w-full bg-[#080F1D]">
          {activeType === 'video' ? (
            <video
              key={activeUrl}
              src={activeUrl}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full object-contain"
            />
          ) : (
            <button
              type="button"
              onClick={() => onOpenDetail(post)}
              className="block h-full w-full cursor-pointer"
              aria-label="Open post details"
            >
              <img
                src={activeUrl}
                alt={post.caption || `Photo by @${post.authorUsername}`}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          )}

          {activeType === 'video' && (
            <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#080F1D]/70 px-2.5 py-1 text-[11px] font-semibold text-[#72D5FF] backdrop-blur-md">
              <Play className="h-3 w-3" />
              <span>Video</span>
            </span>
          )}

          {mediaTotal > 1 && (
            <>
              <button
                type="button"
                onClick={() => setMediaIdx((i) => (i - 1 + mediaTotal) % mediaTotal)}
                aria-label="Previous media"
                className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#080F1D]/70 text-white backdrop-blur-md hover:bg-[#080F1D] cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setMediaIdx((i) => (i + 1) % mediaTotal)}
                aria-label="Next media"
                className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#080F1D]/70 text-white backdrop-blur-md hover:bg-[#080F1D] cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <div className="absolute right-3 top-3 rounded-xl bg-[#080F1D]/70 px-2.5 py-1 font-mono text-[11px] tabular-nums text-white backdrop-blur-md">
                {safeIdx + 1}/{mediaTotal}
              </div>
              <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-[#080F1D]/65 px-2.5 py-1.5 backdrop-blur-md">
                {post.mediaUrls.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setMediaIdx(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === safeIdx ? 'w-4 bg-[#00CFFF]' : 'w-1.5 bg-white/45'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Actions & Caption */}
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => void handleToggleLike()}
              aria-label={liked ? 'Unlike post' : 'Like post'}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
            >
              <Heart
                className={`h-5 w-5 transition-colors ${
                  liked
                    ? 'fill-[#1677FF] text-[#1677FF] dark:fill-[#00CFFF] dark:text-[#00CFFF]'
                    : 'text-[#14243B] hover:text-[#1677FF] dark:text-[#F5FAFF] dark:hover:text-[#00CFFF]'
                }`}
              />
              <span className="font-mono tabular-nums">{likesCount}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDetail(post)}
              aria-label="View comments"
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold hover:text-[#1677FF] dark:hover:text-[#00CFFF] cursor-pointer"
            >
              <MessageCircle className="h-5 w-5" />
              <span className="font-mono tabular-nums">{post.commentsCount}</span>
            </button>

            <button
              type="button"
              onClick={() => onShare(post)}
              aria-label="Share post"
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold hover:text-[#1677FF] dark:hover:text-[#00CFFF] cursor-pointer"
            >
              <Share2 className="h-5 w-5" />
              <span>Share</span>
            </button>
          </div>

          <button
            type="button"
            disabled={busySave}
            onClick={() => {
              if (!firebaseUser || !profile) {
                onOpenAuthModal();
                return;
              }
              setActionError(null);
              void onToggleSave(post.id).catch((err) =>
                setActionError(extractReadableFirestoreError(err, 'Could not update saved state.'))
              );
            }}
            aria-label={saved ? 'Remove bookmark' : 'Save post'}
            className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-[#1677FF]/10 dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <Bookmark
              className={`h-5 w-5 ${
                saved
                  ? 'fill-[#1677FF] text-[#1677FF] dark:fill-[#00CFFF] dark:text-[#00CFFF]'
                  : 'text-[#14243B] dark:text-[#F5FAFF]'
              }`}
            />
          </button>
        </div>

        {actionError && (
          <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-200">
            {actionError}
          </p>
        )}

        {(post.caption || post.hashtags.length > 0) && (
          <div className="space-y-1.5 text-sm">
            {post.caption && (
              <p className="whitespace-pre-line break-words leading-relaxed">
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.authorId)}
                  className="mr-1.5 font-semibold hover:text-[#1677FF] dark:hover:text-[#72D5FF] cursor-pointer"
                >
                  @{post.authorUsername}
                </button>
                <span>{post.caption}</span>
              </p>
            )}

            {post.hashtags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {post.hashtags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSearchTag?.(tag)}
                    className="text-xs font-medium text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => onOpenDetail(post)}
          className="text-xs font-medium text-[#4D6687] hover:text-[#1677FF] dark:text-[#98B2D1] dark:hover:text-[#72D5FF] cursor-pointer"
        >
          {post.commentsCount > 0
            ? `View all ${post.commentsCount} comment${post.commentsCount === 1 ? '' : 's'}`
            : 'Add a comment...'}
        </button>
      </div>
    </article>
  );
};
