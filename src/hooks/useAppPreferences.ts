import { useCallback, useEffect, useState } from 'react';
import { AppPreferences } from '../types/vybe';

const PREFS_STORAGE_KEY = 'vybe_app_preferences_v1';

const DEFAULT_PREFERENCES: AppPreferences = {
  privateAccount: false,
  messagePrivacy: 'everyone',
  showOnlineStatus: true,
  notifications: {
    followers: true,
    likes: true,
    comments: true,
    messages: true,
    storyReactions: true,
  },
};

function loadPreferences(): AppPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      notifications: {
        ...DEFAULT_PREFERENCES.notifications,
        ...(parsed?.notifications ?? {}),
      },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function useAppPreferences() {
  const [preferences, setPreferences] = useState<AppPreferences>(loadPreferences);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage write failure
    }
  }, [preferences]);

  const updatePreferences = useCallback((updater: (prev: AppPreferences) => AppPreferences) => {
    setPreferences((prev) => updater(prev));
  }, []);

  return {
    preferences,
    updatePreferences,
  };
}
