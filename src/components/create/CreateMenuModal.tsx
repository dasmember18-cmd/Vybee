import React, { useEffect } from 'react';
import { Image, Sparkles, Clapperboard, X, ArrowRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CreateContentType } from '../../types/vybe';

interface CreateMenuModalProps {
  open: boolean;
  onClose: () => void;
  onSelectType: (type: CreateContentType) => void;
}

const CREATE_OPTIONS: Array<{
  type: CreateContentType;
  title: string;
  description: string;
  spec: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}> = [
  {
    type: 'post',
    title: 'Create Post',
    description: 'Share single or multi-photo galleries and video posts with captions and hashtags.',
    spec: 'Photos & Video · Multi-media',
    icon: Image,
    accentClass: 'from-[#1677FF] to-[#00AFCB]',
  },
  {
    type: 'story',
    title: 'Upload Story',
    description: 'Capture ephemeral vertical moments with captions that expire after 24 hours.',
    spec: '9:16 Vertical · 24h window',
    icon: Sparkles,
    accentClass: 'from-[#0099FF] to-[#00CFFF]',
  },
  {
    type: 'reel',
    title: 'Upload Reel',
    description: 'Publish full-screen vertical short videos with optimized playback and preview.',
    spec: 'Short Video · Full-screen',
    icon: Clapperboard,
    accentClass: 'from-[#0284C7] to-[#72D5FF]',
  },
];

export const CreateMenuModal: React.FC<CreateMenuModalProps> = ({
  open,
  onClose,
  onSelectType,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#080F1D]/65 p-0 backdrop-blur-md sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-menu-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="vybe-glass-elevated pb-safe w-full max-w-md rounded-t-3xl p-6 text-[#14243B] sm:rounded-3xl dark:text-[#F5FAFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#1677FF]/20 sm:hidden dark:bg-[#72D5FF]/25" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="create-menu-title" className="text-xl font-semibold tracking-tight">
                  Create on VYBE
                </h2>
                <p className="mt-1 text-sm text-[#4D6687] dark:text-[#98B2D1]">
                  Choose a format to pick media, preview, and compose.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close create menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#4D6687] transition-colors hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {CREATE_OPTIONS.map((option) => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.type}
                    type="button"
                    onClick={() => onSelectType(option.type)}
                    className="group flex min-h-[76px] w-full items-center gap-4 rounded-2xl border border-[#1677FF]/14 bg-white/75 p-4 text-left transition-all duration-150 hover:border-[#1677FF]/40 hover:bg-white active:scale-[0.99] dark:border-[#72D5FF]/16 dark:bg-[#101C30]/75 dark:hover:border-[#00CFFF]/45 dark:hover:bg-[#17263D] cursor-pointer"
                  >
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${option.accentClass} text-white shadow-md`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-semibold">{option.title}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#4D6687] transition-transform duration-150 group-hover:translate-x-0.5 dark:text-[#98B2D1]" />
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
                        {option.description}
                      </p>
                      <p className="mt-1.5 text-[11px] font-medium text-[#1677FF] dark:text-[#72D5FF]">
                        {option.spec}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
