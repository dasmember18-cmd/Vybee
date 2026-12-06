import { useCallback, useEffect, useState } from 'react';
import { LocalDraft } from '../types/vybe';

const DRAFTS_STORAGE_KEY = 'vybe_local_drafts_v1';

function loadStoredDrafts(): LocalDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function serializeDraftsForStorage(drafts: LocalDraft[]): LocalDraft[] {
  return drafts.map((draft) => ({
    ...draft,
    media: draft.media.map((item) => ({
      ...item,
      // Blob object URLs do not survive reload; persist compact thumbnail data URLs when present
      previewUrl: undefined,
    })),
  }));
}

export function useLocalDrafts() {
  const [drafts, setDrafts] = useState<LocalDraft[]>(loadStoredDrafts);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DRAFTS_STORAGE_KEY,
        JSON.stringify(serializeDraftsForStorage(drafts))
      );
    } catch {
      // Ignore quota exceeded errors gracefully
    }
  }, [drafts]);

  const saveDraft = useCallback((draft: LocalDraft) => {
    setDrafts((prev) => {
      const exists = prev.some((item) => item.id === draft.id);
      if (exists) {
        return prev
          .map((item) => (item.id === draft.id ? draft : item))
          .sort((a, b) => b.updatedAt - a.updatedAt);
      }
      return [draft, ...prev].slice(0, 20);
    });
  }, []);

  const deleteDraft = useCallback((id: string) => {
    setDrafts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAllDrafts = useCallback(() => {
    setDrafts([]);
  }, []);

  return {
    drafts,
    saveDraft,
    deleteDraft,
    clearAllDrafts,
  };
}
