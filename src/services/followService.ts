import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { FirestoreUserProfile, mapUserDoc } from './userService';

export interface ToggleFollowResult {
  following: boolean;
  changed: boolean;
}

function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

/**
 * Atomically follows or unfollows a target user via a Firestore transaction.
 * Reads live follow + user documents first to prevent duplicate follows,
 * invalid unfollows, self-follows, or count underflow, and retries once after
 * refreshing the Firebase ID token if `email_verified` claims were stale.
 */
export async function toggleFollowUser(
  myUid: string,
  targetUid: string,
  desiredAction?: 'follow' | 'unfollow'
): Promise<ToggleFollowResult> {
  if (!myUid || !targetUid) {
    throw new Error('Sign in to follow or unfollow accounts.');
  }
  if (myUid === targetUid) {
    throw new Error('You cannot follow your own account.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== myUid) {
    throw new Error('Your session expired. Please sign in again to continue.');
  }

  if (!currentUser.emailVerified) {
    try {
      await currentUser.reload();
      await currentUser.getIdToken(true);
    } catch {
      // Fall through to explicit verification check
    }
  }
  if (!auth.currentUser?.emailVerified) {
    throw new Error('Verify your email address before following other accounts.');
  }

  const followId = `${myUid}_${targetUid}`;
  const followRef = doc(db, 'follows', followId);
  const myUserRef = doc(db, 'users', myUid);
  const targetUserRef = doc(db, 'users', targetUid);

  const executeTransaction = async (): Promise<ToggleFollowResult> => {
    return runTransaction(db, async (tx) => {
      const [followSnap, myUserSnap, targetUserSnap] = await Promise.all([
        tx.get(followRef),
        tx.get(myUserRef),
        tx.get(targetUserRef),
      ]);

      if (!myUserSnap.exists()) {
        throw new Error('Complete your VYBE profile setup before following other accounts.');
      }
      if (!targetUserSnap.exists()) {
        throw new Error('This user profile no longer exists.');
      }

      const alreadyFollowing = followSnap.exists();
      const shouldFollow =
        desiredAction === 'follow'
          ? true
          : desiredAction === 'unfollow'
            ? false
            : !alreadyFollowing;

      if (shouldFollow && alreadyFollowing) {
        return { following: true, changed: false };
      }
      if (!shouldFollow && !alreadyFollowing) {
        return { following: false, changed: false };
      }

      if (shouldFollow) {
        tx.set(followRef, {
          followerId: myUid,
          followingId: targetUid,
          createdAt: serverTimestamp(),
        });
        tx.update(myUserRef, {
          followingCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        tx.update(targetUserRef, {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        return { following: true, changed: true };
      }

      const currentFollowingCount = Number(myUserSnap.data().followingCount ?? 0);
      const currentTargetFollowers = Number(targetUserSnap.data().followersCount ?? 0);
      if (currentFollowingCount <= 0 || currentTargetFollowers <= 0) {
        throw new Error('Could not unfollow because profile counters are out of sync.');
      }

      tx.delete(followRef);
      tx.update(myUserRef, {
        followingCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      tx.update(targetUserRef, {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      return { following: false, changed: true };
    });
  };

  try {
    return await executeTransaction();
  } catch (firstError) {
    if (isPermissionDeniedError(firstError)) {
      // Refresh ID token once in case email_verified claim wasn't propagated yet,
      // and check block list to return a clear user-facing explanation if blocked.
      try {
        await auth.currentUser?.getIdToken(true);
        return await executeTransaction();
      } catch (retryError) {
        try {
          const [blockedTargetSnap, blockedByTargetSnap] = await Promise.all([
            getDoc(doc(db, 'blocks', `${myUid}_${targetUid}`)),
            getDoc(doc(db, 'blocks', `${targetUid}_${myUid}`)),
          ]);
          if (blockedTargetSnap.exists() || blockedByTargetSnap.exists()) {
            throw new Error('You cannot follow this account because a block is active between you.');
          }
        } catch (blockCheckErr) {
          if (blockCheckErr instanceof Error && blockCheckErr.message.includes('block is active')) {
            throw blockCheckErr;
          }
        }
        handleFirestoreError(
          retryError,
          desiredAction === 'unfollow' ? OperationType.DELETE : OperationType.CREATE,
          `follows/${followId}`
        );
      }
    }

    if (
      firstError instanceof Error &&
      !firstError.message.startsWith('{') &&
      (firstError.message.includes('profile') ||
        firstError.message.includes('out of sync') ||
        firstError.message.includes('Verify your email'))
    ) {
      throw firstError;
    }

    handleFirestoreError(
      firstError,
      desiredAction === 'unfollow' ? OperationType.DELETE : OperationType.CREATE,
      `follows/${followId}`
    );
  }
}

/**
 * Subscribes in real time to the set of user UIDs that `myUid` is following.
 */
export function subscribeToFollowingIds(
  myUid: string,
  onUpdate: (followingIds: Set<string>) => void,
  onError?: (error: unknown) => void
): () => void {
  const q = query(collection(db, 'follows'), where('followerId', '==', myUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const next = new Set<string>();
      snapshot.docs.forEach((d) => {
        const followingId = String(d.data().followingId ?? '');
        if (followingId) next.add(followingId);
      });
      onUpdate(next);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'follows');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

/**
 * Subscribes in real time to the current user's bookmarked post IDs.
 */
export function subscribeToSavedPostIds(
  myUid: string,
  onUpdate: (savedIds: string[]) => void
): () => void {
  const q = query(
    collection(db, 'users', myUid, 'savedPosts'),
    where('userId', '==', myUid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const entries = snapshot.docs
        .map((d) => ({
          postId: String(d.data().postId ?? d.id),
          createdAt: d.data().createdAt?.toMillis?.() ?? 0,
        }))
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(entries.map((e) => e.postId));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${myUid}/savedPosts`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

async function hydrateProfilesByIds(uids: string[]): Promise<FirestoreUserProfile[]> {
  if (uids.length === 0) return [];
  const results = await Promise.all(
    uids.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        if (!snap.exists()) return null;
        return mapUserDoc(snap.data() as Record<string, unknown>);
      } catch {
        return null;
      }
    })
  );
  return results.filter((u): u is FirestoreUserProfile => u !== null);
}

/**
 * Loads the list of user profiles following `targetUid`.
 */
export async function fetchFollowersList(
  targetUid: string,
  maxResults = 100
): Promise<FirestoreUserProfile[]> {
  try {
    const q = query(
      collection(db, 'follows'),
      where('followingId', '==', targetUid),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    const followerIds = Array.from(
      new Set(
        snap.docs
          .map((d) => String(d.data().followerId ?? ''))
          .filter(Boolean)
      )
    );
    return hydrateProfilesByIds(followerIds);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `follows?followingId=${targetUid}`);
  }
}

/**
 * Loads the list of user profiles that `targetUid` follows.
 */
export async function fetchFollowingList(
  targetUid: string,
  maxResults = 100
): Promise<FirestoreUserProfile[]> {
  try {
    const q = query(
      collection(db, 'follows'),
      where('followerId', '==', targetUid),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    const followingIds = Array.from(
      new Set(
        snap.docs
          .map((d) => String(d.data().followingId ?? ''))
          .filter(Boolean)

      )
    );
    return hydrateProfilesByIds(followingIds);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `follows?followerId=${targetUid}`);
  }
}

/**
 * Real-time subscription to user profiles following `targetUid`.
 */
export function subscribeToFollowersList(
  targetUid: string,
  maxResults: number,
  onUpdate: (profiles: FirestoreUserProfile[]) => void,
  onError?: (error: unknown) => void
): () => void {
  let active = true;
  const q = query(
    collection(db, 'follows'),
    where('followingId', '==', targetUid),
    limit(maxResults)
  );
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const followerIds = Array.from(
        new Set(
          snapshot.docs
            .map((d) => String(d.data().followerId ?? ''))
            .filter(Boolean)
        )
      );
      void hydrateProfilesByIds(followerIds).then((profiles) => {
        if (active) onUpdate(profiles);
      });
    },
    (error) => {
      if (!active) return;
      try {
        handleFirestoreError(error, OperationType.LIST, `follows?followingId=${targetUid}`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
  return () => {
    active = false;
    unsub();
  };
}

/**
 * Real-time subscription to user profiles that `targetUid` follows.
 */
export function subscribeToFollowingList(
  targetUid: string,
  maxResults: number,
  onUpdate: (profiles: FirestoreUserProfile[]) => void,
  onError?: (error: unknown) => void
): () => void {
  let active = true;
  const q = query(
    collection(db, 'follows'),
    where('followerId', '==', targetUid),
    limit(maxResults)
  );
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const followingIds = Array.from(
        new Set(
          snapshot.docs
            .map((d) => String(d.data().followingId ?? ''))
            .filter(Boolean)
        )
      );
      void hydrateProfilesByIds(followingIds).then((profiles) => {
        if (active) onUpdate(profiles);
      });
    },
    (error) => {
      if (!active) return;
      try {
        handleFirestoreError(error, OperationType.LIST, `follows?followerId=${targetUid}`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
  return () => {
    active = false;
    unsub();
  };
}
