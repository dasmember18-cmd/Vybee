import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { getSyncedServerNowMs, uploadBlobToCloudinary } from './cloudinaryUpload';
import {
  DISPLAY_NAME_MAX,
  PHOTO_URL_MAX,
  STORY_CAPTION_MAX,
  STORY_TTL_MS,
  validateStoryCaption,
} from '../lib/validation';
import { PostVisibility, StoryViewerRecord, VybeStoryRecord } from '../types/vybe';
import { FirestoreUserProfile, mapTimestampToMs } from './userService';

export function generateReverseStoryId(): string {
  const inverted = String(Math.max(0, 9999999999999 - Date.now())).padStart(13, '0');
  const suffix = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6).padEnd(6, '0');
  return `s_${inverted}_${suffix}`;
}

export function mapStoryDoc(data: Record<string, unknown>, fallbackId = ''): VybeStoryRecord {
  const createdAt = mapTimestampToMs(data.createdAt);
  const rawExpires = Number(data.expiresAtMs ?? 0);
  return {
    id: String(data.id ?? fallbackId),
    authorId: String(data.authorId ?? ''),
    authorUsername: String(data.authorUsername ?? ''),
    authorDisplayName: String(data.authorDisplayName ?? ''),
    authorPhotoURL: String(data.authorPhotoURL ?? ''),
    visibility: data.visibility === 'private' ? 'private' : 'public',
    mediaUrl: String(data.mediaUrl ?? ''),
    mediaType: data.mediaType === 'video' ? 'video' : 'image',
    caption: String(data.caption ?? ''),
    viewsCount: Number(data.viewsCount ?? 0),
    createdAt,
    expiresAtMs: rawExpires > 0 ? rawExpires : createdAt + STORY_TTL_MS,
  };
}

export function mapStoryViewerDoc(data: Record<string, unknown>, fallbackId = ''): StoryViewerRecord {
  return {
    viewerId: String(data.viewerId ?? fallbackId),
    storyId: String(data.storyId ?? ''),
    storyAuthorId: String(data.storyAuthorId ?? ''),
    viewerUsername: String(data.viewerUsername ?? ''),
    viewerDisplayName: String(data.viewerDisplayName ?? ''),
    viewerPhotoURL: String(data.viewerPhotoURL ?? ''),
    viewedAt: mapTimestampToMs(data.viewedAt),
  };
}

export async function uploadStoryMediaFile(params: {
  uid: string;
  storyId: string;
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
    purpose: 'story',
    resourceType: params.kind,
    targetId: params.storyId,
    blob: params.blob,
    mimeType: contentType,
    skipPreflight: params.skipPreflight,
    onProgress: params.onProgress,
  });
  return uploaded.secureUrl;
}

export async function publishStoryDocument(params: {
  storyId: string;
  authorProfile: FirestoreUserProfile;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  visibility?: PostVisibility;
}): Promise<void> {
  const captionErr = validateStoryCaption(params.caption);
  if (captionErr) throw new Error(captionErr);
  if (!params.mediaUrl || !params.mediaUrl.startsWith('https://')) {
    throw new Error('Uploaded story media URL must use HTTPS.');
  }

  const storyRef = doc(db, 'stories', params.storyId);
  const visibility: PostVisibility =
    params.visibility ?? (params.authorProfile.isPrivate ? 'private' : 'public');
  const safeDisplayName =
    (params.authorProfile.displayName.trim() || params.authorProfile.username).slice(
      0,
      DISPLAY_NAME_MAX
    );
  const rawPhoto = (params.authorProfile.photoURL ?? '').trim().slice(0, PHOTO_URL_MAX);
  const safePhotoURL = rawPhoto.startsWith('https://') ? rawPhoto : '';

  try {
    await setDoc(storyRef, {
      id: params.storyId,
      authorId: params.authorProfile.uid,
      authorUsername: params.authorProfile.username,
      authorDisplayName: safeDisplayName,
      authorPhotoURL: safePhotoURL,
      visibility,
      mediaUrl: params.mediaUrl,
      mediaType: params.mediaType,
      caption: params.caption.trim().slice(0, STORY_CAPTION_MAX),
      viewsCount: 0,
      createdAt: serverTimestamp(),
      expiresAtMs: getSyncedServerNowMs() + STORY_TTL_MS,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `stories/${params.storyId}`);
  }
}

export async function deleteOwnStory(story: Pick<VybeStoryRecord, 'id' | 'mediaUrl'>): Promise<void> {
  try {
    await deleteDoc(doc(db, 'stories', story.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stories/${story.id}`);
  }
}

function cleanupExpiredOwnStories(stories: VybeStoryRecord[], myUid?: string): void {
  if (!myUid) return;
  const now = Date.now();
  const expiredMine = stories.filter((s) => s.authorId === myUid && s.expiresAtMs <= now);
  if (expiredMine.length === 0) return;
  expiredMine.forEach((s) => {
    void deleteOwnStory(s).catch(() => {});
  });
}

/**
 * Subscribes to active (<24h) public stories and automatically prunes expired ones every 30s.
 */
export function subscribeToActivePublicStories(
  myUid: string | undefined,
  onUpdate: (stories: VybeStoryRecord[]) => void,
  onError?: (message: string) => void
): () => void {
  const q = query(collection(db, 'stories'), where('visibility', '==', 'public'), limit(100));
  let latestStories: VybeStoryRecord[] = [];

  const emitActive = () => {
    const now = Date.now();
    const active = latestStories
      .filter((s) => s.expiresAtMs > now)
      .sort((a, b) => a.createdAt - b.createdAt);
    onUpdate(active);
  };

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      latestStories = snapshot.docs.map((d) => mapStoryDoc(d.data() as Record<string, unknown>, d.id));
      cleanupExpiredOwnStories(latestStories, myUid);
      emitActive();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'stories');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped.message : 'Unable to load stories.');
      }
    }
  );

  const expiryTimer = window.setInterval(emitActive, 30_000);
  return () => {
    window.clearInterval(expiryTimer);
    unsub();
  };
}

/**
 * Subscribes to active (<24h) stories for a specific user (self or public profile).
 */
export function subscribeToUserActiveStories(
  authorId: string,
  viewerUid: string | undefined,
  onUpdate: (stories: VybeStoryRecord[]) => void
): () => void {
  const isSelf = Boolean(viewerUid && viewerUid === authorId);
  const q = isSelf
    ? query(collection(db, 'stories'), where('authorId', '==', authorId), limit(30))
    : query(
        collection(db, 'stories'),
        where('authorId', '==', authorId),
        where('visibility', '==', 'public'),
        limit(30)
      );

  let latestStories: VybeStoryRecord[] = [];

  const emitActive = () => {
    const now = Date.now();
    onUpdate(
      latestStories
        .filter((s) => s.expiresAtMs > now)
        .sort((a, b) => a.createdAt - b.createdAt)
    );
  };

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      latestStories = snapshot.docs.map((d) => mapStoryDoc(d.data() as Record<string, unknown>, d.id));
      if (isSelf) {
        cleanupExpiredOwnStories(latestStories, viewerUid);
      }
      emitActive();
    },
    () => {
      onUpdate([]);
    }
  );

  const expiryTimer = window.setInterval(emitActive, 30_000);
  return () => {
    window.clearInterval(expiryTimer);
    unsub();
  };
}

/**
 * Records a unique view for a non-author user on an active story atomically.
 */
export async function recordStoryView(params: {
  story: VybeStoryRecord;
  viewerProfile: FirestoreUserProfile;
}): Promise<boolean> {
  const { story, viewerProfile } = params;
  if (!story.id || !viewerProfile.uid) return false;
  if (story.authorId === viewerProfile.uid) return false;
  if (story.expiresAtMs <= Date.now()) return false;

  const viewRef = doc(db, 'stories', story.id, 'views', viewerProfile.uid);
  const storyRef = doc(db, 'stories', story.id);

  try {
    const existingSnap = await getDoc(viewRef);
    if (existingSnap.exists()) return false;

    const batch = writeBatch(db);
    batch.set(viewRef, {
      viewerId: viewerProfile.uid,
      storyId: story.id,
      storyAuthorId: story.authorId,
      viewerUsername: viewerProfile.username,
      viewerDisplayName: viewerProfile.displayName.trim().slice(0, DISPLAY_NAME_MAX),
      viewerPhotoURL: (viewerProfile.photoURL ?? '').trim().slice(0, PHOTO_URL_MAX),
      viewedAt: serverTimestamp(),
    });
    batch.update(storyRef, {
      viewsCount: increment(1),
    });

    await batch.commit();
    return true;
  } catch (error) {
    try {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `stories/${story.id}/views/${viewerProfile.uid}`
      );
    } catch {
      // Non-fatal if story just expired or already viewed
    }
    return false;
  }
}

/**
 * Checks which of the provided story IDs have already been viewed by `myUid`.
 */
export async function fetchViewedStoryIdSet(
  storyIds: string[],
  myUid: string
): Promise<Set<string>> {
  if (!myUid || storyIds.length === 0) return new Set();
  const entries = await Promise.all(
    storyIds.map(async (id) => {
      try {
        const snap = await getDoc(doc(db, 'stories', id, 'views', myUid));
        return snap.exists() ? id : null;
      } catch {
        return null;
      }
    })
  );
  return new Set(entries.filter((id): id is string => id !== null));
}

/**
 * Subscribes in real time to the viewer list of a story owned by `authorUid`.
 */
export function subscribeToStoryViewers(
  storyId: string,
  authorUid: string,
  onUpdate: (viewers: StoryViewerRecord[]) => void
): () => void {
  const q = query(
    collection(db, 'stories', storyId, 'views'),
    where('storyAuthorId', '==', authorUid),
    limit(200)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapStoryViewerDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.viewedAt - a.viewedAt);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `stories/${storyId}/views`);
      } catch {
        // Handled via error log
      }
    }
  );
}
