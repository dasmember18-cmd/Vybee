import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageCircle,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { useSocialGraph } from '../../hooks/useSocialGraph';
import { extractReadableFirestoreError } from '../../lib/firestoreError';
import {
  subscribeToFollowersList,
  subscribeToFollowingList,
} from '../../services/followService';
import { FirestoreUserProfile } from '../../services/userService';

export type FollowListMode = 'followers' | 'following';

interface FollowListModalProps {
  open: boolean;
  initialMode: FollowListMode;
  targetUser: {
    uid: string;
    username: string;
    displayName: string;
  } | null;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onStartChatWithUser: (user: FirestoreUserProfile) => void;
}

export const FollowListModal: React.FC<FollowListModalProps> = ({
  open,
  initialMode,
  targetUser,
  onClose,
  onOpenProfile,
  onStartChatWithUser,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const { followingIds, busyFollowUids, toggleFollow } = useSocialGraph();

  const [mode, setMode] = useState<FollowListMode>(initialMode);
  const [users, setUsers] = useState<FirestoreUserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setFilterText('');
    setError(null);
  }, [initialMode, targetUser?.uid, open]);

  useEffect(() => {
    if (!open || !targetUser?.uid || !firebaseUser) {
      setUsers([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const subscribeFn =
      mode === 'followers' ? subscribeToFollowersList : subscribeToFollowingList;
    const unsubscribe = subscribeFn(
      targetUser.uid,
      100,
      (list) => {
        setUsers(list);
        setLoading(false);
      },
      (err) => {
        setError(extractReadableFirestoreError(err, `Unable to load ${mode} list.`));
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [open, targetUser?.uid, mode, firebaseUser]);

  const filteredUsers = useMemo(() => {
    const q = filterText.trim().toLowerCase().replace(/^@/, '');
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
    );
  }, [users, filterText]);

  return (
    <AnimatePresence>
      {open && targetUser && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#080F1D]/70 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="follow-list-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl text-[#14243B] sm:rounded-3xl dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-[#1677FF]/12 p-5 dark:border-[#72D5FF]/12">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 id="follow-list-modal-title" className="truncate text-lg font-bold">
                    {targetUser.displayName}
                  </h2>
                  <p className="truncate font-mono text-xs text-[#1677FF] dark:text-[#72D5FF]">
                    @{targetUser.username}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close list"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-[#E8F1FC] p-1 dark:bg-[#101C30]">
                <button
                  type="button"
                  onClick={() => setMode('followers')}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'followers'
                      ? 'vybe-gradient-action text-white'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  Followers
                </button>
                <button
                  type="button"
                  onClick={() => setMode('following')}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'following'
                      ? 'vybe-gradient-action text-white'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  Following
                </button>
              </div>

              {users.length > 4 && (
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
                  <input
                    type="search"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={`Filter ${mode}...`}
                    className="min-h-[40px] w-full rounded-xl border border-[#1677FF]/16 bg-white/80 pl-9 pr-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:focus:border-[#00CFFF]"
                  />
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {error && (
                <div className="mb-3 flex items-start justify-between gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-200">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    aria-label="Dismiss error"
                    className="shrink-0 rounded-lg p-0.5 hover:bg-red-500/15 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                  <span>Loading {mode}...</span>
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-12 text-center">
                  <Users className="mx-auto h-8 w-8 text-[#1677FF] dark:text-[#00CFFF]" />
                  <p className="mt-3 text-sm font-semibold">
                    {filterText.trim()
                      ? `No matching users in ${mode}`
                      : mode === 'followers'
                        ? 'No followers yet'
                        : 'Not following anyone yet'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredUsers.map((person) => {
                    const isSelf = firebaseUser?.uid === person.uid;
                    const isFollowing = followingIds.has(person.uid);
                    const isBusy = busyFollowUids.has(person.uid);

                    return (
                      <div
                        key={person.uid}
                        onClick={() => {
                          onClose();
                          onOpenProfile(person.uid);
                        }}
                        className="flex items-center gap-3 rounded-2xl border border-[#1677FF]/12 bg-white/70 p-3 transition-colors hover:bg-white dark:border-[#72D5FF]/12 dark:bg-[#101C30]/75 dark:hover:bg-[#17263D] cursor-pointer"
                      >
                        <div className="vybe-story-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-[2px]">
                          <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] dark:bg-[#080F1D]">
                            {person.photoURL ? (
                              <img
                                src={person.photoURL}
                                alt={person.displayName}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="font-display text-sm font-bold text-[#1677FF] dark:text-[#72D5FF]">
                                {person.displayName.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{person.displayName}</p>
                          <p className="truncate font-mono text-xs text-[#1677FF] dark:text-[#72D5FF]">
                            @{person.username}
                          </p>
                        </div>

                        {!isSelf && (
                          <div
                            className="flex shrink-0 items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {profile && isEmailVerified && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setError(null);
                                  void toggleFollow(person.uid).catch((err) =>
                                    setError(
                                      extractReadableFirestoreError(
                                        err,
                                        'Could not update follow status.'
                                      )
                                    )
                                  );
                                }}
                                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                                  isFollowing
                                    ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                                    : 'vybe-gradient-action border-transparent text-white'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : isFollowing ? (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    <span>Following</span>
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="h-3.5 w-3.5" />
                                    <span>Follow</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onStartChatWithUser(person);
                              }}
                              aria-label={`Message ${person.displayName}`}
                              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#1677FF]/22 bg-[#1677FF]/10 text-[#1677FF] hover:bg-[#1677FF]/20 dark:border-[#00CFFF]/25 dark:bg-[#00CFFF]/14 dark:text-[#72D5FF] cursor-pointer"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
