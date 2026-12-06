/**
 * Validation constants synchronized verbatim with firebase-blueprint.json and firestore.rules.
 */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/;

export const DISPLAY_NAME_MIN = 1;
export const DISPLAY_NAME_MAX = 60;

export const BIO_MAX = 240;
export const PHOTO_URL_MAX = 1000;
export const EMAIL_MAX = 254;
export const PASSWORD_MIN = 8;

export const POST_CAPTION_MAX = 2200;
export const POST_MEDIA_MAX = 10;
export const POST_HASHTAGS_MAX = 20;
export const POST_HASHTAG_LEN_MAX = 50;
export const COMMENT_TEXT_MAX = 500;
export const STORY_CAPTION_MAX = 300;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export function validateStoryCaption(raw: string): string | null {
  if (raw.trim().length > STORY_CAPTION_MAX) {
    return `Story caption must be ${STORY_CAPTION_MAX} characters or fewer.`;
  }
  return null;
}

const RESERVED_USERNAMES = new Set([
  'admin',
  'vybe',
  'support',
  'help',
  'settings',
  'explore',
  'reels',
  'create',
  'profile',
  'notifications',
  'messages',
  'login',
  'register',
]);

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function validateUsername(raw: string): string | null {
  const normalized = normalizeUsername(raw);
  if (normalized.length < USERNAME_MIN) {
    return `Username must be at least ${USERNAME_MIN} characters.`;
  }
  if (normalized.length > USERNAME_MAX) {
    return `Username cannot exceed ${USERNAME_MAX} characters.`;
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return 'Use only lowercase letters, numbers, and underscores (_).';
  }
  if (/^__.*__$/.test(normalized)) {
    return 'Usernames cannot both start and end with double underscores (__).';
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return 'This username is reserved. Please choose another.';
  }
  return null;
}

export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < DISPLAY_NAME_MIN) {
    return 'Display name is required.';
  }
  if (trimmed.length > DISPLAY_NAME_MAX) {
    return `Display name must be ${DISPLAY_NAME_MAX} characters or fewer.`;
  }
  return null;
}

export function validateBio(raw: string): string | null {
  if (raw.trim().length > BIO_MAX) {
    return `Bio must be ${BIO_MAX} characters or fewer.`;
  }
  return null;
}

export function validatePhotoUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > PHOTO_URL_MAX) {
    return 'Profile picture URL is too long.';
  }
  if (!trimmed.startsWith('https://')) {
    return 'Profile picture URL must use HTTPS.';
  }
  return null;
}

export function validateEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > EMAIL_MAX) {
    return 'Enter a valid email address.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePassword(raw: string): string | null {
  if (raw.length < PASSWORD_MIN) {
    return `Password must be at least ${PASSWORD_MIN} characters.`;
  }
  if (!/[A-Za-z]/.test(raw) || !/[0-9]/.test(raw)) {
    return 'Include at least one letter and one number.';
  }
  return null;
}

export function validatePostCaption(raw: string): string | null {
  if (raw.trim().length > POST_CAPTION_MAX) {
    return `Caption must be ${POST_CAPTION_MAX} characters or fewer.`;
  }
  return null;
}

export function validateCommentText(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 1) {
    return 'Comment cannot be empty.';
  }
  if (trimmed.length > COMMENT_TEXT_MAX) {
    return `Comment must be ${COMMENT_TEXT_MAX} characters or fewer.`;
  }
  return null;
}

export function sanitizePostHashtags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const cleaned = String(tag)
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, POST_HASHTAG_LEN_MAX - 1);
    if (!cleaned) continue;
    const formatted = `#${cleaned}`;
    if (!seen.has(formatted)) {
      seen.add(formatted);
      result.push(formatted);
    }
    if (result.length >= POST_HASHTAGS_MAX) break;
  }
  return result;
}

export const MESSAGE_TEXT_MAX = 4000;
export const LAST_MESSAGE_PREVIEW_MAX = 200;
export const REPLY_PREVIEW_MAX = 200;
export const VOICE_MAX_DURATION_SEC = 300;
export const VOICE_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_DETAILS_MAX = 500;

export function validateChatMessageText(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 1) {
    return 'Message cannot be empty.';
  }
  if (trimmed.length > MESSAGE_TEXT_MAX) {
    return `Message must be ${MESSAGE_TEXT_MAX} characters or fewer.`;
  }
  return null;
}

export function validateVoiceDuration(durationSec: number): string | null {
  if (!Number.isFinite(durationSec) || durationSec < 1) {
    return 'Voice recording must be at least 1 second long.';
  }
  if (durationSec > VOICE_MAX_DURATION_SEC) {
    return `Voice message cannot exceed ${Math.floor(VOICE_MAX_DURATION_SEC / 60)} minutes.`;
  }
  return null;
}

export function formatVoiceDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function validateReportDetails(raw: string): string | null {
  if (raw.trim().length > REPORT_DETAILS_MAX) {
    return `Report details must be ${REPORT_DETAILS_MAX} characters or fewer.`;
  }
  return null;
}

