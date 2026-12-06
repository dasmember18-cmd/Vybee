import { auth, FIREBASE_CONSOLE_AUTH_URL } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return `Email/Password sign-in is not yet enabled in your Firebase Console. Enable it under Authentication → Sign-in method (${FIREBASE_CONSOLE_AUTH_URL}) or use Google Sign-In.`;
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters with letters and numbers.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In popup was closed before finishing.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup is already open. Please finish or close it and try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase. Check your internet connection.';
    case 'auth/unauthorized-domain':
      return 'This preview domain is not authorized in Firebase Auth settings.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please try again.';
  }
}


export function extractReadableFirestoreError(
  error: unknown,
  fallback = 'Something went wrong while accessing Cloud Firestore.'
): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!raw) return fallback;

  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Plain error string
  }

  return raw;
}

export function formatMediaUploadError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code === 'CLOUDINARY_NOT_CONFIGURED' || code === 'media/not-configured') {
    return 'Cloudinary media storage is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your server environment secrets, then retry.';
  }
  if (code === 'CLOUDINARY_PERMISSION_DENIED' || code === 'media/cloudinary-forbidden') {
    const raw = extractReadableFirestoreError(error, '');
    return (
      raw ||
      'Cloudinary rejected the upload (HTTP 403: missing "create" permission). Update CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in AI Studio Secrets to use your Cloudinary Root API Key (or grant the key upload/create role permissions in Cloudinary Role Management).'
    );
  }
  if (code === 'CLOUDINARY_INVALID_CREDENTIALS' || code === 'media/cloudinary-auth') {
    const raw = extractReadableFirestoreError(error, '');
    return (
      raw ||
      'Cloudinary rejected the upload signature or API key. Check that CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET match the same Cloudinary product environment.'
    );
  }
  if (code === 'media/cloudinary-not-found') {
    const raw = extractReadableFirestoreError(error, '');
    return (
      raw ||
      'Cloudinary cloud environment was not found. Double-check CLOUDINARY_CLOUD_NAME in AI Studio Secrets.'
    );
  }
  if (code === 'media/unauthenticated' || code === 'storage/unauthenticated') {
    return 'Your session expired or email is not verified. Please sign in with a verified account and retry.';
  }
  if (code === 'media/offline') {
    return 'You appear to be offline. Reconnect to the internet and tap Retry.';
  }
  if (code === 'media/timeout') {
    return 'Media upload timed out while sending to Cloudinary. Check your connection and tap Retry.';
  }

  const readable = extractReadableFirestoreError(
    error,
    'Could not upload media to Cloudinary. Please check your connection and try again.'
  );

  if (
    readable.toLowerCase().includes('missing permissions') ||
    readable.includes('actions=["create"]')
  ) {
    return `Cloudinary rejected the upload (HTTP 403: missing "create" upload permission). Ensure CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in AI Studio Secrets use your Cloudinary Root API Key (or assign a role with create/upload permission in Cloudinary Role Management). Details: ${readable}`;
  }

  return readable;
}

