import React from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  FileSearch,
  Languages,
  Loader2,
  ShieldCheck,
  Tags,
} from 'lucide-react';
import { StellarLogo, StellarProcessBadge } from './StellarBrand';

export interface PdfPipelineState {
  active: boolean;
  stepIndex: number; // 0 = Read PDF, 1 = Extract & Tag, 2 = Translate Hindi, 3 = QC Audit
  progress: number; // 0..100
  statusText: string;
  fileName?: string;
}

export const INITIAL_PDF_PIPELINE_STATE: PdfPipelineState = {
  active: false,
  stepIndex: 0,
  progress: 0,
  statusText: '',
};

const PIPELINE_STEPS = [
  {
    title: 'Step 1 · Reading PDF Document',
    subtitle: 'Scanning pages, equations, tables, and visual diagrams',
    icon: FileSearch,
  },
  {
    title: 'Step 2 · Extracting Questions & Auto-Tagging',
    subtitle: 'Structuring SCQ / Comp sets & tagging exam, subject, topic, and IDs',
    icon: Tags,
  },
  {
    title: 'Step 3 · Translating to Proper Hindi',
    subtitle: 'Ensuring clean bilingual Devanagari Hindi & English questions, options, and solutions',
    icon: Languages,
  },
  {
    title: 'Step 4 · Quality Control (QC) Check',
    subtitle: 'Auditing answers, options, missing fields, visuals & Google Sheet limits',
    icon: ShieldCheck,
  },
];

interface PdfPipelineProgressProps {
  state: PdfPipelineState;
}

export const PdfPipelineProgress: React.FC<PdfPipelineProgressProps> = ({
  state,
}) => {
  if (!state.active) return null;

  const pct = Math.max(0, Math.min(100, Math.round(state.progress)));

  return (
    <div className="relative overflow-hidden bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-6 space-y-5 shadow-xs">
      {/* Subtle Brand Watermark inside Process Card */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute -right-10 -bottom-10 opacity-[0.06] dark:opacity-[0.08]"
      >
        <StellarLogo variant="badge" className="w-44 h-44 rounded-full" alt="" />
      </div>

      {/* Header + Live Percentage */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <StellarProcessBadge size="md" active={pct < 100} />
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1e3a5f] dark:text-[#7da5f2]">
              <span>Stellar Exam Prep · AI 4-Step PDF Pipeline</span>
            </div>
            <h3 className="text-base font-bold text-stone-900 dark:text-zinc-50 truncate">
              {state.fileName || 'Processing uploaded PDF...'}
            </h3>
            {state.statusText && (
              <p className="text-xs text-stone-500 dark:text-zinc-400">
                {state.statusText}
              </p>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono text-2xl font-bold text-[#1e3a5f] dark:text-[#7da5f2] tabular-nums leading-none">
            {pct}%
          </div>
          <div className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 mt-1 tabular-nums">
            Step {Math.min(4, state.stepIndex + 1)} of 4
          </div>
        </div>
      </div>

      {/* Smooth Animated Progress Bar */}
      <div className="h-2.5 w-full rounded-full bg-stone-100 dark:bg-[#242932] overflow-hidden">
        <motion.div
          className="h-full rounded-full bg-[#1e3a5f] dark:bg-[#3b6fd4] origin-left"
          initial={{ width: '4%' }}
          animate={{ width: `${Math.max(4, pct)}%` }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>

      {/* 4-Step Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {PIPELINE_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const isDone = state.stepIndex > idx || pct >= 100;
          const isCurrent = state.stepIndex === idx && pct < 100;

          return (
            <div
              key={step.title}
              className={`p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                isDone
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
                  : isCurrent
                    ? 'bg-[#f0f4f8] dark:bg-[#1e2736] border-[#1e3a5f]/40 dark:border-[#3b6fd4]/60'
                    : 'bg-[#faf9f6] dark:bg-[#13161b] border-stone-200/80 dark:border-[#242932] opacity-65'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  isDone
                    ? 'bg-emerald-600 text-white'
                    : isCurrent
                      ? 'bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white'
                      : 'bg-stone-200/80 dark:bg-[#242932] text-stone-500 dark:text-zinc-400'
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : isCurrent ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Icon className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs font-semibold leading-snug ${
                    isDone
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : isCurrent
                        ? 'text-stone-900 dark:text-zinc-50'
                        : 'text-stone-600 dark:text-zinc-400'
                  }`}
                >
                  {step.title}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5 leading-snug">
                  {step.subtitle}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
