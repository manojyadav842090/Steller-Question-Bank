import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Trash2,
  X,
} from 'lucide-react';
import { StellarLogo } from './StellarBrand';

export interface ApiKeyAlertReason {
  kind: 'missing' | 'invalid' | 'quota';
  message: string;
}

interface ApiKeyModalProps {
  isOpen: boolean;
  currentKey: string;
  hasServerFallbackKey: boolean;
  alertReason: ApiKeyAlertReason | null;
  onSaveKey: (key: string) => void;
  onClearKey: () => void;
  onClose: () => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  currentKey,
  hasServerFallbackKey,
  alertReason,
  onSaveKey,
  onClearKey,
  onClose,
}) => {
  const [draftKey, setDraftKey] = useState<string>(currentKey);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraftKey(currentKey);
      setShowKey(false);
      setInlineError(null);
    }
  }, [isOpen, currentKey]);

  if (!isOpen) return null;

  const hasSavedKey = Boolean(currentKey.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftKey.trim();
    if (!trimmed) {
      setInlineError('Please paste your Gemini API key (starts with AIza...) before saving.');
      return;
    }
    if (trimmed.length < 20) {
      setInlineError('That key looks too short. Paste the full Gemini API key from Google AI Studio.');
      return;
    }
    setInlineError(null);
    onSaveKey(trimmed);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#181b21] border border-stone-200 dark:border-[#2c323d] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200/80 dark:border-[#282d36] flex items-center justify-between gap-3 bg-[#faf9f6] dark:bg-[#14171d]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <StellarLogo
                variant="badge"
                className="w-10 h-10 rounded-full drop-shadow-2xs"
              />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-white dark:border-[#14171d] flex items-center justify-center ${
                  hasSavedKey
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 text-white'
                }`}
              >
                <KeyRound className="w-2.5 h-2.5" />
              </span>
            </div>
            <div className="min-w-0">
              <h2
                id="api-key-modal-title"
                className="text-sm font-semibold text-stone-900 dark:text-zinc-50"
              >
                Stellar Exam Prep · Personal Gemini API Key
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                Each team member uses their own free quota — saved only in your browser
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close API Key dialog"
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200 hover:bg-stone-200/60 dark:hover:bg-[#252a35]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {alertReason && (
            <div
              className={`p-3.5 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5 ${
                alertReason.kind === 'quota' || alertReason.kind === 'invalid'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {alertReason.kind === 'quota'
                    ? 'Quota Exceeded (429)'
                    : alertReason.kind === 'invalid'
                      ? 'Invalid or Unauthorized API Key (401/403)'
                      : 'Personal Gemini API Key Needed'}
                </p>
                <p className="mt-0.5 opacity-90">{alertReason.message}</p>
              </div>
            </div>
          )}

          {/* Status Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-[#13161b] border border-stone-200/80 dark:border-[#282d36] text-xs">
            <span className="text-stone-600 dark:text-zinc-400 font-medium">
              Current Status
            </span>
            {hasSavedKey ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Using Personal Key (gemini-2.5-flash)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                {hasServerFallbackKey
                  ? 'API Key Required (Using Shared Fallback)'
                  : 'API Key Required'}
              </span>
            )}
          </div>

          {/* Input */}
          <div>
            <label
              htmlFor="modal-gemini-key-input"
              className="block text-xs font-semibold text-stone-700 dark:text-zinc-200 mb-1.5"
            >
              Your Personal Gemini API Key
            </label>
            <div className="relative">
              <input
                id="modal-gemini-key-input"
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => {
                  setDraftKey(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
                placeholder="AIzaSy..."
                autoComplete="off"
                spellCheck={false}
                className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/25 focus:border-[#1e3a5f] dark:focus:border-[#5b8def]"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {inlineError && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1.5">
                {inlineError}
              </p>
            )}
            <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
              Stored locally in your browser (<code className="font-mono">user_gemini_api_key</code>) and prioritized automatically for PDF Extraction, Translation, and AI SVG charts.
            </p>
          </div>

          {/* 1-Click Free Key Link */}
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1e3a5f] dark:text-[#8eb3f8] bg-[#f5f3ef] dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-xl hover:bg-stone-200/70 dark:hover:bg-[#2a303c] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Get Free Gemini API Key from Google AI Studio
          </a>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-[#242932]">
            {hasSavedKey ? (
              <button
                type="button"
                onClick={() => {
                  onClearKey();
                  setDraftKey('');
                  setInlineError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Key
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-[#252a35] rounded-xl transition-colors"
              >
                Close
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors"
              >
                Save Key
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
