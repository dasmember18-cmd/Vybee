import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Loader2,
  Pause,
  Play,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import { getOrCreateChatThread, sendMessage } from '../../services/chatService';
import {
  deleteOwnStory,
  recordStoryView,
  subscribeToStoryViewers,
} from '../../services/storyService';
import { fetchUserProfileById } from '../../services/userService';
import { StoryViewerRecord, VybeStoryRecord } from '../../types/vybe';

export interface StoryAuthorGroup {
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorPhotoURL: string;
  stories: VybeStoryRecord[];
}

interface StoryViewerModalProps {
  open: boolean;
  groups: StoryAuthorGroup[];
  initialAuthorId: string | null;
  onStoryViewed: (storyId: string) => void;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onDeletedStory?: (storyId: string) => void;
}

const IMAGE_STORY_DURATION_MS = 5000;

function formatStoryTime(ms: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function formatExpiryRemaining(expiresAtMs: number): string {
  const remainingMs = Math.max(0, expiresAtMs - Date.now());
  const mins = Math.ceil(remainingMs / 60_000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h left`;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  open,
  groups,
  initialAuthorId,
  onStoryViewed,
  onClose,
  onOpenProfile,
  onDeletedStory,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();

  const [groupIdx, setGroupIdx] = useState(0);
  const [storyIdx, setStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);

  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerRecord[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recordedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !initialAuthorId) return;
    const found = groups.findIndex((g) => g.authorId === initialAuthorId);
    setGroupIdx(found >= 0 ? found : 0);
    setStoryIdx(0);
    setProgress(0);
    setPaused(false);
    setViewersOpen(false);
    setReplyText('');
    setReplyFeedback(null);
    setError(null);
  }, [open, initialAuthorId, groups.length]);

  const currentGroup = groups[groupIdx];
  const currentStory = currentGroup?.stories[storyIdx];
  const isOwnStory = Boolean(firebaseUser && currentStory?.authorId === firebaseUser.uid);

  const goNext = () => {
    if (!currentGroup) {
      onClose();
      return;
    }
    if (storyIdx + 1 < currentGroup.stories.length) {
      setStoryIdx((i) => i + 1);
      setProgress(0);
    } else if (groupIdx + 1 < groups.length) {
      setGroupIdx((g) => g + 1);
      setStoryIdx(0);
      setProgress(0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (storyIdx > 0) {
      setStoryIdx((i) => i - 1);
      setProgress(0);
    } else if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setStoryIdx(Math.max(0, prevGroup.stories.length - 1));
      setProgress(0);
    } else {
      setProgress(0);
    }
  };

  // Record view once per opened story when viewer != author
  useEffect(() => {
    if (!open || !currentStory || !profile || !isEmailVerified) return;
    if (currentStory.authorId === profile.uid) return;
    if (recordedIdsRef.current.has(currentStory.id)) return;
    recordedIdsRef.current.add(currentStory.id);
    onStoryViewed(currentStory.id);
    void recordStoryView({ story: currentStory, viewerProfile: profile });
  }, [open, currentStory?.id, profile, isEmailVerified, onStoryViewed]);

  // Subscribe to viewer list if own story
  useEffect(() => {
    if (!open || !currentStory || !firebaseUser || currentStory.authorId !== firebaseUser.uid) {
      setViewers([]);
      return;
    }
    return subscribeToStoryViewers(currentStory.id, firebaseUser.uid, setViewers);
  }, [open, currentStory?.id, firebaseUser]);

  // Auto-advance timer for image stories
  useEffect(() => {
    if (!open || !currentStory || currentStory.mediaType === 'video' || paused || viewersOpen) {
      return;
    }
    setProgress(0);
    const start = Date.now();
    const timer = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / IMAGE_STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        goNext();
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [open, currentStory?.id, currentStory?.mediaType, paused, viewersOpen, groupIdx, storyIdx]);

  // Sync video playback with pause state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !currentStory || currentStory.mediaType !== 'video') return;
    if (paused || viewersOpen) {
      vid.pause();
    } else {
      vid.play().catch(() => {});
    }
  }, [paused, viewersOpen, currentStory?.id]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, groupIdx, storyIdx, groups.length]);

  if (!open || !currentGroup || !currentStory) return null;

  const handleSendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profile || !isEmailVerified || !replyText.trim()) return;
    setSendingReply(true);
    setError(null);
    setReplyFeedback(null);
    try {
      const authorProfile = await fetchUserProfileById(currentStory.authorId);
      if (!authorProfile) {
        throw new Error('Could not load story author profile to deliver reply.');
      }
      const chat = await getOrCreateChatThread(profile, authorProfile);
      await sendMessage({
        chat,
        senderProfile: profile,
        recipientUid: authorProfile.uid,
        text: `Replied to your story: "${replyText.trim()}"`,
      });
      setReplyText('');
      setReplyFeedback(`Reply sent to @${currentStory.authorUsername}`);
      window.setTimeout(() => setReplyFeedback(null), 2500);
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not send story reply.'));
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteStory = async () => {
    if (!isOwnStory || deleting) return;
    setDeleting(true);
    try {
      await deleteOwnStory(currentStory);
      onDeletedStory?.(currentStory.id);
      if (currentGroup.stories.length <= 1) {
        onClose();
      } else {
        setStoryIdx(0);
      }
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not delete story.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F1D]/95 p-0 backdrop-blur-lg sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`Story by @${currentGroup.authorUsername}`}
        onClick={onClose}
      >
        <div
          className="relative flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-[#080F1D] sm:h-[min(88dvh,780px)] sm:rounded-3xl sm:border sm:border-[#72D5FF]/22 sm:shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Progress Segments */}
          <div className="relative z-20 flex items-center gap-1.5 px-3 pt-3">
            {currentGroup.stories.map((st, idx) => {
              const width =
                idx < storyIdx ? 100 : idx === storyIdx ? progress : 0;
              return (
                <div
                  key={st.id}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#1677FF] via-[#00CFFF] to-[#72D5FF] transition-[width] duration-75"
                    style={{ width: `${width}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Story Header */}
          <div className="relative z-20 flex items-center justify-between gap-2 px-3.5 py-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenProfile(currentGroup.authorId);
              }}
              className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
            >
              <div className="vybe-story-ring flex h-9 w-9 shrink-0 items-center justify-center rounded-full p-[2px]">
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#080F1D]">
                  {currentGroup.authorPhotoURL ? (
                    <img
                      src={currentGroup.authorPhotoURL}
                      alt={currentGroup.authorDisplayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xs font-bold text-[#72D5FF]">
                      {currentGroup.authorDisplayName.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              <div className="min-w-0 text-white">
                <p className="truncate text-xs font-semibold">
                  {currentGroup.authorDisplayName}
                </p>
                <p className="flex items-center gap-1.5 font-mono text-[10px] text-[#98B2D1]">
                  <span>@{currentGroup.authorUsername}</span>
                  <span>·</span>
                  <span>{formatStoryTime(currentStory.createdAt)}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-0.5 text-[#72D5FF]">
                    <Clock className="h-2.5 w-2.5" />
                    {formatExpiryRemaining(currentStory.expiresAtMs)}
                  </span>
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1">
              {currentStory.mediaType === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute story' : 'Mute story'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#101C30]/75 text-white hover:bg-[#17263D] cursor-pointer"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume story' : 'Pause story'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#101C30]/75 text-white hover:bg-[#17263D] cursor-pointer"
              >
                {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              {isOwnStory && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDeleteStory()}
                  aria-label="Delete story"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#101C30]/75 text-red-300 hover:bg-red-600 hover:text-white cursor-pointer"
                >
                  {deleting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close story viewer"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#101C30]/75 text-white hover:bg-[#17263D] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Media Surface + Tap Navigation */}
          <div className="relative flex-1 overflow-hidden bg-[#080F1D]">
            {currentStory.mediaType === 'video' ? (
              <video
                ref={videoRef}
                key={currentStory.id}
                src={currentStory.mediaUrl}
                muted={muted}
                autoPlay
                playsInline
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.duration > 0) {
                    setProgress((v.currentTime / v.duration) * 100);
                  }
                }}
                onEnded={goNext}
                className="h-full w-full object-contain"
              />
            ) : (
              <img
                key={currentStory.id}
                src={currentStory.mediaUrl}
                alt={currentStory.caption || `Story by @${currentGroup.authorUsername}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            )}

            {/* Left / Right Tap Areas */}
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous story"
              className="absolute inset-y-0 left-0 z-10 w-[34%] cursor-pointer bg-transparent"
            />
            <button
              type="button"
              onClick={goNext}
              aria-label="Next story"
              className="absolute inset-y-0 right-0 z-10 w-[66%] cursor-pointer bg-transparent"
            />

            {/* Caption Overlay */}
            {currentStory.caption && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#080F1D]/90 via-[#080F1D]/45 to-transparent p-5">
                <p className="text-center text-sm font-medium text-[#F5FAFF]">
                  {currentStory.caption}
                </p>
              </div>
            )}

            {/* Desktop Side Arrows */}
            {(groupIdx > 0 || storyIdx > 0) && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous"
                className="absolute left-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#101C30]/75 text-white hover:bg-[#17263D] sm:flex cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={goNext}
              aria-label="Next"
              className="absolute right-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#101C30]/75 text-white hover:bg-[#17263D] sm:flex cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* Footer: Author Viewers Trigger OR Viewer Reply */}
          <div className="relative z-20 border-t border-[#72D5FF]/15 bg-[#101C30]/90 p-3.5">
            {error && (
              <p className="mb-2 rounded-xl bg-red-500/20 px-3 py-1.5 text-xs text-red-200">
                {error}
              </p>
            )}
            {replyFeedback && (
              <p className="mb-2 rounded-xl bg-emerald-500/20 px-3 py-1.5 text-xs text-emerald-200">
                {replyFeedback}
              </p>
            )}

            {isOwnStory ? (
              <button
                type="button"
                onClick={() => setViewersOpen(true)}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-[#72D5FF]/25 bg-[#17263D] px-4 text-xs font-semibold text-[#F5FAFF] hover:bg-[#20334D] cursor-pointer"
              >
                <Eye className="h-4 w-4 text-[#00CFFF]" />
                <span>
                  Seen by {Math.max(currentStory.viewsCount, viewers.length)} viewer
                  {Math.max(currentStory.viewsCount, viewers.length) === 1 ? '' : 's'}
                </span>
              </button>
            ) : profile && isEmailVerified ? (
              <form onSubmit={handleSendReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onBlur={() => setPaused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  maxLength={300}
                  placeholder={`Reply to @${currentStory.authorUsername}...`}
                  className="min-h-[42px] flex-1 rounded-2xl border border-[#72D5FF]/22 bg-[#080F1D]/85 px-3.5 text-xs text-[#F5FAFF] placeholder:text-[#98B2D1]/70 focus:border-[#00CFFF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  aria-label="Send story reply"
                  className="vybe-gradient-action flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl text-white disabled:opacity-45 cursor-pointer"
                >
                  {sendingReply ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            ) : (
              <p className="text-center text-xs text-[#98B2D1]">
                Viewing @{currentGroup.authorUsername}&apos;s 24-hour story
              </p>
            )}
          </div>

          {/* Author Story Viewers Sheet */}
          {viewersOpen && isOwnStory && (
            <div
              className="absolute inset-x-0 bottom-0 z-30 flex max-h-[70%] flex-col rounded-t-3xl border-t border-[#72D5FF]/25 bg-[#101C30]/98 p-4 text-[#F5FAFF] shadow-2xl backdrop-blur-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#72D5FF]/15 pb-3">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-[#00CFFF]" />
                  <h3 className="text-sm font-bold">
                    Story Viewers ({Math.max(currentStory.viewsCount, viewers.length)})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewersOpen(false)}
                  aria-label="Close viewers list"
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-[#98B2D1] hover:bg-[#17263D] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
                {viewers.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#98B2D1]">
                    No viewers yet. When people view your story, they will appear here.
                  </p>
                ) : (
                  viewers.map((v) => (
                    <button
                      key={v.viewerId}
                      type="button"
                      onClick={() => {
                        setViewersOpen(false);
                        onClose();
                        onOpenProfile(v.viewerId);
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl border border-[#72D5FF]/12 bg-[#17263D]/70 p-2.5 text-left hover:bg-[#20334D] cursor-pointer"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#080F1D] text-xs font-bold text-[#72D5FF]">
                        {v.viewerPhotoURL ? (
                          <img
                            src={v.viewerPhotoURL}
                            alt={v.viewerDisplayName}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          v.viewerDisplayName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{v.viewerDisplayName}</p>
                        <p className="truncate font-mono text-[11px] text-[#72D5FF]">
                          @{v.viewerUsername}
                        </p>
                      </div>
                      <span className="font-mono text-[10px] text-[#98B2D1]">
                        {formatStoryTime(v.viewedAt)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
