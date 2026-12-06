export type NavDestination = 'home' | 'messages' | 'explore' | 'search' | 'profile';

export type SecondaryView = 'create' | 'reels' | 'settings' | 'notifications' | 'public-profile';

export type ActiveView = NavDestination | SecondaryView;

export type CreateContentType = 'post' | 'story' | 'reel';

export type PostVisibility = 'public' | 'private';

export interface LocalDraftMedia {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video';
  originalSizeBytes: number;
  processedSizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  previewUrl?: string;
  persistedThumbnailDataUrl?: string;
  /** In-memory optimized Blob/File used for Stage 3 Firebase Storage uploads (excluded from localStorage). */
  uploadBlob?: Blob;
}

export interface LocalDraft {
  id: string;
  type: CreateContentType;
  caption: string;
  hashtags: string[];
  visibility?: PostVisibility;
  media: LocalDraftMedia[];
  updatedAt: number;
}

export interface AppPreferences {
  privateAccount: boolean;
  messagePrivacy: 'everyone' | 'followers' | 'nobody';
  showOnlineStatus: boolean;
  notifications: {
    followers: boolean;
    likes: boolean;
    comments: boolean;
    messages: boolean;
    storyReactions: boolean;
  };
}

/**
 * Target platform metadata for PWA and future Capacitor Android packaging.
 */
export const VYBE_PLATFORM_CONFIG = {
  appName: 'VYBE',
  tagline: 'Connect. Share. Discover.',
  androidPackageName: 'com.vybe.social',
  stage: 2,
} as const;

/**
 * Firebase Firestore schema contracts.
 */
export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  usernames: 'usernames',
  presence: 'presence',
  posts: 'posts',
  comments: 'comments',
  likes: 'likes',
  follows: 'follows',
  savedPosts: 'savedPosts',
  followRequests: 'followRequests',
  stories: 'stories',
  storyViews: 'storyViews',
  reels: 'reels',
  chats: 'chats',
  messages: 'messages',
  calls: 'calls',
  notifications: 'notifications',
  reports: 'reports',
  blocks: 'blocks',
} as const;

export interface VybeUserProfile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  photoURL: string | null;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserPresence {
  uid: string;
  online: boolean;
  showStatus: boolean;
  lastSeenAt: number;
  updatedAt: number;
}

export interface ChatParticipantMeta {
  username: string;
  displayName: string;
  photoURL: string;
}

export interface ChatThread {
  id: string;
  participantIds: string[];
  participantMeta: Record<string, ChatParticipantMeta>;
  unreadCounts: Record<string, number>;
  lastMessageId: string;
  lastMessageSenderId: string;
  lastMessageText: string;
  lastMessageAt: number;
  createdAt: number;
  updatedAt: number;
}

export type ChatMessageType = 'text' | 'voice';

export interface ChatReplyPreview {
  messageId: string;
  senderId: string;
  senderDisplayName: string;
  previewText: string;
  messageType: ChatMessageType;
}

export interface ChatMessageRecord {
  id: string;
  chatId: string;
  participantIds: string[];
  senderId: string;
  recipientId: string;
  text: string;
  seenAtMs: number;
  createdAt: number;
  updatedAt: number;
  messageType?: ChatMessageType;
  audioUrl?: string;
  audioMimeType?: string;
  audioDurationSec?: number;
  replyTo?: ChatReplyPreview | null;
  forwarded?: boolean;
  deletedFor?: Record<string, boolean>;
}

export type CallType = 'voice' | 'video';

export type CallStatus =
  | 'calling'
  | 'ringing'
  | 'connected'
  | 'declined'
  | 'missed'
  | 'canceled'
  | 'ended';

export type CallEndReason = '' | 'completed' | 'declined' | 'missed' | 'canceled' | 'failed';

export interface CallSessionRecord {
  id: string;
  chatId: string;
  participantIds: string[];
  callerId: string;
  calleeId: string;
  callerMeta: ChatParticipantMeta;
  calleeMeta: ChatParticipantMeta;
  callType: CallType;
  channelName: string;
  status: CallStatus;
  endReason: CallEndReason;
  durationSec: number;
  answeredAtMs: number;
  endedAtMs: number;
  createdAt: number;
  updatedAt: number;
}

export interface BlockRecord {
  id: string;
  blockerId: string;
  blockedId: string;
  createdAt: number;
}

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'impersonation'
  | 'inappropriate'
  | 'scam'
  | 'other';

export type NotificationKind = 'message' | 'follow' | 'like' | 'comment';

export interface NotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
  actorUsername: string;
  actorDisplayName: string;
  actorPhotoURL: string;
  type: NotificationKind;
  chatId: string;
  messageId: string;
  read: boolean;
  createdAt: number;
}

export interface FirestorePost {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorPhotoURL: string;
  visibility: PostVisibility;
  mediaUrls: string[];
  mediaTypes: Array<'image' | 'video'>;
  caption: string;
  hashtags: string[];
  likesCount: number;
  commentsCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface FirestoreComment {
  id: string;
  postId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorPhotoURL: string;
  text: string;
  parentCommentId: string;
  createdAt: number;
}

export interface UploadItemState {
  mediaId: string;
  fileName: string;
  kind: 'image' | 'video';
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  downloadUrl?: string;
  error?: string;
}

export interface VybeStoryRecord {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorPhotoURL: string;
  visibility: PostVisibility;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  viewsCount: number;
  createdAt: number;
  expiresAtMs: number;
}

export interface StoryViewerRecord {
  viewerId: string;
  storyId: string;
  storyAuthorId: string;
  viewerUsername: string;
  viewerDisplayName: string;
  viewerPhotoURL: string;
  viewedAt: number;
}

export interface VybeReelRecord {
  id: string;
  authorId: string;
  videoUrl: string;
  posterUrl?: string;
  caption: string;
  hashtags: string[];
  likesCount: number;
  commentsCount: number;
  viewsCount: number;
  durationSec: number;
  createdAt: number;
}
