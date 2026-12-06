import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Camera,
  Check,
  AlertCircle,
  Loader2,
  MailCheck,
  RefreshCw,
  LogOut,
  Trash2,
  Lock,
  Globe,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { formatMediaUploadError } from '../../lib/firestoreError';
import {
  BIO_MAX,
  DISPLAY_NAME_MAX,
  normalizeUsername,
  USERNAME_MAX,
  validateBio,
  validateDisplayName,
  validatePhotoUrl,
  validateUsername,
} from '../../lib/validation';
import {
  checkUsernameAvailability,
  createUserProfileAndSettings,
  updateUserProfile,
  uploadProfileAvatar,
} from '../../services/userService';
import { AppPreferences } from '../../types/vybe';

interface ProfileEditorModalProps {
  open: boolean;
  isOnboarding?: boolean;
  preferences: AppPreferences;
  onClose: () => void;
}

export const ProfileEditorModal: React.FC<ProfileEditorModalProps> = ({
  open,
  isOnboarding = false,
  preferences,
  onClose,
}) => {
  const {
    firebaseUser,
    profile,
    isEmailVerified,
    refreshVerificationStatus,
    resendVerificationEmail,
    logout,
  } = useAuth();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'unavailable'
  >('idle');
  const [usernameHint, setUsernameHint] = useState<string>('');

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !firebaseUser) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setUploadProgress(null);

    if (profile) {
      setUsername(profile.username);
      setDisplayName(profile.displayName);
      setBio(profile.bio);
      setPhotoURL(profile.photoURL);
      setIsPrivate(profile.isPrivate);
      setUsernameStatus('available');
      setUsernameHint('Current username');
    } else {
      const emailPrefix = (firebaseUser.email ?? '')
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18);
      const suggested = emailPrefix.length >= 3 ? emailPrefix : '';
      setUsername(suggested);
      setDisplayName(firebaseUser.displayName ?? '');
      setBio('');
      const initialPhoto = firebaseUser.photoURL ?? '';
      setPhotoURL(validatePhotoUrl(initialPhoto) === null ? initialPhoto : '');
      setIsPrivate(preferences.privateAccount);
      setUsernameStatus('idle');
      setUsernameHint('');
    }
  }, [open, firebaseUser, profile, preferences.privateAccount]);

  useEffect(() => {
    if (!open || !firebaseUser || !isEmailVerified) return;

    const normalized = normalizeUsername(username);
    if (!normalized) {
      setUsernameStatus('idle');
      setUsernameHint('3–24 lowercase letters, numbers, or underscores.');
      return;
    }

    const validationError = validateUsername(normalized);
    if (validationError) {
      setUsernameStatus('unavailable');
      setUsernameHint(validationError);
      return;
    }

    if (profile && normalized === profile.username) {
      setUsernameStatus('available');
      setUsernameHint('Current username');
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameHint('Checking availability...');

    const timer = window.setTimeout(async () => {
      try {
        const result = await checkUsernameAvailability(normalized, profile?.username);
        if (cancelled) return;
        if (result.available) {
          setUsernameStatus('available');
          setUsernameHint(`@${result.normalized} is available`);
        } else {
          setUsernameStatus('unavailable');
          setUsernameHint(result.reason ?? 'Username is already taken.');
        }
      } catch {
        if (!cancelled) {
          setUsernameStatus('idle');
          setUsernameHint('Could not verify username availability right now.');
        }
      }
    }, 360);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, open, firebaseUser, isEmailVerified, profile]);

  const handleAvatarSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !firebaseUser) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setUploadProgress(1);

    try {
      const url = await uploadProfileAvatar({
        uid: firebaseUser.uid,
        file: fileList[0],
        onProgress: (percent) => setUploadProgress(Math.max(1, percent)),
      });
      setPhotoURL(url);
      setStatusMessage('Profile photo uploaded to Cloudinary. Save profile to apply.');
    } catch (error) {
      setErrorMessage(formatMediaUploadError(error));
    } finally {
      setUploadProgress(null);
      if (avatarInputRef.current) {
        avatarInputRef.current.value = '';
      }
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!firebaseUser) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const normalized = normalizeUsername(username);
    const usernameErr = validateUsername(normalized);
    if (usernameErr) {
      setErrorMessage(usernameErr);
      return;
    }
    const nameErr = validateDisplayName(displayName);
    if (nameErr) {
      setErrorMessage(nameErr);
      return;
    }
    const bioErr = validateBio(bio);
    if (bioErr) {
      setErrorMessage(bioErr);
      return;
    }

    setSaving(true);
    try {
      if (profile) {
        await updateUserProfile({
          currentProfile: profile,
          username: normalized,
          displayName,
          bio,
          photoURL,
          isPrivate,
        });
      } else {
        await createUserProfileAndSettings({
          uid: firebaseUser.uid,
          email: firebaseUser.email ?? '',
          username: normalized,
          displayName,
          bio,
          photoURL,
          isPrivate,
          preferences,
        });
      }
      onClose();
    } catch (error) {
      let msg = error instanceof Error ? error.message : 'Failed to save profile.';
      try {
        const parsed = JSON.parse(msg);
        if (parsed && typeof parsed.error === 'string') {
          msg = parsed.error;
        }
      } catch {
        // Keep plain message
      }
      setErrorMessage(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCheckVerification = async () => {
    setVerifying(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const verified = await refreshVerificationStatus();
      if (verified) {
        setStatusMessage('Email verified! You can now claim your username and save your profile.');
      } else {
        setErrorMessage(
          'Email is still unverified. Click the verification link sent to your inbox, then tap refresh.'
        );
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not refresh status.');
    } finally {
      setVerifying(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorMessage(null);
    setResendCooldown(true);
    try {
      await resendVerificationEmail();
      setStatusMessage(`Verification email resent to ${firebaseUser?.email ?? 'your inbox'}.`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not resend verification email.'
      );
    } finally {
      window.setTimeout(() => setResendCooldown(false), 10000);
    }
  };

  if (!firebaseUser) return null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#080F1D]/70 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-editor-title"
          onClick={() => !saving && uploadProgress === null && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-6 text-[#14243B] sm:rounded-3xl dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#1677FF]/20 sm:hidden dark:bg-[#72D5FF]/25" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="profile-editor-title" className="text-xl font-bold tracking-tight">
                  {!isEmailVerified
                    ? 'Verify Your Email'
                    : profile
                      ? 'Edit Profile'
                      : 'Complete Your VYBE Profile'}
                </h2>
                <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  {!isEmailVerified
                    ? 'Verified email is required by Firestore security rules before creating your profile.'
                    : profile
                      ? 'Changes save directly to Cloud Firestore.'
                      : 'Claim a unique username to finish setting up your account.'}
                </p>
              </div>
              <button
                type="button"
                disabled={saving || uploadProgress !== null}
                onClick={onClose}
                aria-label="Close profile editor"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!isEmailVerified ? (
              <div className="mt-6 space-y-4">
                <div className="rounded-2xl border border-[#1677FF]/25 bg-[#1677FF]/10 p-4 text-sm leading-relaxed dark:border-[#00CFFF]/25 dark:bg-[#00CFFF]/10">
                  <div className="flex items-center gap-2 font-semibold">
                    <MailCheck className="h-5 w-5 text-[#1677FF] dark:text-[#00CFFF]" />
                    <span>Verification sent to {firebaseUser.email}</span>
                  </div>
                  <p className="mt-2 text-xs text-[#4D6687] dark:text-[#F5FAFF]/85">
                    Open the verification email from Firebase, click the confirmation link, then
                    tap <strong>Refresh Verification Status</strong> below.
                  </p>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {statusMessage && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200"
                  >
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={handleCheckVerification}
                    className="vybe-gradient-action flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white cursor-pointer"
                  >
                    {verifying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    <span>I&apos;ve Verified — Refresh Status</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={resendCooldown}
                      onClick={handleResendVerification}
                      className="min-h-[44px] rounded-2xl border border-[#1677FF]/16 bg-white/75 px-3 text-xs font-semibold hover:bg-white disabled:opacity-50 dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:hover:bg-[#20334D] cursor-pointer"
                    >
                      {resendCooldown ? 'Sent — Wait 10s' : 'Resend Email'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await logout();
                        onClose();
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 text-xs font-semibold text-red-700 hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSave} className="mt-5 space-y-4" noValidate>
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <div className="vybe-story-ring flex h-20 w-20 items-center justify-center rounded-full p-[2.5px]">
                      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#E8F1FC] dark:bg-[#080F1D]">
                        {photoURL ? (
                          <img
                            src={photoURL}
                            alt="Profile avatar preview"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="font-display text-2xl font-bold text-[#1677FF] dark:text-[#72D5FF]">
                            {(displayName.trim() || username || 'V').charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                    </div>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleAvatarSelected(e.target.files)}
                      className="sr-only"
                      id="vybe-avatar-upload"
                    />
                    <label
                      htmlFor="vybe-avatar-upload"
                      aria-label="Upload profile photo"
                      className="vybe-gradient-action absolute -bottom-1 -right-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white shadow-md"
                    >
                      <Camera className="h-4 w-4" />
                    </label>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-sm font-semibold">Profile Picture</p>
                    <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">
                      JPG, PNG, or WebP · Auto-cropped &amp; uploaded securely to Cloudinary.
                    </p>
                    {uploadProgress !== null ? (
                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1677FF]/15 dark:bg-[#72D5FF]/15">
                          <div
                            className="h-full bg-gradient-to-r from-[#1677FF] via-[#00CFFF] to-[#72D5FF] transition-[width]"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="font-mono text-[11px] tabular-nums text-[#1677FF] dark:text-[#72D5FF]">
                          Uploading {uploadProgress}%
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => avatarInputRef.current?.click()}
                          className="text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
                        >
                          Upload photo
                        </button>
                        {photoURL && (
                          <button
                            type="button"
                            onClick={() => setPhotoURL('')}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="profile-username" className="text-xs font-semibold">
                      Username
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
                      {normalizeUsername(username).length}/{USERNAME_MAX}
                    </span>
                  </div>
                  <div className="relative mt-1.5">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#4D6687] dark:text-[#98B2D1]">
                      @
                    </span>
                    <input
                      id="profile-username"
                      type="text"
                      maxLength={USERNAME_MAX}
                      value={username}
                      onChange={(e) =>
                        setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                      }
                      placeholder="your_handle"
                      disabled={saving}
                      className="min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 pl-8 pr-10 font-mono text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2">
                      {usernameStatus === 'checking' && (
                        <Loader2 className="h-4 w-4 animate-spin text-[#1677FF] dark:text-[#00CFFF]" />
                      )}
                      {usernameStatus === 'available' && (
                        <Check className="h-4 w-4 text-emerald-500" />
                      )}
                      {usernameStatus === 'unavailable' && (
                        <AlertCircle className="h-4 w-4 text-red-500" />
                      )}
                    </span>
                  </div>
                  {usernameHint && (
                    <p
                      className={`mt-1 text-xs ${
                        usernameStatus === 'available'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : usernameStatus === 'unavailable'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[#4D6687] dark:text-[#98B2D1]'
                      }`}
                    >
                      {usernameHint}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="profile-display-name" className="text-xs font-semibold">
                      Display Name
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
                      {displayName.length}/{DISPLAY_NAME_MAX}
                    </span>
                  </div>
                  <input
                    id="profile-display-name"
                    type="text"
                    maxLength={DISPLAY_NAME_MAX}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="How people see your name"
                    disabled={saving}
                    className="mt-1.5 min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 px-4 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="profile-bio" className="text-xs font-semibold">
                      Bio
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[#4D6687] dark:text-[#98B2D1]">
                      {bio.length}/{BIO_MAX}
                    </span>
                  </div>
                  <textarea
                    id="profile-bio"
                    rows={3}
                    maxLength={BIO_MAX}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Tell people a bit about what you create and share..."
                    disabled={saving}
                    className="mt-1.5 w-full resize-none rounded-2xl border border-[#1677FF]/16 bg-white/80 p-3.5 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#1677FF]/14 bg-white/65 p-3.5 dark:border-[#72D5FF]/14 dark:bg-[#101C30]/65">
                  <div className="flex items-center gap-3">
                    {isPrivate ? (
                      <Lock className="h-4 w-4 text-[#1677FF] dark:text-[#72D5FF]" />
                    ) : (
                      <Globe className="h-4 w-4 text-[#00AFCB] dark:text-[#00CFFF]" />
                    )}
                    <div>
                      <p className="text-xs font-semibold">
                        {isPrivate ? 'Private Account' : 'Public Account'}
                      </p>
                      <p className="text-[11px] text-[#4D6687] dark:text-[#98B2D1]">
                        {isPrivate
                          ? 'Only approved followers will see your content.'
                          : 'Discoverable across VYBE Explore.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isPrivate}
                    onClick={() => setIsPrivate((prev) => !prev)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      isPrivate
                        ? 'bg-gradient-to-r from-[#1677FF] to-[#00CFFF]'
                        : 'bg-[#1677FF]/20 dark:bg-[#72D5FF]/20'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-150 ${
                        isPrivate ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-700 dark:text-red-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="break-words">{errorMessage}</span>
                  </div>
                )}

                {statusMessage && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200"
                  >
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                )}

                <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:justify-end">
                  {!isOnboarding && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={onClose}
                      className="min-h-[46px] rounded-2xl border border-[#1677FF]/16 px-5 text-sm font-semibold hover:bg-[#1677FF]/8 dark:border-[#72D5FF]/18 dark:hover:bg-[#72D5FF]/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={
                      saving ||
                      uploadProgress !== null ||
                      usernameStatus === 'checking' ||
                      usernameStatus === 'unavailable'
                    }
                    className="vybe-gradient-action flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold text-white transition-transform active:scale-[0.99] disabled:opacity-55 cursor-pointer"
                  >
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{profile ? 'Save Profile Changes' : 'Create Profile'}</span>
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
