import React, { useEffect, useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ExternalLink,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { FIREBASE_CONSOLE_AUTH_URL } from '../../lib/firebase';
import { formatFirebaseAuthError } from '../../lib/firestoreError';
import { validateDisplayName, validateEmail, validatePassword } from '../../lib/validation';
import { VybeLogo } from '../ui/VybeLogo';

export type AuthModalMode = 'login' | 'register' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  onClose,
}) => {
  const { signInWithGoogle, loginWithEmail, registerWithEmail, sendPasswordReset } = useAuth();

  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !googleLoading) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, googleLoading, onClose]);

  const switchMode = (next: AuthModalMode) => {
    setMode(next);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (error) {
      setErrorMessage(formatFirebaseAuthError(error));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const emailErr = validateEmail(email);
    if (emailErr) {
      setErrorMessage(emailErr);
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordReset(email);
        setSuccessMessage(
          `Password reset link sent to ${email.trim()}. Check your inbox and spam folder.`
        );
      } catch (error) {
        setErrorMessage(formatFirebaseAuthError(error));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      const nameErr = validateDisplayName(displayName);
      if (nameErr) {
        setErrorMessage(nameErr);
        return;
      }
      const passErr = validatePassword(password);
      if (passErr) {
        setErrorMessage(passErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        await registerWithEmail(email, password, displayName);
        onClose();
      } catch (error) {
        setErrorMessage(formatFirebaseAuthError(error));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMessage('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      await loginWithEmail(email, password);
      onClose();
    } catch (error) {
      setErrorMessage(formatFirebaseAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || googleLoading;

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
          aria-labelledby="vybe-auth-modal-title"
          onClick={() => !busy && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-6 text-[#14243B] sm:rounded-3xl dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#1677FF]/20 sm:hidden dark:bg-[#72D5FF]/25" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <VybeLogo size="sm" />
                <h2 id="vybe-auth-modal-title" className="mt-3 text-xl font-bold tracking-tight">
                  {mode === 'login'
                    ? 'Sign in to VYBE'
                    : mode === 'register'
                      ? 'Create your VYBE account'
                      : 'Reset your password'}
                </h2>
                <p className="mt-1 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  {mode === 'login'
                    ? 'Persistent session secured by Firebase Authentication.'
                    : mode === 'register'
                      ? 'Register with email or continue instantly with Google.'
                      : 'We will email you a secure password recovery link.'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                aria-label="Close authentication modal"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {mode !== 'reset' ? (
              <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl bg-[#E8F1FC] p-1 dark:bg-[#101C30]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => switchMode('login')}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => switchMode('register')}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-[#14243B] shadow-sm dark:bg-[#20334D] dark:text-[#F5FAFF]'
                      : 'text-[#4D6687] hover:text-[#14243B] dark:text-[#98B2D1] dark:hover:text-[#F5FAFF]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => switchMode('login')}
                className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Sign In</span>
              </button>
            )}

            {mode !== 'reset' && (
              <div className="mt-5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-2xl border border-[#1677FF]/18 bg-white/85 px-4 text-sm font-semibold text-[#14243B] shadow-sm transition-all hover:bg-white active:scale-[0.99] disabled:opacity-60 dark:border-[#72D5FF]/20 dark:bg-[#17263D] dark:text-[#F5FAFF] dark:hover:bg-[#20334D] cursor-pointer"
                >
                  {googleLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  )}
                  <span>Continue with Google</span>
                </button>

                <div className="my-5 flex items-center gap-3 text-xs text-[#4D6687] dark:text-[#98B2D1]">
                  <span className="h-px flex-1 bg-[#1677FF]/12 dark:bg-[#72D5FF]/15" />
                  <span>or with email</span>
                  <span className="h-px flex-1 bg-[#1677FF]/12 dark:bg-[#72D5FF]/15" />
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-display-name" className="block text-xs font-semibold">
                    Display Name
                  </label>
                  <div className="relative mt-1.5">
                    <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
                    <input
                      id="auth-display-name"
                      type="text"
                      autoComplete="name"
                      maxLength={60}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 pl-10 pr-4 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold">
                  Email Address
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    disabled={busy}
                    className="min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 pl-10 pr-4 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="block text-xs font-semibold">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-[#1677FF] hover:underline dark:text-[#72D5FF] cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'Min 8 chars, letter & number' : '••••••••'}
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 pl-10 pr-12 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-confirm-password" className="block text-xs font-semibold">
                    Confirm Password
                  </label>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4D6687] dark:text-[#98B2D1]" />
                    <input
                      id="auth-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 pl-10 pr-4 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
                    />
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="space-y-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-700 dark:text-red-200"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="break-words">{errorMessage}</span>
                  </div>
                  {errorMessage.includes('Email/Password sign-in is not yet enabled') && (
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] opacity-90">
                        In Firebase Console: Sign-in method → Email/Password → toggle Enable ON →
                        Save.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={FIREBASE_CONSOLE_AUTH_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700"
                        >
                          <span>Open Firebase Auth Settings</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleGoogleSignIn}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-white/85 px-3 text-xs font-semibold text-[#14243B] hover:bg-white dark:bg-[#17263D] dark:text-[#F5FAFF] dark:hover:bg-[#20334D] cursor-pointer"
                        >
                          <span>Continue with Google Instead</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{successMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="vybe-gradient-action flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold text-white transition-transform active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {mode === 'login'
                    ? 'Sign In'
                    : mode === 'register'
                      ? 'Create Account'
                      : 'Send Reset Link'}
                </span>
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
