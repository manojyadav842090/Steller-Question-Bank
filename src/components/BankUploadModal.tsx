import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  Loader2,
  Settings,
  X,
} from 'lucide-react';
import { QuestionRecord, isCompChildQuestion, isCompMainPassage } from '../types/question';
import { formatQuestionIdsComma } from '../utils/idParser';
import { StellarLogo, StellarProcessBadge } from './StellarBrand';

export type BankUploadPhase = 'idle' | 'uploading' | 'success' | 'error';

export interface BankUploadState {
  phase: BankUploadPhase;
  stepIndex: number; // 0 = Validating, 1 = Uploading/Syncing, 2 = Finalizing
  progress: number; // 0..100
  questions: QuestionRecord[];
  destination: 'sheet_and_bank' | 'local_bank';
  serverMessage?: string;
  errorMessage?: string;
}

interface BankUploadModalProps {
  state: BankUploadState;
  onClose: () => void;
  onRetry?: () => void;
  onViewMasterBank?: () => void;
  onConnectSheet?: () => void;
}

const UPLOAD_STEPS_SHEET = [
  'Validating Google Sheet dropdown rules & Comp parent-child links',
  'Uploading approved rows to Google Sheet API',
  'Syncing Master Question Bank & indexing IDs',
];

const UPLOAD_STEPS_LOCAL = [
  'Validating dropdown rules & Comp parent-child links',
  'Writing approved rows into Master Question Bank',
  'Indexing Question IDs for instant lookup & PDF export',
];

export const BankUploadModal: React.FC<BankUploadModalProps> = ({
  state,
  onClose,
  onRetry,
  onViewMasterBank,
  onConnectSheet,
}) => {
  const [copiedIds, setCopiedIds] = useState(false);

  useEffect(() => {
    if (state.phase !== 'success') {
      setCopiedIds(false);
    }
  }, [state.phase]);

  const isOpen = state.phase !== 'idle';
  const steps =
    state.destination === 'sheet_and_bank'
      ? UPLOAD_STEPS_SHEET
      : UPLOAD_STEPS_LOCAL;

  const compMainCount = state.questions.filter((q) =>
    isCompMainPassage(q, state.questions)
  ).length;
  const compChildCount = state.questions.filter((q) =>
    isCompChildQuestion(q)
  ).length;
  const scqCount = Math.max(
    0,
    state.questions.length - compMainCount - compChildCount
  );

  const formattedCommaIds = formatQuestionIdsComma(
    state.questions.map((q) => q.question_id)
  );

  const handleCopyUploadedIds = async () => {
    if (!formattedCommaIds) return;
    try {
      await navigator.clipboard.writeText(formattedCommaIds);
      setCopiedIds(true);
      window.setTimeout(() => setCopiedIds(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="bank-upload-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-upload-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
        >
          <motion.div
            key="bank-upload-panel"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* UPLOADING PHASE */}
            {state.phase === 'uploading' && (
              <div className="relative overflow-hidden p-6 space-y-5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute -right-8 -bottom-8 opacity-[0.06] dark:opacity-[0.08]"
                >
                  <StellarLogo variant="badge" className="w-36 h-36 rounded-full" alt="" />
                </div>
                <div className="relative z-10 flex items-start gap-3.5">
                  <StellarProcessBadge size="md" active />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-[#1e3a5f] dark:text-[#7da5f2]">
                      Stellar Exam Prep · Master Bank
                    </p>
                    <h2
                      id="bank-upload-title"
                      className="text-base font-bold text-slate-900 dark:text-white"
                    >
                      Final Upload to the Bank
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Uploading {state.questions.length} approved row
                      {state.questions.length === 1 ? '' : 's'}
                      {state.destination === 'sheet_and_bank'
                        ? ' · Google Sheet + Master Bank'
                        : ' · Master Question Bank'}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#1e3a5f] dark:text-[#7da5f2] tabular-nums shrink-0">
                    {Math.round(state.progress)}%
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="space-y-2">
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 origin-left"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: Math.max(0.06, state.progress / 100) }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      {scqCount > 0 ? `${scqCount} SCQ` : ''}
                      {scqCount > 0 && compMainCount > 0 ? ' · ' : ''}
                      {compMainCount > 0
                        ? `${compMainCount} Comp Main + ${compChildCount} Child`
                        : ''}
                    </span>
                    <span>Please wait...</span>
                  </div>
                </div>

                {/* Multi-Step Live Checklist */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/60 dark:bg-slate-950/60">
                  {steps.map((label, idx) => {
                    const isDone = state.stepIndex > idx;
                    const isActive = state.stepIndex === idx;
                    return (
                      <div
                        key={label}
                        className="px-3.5 py-2.5 flex items-center gap-3 text-xs"
                      >
                        <div className="w-5 h-5 flex items-center justify-center shrink-0">
                          {isDone ? (
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : isActive ? (
                            <Loader2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700" />
                          )}
                        </div>
                        <span
                          className={
                            isDone
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : isActive
                                ? 'text-slate-900 dark:text-white font-semibold'
                                : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SUCCESS PHASE */}
            {state.phase === 'success' && (
              <div className="p-6 space-y-5">
                <div className="flex justify-end -mb-3">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close upload dialog"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="text-center space-y-2.5 pt-1">
                  <motion.div
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 340,
                      damping: 22,
                    }}
                    className="relative w-16 h-16 mx-auto flex items-center justify-center"
                  >
                    <StellarLogo
                      variant="badge"
                      className="w-16 h-16 rounded-full drop-shadow-xs"
                    />
                    <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-600 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-xs">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                  </motion.div>

                  <h2
                    id="bank-upload-title"
                    className="text-xl font-bold tracking-tight text-slate-900 dark:text-white"
                  >
                    Success! Uploaded to the Bank
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                    {state.serverMessage ||
                      `${state.questions.length} approved question${
                        state.questions.length === 1 ? '' : 's'
                      } have been finalized and saved to the Stellar Exam Prep Question Bank.`}
                  </p>
                </div>

                {/* Clean Summary Grid */}
                <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/70 text-center">
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Uploaded
                    </p>
                    <p className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {state.questions.length}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Structure
                    </p>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-1 tabular-nums">
                      {compMainCount > 0
                        ? `${scqCount} SCQ · ${compMainCount} Comp`
                        : `${scqCount} SCQ`}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Destination
                    </p>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-1">
                      {state.destination === 'sheet_and_bank'
                        ? 'Google Sheet'
                        : 'Master Bank'}
                    </p>
                  </div>
                </div>

                {/* Uploaded Question IDs Preview (Proper Comma Format) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Uploaded Question IDs (Comma Format)
                    </p>
                    {formattedCommaIds && (
                      <button
                        type="button"
                        onClick={handleCopyUploadedIds}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#1e3a5f] dark:text-[#7da5f2] hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                      >
                        {copiedIds ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy IDs</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-700 dark:text-slate-300 max-h-24 overflow-y-auto leading-relaxed select-all">
                    {formattedCommaIds || '—'}
                  </div>
                </div>

                {state.destination === 'local_bank' && onConnectSheet && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                      Saved to Master Bank locally. Connect your Google Sheet API URL to push live rows to Google Sheets too.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onConnectSheet();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap shrink-0"
                    >
                      <Settings className="w-3 h-3" />
                      Connect Sheet
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    Done
                  </button>
                  {onViewMasterBank && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onViewMasterBank();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors whitespace-nowrap"
                    >
                      <Database className="w-3.5 h-3.5" />
                      View in Master Bank
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ERROR PHASE */}
            {state.phase === 'error' && (
              <div className="p-6 space-y-5">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2
                      id="bank-upload-title"
                      className="text-base font-bold text-slate-900 dark:text-white"
                    >
                      Upload to Bank Failed
                    </h2>
                    <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 leading-relaxed">
                      {state.errorMessage ||
                        'Could not complete the upload to Google Sheets. Verify your Apps Script URL and permissions.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    Close
                  </button>
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      Retry Upload
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
