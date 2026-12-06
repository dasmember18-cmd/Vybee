import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { uploadBlobToCloudinary } from './cloudinaryUpload';
import {
  BIO_MAX,
  DISPLAY_NAME_MAX,
  EMAIL_MAX,
  normalizeUsername,
  PHOTO_URL_MAX,
  validateBio,
  validateDisplayName,
  validatePhotoUrl,
  validateUsername,
} from '../lib/validation';
import { AppPreferences, VybeUserProfile } from '../types/vybe';

export interface FirestoreUserProfile extends VybeUserProfile {
  photoURL: string;
}

export interface FirestorePrivateSettings {
  uid: string;
  email: string;
  messagePrivacy: 'everyone' | 'followers' | 'nobody';
  showOnlineStatus: boolean;
  notifyFollowers: boolean;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyMessages: boolean;
  notifyStoryReactions: boolean;
  updatedAt: number;
}

export function mapTimestampToMs(value: unknown): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return Date.now();
}

export function mapUserDoc(data: Record<string, unknown>): FirestoreUserProfile {
  return {
    uid: String(data.uid ?? ''),
    username: String(data.username ?? ''),
    displayName: String(data.displayName ?? ''),
    bio: String(data.bio ?? ''),
    photoURL: String(data.photoURL ?? ''),
    isPrivate: Boolean(data.isPrivate),
    followersCount: Number(data.followersCount ?? 0),
    followingCount: Number(data.followingCount ?? 0),
    postsCount: Number(data.postsCount ?? 0),
    createdAt: mapTimestampToMs(data.createdAt),
    updatedAt: mapTimestampToMs(data.updatedAt),
  };
}

export function mapPrivateSettingsDoc(data: Record<string, unknown>): AppPreferences {
  const messagePrivacy =
    data.messagePrivacy === 'everyone' ||
    data.messagePrivacy === 'followers' ||
    data.messagePrivacy === 'nobody'
      ? data.messagePrivacy
      : 'everyone';

  return {
    privateAccount: false,
    messagePrivacy,
    showOnlineStatus: Boolean(data.showOnlineStatus ?? true),
    notifications: {
      followers: Boolean(data.notifyFollowers ?? true),
      likes: Boolean(data.notifyLikes ?? true),
      comments: Boolean(data.notifyComments ?? true),
      messages: Boolean(data.notifyMessages ?? true),
      storyReactions: Boolean(data.notifyStoryReactions ?? true),
    },
  };
}

export async function checkUsernameAvailability(
  rawUsername: string,
  currentUsername?: string
): Promise<{ available: boolean; normalized: string; reason?: string }> {
  const normalized = normalizeUsername(rawUsername);
  const validationError = validateUsername(normalized);
  if (validationError) {
    return { available: false, normalized, reason: validationError };
  }
  if (currentUsername && normalized === currentUsername) {
    return { available: true, normalized };
  }

  const path = `usernames/${normalized}`;
  const docRef = doc(db, 'usernames', normalized);
  try {
    let snap;
    try {
      snap = await getDoc(docRef);
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
      const code =
        typeof firstErr === 'object' && firstErr !== null && 'code' in firstErr
          ? String((firstErr as { code?: unknown }).code)
          : '';
      if (code === 'unavailable' || msg.includes('offline')) {
        await new Promise((r) => setTimeout(r, 600));
        snap = await getDoc(docRef);
      } else {
        throw firstErr;
      }
    }
    return {
      available: !snap.exists(),
      normalized,
      reason: snap.exists() ? 'This username is already taken.' : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfileAndSettings(params: {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  photoURL: string;
  isPrivate: boolean;
  preferences: AppPreferences;
}): Promise<void> {
  const normalizedUsername = normalizeUsername(params.username);
  const usernameErr = validateUsername(normalizedUsername);
  if (usernameErr) throw new Error(usernameErr);

  const displayErr = validateDisplayName(params.displayName);
  if (displayErr) throw new Error(displayErr);

  const bioErr = validateBio(params.bio);
  if (bioErr) throw new Error(bioErr);

  const photoErr = validatePhotoUrl(params.photoURL);
  if (photoErr) throw new Error(photoErr);

  const availability = await checkUsernameAvailability(normalizedUsername);
  if (!availability.available) {
    throw new Error(availability.reason ?? 'Username is already taken.');
  }

  const batch = writeBatch(db);
  const userRef = doc(db, 'users', params.uid);
  const usernameRef = doc(db, 'usernames', normalizedUsername);
  const privateSettingsRef = doc(db, 'users', params.uid, 'private', 'settings');

  batch.set(usernameRef, {
    uid: params.uid,
    username: normalizedUsername,
    createdAt: serverTimestamp(),
  });

  batch.set(userRef, {
    uid: params.uid,
    username: normalizedUsername,
    displayName: params.displayName.trim().slice(0, DISPLAY_NAME_MAX),
    bio: params.bio.trim().slice(0, BIO_MAX),
    photoURL: params.photoURL.trim().slice(0, PHOTO_URL_MAX),
    isPrivate: Boolean(params.isPrivate),
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(privateSettingsRef, {
    uid: params.uid,
    email: params.email.trim().slice(0, EMAIL_MAX),
    messagePrivacy: params.preferences.messagePrivacy,
    showOnlineStatus: Boolean(params.preferences.showOnlineStatus),
    notifyFollowers: Boolean(params.preferences.notifications.followers),
    notifyLikes: Boolean(params.preferences.notifications.likes),
    notifyComments: Boolean(params.preferences.notifications.comments),
    notifyMessages: Boolean(params.preferences.notifications.messages),
    notifyStoryReactions: Boolean(params.preferences.notifications.storyReactions),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${params.uid}`);
  }
}

export async function updateUserProfile(params: {
  currentProfile: FirestoreUserProfile;
  username: string;
  displayName: string;
  bio: string;
  photoURL: string;
  isPrivate: boolean;
}): Promise<void> {
  const normalizedUsername = normalizeUsername(params.username);
  const usernameErr = validateUsername(normalizedUsername);
  if (usernameErr) throw new Error(usernameErr);

  const displayErr = validateDisplayName(params.displayName);
  if (displayErr) throw new Error(displayErr);

  const bioErr = validateBio(params.bio);
  if (bioErr) throw new Error(bioErr);

  const photoErr = validatePhotoUrl(params.photoURL);
  if (photoErr) throw new Error(photoErr);

  const userRef = doc(db, 'users', params.currentProfile.uid);
  const cleanDisplayName = params.displayName.trim().slice(0, DISPLAY_NAME_MAX);
  const cleanBio = params.bio.trim().slice(0, BIO_MAX);
  const cleanPhotoURL = params.photoURL.trim().slice(0, PHOTO_URL_MAX);

  if (normalizedUsername !== params.currentProfile.username) {
    const availability = await checkUsernameAvailability(
      normalizedUsername,
      params.currentProfile.username
    );
    if (!availability.available) {
      throw new Error(availability.reason ?? 'Username is already taken.');
    }

    const batch = writeBatch(db);
    const newUsernameRef = doc(db, 'usernames', normalizedUsername);
    const oldUsernameRef = doc(db, 'usernames', params.currentProfile.username);

    batch.set(newUsernameRef, {
      uid: params.currentProfile.uid,
      username: normalizedUsername,
      createdAt: serverTimestamp(),
    });
    batch.delete(oldUsernameRef);
    batch.update(userRef, {
      username: normalizedUsername,
      displayName: cleanDisplayName,
      bio: cleanBio,
      photoURL: cleanPhotoURL,
      isPrivate: Boolean(params.isPrivate),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${params.currentProfile.uid}`);
    }
    return;
  }

  try {
    await updateDoc(userRef, {
      displayName: cleanDisplayName,
      bio: cleanBio,
      photoURL: cleanPhotoURL,
      isPrivate: Boolean(params.isPrivate),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.currentProfile.uid}`);
  }
}

export async function savePrivateSettings(params: {
  uid: string;
  email: string;
  preferences: AppPreferences;
  isPrivateAccount: boolean;
  hasExistingProfile: boolean;
}): Promise<void> {
  if (!params.hasExistingProfile) return;

  const settingsRef = doc(db, 'users', params.uid, 'private', 'settings');
  const userRef = doc(db, 'users', params.uid);

  const payload = {
    uid: params.uid,
    email: params.email.trim().slice(0, EMAIL_MAX),
    messagePrivacy: params.preferences.messagePrivacy,
    showOnlineStatus: Boolean(params.preferences.showOnlineStatus),
    notifyFollowers: Boolean(params.preferences.notifications.followers),
    notifyLikes: Boolean(params.preferences.notifications.likes),
    notifyComments: Boolean(params.preferences.notifications.comments),
    notifyMessages: Boolean(params.preferences.notifications.messages),
    notifyStoryReactions: Boolean(params.preferences.notifications.storyReactions),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(settingsRef, payload);
    await updateDoc(userRef, {
      isPrivate: Boolean(params.isPrivateAccount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}/private/settings`);
  }
}

export async function fetchPublicProfiles(maxResults = 50): Promise<FirestoreUserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, path),
      where('isPrivate', '==', false),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUserDoc(d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserProfileById(uid: string): Promise<FirestoreUserProfile | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return mapUserDoc(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * Searches public profiles and performs an exact /usernames/{handle} lookup
 * so any registered user can be found by @username even in large directories.
 */
export async function searchPublicProfiles(
  rawQuery: string,
  maxDirectoryResults = 60
): Promise<FirestoreUserProfile[]> {
  const cleaned = rawQuery.trim().toLowerCase().replace(/^@+/, '');
  const directory = await fetchPublicProfiles(maxDirectoryResults);

  let exactUser: FirestoreUserProfile | null = null;
  if (cleaned.length >= 3 && /^[a-z0-9_]{3,24}$/.test(cleaned)) {
    try {
      const claimSnap = await getDoc(doc(db, 'usernames', cleaned));
      if (claimSnap.exists()) {
        const uid = String(claimSnap.data().uid ?? '');
        if (uid) {
          exactUser = await fetchUserProfileById(uid);
        }
      }
    } catch {
      // Ignore inaccessible or private account lookup errors
    }
  }

  const byUid = new Map<string, FirestoreUserProfile>();
  if (exactUser) {
    byUid.set(exactUser.uid, exactUser);
  }
  for (const user of directory) {
    if (!byUid.has(user.uid)) {
      byUid.set(user.uid, user);
    }
  }

  const combined = Array.from(byUid.values());
  if (!cleaned) return combined;

  return combined.filter(
    (u) =>
      u.username.toLowerCase().includes(cleaned) ||
      u.displayName.toLowerCase().includes(cleaned) ||
      u.bio.toLowerCase().includes(cleaned)
  );
}

/**
 * Compresses an avatar image client-side into a crisp square JPEG (<= 512px)
 * and uploads it directly to Firebase Storage at avatars/{uid}/avatar_{timestamp}.jpg.
 */
async function compressAvatarToJpeg(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPG, PNG, or WebP image.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is too large. Please select an image under 15 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const targetSize = Math.min(512, side);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable in browser.');

    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.86)
    );
    if (!blob) throw new Error('Failed to encode compressed profile photo.');
    if (blob.size > 5 * 1024 * 1024) {
      throw new Error('Compressed avatar exceeds the 5 MB limit.');
    }
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadProfileAvatar(params: {
  uid: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<string> {
  const jpegBlob = await compressAvatarToJpeg(params.file);
  const uploaded = await uploadBlobToCloudinary({
    uid: params.uid,
    purpose: 'avatar',
    resourceType: 'image',
    blob: jpegBlob,
    mimeType: 'image/jpeg',
    onProgress: params.onProgress,
  });
  return uploaded.secureUrl;
}
