import React from 'react';
import {
  Copy,
  Forward,
  Loader2,
  Reply,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { ChatMessageRecord } from '../../types/vybe';

interface MessageActionSheetProps {
  message: ChatMessageRecord | null;
  isMine: boolean;
  busyAction: 'delete' | 'unsend' | null;
  onClose: () => void;
  onReply: (message: ChatMessageRecord) => void;
  onForward: (message: ChatMessageRecord) => void;
  onCopy: (message: ChatMessageRecord) => void;
  onDeleteForMe: (message: ChatMessageRecord) => void;
  onUnsendForEveryone: (message: ChatMessageRecord) => void;
}

export const MessageActionSheet: React.FC<MessageActionSheetProps> = ({
  message,
  isMine,
  busyAction,
  onClose,
  onReply,
  onForward,
  onCopy,
  onDeleteForMe,
  onUnsendForEveryone,
}) => {
  if (!message) return null;

  const isBusy = busyAction !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Message actions"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#060D1A]/60 p-3 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-[#1677FF]/18 bg-white/95 shadow-2xl dark:border-[#72D5FF]/20 dark:bg-[#101C30]/98"
      >
        {/* Selected Message Preview */}
        <div className="flex items-start justify-between gap-3 border-b border-[#1677FF]/12 px-4 py-3.5 dark:border-[#72D5FF]/14">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4D6687] dark:text-[#98B2D1]">
              {message.messageType === 'voice' ? 'Voice Message' : 'Message'}
            </p>
            <p className="mt-1 line-clamp-2 text-xs text-[#14243B] dark:text-[#F5FAFF]">
              {message.text}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close message menu"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#4D6687] hover:bg-[#1677FF]/10 dark:text-[#98B2D1] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Actions */}
        <div className="divide-y divide-[#1677FF]/10 p-1.5 dark:divide-[#72D5FF]/10">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onReply(message);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-medium text-[#14243B] transition hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <Reply className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
            <span>Reply</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onForward(message);
              onClose();
            }}
            className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-medium text-[#14243B] transition hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <Forward className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
            <span>Forward</span>
          </button>

          {message.messageType !== 'voice' && message.text && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onCopy(message);
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-medium text-[#14243B] transition hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
            >
              <Copy className="h-4 w-4 text-[#1677FF] dark:text-[#00CFFF]" />
              <span>Copy Text</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDeleteForMe(message)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-medium text-[#14243B] transition hover:bg-[#1677FF]/10 dark:text-[#F5FAFF] dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Trash2 className="h-4 w-4 text-amber-500" />
              <span>Delete for me</span>
            </span>
            {busyAction === 'delete' && <Loader2 className="h-4 w-4 animate-spin" />}
          </button>

          {isMine && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onUnsendForEveryone(message)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400 cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Undo2 className="h-4 w-4" />
                <span>Unsend for everyone</span>
              </span>
              {busyAction === 'unsend' && <Loader2 className="h-4 w-4 animate-spin" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
