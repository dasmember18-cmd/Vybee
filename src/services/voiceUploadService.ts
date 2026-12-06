import { auth } from '../lib/firebase';
import { VOICE_MAX_BYTES } from '../lib/validation';
import {
  CodedMediaUploadError,
  uploadBlobToCloudinary,
} from './cloudinaryUpload';

export interface VoiceUploadResult {
  audioUrl: string;
  audioMimeType: string;
  provider: 'cloudinary';
}

/**
 * Uploads a recorded voice message securely to Cloudinary for authenticated,
 * email-verified chat participants.
 *
 * Strategy:
 * 1. Request a chat-scoped cryptographic signature from `/api/media/sign` and upload
 *    directly to Cloudinary with real `0–100%` XHR upload progress.
 * 2. If direct browser-to-Cloudinary transfer fails on a network/CORS restriction
 *    (even though Cloudinary credentials are configured), fall back to `POST /api/voice/upload`.
 */
export async function uploadVoiceMessageAudio(params: {
  chatId: string;
  senderUid: string;
  audioBlob: Blob;
  mimeType: string;
  onProgress?: (percent: number) => void;
}): Promise<VoiceUploadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.senderUid) {
    throw new Error('You must be signed in to send voice messages.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Verify your email address before sending voice messages.');
  }
  if (!params.audioBlob || params.audioBlob.size <= 0) {
    throw new Error('Voice recording is empty.');
  }
  if (params.audioBlob.size > VOICE_MAX_BYTES) {
    throw new Error('Voice message exceeds the 10 MB size limit.');
  }

  const normalizedMime = (params.mimeType || params.audioBlob.type || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();

  try {
    const uploaded = await uploadBlobToCloudinary({
      uid: params.senderUid,
      purpose: 'voice',
      resourceType: 'video',
      targetId: params.chatId,
      blob: params.audioBlob,
      mimeType: normalizedMime || 'audio/webm',
      onProgress: params.onProgress,
    });
    return {
      audioUrl: uploaded.secureUrl,
      audioMimeType: normalizedMime || 'audio/webm',
      provider: 'cloudinary',
    };
  } catch (err) {
    const code = err instanceof CodedMediaUploadError ? err.code : '';
    // Surface config/auth/offline issues directly instead of retrying server proxy needlessly
    if (
      code === 'CLOUDINARY_NOT_CONFIGURED' ||
      code === 'media/not-configured' ||
      code === 'media/unauthenticated' ||
      code === 'media/offline'
    ) {
      throw err;
    }
  }

  // Server-proxied fallback when direct XHR fails transiently
  params.onProgress?.(25);
  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/voice/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/octet-stream',
      'X-Chat-Id': params.chatId,
      'X-Audio-Mime': normalizedMime || 'audio/webm',
    },
    body: params.audioBlob,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    url?: string;
    mimeType?: string;
    error?: string;
  };

  if (!response.ok || !payload.url) {
    throw new Error(
      payload.error ||
        'Cloudinary voice storage is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in server environment secrets.'
    );
  }

  params.onProgress?.(100);
  return {
    audioUrl: payload.url,
    audioMimeType: payload.mimeType || normalizedMime || 'audio/webm',
    provider: 'cloudinary',
  };
}
