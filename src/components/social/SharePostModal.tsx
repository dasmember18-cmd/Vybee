import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Send, Share2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import { getOrCreateChatThread, sendMessage } from '../../services/chatService';
import { fetchPublicProfiles, FirestoreUserProfile } from '../../services/userService';
import { FirestorePost } from '../../types/vybe';

interface SharePostModalProps {
  open: boolean;
  post: FirestorePost | null;
  onClose: () => void;
  onOpenAuthModal: () => void;
}

export const SharePostModal: React.FC<SharePostModalProps> = ({
  open,
  post,
  onClose,
  onOpenAuthModal,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const [copied, setCopied] = useState(false);
  const [users, setUsers] = useState<FirestoreUserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [sendingUid, setSendingUid] = useState<string | null>(null);
  const [sentUids, setSentUids] = useState<Set<string>>(() => new Set());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setError(null);
    setNote('');
    setSentUids(new Set());
    if (!firebaseUser) {
      setUsers([]);
      return;
    }
    let cancelled = false;
    setLoadingUsers(true);
    fetchPublicProfiles(24)
      .then((list) => {
        if (!cancelled) {
          setUsers(list.filter((u) => u.uid !== firebaseUser.uid));
        }
      })
      .catch(() => {
        if (!cancelled) setUsers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, firebaseUser]);

  if (!post) return null;

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?post=${post.id}` : `/?post=${post.id}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy link automatically.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `${post.authorDisplayName} on VYBE`,
        text: post.caption ? `${post.caption.slice(0, 140)}` : `Check out @${post.authorUsername}'s post on VYBE`,
        url: shareUrl,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const handleSendInChat = async (recipient: FirestoreUserProfile) => {
    if (!firebaseUser || !profile) {
      onClose();
      onOpenAuthModal();
      return;
    }
    if (!isEmailVerified) {
      setError('Verify your email address before sharing posts in chat.');
      return;
    }
    setSendingUid(recipient.uid);
    setError(null);
    try {
      const chat = await getOrCreateChatThread(profile, recipient);
      const captionPreview = post.caption.trim()
        ? `"${post.caption.trim().slice(0, 100)}"`
        : 'Shared a post';
      const prefix = note.trim() ? `${note.trim()}\n` : '';
      const text = `${prefix}Shared @${post.authorUsername}'s post: ${captionPreview}\n${shareUrl}`;
      await sendMessage({
        chat,
        senderProfile: profile,
        recipientUid: recipient.uid,
        text,
      });
      setSentUids((prev) => new Set(prev).add(recipient.uid));
    } catch (err) {
      setError(extractReadableFirestoreError(err, 'Could not send post to chat.'));
    } finally {
      setSendingUid(null);
    }
  };

  const supportsNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#080F1D]/70 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-post-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe w-full max-w-md overflow-hidden rounded-t-3xl p-5 text-[#14243B] sm:rounded-3xl dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 id="share-post-title" className="text-lg font-bold">
                  Share Post
                </h2>
                <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  by @{post.authorUsername}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share dialog"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="vybe-gradient-action inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-xs font-semibold text-white cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'Link Copied' : 'Copy Post Link'}</span>
              </button>
              {supportsNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/18 bg-white/80 px-4 text-xs font-semibold hover:bg-white dark:border-[#72D5FF]/18 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] cursor-pointer"
                >
                  <Share2 className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
                  <span>Share via...</span>
                </button>
              )}
            </div>

            {firebaseUser && profile && (
              <div className="mt-5 border-t border-[#1677FF]/12 pt-4 dark:border-[#72D5FF]/12">
                <p className="text-xs font-semibold">Send directly in VYBE Chat</p>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={200}
                  placeholder="Add an optional note..."
                  className="mt-2 min-h-[40px] w-full rounded-xl border border-[#1677FF]/16 bg-white/80 px-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:focus:border-[#00CFFF]"
                />

                {error && (
                  <p className="mt-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-200">
                    {error}
                  </p>
                )}

                <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
                  {loadingUsers ? (
                    <div className="flex items-center gap-2 py-4 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                      <span>Loading accounts...</span>
                    </div>
                  ) : users.length === 0 ? (
                    <p className="py-3 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                      No other public accounts found yet.
                    </p>
                  ) : (
                    users.map((person) => {
                      const sent = sentUids.has(person.uid);
                      const busy = sendingUid === person.uid;
                      return (
                        <div
                          key={person.uid}
                          className="flex items-center gap-3 rounded-2xl border border-[#1677FF]/12 bg-white/70 p-2.5 dark:border-[#72D5FF]/12 dark:bg-[#101C30]/70"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-xs font-bold text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF]">
                            {person.photoURL ? (
                              <img
                                src={person.photoURL}
                                alt={person.displayName}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              person.displayName.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold">{person.displayName}</p>
                            <p className="truncate font-mono text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                              @{person.username}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy || sent}
                            onClick={() => void handleSendInChat(person)}
                            className={`inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition-colors cursor-pointer ${
                              sent
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'vybe-gradient-action text-white'
                            }`}
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : sent ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                <span>Sent</span>
                              </>
                            ) : (
                              <>
                                <Send className="h-3.5 w-3.5" />
                                <span>Send</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
