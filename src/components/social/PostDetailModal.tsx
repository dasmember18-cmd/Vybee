import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Heart,
  Loader2,
  MessageCircle,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import { COMMENT_TEXT_MAX } from '../../lib/validation';
import {
  addPostComment,
  deleteOwnComment,
  deleteOwnPost,
  subscribeToPostComments,
  subscribeToPostLikeStatus,
  toggleLikePost,
} from '../../services/postService';
import { FirestoreComment, FirestorePost } from '../../types/vybe';

interface PostDetailModalProps {
  open: boolean;
  post: FirestorePost | null;
  saved: boolean;
  busySave?: boolean;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onToggleSave: (postId: string) => Promise<void>;
  onShare: (post: FirestorePost) => void;
  onDeleted?: (postId: string) => void;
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

export const PostDetailModal: React.FC<PostDetailModalProps> = ({
  open,
  post,
  saved,
  busySave = false,
  onClose,
  onOpenProfile,
  onToggleSave,
  onShare,
  onDeleted,
  onOpenAuthModal,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();

  const [mediaIdx, setMediaIdx] = useState(0);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [commentsCount, setCommentsCount] = useState(0);
  const [togglingLike, setTogglingLike] = useState(false);

  const [comments, setComments] = useState<FirestoreComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<FirestoreComment | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!post) return;
    setMediaIdx(0);
    setLikesCount(post.likesCount);
    setCommentsCount(post.commentsCount);
    setReplyTo(null);
    setCommentText('');
    setConfirmDelete(false);
    setError(null);
  }, [post?.id, post?.likesCount, post?.commentsCount]);

  useEffect(() => {
    if (!open || !post || !firebaseUser) {
      setLiked(false);
      return;
    }
    return subscribeToPostLikeStatus(post.id, firebaseUser.uid, setLiked);
  }, [open, post?.id, firebaseUser]);

  useEffect(() => {
    if (!open || !post || !firebaseUser) {
      setComments([]);
      return;
    }
    setLoadingComments(true);
    const unsub = subscribeToPostComments(
      post.id,
      (list) => {
        setComments(list);
        setCommentsCount(list.length);
        setLoadingComments(false);
      },
      (msg) => {
        setError(msg);
        setLoadingComments(false);
      }
    );
    return unsub;
  }, [open, post?.id, firebaseUser]);

  const threadedComments = useMemo(() => {
    const topLevel = comments.filter((c) => !c.parentCommentId);
    const repliesMap = new Map<string, FirestoreComment[]>();
    comments.forEach((c) => {
      if (c.parentCommentId) {
        const list = repliesMap.get(c.parentCommentId) ?? [];
        list.push(c);
        repliesMap.set(c.parentCommentId, list);
      }
    });
    return { topLevel, repliesMap };
  }, [comments]);

  if (!post) return null;

  const isOwnPost = firebaseUser?.uid === post.authorId;
  const mediaTotal = post.mediaUrls.length;
  const activeUrl = post.mediaUrls[mediaIdx] ?? post.mediaUrls[0];
  const activeType = post.mediaTypes[mediaIdx] ?? post.mediaTypes[0] ?? 'image';

  const handleToggleLike = async () => {
    if (!firebaseUser || !profile) {
      onClose();
      onOpenAuthModal();
      return;
    }
    if (!isEmailVerified) {
      setError('Verify your email address to like posts.');
      return;
    }
    if (togglingLike) return;
    const prevLiked = liked;
    setLiked(!prevLiked);
    setLikesCount((c) => Math.max(0, c + (prevLiked ? -1 : 1)));
    setTogglingLike(true);
    setError(null);
    try {
      await toggleLikePost(post.id, firebaseUser.uid, prevLiked, {
        actorProfile: profile,
        postAuthorId: post.authorId,
      });
    } catch (err) {
      setLiked(prevLiked);
      setLikesCount((c) => Math.max(0, c + (prevLiked ? 1 : -1)));
      setError(extractReadableFirestoreError(err, 'Could not update like.'));
    } finally {
      setTogglingLike(false);
    }
  };

  const handleAddComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!firebaseUser || !profile) {
      onClose();
      onOpenAuthModal();
      return;
    }
    if (!isEmailVerified) {
      setError('Verify your email address to comment.');
      return;
    }
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setPostingComment(true);
    setError(null);
    try {
      await addPostComment({
        postId: post.id,
        authorProfile: profile,
        text: trimmed,
        parentCommentId: replyTo?.id ?? '',
        postAuthorId: post.authorId,
      });
      setCommentText('');
      setReplyTo(null);
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not post comment.'));
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    setError(null);
    try {
      await deleteOwnComment(post.id, commentId);
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not delete comment.'));
    }
  };

  const handleDeletePost = async () => {
    if (!isOwnPost || deletingPost) return;
    setDeletingPost(true);
    setError(null);
    try {
      await deleteOwnPost(post);
      onDeleted?.(post.id);
      onClose();
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not delete post.'));
    } finally {
      setDeletingPost(false);
    }
  };

  const renderComment = (c: FirestoreComment, isReply = false) => (
    <div
      key={c.id}
      className={`flex items-start gap-2.5 ${isReply ? 'ml-8 border-l border-[#1677FF]/18 pl-3 dark:border-[#72D5FF]/18' : ''}`}
    >
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenProfile(c.authorId);
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-xs font-bold text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF] cursor-pointer"
      >
        {c.authorPhotoURL ? (
          <img
            src={c.authorPhotoURL}
            alt={c.authorDisplayName}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          c.authorDisplayName.charAt(0).toUpperCase()
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-1.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile(c.authorId);
            }}
            className="text-xs font-semibold hover:text-[#1677FF] dark:hover:text-[#72D5FF] cursor-pointer"
          >
            @{c.authorUsername}
          </button>
          <span className="text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
            {formatRelativeTime(c.createdAt)}
          </span>
        </div>
        <p className="mt-0.5 break-words text-xs leading-relaxed text-[#14243B] dark:text-[#F5FAFF]">
          {c.text}
        </p>
        <div className="mt-1 flex items-center gap-3">
          {!isReply && firebaseUser && profile && (
            <button
              type="button"
              onClick={() => setReplyTo(c)}
              className="text-[11px] font-medium text-[#4D6687] hover:text-[#1677FF] dark:text-[#98B2D1] dark:hover:text-[#72D5FF] cursor-pointer"
            >
              Reply
            </button>
          )}
          {firebaseUser?.uid === c.authorId && (
            <button
              type="button"
              onClick={() => void handleDeleteComment(c.id)}
              className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400 cursor-pointer"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#080F1D]/78 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Post by @${post.authorUsername}`}
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl text-[#14243B] sm:rounded-3xl lg:grid lg:grid-cols-12 dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Left Media Stage */}
            <div className="relative flex aspect-square max-h-[46dvh] items-center justify-center bg-[#080F1D] lg:col-span-7 lg:aspect-auto lg:h-[min(82dvh,640px)] lg:max-h-none">
              {activeType === 'video' ? (
                <video
                  key={activeUrl}
                  src={activeUrl}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <img
                  src={activeUrl}
                  alt={post.caption || `Post by @${post.authorUsername}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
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
                  <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-[#080F1D]/65 px-2.5 py-1.5 backdrop-blur-md">
                    {post.mediaUrls.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setMediaIdx(idx)}
                        aria-label={`View slide ${idx + 1}`}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === mediaIdx ? 'w-4 bg-[#00CFFF]' : 'w-1.5 bg-white/45'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Right Details & Comments Column */}
            <div className="flex min-h-0 flex-1 flex-col lg:col-span-5 lg:h-[min(82dvh,640px)]">
              {/* Author Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[#1677FF]/12 p-4 dark:border-[#72D5FF]/12">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProfile(post.authorId);
                  }}
                  className="flex min-w-0 items-center gap-3 text-left group cursor-pointer"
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

                <div className="flex items-center gap-1">
                  {isOwnPost && !confirmDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      aria-label="Delete post"
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4D6687] hover:bg-red-500/12 hover:text-red-600 dark:text-[#98B2D1] dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close post"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {confirmDelete && (
                <div className="flex items-center justify-between gap-2 border-b border-red-500/20 bg-red-500/10 px-4 py-2.5 text-xs">
                  <span className="font-medium text-red-700 dark:text-red-200">
                    Delete this post permanently?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingPost}
                      onClick={() => void handleDeletePost()}
                      className="rounded-xl bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer"
                    >
                      {deletingPost ? 'Deleting...' : 'Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-xl px-2.5 py-1.5 font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Scrollable Caption + Comments */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {(post.caption || post.hashtags.length > 0) && (
                  <div className="rounded-2xl border border-[#1677FF]/12 bg-white/60 p-3.5 dark:border-[#72D5FF]/12 dark:bg-[#101C30]/60">
                    {post.caption && (
                      <p className="whitespace-pre-line break-words text-sm leading-relaxed">
                        {post.caption}
                      </p>
                    )}
                    {post.hashtags.length > 0 && (
                      <p className="mt-1.5 text-xs font-medium text-[#1677FF] dark:text-[#72D5FF]">
                        {post.hashtags.join(' ')}
                      </p>
                    )}
                  </div>
                )}

                {error && (
                  <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-200">
                    {error}
                  </p>
                )}

                {loadingComments ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Loading comments...</span>
                  </div>
                ) : threadedComments.topLevel.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    No comments yet. Start the conversation below.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {threadedComments.topLevel.map((comment) => {
                      const replies = threadedComments.repliesMap.get(comment.id) ?? [];
                      return (
                        <div key={comment.id} className="space-y-2.5">
                          {renderComment(comment, false)}
                          {replies.map((r) => renderComment(r, true))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Bar + Comment Composer */}
              <div className="border-t border-[#1677FF]/12 p-4 space-y-3 dark:border-[#72D5FF]/12">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike()}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Heart
                        className={`h-5 w-5 transition-colors ${
                          liked
                            ? 'fill-[#1677FF] text-[#1677FF] dark:fill-[#00CFFF] dark:text-[#00CFFF]'
                            : 'text-[#14243B] dark:text-[#F5FAFF]'
                        }`}
                      />
                      <span className="font-mono tabular-nums">{likesCount}</span>
                    </button>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <MessageCircle className="h-5 w-5" />
                      <span className="font-mono tabular-nums">{commentsCount}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onShare(post)}
                      aria-label="Share post"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold hover:text-[#1677FF] dark:hover:text-[#00CFFF] cursor-pointer"
                    >
                      <Share2 className="h-5 w-5" />
                      <span>Share</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busySave}
                    onClick={() => void onToggleSave(post.id).catch((err) => setError(extractReadableFirestoreError(err)))}
                    aria-label={saved ? 'Remove bookmark' : 'Save post'}
                    className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-[#1677FF]/10 cursor-pointer"
                  >
                    <Bookmark
                      className={`h-5 w-5 ${
                        saved
                          ? 'fill-[#1677FF] text-[#1677FF] dark:fill-[#00CFFF] dark:text-[#00CFFF]'
                          : ''
                      }`}
                    />
                  </button>
                </div>

                {replyTo && (
                  <div className="flex items-center justify-between rounded-xl bg-[#1677FF]/10 px-3 py-1.5 text-[11px] dark:bg-[#00CFFF]/12">
                    <span className="flex items-center gap-1.5 truncate">
                      <CornerDownRight className="h-3.5 w-3.5 text-[#1677FF] dark:text-[#00CFFF]" />
                      Replying to <strong>@{replyTo.authorUsername}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="font-semibold hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <form onSubmit={handleAddComment} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={COMMENT_TEXT_MAX}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      firebaseUser && profile
                        ? 'Add a comment...'
                        : 'Sign in to join the conversation...'
                    }
                    className="min-h-[42px] flex-1 rounded-2xl border border-[#1677FF]/16 bg-white/80 px-3.5 text-xs focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:focus:border-[#00CFFF]"
                  />
                  <button
                    type="submit"
                    disabled={postingComment || !commentText.trim()}
                    aria-label="Post comment"
                    className="vybe-gradient-action flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl text-white disabled:opacity-45 cursor-pointer"
                  >
                    {postingComment ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </form>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
