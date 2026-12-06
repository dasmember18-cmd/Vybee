import {
  collection,
  deleteDoc,
  doc,
  DocumentSnapshot,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { uploadBlobToCloudinary } from './cloudinaryUpload';
import {
  COMMENT_TEXT_MAX,
  DISPLAY_NAME_MAX,
  PHOTO_URL_MAX,
  POST_CAPTION_MAX,
  POST_MEDIA_MAX,
  sanitizePostHashtags,
  validateCommentText,
  validatePostCaption,
} from '../lib/validation';
import {
  FirestoreComment,
  FirestorePost,
  PostVisibility,
} from '../types/vybe';
import { createMetadataNotification } from './notificationService';
import { FirestoreUserProfile, mapTimestampToMs } from './userService';

/**
 * Generates a reverse-timestamp prefixed document ID so Firestore's default
 * ascending `__name__` index naturally yields newest-first ordering with
 * zero composite indexes required for filtered paginated queries.
 */
export function generateReversePostId(): string {
  const inverted = String(Math.max(0, 9999999999999 - Date.now())).padStart(13, '0');
  const suffix = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6).padEnd(6, '0');
  return `p_${inverted}_${suffix}`;
}

export function generateCommentId(): string {
  const ts = String(Date.now()).padStart(13, '0');
  const suffix = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6).padEnd(6, '0');
  return `c_${ts}_${suffix}`;
}

export function mapPostDoc(data: Record<string, unknown>, fallbackId = ''): FirestorePost {
  const rawUrls = Array.isArray(data.mediaUrls) ? data.mediaUrls.map(String) : [];
  const rawTypes = Array.isArray(data.mediaTypes)
    ? data.mediaTypes.map((t) => (t === 'video' ? 'video' : 'image') as 'image' | 'video')
    : rawUrls.map(() => 'image' as const);
  const rawTags = Array.isArray(data.hashtags) ? data.hashtags.map(String) : [];

  return {
    id: String(data.id ?? fallbackId),
    authorId: String(data.authorId ?? ''),
    authorUsername: String(data.authorUsername ?? ''),
    authorDisplayName: String(data.authorDisplayName ?? ''),
    authorPhotoURL: String(data.authorPhotoURL ?? ''),
    visibility: data.visibility === 'private' ? 'private' : 'public',
    mediaUrls: rawUrls,
    mediaTypes: rawTypes,
    caption: String(data.caption ?? ''),
    hashtags: rawTags,
    likesCount: Number(data.likesCount ?? 0),
    commentsCount: Number(data.commentsCount ?? 0),
    createdAt: mapTimestampToMs(data.createdAt),
    updatedAt: mapTimestampToMs(data.updatedAt),
  };
}

export function mapCommentDoc(data: Record<string, unknown>, fallbackId = ''): FirestoreComment {
  return {
    id: String(data.id ?? fallbackId),
    postId: String(data.postId ?? ''),
    authorId: String(data.authorId ?? ''),
    authorUsername: String(data.authorUsername ?? ''),
    authorDisplayName: String(data.authorDisplayName ?? ''),
    authorPhotoURL: String(data.authorPhotoURL ?? ''),
    text: String(data.text ?? ''),
    parentCommentId: String(data.parentCommentId ?? ''),
    createdAt: mapTimestampToMs(data.createdAt),
  };
}

/**
 * Uploads a single optimized image Blob or video File directly to Cloudinary
 * using an authenticated short-lived signature from `/api/media/sign`.
 */
export async function uploadPostMediaFile(params: {
  uid: string;
  postId: string;
  index: number;
  blob: Blob;
  mimeType: string;
  kind: 'image' | 'video';
  skipPreflight?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<string> {
  const contentType =
    params.mimeType || (params.kind === 'video' ? 'video/mp4' : 'image/jpeg');
  const uploaded = await uploadBlobToCloudinary({
    uid: params.uid,
    purpose: 'post',
    resourceType: params.kind,
    targetId: params.postId,
    index: params.index,
    blob: params.blob,
    mimeType: contentType,
    skipPreflight: params.skipPreflight,
    onProgress: params.onProgress,
  });
  return uploaded.secureUrl;
}

/**
 * Atomically publishes a post document and increments the author's postsCount.
 */
export async function publishPostDocument(params: {
  postId: string;
  authorProfile: FirestoreUserProfile;
  mediaUrls: string[];
  mediaTypes: Array<'image' | 'video'>;
  caption: string;
  hashtags: string[];
  visibility: PostVisibility;
}): Promise<void> {
  if (params.mediaUrls.length < 1 || params.mediaUrls.length > POST_MEDIA_MAX) {
    throw new Error(`Posts must contain between 1 and ${POST_MEDIA_MAX} media items.`);
  }
  if (!params.mediaUrls.every((url) => typeof url === 'string' && url.startsWith('https://'))) {
    throw new Error('Uploaded post media URLs must use HTTPS.');
  }
  const captionError = validatePostCaption(params.caption);
  if (captionError) throw new Error(captionError);

  const cleanHashtags = sanitizePostHashtags(params.hashtags);
  const postRef = doc(db, 'posts', params.postId);
  const userRef = doc(db, 'users', params.authorProfile.uid);
  const safeDisplayName =
    (params.authorProfile.displayName.trim() || params.authorProfile.username).slice(
      0,
      DISPLAY_NAME_MAX
    );
  const rawPhoto = (params.authorProfile.photoURL ?? '').trim().slice(0, PHOTO_URL_MAX);
  const safePhotoURL = rawPhoto.startsWith('https://') ? rawPhoto : '';

  const batch = writeBatch(db);
  batch.set(postRef, {
    id: params.postId,
    authorId: params.authorProfile.uid,
    authorUsername: params.authorProfile.username,
    authorDisplayName: safeDisplayName,
    authorPhotoURL: safePhotoURL,
    visibility: params.visibility,
    mediaUrls: params.mediaUrls,
    mediaTypes: params.mediaTypes,
    caption: params.caption.trim().slice(0, POST_CAPTION_MAX),
    hashtags: cleanHashtags,
    likesCount: 0,
    commentsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(userRef, {
    postsCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${params.postId}`);
  }
}

/**
 * Atomically deletes the author's own post and decrements their postsCount.
 */
export async function deleteOwnPost(post: FirestorePost): Promise<void> {
  const postRef = doc(db, 'posts', post.id);
  const userRef = doc(db, 'users', post.authorId);

  const batch = writeBatch(db);
  batch.delete(postRef);
  batch.update(userRef, {
    postsCount: increment(-1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
  }
}

/**
 * Real-time subscription to the public feed (newest first via reverse-timestamp IDs).
 */
export function subscribeToPublicFeed(
  pageSize: number,
  onUpdate: (posts: FirestorePost[], lastDoc: DocumentSnapshot | null, hasMore: boolean) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(
    collection(db, 'posts'),
    where('visibility', '==', 'public'),
    limit(pageSize)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const posts = snapshot.docs.map((d) => mapPostDoc(d.data() as Record<string, unknown>, d.id));
      const lastDoc = snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
      onUpdate(posts, lastDoc, snapshot.docs.length === pageSize);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'posts');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped.message : 'Unable to load feed.');
      }
    }
  );
}

/**
 * Loads the next page of public posts using a Firestore DocumentSnapshot cursor.
 */
export async function fetchMorePublicPosts(
  lastDoc: DocumentSnapshot,
  pageSize = 10
): Promise<{ posts: FirestorePost[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  try {
    const q = query(
      collection(db, 'posts'),
      where('visibility', '==', 'public'),
      startAfter(lastDoc),
      limit(pageSize)
    );
    const snap = await getDocs(q);
    const posts = snap.docs.map((d) => mapPostDoc(d.data() as Record<string, unknown>, d.id));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      posts,
      lastDoc: nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

/**
 * Real-time subscription to a single user's posts (used in ProfileView and PublicProfileView).
 */
export function subscribeToUserPosts(
  authorId: string,
  viewerUid: string | undefined,
  pageSize: number,
  onUpdate: (posts: FirestorePost[]) => void,
  onError?: (message: string) => void
): () => void {
  const isOwner = Boolean(viewerUid && viewerUid === authorId);
  const q = isOwner
    ? query(collection(db, 'posts'), where('authorId', '==', authorId), limit(pageSize))
    : query(
        collection(db, 'posts'),
        where('authorId', '==', authorId),
        where('visibility', '==', 'public'),
        limit(pageSize)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const posts = snapshot.docs
        .map((d) => mapPostDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(posts);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `posts?authorId=${authorId}`);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped.message : 'Unable to load user posts.');
      }
    }
  );
}

/**
 * Fetches a single post document by ID (used for shared post links).
 */
export async function fetchPostById(postId: string): Promise<FirestorePost | null> {
  if (!postId) return null;
  try {
    const snap = await getDoc(doc(db, 'posts', postId));
    if (!snap.exists()) return null;
    return mapPostDoc(snap.data() as Record<string, unknown>, snap.id);
  } catch {
    return null;
  }
}

/**
 * Fetches individual post documents by ID (used for Profile -> Saved Posts tab).
 * Silently omits posts that have been deleted by their author.
 */
export async function fetchPostsByIds(postIds: string[]): Promise<FirestorePost[]> {
  if (postIds.length === 0) return [];
  const results = await Promise.all(
    postIds.map(async (id) => {
      try {
        const snap = await getDoc(doc(db, 'posts', id));
        if (!snap.exists()) return null;
        return mapPostDoc(snap.data() as Record<string, unknown>, snap.id);
      } catch {
        return null;
      }
    })
  );
  return results
    .filter((item): item is FirestorePost => item !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Checks if the current user has liked a specific post.
 */
export function subscribeToPostLikeStatus(
  postId: string,
  uid: string,
  onUpdate: (liked: boolean) => void
): () => void {
  const likeRef = doc(db, 'posts', postId, 'likes', uid);
  return onSnapshot(
    likeRef,
    (snap) => {
      onUpdate(snap.exists());
    },
    () => {
      // Non-fatal fallback
    }
  );
}

/**
 * Atomically toggles a like on a post (creates/deletes /posts/{postId}/likes/{uid}
 * and updates /posts/{postId}.likesCount in one batch).
 */
export async function toggleLikePost(
  postId: string,
  uid: string,
  currentlyLiked: boolean,
  notifyContext?: {
    actorProfile: FirestoreUserProfile;
    postAuthorId: string;
  }
): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const likeRef = doc(db, 'posts', postId, 'likes', uid);
  const batch = writeBatch(db);

  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(postRef, {
      likesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(likeRef, {
      userId: uid,
      postId,
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    if (!currentlyLiked && notifyContext && notifyContext.postAuthorId !== uid) {
      void createMetadataNotification({
        recipientId: notifyContext.postAuthorId,
        actor: notifyContext.actorProfile,
        type: 'like',
        messageId: postId,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlyLiked ? OperationType.DELETE : OperationType.CREATE,
      `posts/${postId}/likes/${uid}`
    );
  }
}

/**
 * Real-time subscription to comments & threaded replies on a post.
 */
export function subscribeToPostComments(
  postId: string,
  onUpdate: (comments: FirestoreComment[]) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(
    collection(db, 'posts', postId, 'comments'),
    where('postId', '==', postId),
    limit(150)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const comments = snapshot.docs
        .map((d) => mapCommentDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => a.createdAt - b.createdAt);
      onUpdate(comments);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped.message : 'Unable to load comments.');
      }
    }
  );
}

/**
 * Atomically posts a comment or threaded reply and increments the post's commentsCount.
 */
export async function addPostComment(params: {
  postId: string;
  authorProfile: FirestoreUserProfile;
  text: string;
  parentCommentId?: string;
  postAuthorId?: string;
}): Promise<string> {
  const err = validateCommentText(params.text);
  if (err) throw new Error(err);

  const commentId = generateCommentId();
  const commentRef = doc(db, 'posts', params.postId, 'comments', commentId);
  const postRef = doc(db, 'posts', params.postId);

  const batch = writeBatch(db);
  batch.set(commentRef, {
    id: commentId,
    postId: params.postId,
    authorId: params.authorProfile.uid,
    authorUsername: params.authorProfile.username,
    authorDisplayName: params.authorProfile.displayName.trim().slice(0, DISPLAY_NAME_MAX),
    authorPhotoURL: (params.authorProfile.photoURL ?? '').trim().slice(0, PHOTO_URL_MAX),
    text: params.text.trim().slice(0, COMMENT_TEXT_MAX),
    parentCommentId: params.parentCommentId ?? '',
    createdAt: serverTimestamp(),
  });
  batch.update(postRef, {
    commentsCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    if (params.postAuthorId && params.postAuthorId !== params.authorProfile.uid) {
      void createMetadataNotification({
        recipientId: params.postAuthorId,
        actor: params.authorProfile,
        type: 'comment',
        messageId: params.postId,
      });
    }
    return commentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `posts/${params.postId}/comments/${commentId}`);
  }
}

/**
 * Atomically deletes the author's own comment and decrements the post's commentsCount.
 */
export async function deleteOwnComment(postId: string, commentId: string): Promise<void> {
  const commentRef = doc(db, 'posts', postId, 'comments', commentId);
  const postRef = doc(db, 'posts', postId);

  const batch = writeBatch(db);
  batch.delete(commentRef);
  batch.update(postRef, {
    commentsCount: increment(-1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posts/${postId}/comments/${commentId}`);
  }
}

/**
 * Saves or unsaves a post bookmark under /users/{uid}/savedPosts/{postId}.
 */
export async function toggleSavePost(
  uid: string,
  postId: string,
  currentlySaved: boolean
): Promise<void> {
  const savedRef = doc(db, 'users', uid, 'savedPosts', postId);

  try {
    if (currentlySaved) {
      await deleteDoc(savedRef);
    } else {
      await setDoc(savedRef, {
        userId: uid,
        postId,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlySaved ? OperationType.DELETE : OperationType.CREATE,
      `users/${uid}/savedPosts/${postId}`
    );
  }
}
