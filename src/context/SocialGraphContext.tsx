import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  subscribeToFollowingIds,
  subscribeToSavedPostIds,
  toggleFollowUser,
} from '../services/followService';
import { toggleSavePost } from '../services/postService';
import { createMetadataNotification } from '../services/notificationService';

export interface SocialGraphState {
  followingIds: Set<string>;
  followingLoaded: boolean;
  savedPostIds: string[];
  savedPostIdSet: Set<string>;
  busyFollowUids: Set<string>;
  busySavePostIds: Set<string>;
  toggleFollow: (targetUid: string) => Promise<void>;
  toggleSave: (postId: string) => Promise<void>;
}

const SocialGraphContext = createContext<SocialGraphState | null>(null);

export const SocialGraphProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());
  const [followingLoaded, setFollowingLoaded] = useState(false);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [busyFollowUids, setBusyFollowUids] = useState<Set<string>>(() => new Set());
  const [busySavePostIds, setBusySavePostIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!firebaseUser) {
      setFollowingIds(new Set());
      setFollowingLoaded(false);
      setSavedPostIds([]);
      return;
    }

    setFollowingLoaded(false);
    const unsubFollowing = subscribeToFollowingIds(
      firebaseUser.uid,
      (nextIds) => {
        setFollowingIds(nextIds);
        setFollowingLoaded(true);
      },
      () => {
        setFollowingLoaded(true);
      }
    );
    const unsubSaved = subscribeToSavedPostIds(firebaseUser.uid, setSavedPostIds);

    return () => {
      unsubFollowing();
      unsubSaved();
    };
  }, [firebaseUser]);

  const savedPostIdSet = useMemo(() => new Set(savedPostIds), [savedPostIds]);

  const toggleFollow = useCallback(
    async (targetUid: string) => {
      if (!firebaseUser || !profile) {
        throw new Error('Sign in and complete your VYBE profile to follow creators.');
      }
      if (!isEmailVerified) {
        throw new Error('Verify your email address before following other accounts.');
      }
      if (!targetUid || targetUid === firebaseUser.uid) {
        throw new Error('You cannot follow your own account.');
      }

      const desiredAction = followingLoaded
        ? followingIds.has(targetUid)
          ? 'unfollow'
          : 'follow'
        : undefined;

      setBusyFollowUids((prev) => new Set(prev).add(targetUid));
      try {
        const result = await toggleFollowUser(firebaseUser.uid, targetUid, desiredAction);
        setFollowingIds((prev) => {
          const next = new Set(prev);
          if (result.following) {
            next.add(targetUid);
          } else {
            next.delete(targetUid);
          }
          return next;
        });

        if (result.following && result.changed) {
          void createMetadataNotification({
            recipientId: targetUid,
            actor: profile,
            type: 'follow',
          });
        }
      } finally {
        setBusyFollowUids((prev) => {
          const next = new Set(prev);
          next.delete(targetUid);
          return next;
        });
      }
    },
    [firebaseUser, profile, isEmailVerified, followingIds, followingLoaded]
  );

  const toggleSave = useCallback(
    async (postId: string) => {
      if (!firebaseUser || !profile) {
        throw new Error('Sign in and complete your VYBE profile to save posts.');
      }
      if (!isEmailVerified) {
        throw new Error('Verify your email address to save posts.');
      }

      const currentlySaved = savedPostIdSet.has(postId);
      setBusySavePostIds((prev) => new Set(prev).add(postId));
      try {
        await toggleSavePost(firebaseUser.uid, postId, currentlySaved);
      } finally {
        setBusySavePostIds((prev) => {
          const next = new Set(prev);
          next.delete(postId);
          return next;
        });
      }
    },
    [firebaseUser, profile, isEmailVerified, savedPostIdSet]
  );

  const value = useMemo<SocialGraphState>(
    () => ({
      followingIds,
      followingLoaded,
      savedPostIds,
      savedPostIdSet,
      busyFollowUids,
      busySavePostIds,
      toggleFollow,
      toggleSave,
    }),
    [
      followingIds,
      followingLoaded,
      savedPostIds,
      savedPostIdSet,
      busyFollowUids,
      busySavePostIds,
      toggleFollow,
      toggleSave,
    ]
  );

  return <SocialGraphContext.Provider value={value}>{children}</SocialGraphContext.Provider>;
};

export function useSocialGraphContext(): SocialGraphState {
  const ctx = useContext(SocialGraphContext);
  if (!ctx) {
    throw new Error('useSocialGraph must be used within a SocialGraphProvider.');
  }
  return ctx;
}
