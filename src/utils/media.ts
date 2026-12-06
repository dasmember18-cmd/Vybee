import { LocalDraftMedia } from '../types/vybe';

export const MAX_IMAGE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_VIDEO_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_REEL_DURATION_SEC = 180; // 3 minutes

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]+/g);
  if (!matches) return [];
  return Array.from(new Set(matches.map((tag) => tag.toLowerCase())));
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function normalizeImageMime(rawMime: string, fileName: string): string {
  const lower = rawMime.toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  const ext = fileName.toLowerCase();
  if (ext.endsWith('.png')) return 'image/png';
  if (ext.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const VIDEO_EXTENSION_RE = /\.(mp4|webm|mov|m4v)$/i;

export function isImageFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) return true;
  if (!file.type || file.type === 'application/octet-stream') {
    return IMAGE_EXTENSION_RE.test(file.name);
  }
  return false;
}

export function isVideoFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true;
  if (!file.type || file.type === 'application/octet-stream') {
    return VIDEO_EXTENSION_RE.test(file.name);
  }
  return false;
}

export async function processImageFile(file: File): Promise<LocalDraftMedia> {
  if (!isImageFile(file)) {
    throw new Error(`Unsupported image type: ${file.name}`);
  }
  if (file.size <= 0) {
    throw new Error(`${file.name} is empty and cannot be uploaded.`);
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error(`${file.name} exceeds the 20 MB image limit.`);
  }

  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(rawUrl);
    const maxDimension = 1920;
    const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
    const targetWidth = Math.max(1, Math.round(img.naturalWidth * ratio));
    const targetHeight = Math.max(1, Math.round(img.naturalHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas context unavailable.');
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const compressedBlob = await canvasToBlob(canvas, 'image/jpeg', 0.84);
    const fallbackMime = normalizeImageMime(file.type, file.name);
    const uploadBlob =
      compressedBlob && compressedBlob.size > 0
        ? compressedBlob
        : ['image/jpeg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())
          ? file
          : null;

    if (!uploadBlob || uploadBlob.size <= 0) {
      throw new Error(`Could not encode ${file.name}. Please choose a JPG, PNG, or WebP image.`);
    }

    const previewUrl = compressedBlob && compressedBlob.size > 0 ? URL.createObjectURL(compressedBlob) : rawUrl;
    if (compressedBlob && compressedBlob.size > 0) {
      URL.revokeObjectURL(rawUrl);
    }

    // Create a compact thumbnail (max 280px) so local drafts survive reload cleanly
    const thumbMax = 280;
    const thumbRatio = Math.min(1, thumbMax / Math.max(targetWidth, targetHeight));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.max(1, Math.round(targetWidth * thumbRatio));
    thumbCanvas.height = Math.max(1, Math.round(targetHeight * thumbRatio));
    const thumbCtx = thumbCanvas.getContext('2d');
    let persistedThumbnailDataUrl: string | undefined;
    if (thumbCtx) {
      thumbCtx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
      persistedThumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
    }

    const resolvedMime =
      compressedBlob && compressedBlob.size > 0
        ? 'image/jpeg'
        : fallbackMime;

    return {
      id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      mimeType: resolvedMime,
      kind: 'image',
      originalSizeBytes: file.size,
      processedSizeBytes: uploadBlob.size,
      width: targetWidth,
      height: targetHeight,
      previewUrl,
      persistedThumbnailDataUrl,
      uploadBlob,
    };
  } catch (err) {
    URL.revokeObjectURL(rawUrl);
    throw err;
  }
}

export async function processVideoFile(file: File, enforceReelLimit: boolean): Promise<LocalDraftMedia> {
  if (!isVideoFile(file)) {
    throw new Error(`Unsupported video format: ${file.name}`);
  }
  if (file.size <= 0) {
    throw new Error(`${file.name} is empty and cannot be uploaded.`);
  }
  const allowedVideoMimeTypes = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
  const lowerName = file.name.toLowerCase();
  const hasAllowedExt =
    lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.mov');
  const resolvedVideoMime = allowedVideoMimeTypes.has(file.type)
    ? file.type
    : lowerName.endsWith('.webm')
      ? 'video/webm'
      : lowerName.endsWith('.mov')
        ? 'video/quicktime'
        : hasAllowedExt
          ? 'video/mp4'
          : '';
  if (!resolvedVideoMime) {
    throw new Error(`Unsupported video format for ${file.name}. Please choose MP4, WebM, or MOV.`);
  }
  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    throw new Error(`${file.name} exceeds the 100 MB video limit.`);
  }

  const previewUrl = URL.createObjectURL(file);

  const metadata = await new Promise<{ width: number; height: number; duration: number }>((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    video.onloadedmetadata = () => {
      const result = {
        width: video.videoWidth,
        height: video.videoHeight,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
      };
      cleanup();
      resolve(result);
    };

    video.onerror = () => {
      cleanup();
      reject(new Error(`Unable to read video metadata for ${file.name}.`));
    };

    video.src = previewUrl;
  });

  if (enforceReelLimit && metadata.duration > MAX_REEL_DURATION_SEC) {
    URL.revokeObjectURL(previewUrl);
    throw new Error(
      `${file.name} is ${formatDuration(metadata.duration)} long. Reels must be 3:00 or shorter.`
    );
  }

  return {
    id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    mimeType: resolvedVideoMime,
    kind: 'video',
    originalSizeBytes: file.size,
    processedSizeBytes: file.size,
    width: metadata.width || undefined,
    height: metadata.height || undefined,
    durationSec: metadata.duration || undefined,
    previewUrl,
    uploadBlob: file,
  };
}

export interface ResolvedMediaPayload {
  blob: Blob;
  mimeType: string;
}

export async function resolveMediaBlob(item: LocalDraftMedia): Promise<ResolvedMediaPayload | null> {
  const resolveValidMime = (blob: Blob, preferredMime: string) => {
    if (item.kind === 'image') {
      return normalizeImageMime(blob.type || preferredMime, item.name);
    }
    const candidate = (blob.type || preferredMime || '').toLowerCase();
    if (candidate === 'video/webm' || candidate === 'video/quicktime' || candidate === 'video/mp4') {
      return candidate;
    }
    return preferredMime || 'video/mp4';
  };

  if (item.uploadBlob && item.uploadBlob.size > 0) {
    return {
      blob: item.uploadBlob,
      mimeType: resolveValidMime(item.uploadBlob, item.mimeType),
    };
  }
  if (item.previewUrl) {
    try {
      const res = await fetch(item.previewUrl);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          return {
            blob,
            mimeType: resolveValidMime(blob, item.mimeType),
          };
        }
      }
    } catch {
      // Fall through
    }
  }
  if (item.kind === 'image' && item.persistedThumbnailDataUrl) {
    try {
      const res = await fetch(item.persistedThumbnailDataUrl);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          return {
            blob,
            mimeType: 'image/jpeg',
          };
        }
      }
    } catch {
      // Fall through
    }
  }
  return null;
}
