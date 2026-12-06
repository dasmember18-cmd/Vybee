import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Sparkles,
  Clapperboard,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Check,
  Save,
  Send,
  Trash2,
  Play,
  Globe,
  Lock,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  extractReadableFirestoreError,
  formatMediaUploadError,
} from '../lib/firestoreError';
import { prepareCloudinaryUploadSession } from '../services/cloudinaryUpload';
import {
  POST_CAPTION_MAX,
  STORY_CAPTION_MAX,
  sanitizePostHashtags,
  validatePostCaption,
  validateStoryCaption,
} from '../lib/validation';
import {
  generateReversePostId,
  publishPostDocument,
  uploadPostMediaFile,
} from '../services/postService';
import {
  generateReverseStoryId,
  publishStoryDocument,
  uploadStoryMediaFile,
} from '../services/storyService';
import {
  CreateContentType,
  LocalDraft,
  LocalDraftMedia,
  PostVisibility,
  UploadItemState,
} from '../types/vybe';
import {
  extractHashtags,
  formatBytes,
  formatDuration,
  isImageFile,
  isVideoFile,
  processImageFile,
  processVideoFile,
  resolveMediaBlob,
} from '../utils/media';

interface CreateViewProps {
  initialType: CreateContentType;
  initialHashtag?: string;
  editingDraft: LocalDraft | null;
  onSaveDraft: (draft: LocalDraft) => void;
  onDeleteDraft: (id: string) => void;
  onPreviewInReels: () => void;
  onViewDraftsInProfile: () => void;
  onOpenAuthModal: () => void;
  onOpenProfileEditor: () => void;
  onPublished: (type: CreateContentType, createdId: string) => void;
}

interface PublishSession {
  sessionKey: string;
  postId: string;
  storyId: string;
  uploadedByMediaId: Record<string, { url: string; kind: 'image' | 'video' }>;
  committed: boolean;
}

export const CreateView: React.FC<CreateViewProps> = ({
  initialType,
  initialHashtag,
  editingDraft,
  onSaveDraft,
  onDeleteDraft,
  onPreviewInReels,
  onViewDraftsInProfile,
  onOpenAuthModal,
  onOpenProfileEditor,
  onPublished,
}) => {
  const { firebaseUser, profile, isEmailVerified } = useAuth();

  const [contentType, setContentType] = useState<CreateContentType>(
    editingDraft?.type ?? initialType
  );
  const [caption, setCaption] = useState<string>(
    editingDraft?.caption ?? (initialHashtag ? `${initialHashtag} ` : '')
  );
  const [visibility, setVisibility] = useState<PostVisibility>(
    editingDraft?.visibility ?? (profile?.isPrivate ? 'private' : 'public')
  );
  const [mediaItems, setMediaItems] = useState<LocalDraftMedia[]>(editingDraft?.media ?? []);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadStates, setUploadStates] = useState<UploadItemState[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [autoSavedOnFailure, setAutoSavedOnFailure] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [publishedFeedback, setPublishedFeedback] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string>(
    editingDraft?.id ?? `draft_${Date.now()}`
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const publishSessionRef = useRef<PublishSession | null>(null);

  useEffect(() => {
    if (profile && !editingDraft?.visibility) {
      setVisibility(profile.isPrivate ? 'private' : 'public');
    }
  }, [profile?.uid, editingDraft?.visibility]);

  useEffect(() => {
    if (editingDraft) {
      setContentType(editingDraft.type);
      setCaption(editingDraft.caption);
      setVisibility(editingDraft.visibility ?? (profile?.isPrivate ? 'private' : 'public'));
      setMediaItems(editingDraft.media);
      setDraftId(editingDraft.id);
      setActiveIndex(0);
      setUploadStates([]);
      setErrorMessage(null);
      setAutoSavedOnFailure(false);
      setSavedFeedback(false);
      setPublishedFeedback(null);
      publishSessionRef.current = null;
    } else {
      setContentType(initialType);
      if (initialHashtag) {
        setCaption(`${initialHashtag} `);
      }
    }
  }, [editingDraft, initialType, initialHashtag]);

  const maxCaptionLength = contentType === 'story' ? STORY_CAPTION_MAX : POST_CAPTION_MAX;
  const acceptAttribute = contentType === 'reel' ? 'video/*' : 'image/*,video/*';
  const allowMultiple = contentType === 'post';

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);
    setAutoSavedOnFailure(false);
    setUploadStates([]);
    setSavedFeedback(false);
    setPublishedFeedback(null);
    setIsProcessing(true);

    try {
      const incoming = Array.from(fileList);
      const selected = allowMultiple ? incoming.slice(0, 10) : [incoming[0]];
      const processed: LocalDraftMedia[] = [];

      for (const file of selected) {
        if (isImageFile(file)) {
          if (contentType === 'reel') {
            throw new Error('Reels require a video file. Switch to Post or Story for photos.');
          }
          processed.push(await processImageFile(file));
        } else if (isVideoFile(file)) {
          processed.push(await processVideoFile(file, contentType === 'reel'));
        } else {
          throw new Error(`Unsupported file format: ${file.name}`);
        }
      }

      setMediaItems((prev) => {
        const next = allowMultiple ? [...prev, ...processed].slice(0, 10) : processed;
        return next;
      });
      setActiveIndex(0);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to process selected media.');
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveMedia = (id: string) => {
    setUploadStates([]);
    setAutoSavedOnFailure(false);
    setMediaItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const next = prev.filter((item) => item.id !== id);
      if (activeIndex >= next.length) {
        setActiveIndex(Math.max(0, next.length - 1));
      }
      return next;
    });
  };

  const hashtags = extractHashtags(caption);
  const currentMedia = mediaItems[activeIndex];
  const hasPreviewableContent = mediaItems.length > 0 || caption.trim().length > 0;

  const handleSaveLocalDraft = () => {
    if (!hasPreviewableContent) {
      setErrorMessage('Add at least one photo, video, or caption before saving a draft.');
      return;
    }
    setErrorMessage(null);
    setAutoSavedOnFailure(false);
    const nextDraft: LocalDraft = {
      id: draftId,
      type: contentType,
      caption: caption.trim(),
      hashtags,
      visibility,
      media: mediaItems,
      updatedAt: Date.now(),
    };
    onSaveDraft(nextDraft);
    setSavedFeedback(true);
  };

  const handleResetComposer = () => {
    mediaItems.forEach((item) => {
      if (item.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(item.previewUrl);
      }
    });
    setMediaItems([]);
    setCaption('');
    setActiveIndex(0);
    setUploadStates([]);
    setErrorMessage(null);
    setAutoSavedOnFailure(false);
    setSavedFeedback(false);
    setDraftId(`draft_${Date.now()}`);
    publishSessionRef.current = null;
  };

  const getOrCreatePublishSession = (): PublishSession => {
    const sessionKey = `${contentType}:${mediaItems.map((m) => m.id).join(',')}`;
    const current = publishSessionRef.current;
    if (current && current.sessionKey === sessionKey) {
      return current;
    }
    const created: PublishSession = {
      sessionKey,
      postId: generateReversePostId(),
      storyId: generateReverseStoryId(),
      uploadedByMediaId: {},
      committed: false,
    };
    publishSessionRef.current = created;
    return created;
  };

  const handlePublish = async () => {
    if (isPublishing) return;

    if (!firebaseUser) {
      onOpenAuthModal();
      return;
    }
    if (!profile || !isEmailVerified) {
      onOpenProfileEditor();
      return;
    }
    if (mediaItems.length === 0) {
      setErrorMessage('Select at least one photo or video before publishing.');
      return;
    }

    const trimmedCaption = caption.trim().slice(0, maxCaptionLength);
    const captionErr =
      contentType === 'story'
        ? validateStoryCaption(trimmedCaption)
        : validatePostCaption(trimmedCaption);
    if (captionErr) {
      setErrorMessage(captionErr);
      return;
    }

    const session = getOrCreatePublishSession();
    if (session.committed) {
      return;
    }

    setErrorMessage(null);
    setAutoSavedOnFailure(false);
    setSavedFeedback(false);
    setPublishedFeedback(null);
    setIsPublishing(true);

    try {
      // Resolve only media items that haven't already finished uploading in this session
      const resolvedEntries = await Promise.all(
        mediaItems.map(async (item) => {
          const cached = session.uploadedByMediaId[item.id];
          if (cached) {
            return { item, payload: null, cachedUrl: cached.url };
          }
          const payload = await resolveMediaBlob(item);
          return { item, payload, cachedUrl: null };
        })
      );

      const missingMedia = resolvedEntries.find((entry) => !entry.cachedUrl && !entry.payload);
      if (missingMedia) {
        throw new Error(
          `"${missingMedia.item.name}" is from an earlier session draft. Please re-select the file from your device before publishing.`
        );
      }

      const initialStates: UploadItemState[] = resolvedEntries.map((entry) =>
        entry.cachedUrl
          ? {
              mediaId: entry.item.id,
              fileName: entry.item.name,
              kind: entry.item.kind,
              progress: 100,
              status: 'done',
              downloadUrl: entry.cachedUrl,
            }
          : {
              mediaId: entry.item.id,
              fileName: entry.item.name,
              kind: entry.item.kind,
              progress: 0,
              status: 'pending',
            }
      );
      setUploadStates(initialStates);

      const needsStorageUpload = resolvedEntries.some((entry) => !entry.cachedUrl);
      if (needsStorageUpload) {
        try {
          await prepareCloudinaryUploadSession(profile.uid);
        } catch (preflightErr) {
          const readable = formatMediaUploadError(preflightErr);
          setUploadStates((prev) =>
            prev.map((s) =>
              s.status === 'done' ? s : { ...s, status: 'error', error: readable }
            )
          );
          throw new Error(readable);
        }
      }

      if (contentType === 'story') {
        const entry = resolvedEntries[0];
        let mediaUrl = entry.cachedUrl ?? '';

        if (!mediaUrl && entry.payload) {
          setUploadStates((prev) =>
            prev.map((s, idx) => (idx === 0 ? { ...s, status: 'uploading', error: undefined } : s))
          );

          try {
            mediaUrl = await uploadStoryMediaFile({
              uid: profile.uid,
              storyId: session.storyId,
              blob: entry.payload.blob,
              mimeType: entry.payload.mimeType,
              kind: entry.item.kind,
              skipPreflight: true,
              onProgress: (pct) => {
                setUploadStates((prev) =>
                  prev.map((s, idx) => (idx === 0 ? { ...s, progress: pct } : s))
                );
              },
            });
            session.uploadedByMediaId[entry.item.id] = {
              url: mediaUrl,
              kind: entry.item.kind,
            };
          } catch (uploadErr) {
            const readable = formatMediaUploadError(uploadErr);
            setUploadStates((prev) =>
              prev.map((s, idx) =>
                idx === 0 ? { ...s, status: 'error', error: readable } : s
              )
            );
            throw new Error(readable);
          }

          setUploadStates((prev) =>
            prev.map((s, idx) =>
              idx === 0
                ? { ...s, progress: 100, status: 'done', downloadUrl: mediaUrl, error: undefined }
                : s
            )
          );
        }

        await publishStoryDocument({
          storyId: session.storyId,
          authorProfile: profile,
          mediaUrl,
          mediaType: entry.item.kind,
          caption: trimmedCaption,
          visibility,
        });

        session.committed = true;
        onDeleteDraft(draftId);
        if (editingDraft && editingDraft.id !== draftId) {
          onDeleteDraft(editingDraft.id);
        }
        const createdStoryId = session.storyId;
        handleResetComposer();
        setPublishedFeedback('Your 24-hour story is live on VYBE.');
        onPublished('story', createdStoryId);
        return;
      }

      // Post or Reel upload (resumes from already-uploaded files on retry)
      const mediaUrls: string[] = [];
      const mediaTypes: Array<'image' | 'video'> = [];
      const finalHashtags = sanitizePostHashtags(
        contentType === 'reel' && !hashtags.includes('#reels')
          ? [...hashtags, '#reels']
          : hashtags
      );

      for (let i = 0; i < resolvedEntries.length; i += 1) {
        const entry = resolvedEntries[i];
        let url = entry.cachedUrl ?? '';

        if (!url && entry.payload) {
          setUploadStates((prev) =>
            prev.map((s, idx) => (idx === i ? { ...s, status: 'uploading', error: undefined } : s))
          );

          try {
            url = await uploadPostMediaFile({
              uid: profile.uid,
              postId: session.postId,
              index: i,
              blob: entry.payload.blob,
              mimeType: entry.payload.mimeType,
              kind: entry.item.kind,
              skipPreflight: true,
              onProgress: (pct) => {
                setUploadStates((prev) =>
                  prev.map((s, idx) => (idx === i ? { ...s, progress: pct } : s))
                );
              },
            });
            session.uploadedByMediaId[entry.item.id] = {
              url,
              kind: entry.item.kind,
            };
          } catch (uploadErr) {
            const readable = formatMediaUploadError(uploadErr);
            setUploadStates((prev) =>
              prev.map((s, idx) =>
                idx === i ? { ...s, status: 'error', error: readable } : s
              )
            );
            throw new Error(readable);
          }

          setUploadStates((prev) =>
            prev.map((s, idx) =>
              idx === i
                ? { ...s, progress: 100, status: 'done', downloadUrl: url, error: undefined }
                : s
            )
          );
        }

        mediaUrls.push(url);
        mediaTypes.push(entry.item.kind);
      }

      await publishPostDocument({
        postId: session.postId,
        authorProfile: profile,
        mediaUrls,
        mediaTypes,
        caption: trimmedCaption,
        hashtags: finalHashtags,
        visibility,
      });

      session.committed = true;
      onDeleteDraft(draftId);
      if (editingDraft && editingDraft.id !== draftId) {
        onDeleteDraft(editingDraft.id);
      }
      const createdPostId = session.postId;
      handleResetComposer();
      setPublishedFeedback(
        contentType === 'reel' ? 'Your Reel is now live!' : 'Your post is now live on VYBE!'
      );
      onPublished(contentType, createdPostId);
    } catch (err) {
      // Preserve failed upload automatically as a local draft so the user never loses content
      if (mediaItems.length > 0 || trimmedCaption.length > 0) {
        onSaveDraft({
          id: draftId,
          type: contentType,
          caption: trimmedCaption,
          hashtags,
          visibility,
          media: mediaItems,
          updatedAt: Date.now(),
        });
        setAutoSavedOnFailure(true);
      }
      setErrorMessage(
        extractReadableFirestoreError(err, 'Could not publish media. Please try again.')
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const modeTabs: Array<{
    id: CreateContentType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'post', label: 'Create Post', icon: ImageIcon },
    { id: 'story', label: 'Upload Story', icon: Sparkles },
    { id: 'reel', label: 'Upload Reel', icon: Clapperboard },
  ];

  const isVerticalFormat = contentType === 'story' || contentType === 'reel';

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
      {/* Studio Header & Format Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Create Studio</h1>
          <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
            Upload photos and videos directly to VYBE, add captions and hashtags, or save drafts.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Content format"
          className="vybe-glass inline-flex items-center gap-1 self-start rounded-2xl p-1"
        >
          {modeTabs.map((tab) => {
            const Icon = tab.icon;
            const active = contentType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isPublishing}
                onClick={() => {
                  setContentType(tab.id);
                  setErrorMessage(null);
                  setAutoSavedOnFailure(false);
                  setUploadStates([]);
                  setSavedFeedback(false);
                  if (tab.id === 'reel') {
                    setMediaItems((prev) => prev.filter((item) => item.kind === 'video').slice(0, 1));
                  } else if (tab.id === 'story') {
                    setMediaItems((prev) => prev.slice(0, 1));
                  }
                  setActiveIndex(0);
                }}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'vybe-gradient-action text-white'
                    : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Media Picker & Live Preview */}
        <div className="space-y-4 lg:col-span-7">
          <div className="vybe-glass rounded-3xl p-5 sm:p-6">
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptAttribute}
              multiple={allowMultiple}
              onChange={(e) => handleFilesSelected(e.target.files)}
              className="sr-only"
              id="vybe-media-picker"
            />

            {mediaItems.length === 0 ? (
              <label
                htmlFor="vybe-media-picker"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFilesSelected(e.dataTransfer.files);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#1677FF]/28 bg-[#1677FF]/[0.05] px-6 text-center transition-colors hover:border-[#1677FF]/50 hover:bg-[#1677FF]/[0.09] dark:border-[#72D5FF]/22 dark:bg-[#101C30]/60 dark:hover:border-[#00CFFF]/50 dark:hover:bg-[#17263D] ${
                  isVerticalFormat ? 'min-h-[380px]' : 'min-h-[320px]'
                }`}
              >
                <div className="vybe-gradient-action flex h-14 w-14 items-center justify-center rounded-2xl text-white">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="mt-4 text-base font-semibold">
                  {isProcessing
                    ? 'Optimizing selected media...'
                    : contentType === 'reel'
                      ? 'Select a vertical video for your Reel'
                      : contentType === 'story'
                        ? 'Select a photo or video for your 24h Story'
                        : 'Select photos or videos for your Post'}
                </p>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                  {contentType === 'reel'
                    ? 'MP4, WebM, or MOV · Up to 100 MB · Max 3 minutes'
                    : contentType === 'story'
                      ? 'Images or videos up to 24-hour automatic expiry · Live viewer list'
                      : 'Choose up to 10 photos or videos · Automatic client-side image compression'}
                </p>
                <span className="vybe-gradient-action mt-5 inline-flex min-h-[44px] items-center rounded-2xl px-5 text-xs font-semibold text-white">
                  Choose from device
                </span>
              </label>
            ) : (
              <div className="space-y-4">
                <div
                  className={`relative mx-auto overflow-hidden rounded-2xl bg-[#080F1D] ${
                    isVerticalFormat ? 'aspect-[9/16] max-h-[520px]' : 'aspect-[4/3] w-full'
                  }`}
                >
                  {currentMedia?.kind === 'image' &&
                  (currentMedia.previewUrl || currentMedia.persistedThumbnailDataUrl) ? (
                    <img
                      src={currentMedia.previewUrl ?? currentMedia.persistedThumbnailDataUrl}
                      alt={currentMedia.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  ) : currentMedia?.kind === 'video' && currentMedia.previewUrl ? (
                    <video
                      key={currentMedia.id}
                      src={currentMedia.previewUrl}
                      controls
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center text-[#F5FAFF]">
                      <Clapperboard className="h-8 w-8 text-[#00CFFF]" />
                      <p className="mt-3 text-sm font-medium">{currentMedia?.name}</p>
                      <p className="mt-1 text-xs text-[#98B2D1]">
                        Re-select the video file to resume video playback and publish.
                      </p>
                    </div>
                  )}

                  {contentType === 'story' && caption.trim() && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#080F1D]/85 via-[#080F1D]/40 to-transparent p-5">
                      <p className="text-sm font-medium text-[#F5FAFF]">{caption.trim()}</p>
                    </div>
                  )}

                  {mediaItems.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveIndex((prev) => (prev - 1 + mediaItems.length) % mediaItems.length)
                        }
                        aria-label="Previous media"
                        className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-[#080F1D]/65 text-white backdrop-blur-md hover:bg-[#080F1D]/85 cursor-pointer"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveIndex((prev) => (prev + 1) % mediaItems.length)}
                        aria-label="Next media"
                        className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-[#080F1D]/65 text-white backdrop-blur-md hover:bg-[#080F1D]/85 cursor-pointer"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                      <div className="absolute right-3 top-3 rounded-xl bg-[#080F1D]/70 px-2.5 py-1 font-mono text-xs tabular-nums text-white backdrop-blur-md">
                        {activeIndex + 1}/{mediaItems.length}
                      </div>
                    </>
                  )}
                </div>

                {currentMedia && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                    <span className="truncate font-medium text-[#14243B] dark:text-[#F5FAFF]">
                      {currentMedia.name}
                    </span>
                    <span className="font-mono tabular-nums">
                      {currentMedia.width && currentMedia.height
                        ? `${currentMedia.width}×${currentMedia.height} · `
                        : ''}
                      {currentMedia.durationSec
                        ? `${formatDuration(currentMedia.durationSec)} · `
                        : ''}
                      {currentMedia.kind === 'image' &&
                      currentMedia.processedSizeBytes < currentMedia.originalSizeBytes
                        ? `${formatBytes(currentMedia.originalSizeBytes)} → ${formatBytes(currentMedia.processedSizeBytes)}`
                        : formatBytes(currentMedia.processedSizeBytes)}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {mediaItems.map((item, idx) => (
                    <div key={item.id} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveIndex(idx)}
                        className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border-2 transition-all cursor-pointer ${
                          idx === activeIndex
                            ? 'border-[#1677FF] dark:border-[#00CFFF]'
                            : 'border-transparent opacity-70 hover:opacity-100'
                        }`}
                      >
                        {item.kind === 'image' && (item.previewUrl || item.persistedThumbnailDataUrl) ? (
                          <img
                            src={item.previewUrl ?? item.persistedThumbnailDataUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[#101C30] text-[#00CFFF]">
                            <Play className="h-5 w-5" />
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isPublishing}
                        onClick={() => handleRemoveMedia(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#14243B] text-white shadow-md hover:bg-red-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}

                  {allowMultiple && mediaItems.length < 10 && (
                    <button
                      type="button"
                      disabled={isPublishing}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-[#1677FF]/35 text-[#1677FF] hover:bg-[#1677FF]/10 dark:border-[#72D5FF]/30 dark:text-[#00CFFF] cursor-pointer"
                      aria-label="Add another photo or video"
                    >
                      <Upload className="h-5 w-5" />
                    </button>
                  )}

                  {!allowMultiple && (
                    <button
                      type="button"
                      disabled={isPublishing}
                      onClick={() => fileInputRef.current?.click()}
                      className="ml-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1677FF]/16 px-3 text-xs font-semibold hover:bg-white/80 dark:border-[#72D5FF]/16 dark:hover:bg-[#20334D] cursor-pointer"
                    >
                      Replace file
                    </button>
                  )}
                </div>
              </div>
            )}

            {uploadStates.length > 0 && (
              <div className="mt-4 space-y-2.5 rounded-2xl border border-[#1677FF]/16 bg-white/60 p-3.5 dark:border-[#72D5FF]/16 dark:bg-[#101C30]/60">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>
                    {isPublishing
                      ? 'Uploading media...'
                      : uploadStates.some((s) => s.status === 'error')
                        ? 'Upload paused — failed items can be retried'
                        : 'Media upload complete'}
                  </span>
                  <span className="font-mono tabular-nums text-[#1677FF] dark:text-[#72D5FF]">
                    {Math.round(
                      uploadStates.reduce((sum, item) => sum + item.progress, 0) /
                        Math.max(1, uploadStates.length)
                    )}
                    %
                  </span>
                </div>
                {uploadStates.map((item) => (
                  <div key={item.mediaId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{item.fileName}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          item.status === 'error'
                            ? 'text-red-600 dark:text-red-300'
                            : item.status === 'done'
                              ? 'text-emerald-600 dark:text-emerald-300'
                              : 'text-[#1677FF] dark:text-[#72D5FF]'
                        }`}
                      >
                        {item.status === 'done'
                          ? 'Uploaded 100%'
                          : item.status === 'error'
                            ? `Failed (${item.progress}%)`
                            : item.status === 'uploading'
                              ? `Uploading ${item.progress}%`
                              : 'Queued'}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#1677FF]/12 dark:bg-[#72D5FF]/15">
                      <div
                        className={`h-full rounded-full transition-[width] duration-150 ${
                          item.status === 'error'
                            ? 'bg-red-500'
                            : item.status === 'done'
                              ? 'bg-emerald-500'
                              : 'bg-gradient-to-r from-[#1677FF] via-[#00CFFF] to-[#72D5FF]'
                        }`}
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 space-y-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs font-medium text-red-700 dark:text-red-200"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <p>{errorMessage}</p>
                    {autoSavedOnFailure && (
                      <p className="text-[11px] opacity-90">
                        Draft auto-saved on this device so you will not lose your post.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setErrorMessage(null)}
                    className="text-xs underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
                {mediaItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <button
                      type="button"
                      disabled={isPublishing || isProcessing}
                      onClick={() => void handlePublish()}
                      className="vybe-gradient-action inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-55"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry Publish</span>
                    </button>
                    {autoSavedOnFailure && (
                      <button
                        type="button"
                        onClick={onViewDraftsInProfile}
                        className="inline-flex min-h-[36px] items-center rounded-xl border border-red-500/25 px-3 text-xs font-semibold hover:bg-red-500/10 cursor-pointer"
                      >
                        View Saved Drafts
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Caption, Visibility, Hashtags & Publish Controls */}
        <div className="space-y-4 lg:col-span-5">
          <div className="vybe-glass rounded-3xl p-5 sm:p-6 space-y-5">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="vybe-caption" className="text-sm font-semibold">
                  {contentType === 'story' ? 'Story Caption (optional)' : 'Caption'}
                </label>
                <span className="font-mono text-xs tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
                  {caption.length} / {maxCaptionLength}
                </span>
              </div>
              <textarea
                id="vybe-caption"
                rows={contentType === 'story' ? 3 : 5}
                maxLength={maxCaptionLength}
                value={caption}
                disabled={isPublishing}
                onChange={(e) => {
                  setCaption(e.target.value);
                  setSavedFeedback(false);
                }}
                placeholder={
                  contentType === 'story'
                    ? 'Add a short story caption...'
                    : 'Write a caption and include #hashtags for discovery...'
                }
                className="mt-2.5 w-full resize-none rounded-2xl border border-[#1677FF]/16 bg-white/80 p-3.5 text-sm text-[#14243B] placeholder:text-[#4D6687]/75 focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:placeholder:text-[#98B2D1]/70 dark:focus:border-[#00CFFF]"
              />
            </div>

            {contentType !== 'story' && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#4D6687] dark:text-[#98B2D1]">
                  Detected hashtags
                </p>
                {hashtags.length > 0 ? (
                  <p className="text-xs font-medium text-[#1677FF] dark:text-[#72D5FF]">
                    {hashtags.join(' · ')}
                  </p>
                ) : (
                  <p className="text-xs text-[#4D6687]/80 dark:text-[#98B2D1]/75">
                    Type #tags in your caption to index them automatically.
                  </p>
                )}
              </div>
            )}

            {/* Audience Visibility */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#4D6687] dark:text-[#98B2D1]">
                Audience
              </p>
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#E8F1FC] p-1 dark:bg-[#101C30]">
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => setVisibility('public')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    visibility === 'public'
                      ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5 text-[#1677FF] dark:text-[#00CFFF]" />
                  <span>Public</span>
                </button>
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={() => setVisibility('private')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    visibility === 'private'
                      ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 text-[#1677FF] dark:text-[#00CFFF]" />
                  <span>Only Me</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={isPublishing || isProcessing}
                onClick={() => void handlePublish()}
                className="vybe-gradient-action flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-55 cursor-pointer"
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Publishing to VYBE...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>
                      {!firebaseUser
                        ? 'Sign In to Publish'
                        : !profile || !isEmailVerified
                          ? 'Verify & Complete Profile to Publish'
                          : contentType === 'story'
                            ? 'Share 24h Story'
                            : contentType === 'reel'
                              ? 'Publish Reel'
                              : 'Publish Post'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isPublishing}
                onClick={handleSaveLocalDraft}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/16 bg-white/75 px-4 text-xs font-semibold text-[#14243B] transition-colors hover:bg-white dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:hover:bg-[#20334D] cursor-pointer"
              >
                <Save className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
                <span>Save Local Draft</span>
              </button>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={handleResetComposer}
                  className="min-h-[40px] px-2 text-xs font-medium text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF] cursor-pointer"
                >
                  Clear composer
                </button>
                {editingDraft && (
                  <button
                    type="button"
                    disabled={isPublishing}
                    onClick={() => {
                      onDeleteDraft(editingDraft.id);
                      handleResetComposer();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 px-2 text-xs font-medium text-red-600 hover:underline dark:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete draft</span>
                  </button>
                )}
              </div>
            </div>

            {publishedFeedback && (
              <div
                role="status"
                className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{publishedFeedback}</span>
                </div>
              </div>
            )}

            {savedFeedback && (
              <div
                role="status"
                className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>Draft saved on this device</span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={onViewDraftsInProfile}
                    className="font-semibold underline cursor-pointer"
                  >
                    Open in Profile Drafts
                  </button>
                  {contentType === 'reel' && mediaItems.some((m) => m.previewUrl) && (
                    <button
                      type="button"
                      onClick={onPreviewInReels}
                      className="font-semibold underline cursor-pointer"
                    >
                      Preview in Reels Player
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
