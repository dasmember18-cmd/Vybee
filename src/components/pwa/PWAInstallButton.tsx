import React, { useState } from 'react';
import { Download, Share, X, Check } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  showUnavailableHint?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
  showUnavailableHint = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (!showUnavailableHint) return null;
    return (
      <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
        <Check className="h-4 w-4" />
        <span>Installed as App</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`vybe-gradient-action inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold text-white transition-transform duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer ${
          fullWidth ? 'w-full' : ''
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{compact ? 'Install' : 'Install VYBE'}</span>
      </button>
    );
  }

  if (isIOS || showUnavailableHint) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#1677FF]/22 bg-[#1677FF]/10 px-4 py-2.5 text-sm font-semibold text-[#1677FF] transition-colors hover:bg-[#1677FF]/15 dark:border-[#72D5FF]/20 dark:bg-[#17263D]/80 dark:text-[#72D5FF] dark:hover:bg-[#20334D] whitespace-nowrap shrink-0 cursor-pointer ${
            fullWidth ? 'w-full' : ''
          }`}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>{isIOS ? 'Install on iOS' : 'How to Install'}</span>
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#080F1D]/70 p-4 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="vybe-glass-elevated w-full max-w-sm rounded-3xl p-6 text-[#14243B] dark:text-[#F5FAFF]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 id="pwa-install-guide-title" className="text-lg font-semibold">
                    Install VYBE
                  </h3>
                  <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                    Add VYBE to your home screen for a full-screen app experience.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isIOS ? (
                <ol className="mt-5 space-y-3 text-sm text-[#14243B] dark:text-[#F5FAFF]/90">
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#1677FF] dark:text-[#00CFFF] pt-0.5">01</span>
                    <span>
                      Tap the <Share className="inline h-3.5 w-3.5 mx-0.5" /> <strong>Share</strong> button in Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#1677FF] dark:text-[#00CFFF] pt-0.5">02</span>
                    <span>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#1677FF] dark:text-[#00CFFF] pt-0.5">03</span>
                    <span>
                      Tap <strong>Add</strong> to launch VYBE in standalone mode.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="mt-5 space-y-3 text-sm text-[#14243B] dark:text-[#F5FAFF]/90">
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#1677FF] dark:text-[#00CFFF] pt-0.5">01</span>
                    <span>Open your browser menu or address bar install icon.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#1677FF] dark:text-[#00CFFF] pt-0.5">02</span>
                    <span>Select <strong>Install VYBE</strong> or <strong>Add to Home Screen</strong>.</span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="vybe-gradient-action mt-6 min-h-[44px] w-full rounded-2xl px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
