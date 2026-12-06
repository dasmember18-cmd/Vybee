import React, { useEffect, useMemo, useState } from 'react';
import { Check, Forward, Loader2, Search, X } from 'lucide-react';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import { forwardMessageToPeer, getOtherParticipantId } from '../../services/chatService';
import { fetchPublicProfiles, FirestoreUserProfile } from '../../services/userService';
import { ChatMessageRecord, ChatThread } from '../../types/vybe';

interface ForwardMessageModalProps {
  message: ChatMessageRecord | null;
  senderProfile: FirestoreUserProfile;
  chats: ChatThread[];
  blockedIds: Set<string>;
  onClose: () => void;
  onForwardedToChat?: (chatId: string) => void;
}

interface ForwardRecipientCandidate {
  uid: string;
  username: string;
  displayName: string;
  photoURL: string;
  profile: FirestoreUserProfile;
}

export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({
  message,
  senderProfile,
  chats,
  blockedIds,
  onClose,
  onForwardedToChat,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<FirestoreUserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [sendingToUid, setSendingToUid] = useState<string | null>(null);
  const [sentToUids, setSentToUids] = useState<Set<string>>(() => new Set());
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!message) {
      setSearchTerm('');
      setSentToUids(new Set());
      setErrorText(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchPublicProfiles(50)
      .then((list) => {
        if (!cancelled) {
          setDirectoryUsers(list.filter((u) => u.uid !== senderProfile.uid));
        }
      })
      .catch(() => {
        if (!cancelled) setDirectoryUsers([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [message, senderProfile.uid]);

  const candidates = useMemo<ForwardRecipientCandidate[]>(() => {
    const byUid = new Map<string, ForwardRecipientCandidate>();

    // Existing chat partners appear first
    for (const chat of chats) {
      const otherUid = getOtherParticipantId(chat.participantIds, senderProfile.uid);
      if (!otherUid || blockedIds.has(otherUid)) continue;
      const meta = chat.participantMeta[otherUid];
      if (!meta) continue;
      byUid.set(otherUid, {
        uid: otherUid,
        username: meta.username,
        displayName: meta.displayName,
        photoURL: meta.photoURL ?? '',
        profile: {
          uid: otherUid,
          username: meta.username,
          displayName: meta.displayName,
          bio: '',
          photoURL: meta.photoURL ?? '',
          isPrivate: false,
          followersCount: 0,
          followingCount: 0,
          postsCount: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      });
    }

    for (const user of directoryUsers) {
      if (blockedIds.has(user.uid)) continue;
      byUid.set(user.uid, {
        uid: user.uid,
        username: user.username,
        displayName: user.displayName,
        photoURL: user.photoURL ?? '',
        profile: user,
      });
    }

    const q = searchTerm.trim().toLowerCase().replace(/^@/, '');
    const all = Array.from(byUid.values());
    if (!q) return all;
    return all.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q)
    );
  }, [chats, directoryUsers, blockedIds, senderProfile.uid, searchTerm]);

  if (!message) return null;

  const handleForward = async (recipient: ForwardRecipientCandidate) => {
    setSendingToUid(recipient.uid);
    setErrorText(null);
    try {
      const targetChatId = await forwardMessageToPeer({
        fromMessage: message,
        senderProfile,
        targetPeer: recipient.profile,
      });
      setSentToUids((prev) => {
        const next = new Set(prev);
        next.add(recipient.uid);
        return next;
      });
      onForwardedToChat?.(targetChatId);
    } catch (err) {
      setErrorText(extractReadableFirestoreError(err, 'Unable to forward message.'));
    } finally {
      setSendingToUid(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Forward message"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060D1A]/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#1677FF]/18 bg-white/95 shadow-2xl dark:border-[#72D5FF]/20 dark:bg-[#101C30]/98"
      >
        <div className="flex items-center justify-between border-b border-[#1677FF]/12 px-4 py-3.5 dark:border-[#72D5FF]/14">
          <div className="flex items-center gap-2">
            <Forward className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
            <h2 className="text-sm font-bold">Forward Message</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close forward dialog"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#1677FF]/10 bg-[#1677FF]/[0.04] px-4 py-2.5 dark:border-[#72D5FF]/10 dark:bg-white/[0.03]">
          <p className="line-clamp-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
            “{message.text}”
          </p>
        </div>

        <div className="p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search people or chats..."
              className="min-h-[40px] w-full rounded-2xl border border-[#1677FF]/14 bg-white/85 pl-9 pr-3 text-xs text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#17263D] dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
            />
          </div>

          {errorText && (
            <p className="mt-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
              {errorText}
            </p>
          )}
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
          {loading && candidates.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#4D6687] dark:text-[#98B2D1]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
              <span>Loading recipients...</span>
            </div>
          ) : candidates.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#4D6687] dark:text-[#98B2D1]">
              No matching recipients found.
            </p>
          ) : (
            candidates.map((recipient) => {
              const alreadySent = sentToUids.has(recipient.uid);
              const isSending = sendingToUid === recipient.uid;
              return (
                <div
                  key={recipient.uid}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-transparent bg-[#1677FF]/[0.04] px-3 py-2 dark:bg-[#17263D]/80"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1677FF]/15 text-xs font-bold text-[#1677FF] dark:bg-[#00CFFF]/15 dark:text-[#72D5FF]">
                      {recipient.photoURL ? (
                        <img
                          src={recipient.photoURL}
                          alt={recipient.displayName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        recipient.displayName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{recipient.displayName}</p>
                      <p className="truncate font-mono text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                        @{recipient.username}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isSending || alreadySent}
                    onClick={() => void handleForward(recipient)}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition cursor-pointer ${
                      alreadySent
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : 'vybe-gradient-action text-white disabled:opacity-50'
                    }`}
                  >
                    {isSending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : alreadySent ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Sent</span>
                      </>
                    ) : (
                      <span>Send</span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
