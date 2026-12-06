import React, { useState } from 'react';
import { Ban, Flag, X, Loader2, Check, AlertCircle } from 'lucide-react';
import { blockUser, submitAbuseReport, unblockUser } from '../../services/blockReportService';
import { ReportReason } from '../../types/vybe';
import { REPORT_DETAILS_MAX } from '../../lib/validation';

interface BlockReportModalProps {
  open: boolean;
  mode: 'block' | 'report';
  onClose: () => void;
  myUid: string;
  targetUid: string;
  targetName: string;
  targetUsername: string;
  isBlocked: boolean;
  chatId?: string;
  messageId?: string;
}

const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam or unwanted links' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'scam', label: 'Scam or phishing' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'other', label: 'Other safety concern' },
];

export const BlockReportModal: React.FC<BlockReportModalProps> = ({
  open,
  mode,
  onClose,
  myUid,
  targetUid,
  targetName,
  targetUsername,
  isBlocked,
  chatId,
  messageId,
}) => {
  const [reason, setReason] = useState<ReportReason>('harassment');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleToggleBlock = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      if (isBlocked) {
        await unblockUser(myUid, targetUid);
        setDoneMsg(`Unblocked @${targetUsername}.`);
      } else {
        await blockUser(myUid, targetUid);
        setDoneMsg(`Blocked @${targetUsername}. They can no longer send you messages.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await submitAbuseReport({
        reporterId: myUid,
        reportedUserId: targetUid,
        chatId,
        messageId,
        reason,
        details,
      });
      if (alsoBlock && !isBlocked) {
        await blockUser(myUid, targetUid);
      }
      setDoneMsg('Report submitted securely. Thank you for helping keep VYBE safe.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F1D]/70 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="vybe-glass-elevated w-full max-w-md rounded-3xl p-6 text-[#14243B] dark:text-[#F5FAFF]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-red-500/15 text-red-600 dark:text-red-300">
              {mode === 'block' ? <Ban className="h-5 w-5" /> : <Flag className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold">
                {mode === 'block'
                  ? isBlocked
                    ? `Unblock @${targetUsername}`
                    : `Block @${targetUsername}`
                  : messageId
                    ? 'Report Message'
                    : `Report @${targetUsername}`}
              </h2>
              <p className="text-xs text-[#4D6687] dark:text-[#98B2D1]">{targetName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-[#1677FF]/10 dark:hover:bg-[#72D5FF]/12 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {doneMsg ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{doneMsg}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="vybe-gradient-action min-h-[44px] w-full rounded-2xl text-xs font-semibold text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : mode === 'block' ? (
          <div className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-[#4D6687] dark:text-[#98B2D1]">
              {isBlocked
                ? `Unblocking @${targetUsername} will allow messages between your accounts again.`
                : `Blocking @${targetUsername} stops all new messages in both directions immediately at the Firestore database level.`}
            </p>
            {errorMsg && (
              <div className="flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-2xl border border-[#1677FF]/16 bg-white/75 text-xs font-semibold dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleBlock()}
                className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl text-xs font-semibold text-white cursor-pointer ${
                  isBlocked ? 'vybe-gradient-action' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{isBlocked ? 'Unblock User' : 'Confirm Block'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitReport} className="mt-5 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold">Reason</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
                className="mt-1.5 min-h-[42px] w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 px-3 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30] dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold">
                Additional context (optional)
              </label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value.slice(0, REPORT_DETAILS_MAX))}
                rows={3}
                placeholder="Describe what happened..."
                className="mt-1.5 w-full rounded-2xl border border-[#1677FF]/16 bg-white/80 p-3 text-sm text-[#14243B] focus:border-[#1677FF] focus:outline-none dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 dark:text-[#F5FAFF] dark:focus:border-[#00CFFF]"
              />
              <p className="mt-1 text-right font-mono text-[10px] text-[#4D6687] dark:text-[#98B2D1]">
                {details.length}/{REPORT_DETAILS_MAX}
              </p>
            </div>

            {!isBlocked && (
              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#1677FF]"
                />
                <span>Also block @{targetUsername}</span>
              </label>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-2xl border border-[#1677FF]/16 bg-white/75 text-xs font-semibold dark:border-[#72D5FF]/16 dark:bg-[#101C30]/80 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-red-600 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Submit Report</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
