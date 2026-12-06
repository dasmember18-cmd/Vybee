import { auth } from '../lib/firebase';

export class CodedMediaUploadError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CodedMediaUploadError';
    this.code = code;
  }
}

export type CloudinaryPurpose = 'post' | 'story' | 'avatar' | 'voice';
export type CloudinaryResourceType = 'image' | 'video';

export interface CloudinaryStatusResponse {
  cloudinaryConfigured: boolean;
  serverTimeMs?: number;
  maxImageBytes?: number;
  maxVideoBytes?: number;
  maxVoiceBytes?: number;
}

let serverClockOffsetMs = 0;

function recordServerTime(serverTimeMs: unknown): void {
  if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs) && serverTimeMs > 0) {
    serverClockOffsetMs = serverTimeMs - Date.now();
  }
}

export function getSyncedServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

interface SignedCloudinaryParams {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: CloudinaryResourceType;
  serverTimeMs?: number;
  uploadUrl: string;
}

export interface CloudinaryUploadResult {
  secureUrl: string;
  mimeType: string;
  bytes: number;
}

const STALL_TIMEOUT_MS = 45_000;

function resolveUploadExtension(mimeType: string, resourceType: CloudinaryResourceType): string {
  const lower = mimeType.toLowerCase();
  if (resourceType === 'image') {
    if (lower.includes('png')) return 'png';
    if (lower.includes('webp')) return 'webp';
    return 'jpg';
  }
  if (lower.includes('audio')) {
    if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
    if (lower.includes('ogg')) return 'ogg';
    if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
    if (lower.includes('wav')) return 'wav';
    return 'webm';
  }
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('quicktime')) return 'mov';
  return 'mp4';
}

function classifyCloudinaryFailure(status: number, rawMessage?: string): CodedMediaUploadError {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (
    status === 403 ||
    lower.includes('missing permissions') ||
    lower.includes('actions=["create"]') ||
    lower.includes('request forbidden')
  ) {
    return new CodedMediaUploadError(
      'media/cloudinary-forbidden',
      `Cloudinary rejected the upload (HTTP 403: missing "create" upload permission). In Cloudinary Console -> API Keys, ensure CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in AI Studio Secrets belong to your Root API Key (or a key with an upload/create role in Role Management), then restart the app server.${msg ? ` Details: ${msg}` : ''}`
    );
  }

  if (
    status === 401 ||
    lower.includes('invalid signature') ||
    lower.includes('unknown api_key') ||
    lower.includes('api_key')
  ) {
    return new CodedMediaUploadError(
      'media/cloudinary-auth',
      `Cloudinary authentication failed (HTTP ${status}). Verify CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET all come from the same Cloudinary product environment.${msg ? ` Details: ${msg}` : ''}`
    );
  }

  if (status === 404 || lower.includes('cloud_name') || lower.includes('not found')) {
    return new CodedMediaUploadError(
      'media/cloudinary-not-found',
      `Cloudinary cloud environment was not found (HTTP ${status}). Double-check CLOUDINARY_CLOUD_NAME in AI Studio Secrets.${msg ? ` Details: ${msg}` : ''}`
    );
  }

  if (status === 413 || lower.includes('file size too large')) {
    return new CodedMediaUploadError(
      'media/upload-failed',
      'Selected media file exceeds Cloudinary size limits. Try a smaller photo or video.'
    );
  }

  if (status === 420 || status === 429) {
    return new CodedMediaUploadError(
      'media/upload-failed',
      'Cloudinary rate limit or storage quota was reached. Please wait a moment and try again.'
    );
  }

  return new CodedMediaUploadError(
    'media/upload-failed',
    msg || `Cloudinary upload failed (HTTP ${status}).`
  );
}

export async function fetchCloudinaryMediaStatus(): Promise<CloudinaryStatusResponse> {
  const res = await fetch('/api/media/status', { cache: 'no-store' });
  if (!res.ok) {
    return { cloudinaryConfigured: false };
  }
  const data = (await res.json()) as Partial<CloudinaryStatusResponse>;
  recordServerTime(data.serverTimeMs);
  return {
    cloudinaryConfigured: Boolean(data.cloudinaryConfigured),
    serverTimeMs: data.serverTimeMs,
    maxImageBytes: data.maxImageBytes,
    maxVideoBytes: data.maxVideoBytes,
    maxVoiceBytes: data.maxVoiceBytes,
  };
}

/**
 * Verifies live Firebase Auth, email verification, connectivity, Cloudinary server config,
 * and upload permissions before starting file transfers.
 */
export async function prepareCloudinaryUploadSession(expectedUid: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== expectedUid) {
    throw new CodedMediaUploadError(
      'media/unauthenticated',
      'You must be signed in before uploading media.'
    );
  }

  try {
    await currentUser.reload();
  } catch {
    // Non-fatal; getIdToken(true) below catches offline errors cleanly
  }

  if (!currentUser.emailVerified) {
    throw new CodedMediaUploadError(
      'media/unauthenticated',
      'Please verify your email address before uploading media.'
    );
  }

  let idToken = '';
  try {
    idToken = await currentUser.getIdToken(true);
  } catch {
    throw new CodedMediaUploadError(
      'media/unauthenticated',
      'Could not refresh your authentication token. Please check your connection and try again.'
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new CodedMediaUploadError(
      'media/offline',
      'You appear to be offline. Reconnect to the internet and tap Retry.'
    );
  }

  const status = await fetchCloudinaryMediaStatus();
  if (!status.cloudinaryConfigured) {
    throw new CodedMediaUploadError(
      'media/not-configured',
      'Cloudinary media storage is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your server environment secrets, then retry.'
    );
  }

  // Preflight Cloudinary upload permissions so 403 / credential issues are caught cleanly before transfer
  try {
    const verifyRes = await fetch('/api/media/verify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
    });
    const verifyPayload = (await verifyRes.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      error?: string;
      serverTimeMs?: number;
    };
    recordServerTime(verifyPayload.serverTimeMs);

    if (!verifyRes.ok || verifyPayload.ok === false) {
      if (verifyPayload.code === 'CLOUDINARY_NOT_CONFIGURED') {
        throw new CodedMediaUploadError(
          'media/not-configured',
          verifyPayload.error || 'Cloudinary media storage is not configured.'
        );
      }
      if (verifyPayload.code === 'CLOUDINARY_PERMISSION_DENIED' || verifyRes.status === 403) {
        throw classifyCloudinaryFailure(403, verifyPayload.error);
      }
      if (verifyPayload.code === 'CLOUDINARY_INVALID_CREDENTIALS' || verifyRes.status === 401) {
        throw classifyCloudinaryFailure(401, verifyPayload.error);
      }
      if (verifyRes.status >= 400 && verifyPayload.error) {
        throw classifyCloudinaryFailure(verifyRes.status, verifyPayload.error);
      }
    }
  } catch (err) {
    if (err instanceof CodedMediaUploadError) {
      throw err;
    }
    // Transient network error on verify falls through to actual sign + upload
  }
}

/**
 * Requests a short-lived cryptographic signature from `/api/media/sign` and uploads
 * the media Blob directly to Cloudinary with real 0–100% progress reporting via XHR.
 */
export async function uploadBlobToCloudinary(params: {
  uid: string;
  purpose: CloudinaryPurpose;
  resourceType: CloudinaryResourceType;
  targetId?: string;
  index?: number;
  blob: Blob;
  mimeType: string;
  skipPreflight?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<CloudinaryUploadResult> {
  if (!params.blob || params.blob.size <= 0) {
    throw new CodedMediaUploadError(
      'media/invalid-argument',
      'Selected media file is empty (0 bytes) and cannot be uploaded.'
    );
  }

  if (!params.skipPreflight) {
    await prepareCloudinaryUploadSession(params.uid);
  }

  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.uid) {
    throw new CodedMediaUploadError(
      'media/unauthenticated',
      'You must be signed in before uploading media.'
    );
  }

  const idToken = await currentUser.getIdToken();
  const signRes = await fetch('/api/media/sign', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      purpose: params.purpose,
      resourceType: params.resourceType,
      targetId: params.targetId ?? '',
      index: params.index ?? 0,
    }),
  });

  const signedPayload = (await signRes.json().catch(() => ({}))) as Partial<SignedCloudinaryParams> & {
    error?: string;
    code?: string;
  };

  if (!signRes.ok || !signedPayload.signature || !signedPayload.uploadUrl || !signedPayload.apiKey) {
    throw new CodedMediaUploadError(
      signedPayload.code || 'media/sign-failed',
      signedPayload.error || 'Could not obtain a signed Cloudinary upload session from the server.'
    );
  }

  recordServerTime(signedPayload.serverTimeMs);

  if (!signedPayload.uploadUrl.startsWith('https://api.cloudinary.com/v1_1/')) {
    throw new CodedMediaUploadError(
      'media/upload-failed',
      'Server returned an unexpected Cloudinary upload URL.'
    );
  }

  const baseMime = (params.mimeType || params.blob.type || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = resolveUploadExtension(baseMime, params.resourceType);
  const fileName = `${signedPayload.publicId}.${ext}`;

  const form = new FormData();
  form.append('file', params.blob, fileName);
  form.append('api_key', signedPayload.apiKey);
  form.append('timestamp', String(signedPayload.timestamp));
  form.append('folder', String(signedPayload.folder));
  form.append('public_id', String(signedPayload.publicId));
  form.append('signature', signedPayload.signature);

  const secureUrl = await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let lastLoaded = -1;
    let stallTimer: number | null = null;

    const clearStall = () => {
      if (stallTimer !== null) {
        window.clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const armStall = () => {
      clearStall();
      stallTimer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          xhr.abort();
        } catch {
          // Ignore abort error
        }
        reject(
          new CodedMediaUploadError(
            'media/timeout',
            'Upload timed out while transferring media to Cloudinary. Check your connection and tap Retry.'
          )
        );
      }, STALL_TIMEOUT_MS);
    };

    params.onProgress?.(0);
    armStall();

    xhr.upload.onprogress = (ev) => {
      if (settled) return;
      if (ev.loaded !== lastLoaded) {
        lastLoaded = ev.loaded;
        armStall();
      }
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(99, Math.max(0, Math.round((ev.loaded / ev.total) * 100)));
        params.onProgress?.(pct);
      }
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      clearStall();
      reject(
        new CodedMediaUploadError(
          'media/upload-failed',
          'Network error while uploading to Cloudinary. Please check your connection and try again.'
        )
      );
    };

    xhr.onabort = () => {
      if (settled) return;
      settled = true;
      clearStall();
      reject(new CodedMediaUploadError('media/canceled', 'Media upload was canceled.'));
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      clearStall();

      let parsed: { secure_url?: string; error?: { message?: string } } = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as {
          secure_url?: string;
          error?: { message?: string };
        };
      } catch {
        // Non-JSON error body
      }

      if (xhr.status < 200 || xhr.status >= 300 || !parsed.secure_url) {
        reject(classifyCloudinaryFailure(xhr.status, parsed.error?.message));
        return;
      }

      if (!parsed.secure_url.startsWith('https://') || parsed.secure_url.length > 1000) {
        reject(
          new CodedMediaUploadError(
            'media/upload-failed',
            'Cloudinary returned an invalid media URL.'
          )
        );
        return;
      }

      params.onProgress?.(100);
      resolve(parsed.secure_url);
    };

    xhr.open('POST', signedPayload.uploadUrl!, true);
    xhr.send(form);
  });

  return {
    secureUrl,
    mimeType: baseMime,
    bytes: params.blob.size,
  };
}
