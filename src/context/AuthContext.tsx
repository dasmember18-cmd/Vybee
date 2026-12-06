import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getIdToken,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  FirestoreUserProfile,
  mapPrivateSettingsDoc,
  mapUserDoc,
} from '../services/userService';
import { AppPreferences } from '../types/vybe';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: FirestoreUserProfile | null;
  syncedPreferences: AppPreferences | null;
  authReady: boolean;
  profileLoading: boolean;
  isEmailVerified: boolean;
  needsProfileSetup: boolean;
  signInWithGoogle: () => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  resendVerificationEmail: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<FirestoreUserProfile | null>(null);
  const [syncedPreferences, setSyncedPreferences] = useState<AppPreferences | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // 1. Track persistent Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setEmailVerifiedFlag(Boolean(user?.emailVerified));
      setProfileLoading(Boolean(user));
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setSyncedPreferences(null);
      }
    });
    return unsubscribe;
  }, []);

  // 2. Subscribe to real-time Firestore profile & private settings ONLY when authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    setProfileLoading(true);
    const userPath = `users/${firebaseUser.uid}`;
    const privateSettingsPath = `users/${firebaseUser.uid}/private/settings`;

    const unsubProfile = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snapshot) => {
        if (snapshot.exists()) {
          setProfile(mapUserDoc(snapshot.data() as Record<string, unknown>));
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (error) => {
        setProfileLoading(false);
        try {
          handleFirestoreError(error, OperationType.GET, userPath);
        } catch {
          // Logged via handleFirestoreError
        }
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'users', firebaseUser.uid, 'private', 'settings'),
      (snapshot) => {
        if (snapshot.exists()) {
          const mapped = mapPrivateSettingsDoc(snapshot.data() as Record<string, unknown>);
          setSyncedPreferences(mapped);
        } else {
          setSyncedPreferences(null);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, privateSettingsPath);
        } catch {
          // Logged via handleFirestoreError
        }
      }
    );

    return () => {
      unsubProfile();
      unsubSettings();
    };
  }, [authReady, firebaseUser]);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    setEmailVerifiedFlag(Boolean(cred.user.emailVerified));
  }, []);

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      await sendEmailVerification(cred.user);
      setEmailVerifiedFlag(Boolean(cred.user.emailVerified));
    },
    []
  );

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    setEmailVerifiedFlag(Boolean(cred.user.emailVerified));
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    // Force refresh ID token so Firestore security rules immediately observe email_verified == true
    await getIdToken(auth.currentUser, true);
    const verified = Boolean(auth.currentUser.emailVerified);
    setEmailVerifiedFlag(verified);
    setFirebaseUser(auth.currentUser);
    return verified;
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
    setSyncedPreferences(null);
  }, []);

  const isEmailVerified = Boolean(firebaseUser && (emailVerifiedFlag || firebaseUser.emailVerified));
  const needsProfileSetup = Boolean(authReady && firebaseUser && !profileLoading && !profile);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      syncedPreferences,
      authReady,
      profileLoading,
      isEmailVerified,
      needsProfileSetup,
      signInWithGoogle,
      registerWithEmail,
      loginWithEmail,
      sendPasswordReset,
      refreshVerificationStatus,
      resendVerificationEmail,
      logout,
    }),
    [
      firebaseUser,
      profile,
      syncedPreferences,
      authReady,
      profileLoading,
      isEmailVerified,
      needsProfileSetup,
      signInWithGoogle,
      registerWithEmail,
      loginWithEmail,
      sendPasswordReset,
      refreshVerificationStatus,
      resendVerificationEmail,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
