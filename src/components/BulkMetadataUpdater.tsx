import React, { useMemo, useState } from 'react';
import { Check, Lock, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  DIFFICULTY_OPTIONS,
  EXAM_STAGE_OPTIONS,
  EXAM_VERTICALS,
  QA_STATUS_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  QuestionColumn,
  QuestionRecord,
  SUBJECT_OPTIONS,
  TARGET_EXAMS_OPTIONS,
  USAGE_CHANNEL_OPTIONS,
  getVerticalMeta,
} from '../types/question';

export type BulkMetadataPatch = Partial<
  Pick<
    QuestionRecord,
    | 'exam_vertical'
    | 'target_exams'
    | 'exam_stage'
    | 'subject'
    | 'topic'
    | 'sub_topic'
    | 'difficulty'
    | 'question_type'
    | 'pyq_source'
    | 'usage_channel'
    | 'qa_status'
  >
>;

interface BulkMetadataUpdaterProps {
  selectedCount: number;
  contextLabel?: string;
  isAdmin?: boolean;
  onApply: (patch: BulkMetadataPatch) => void;
  onClose: () => void;
}

const FIELD_LABELS: Record<keyof BulkMetadataPatch, string> = {
  exam_vertical: 'Exam Vertical',
  target_exams: 'Target Exam',
  exam_stage: 'Exam Stage',
  subject: 'Subject',
  topic: 'Topic',
  sub_topic: 'Sub-topic',
  difficulty: 'Difficulty',
  question_type: 'Question Type',
  pyq_source: 'PYQ Source',
  usage_channel: 'Usage Channel',
  qa_status: 'QA Status',
};

const EMPTY_DRAFT: Record<keyof BulkMetadataPatch, string> = {
  exam_vertical: '',
  target_exams: '',
  exam_stage: '',
  subject: '',
  topic: '',
  sub_topic: '',
  difficulty: '',
  question_type: '',
  pyq_source: '',
  usage_channel: '',
  qa_status: '',
};

export const BulkMetadataUpdater: React.FC<BulkMetadataUpdaterProps> = ({
  selectedCount,
  contextLabel = 'selected questions',
  isAdmin = false,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<Record<keyof BulkMetadataPatch, string>>({
    ...EMPTY_DRAFT,
  });

  const selectedVerticalMeta = useMemo(
    () => (draft.exam_vertical ? getVerticalMeta(draft.exam_vertical) : undefined),
    [draft.exam_vertical]
  );

  const targetExamChoices = useMemo(
    () =>
      selectedVerticalMeta
        ? selectedVerticalMeta.targetExams
        : TARGET_EXAMS_OPTIONS,
    [selectedVerticalMeta]
  );

  const stageChoices = useMemo(
    () =>
      selectedVerticalMeta
        ? selectedVerticalMeta.stages
        : EXAM_STAGE_OPTIONS,
    [selectedVerticalMeta]
  );

  const activePatch = useMemo(() => {
    const patch: BulkMetadataPatch = {};
    (Object.keys(draft) as (keyof BulkMetadataPatch)[]).forEach((key) => {
      if (key === 'qa_status' && !isAdmin) return;
      const val = draft[key].trim();
      if (val) {
        patch[key] = val;
      }
    });
    return patch;
  }, [draft, isAdmin]);

  const activeEntries = useMemo(
    () => Object.entries(activePatch) as [keyof BulkMetadataPatch, string][],
    [activePatch]
  );

  const handleFieldChange = (field: keyof BulkMetadataPatch, value: string) => {
    if (field === 'qa_status' && !isAdmin) return;
    setDraft((prev) => ({ ...prev, [field]: value }));
  };

  const handleReset = () => {
    setDraft({ ...EMPTY_DRAFT });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCount === 0 || activeEntries.length === 0) return;
    onApply(activePatch);
    setDraft({ ...EMPTY_DRAFT });
  };

  const getInputClass = (field: QuestionColumn) => {
    const isFilled = Boolean(draft[field as keyof BulkMetadataPatch]?.trim());
    return `w-full px-2.5 py-1.5 text-xs rounded-lg border focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def] transition-colors ${
      isFilled
        ? 'border-[#1e3a5f]/60 dark:border-[#5b8def] bg-[#f0f4f8] dark:bg-[#1e2736] text-stone-900 dark:text-zinc-100 font-medium'
        : 'border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#13161b] text-stone-700 dark:text-zinc-200'
    }`;
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-[#f5f3ef] dark:bg-[#14171d] border border-stone-200 dark:border-[#2c323d] rounded-2xl p-4 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-[#282d36]">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
              Bulk Update Metadata ·{' '}
              <span className="font-mono tabular-nums text-[#1e3a5f] dark:text-[#7da5f2]">
                {selectedCount}
              </span>{' '}
              {contextLabel}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              All dropdowns match your exact Google Sheet validation values. Untouched fields remain unchanged.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close bulk metadata editor"
          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Metadata Fields Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Exam Vertical
          </label>
          <select
            value={draft.exam_vertical}
            onChange={(e) => handleFieldChange('exam_vertical', e.target.value)}
            className={getInputClass('exam_vertical')}
          >
            <option value="">Keep existing</option>
            {EXAM_VERTICALS.map((v) => (
              <option key={v.code} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Target Exam
          </label>
          <select
            value={draft.target_exams}
            onChange={(e) => handleFieldChange('target_exams', e.target.value)}
            className={getInputClass('target_exams')}
          >
            <option value="">Keep existing</option>
            {targetExamChoices.map((exam) => (
              <option key={exam} value={exam}>
                {exam}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Exam Stage
          </label>
          <select
            value={draft.exam_stage}
            onChange={(e) => handleFieldChange('exam_stage', e.target.value)}
            className={getInputClass('exam_stage')}
          >
            <option value="">Keep existing</option>
            {stageChoices.map((stage) => (
              <option key={stage} value={stage}>
                {stage}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Subject
          </label>
          <select
            value={draft.subject}
            onChange={(e) => handleFieldChange('subject', e.target.value)}
            className={getInputClass('subject')}
          >
            <option value="">Keep existing</option>
            {SUBJECT_OPTIONS.map((subj) => (
              <option key={subj} value={subj}>
                {subj}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Topic
          </label>
          <input
            type="text"
            value={draft.topic}
            onChange={(e) => handleFieldChange('topic', e.target.value)}
            placeholder="Keep existing (e.g., Percentage)"
            className={getInputClass('topic')}
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Sub-topic
          </label>
          <input
            type="text"
            value={draft.sub_topic}
            onChange={(e) => handleFieldChange('sub_topic', e.target.value)}
            placeholder="Keep existing"
            className={getInputClass('sub_topic')}
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Difficulty
          </label>
          <select
            value={draft.difficulty}
            onChange={(e) => handleFieldChange('difficulty', e.target.value)}
            className={getInputClass('difficulty')}
          >
            <option value="">Keep existing</option>
            {DIFFICULTY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Question Type
          </label>
          <select
            value={draft.question_type}
            onChange={(e) => handleFieldChange('question_type', e.target.value)}
            className={getInputClass('question_type')}
          >
            <option value="">Keep existing</option>
            {QUESTION_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Usage Channel
          </label>
          <select
            value={draft.usage_channel}
            onChange={(e) => handleFieldChange('usage_channel', e.target.value)}
            className={getInputClass('usage_channel')}
          >
            <option value="">Keep existing</option>
            {USAGE_CHANNEL_OPTIONS.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            PYQ Source
          </label>
          <input
            type="text"
            value={draft.pyq_source}
            onChange={(e) => handleFieldChange('pyq_source', e.target.value)}
            placeholder="Keep existing (e.g., SSC CGL Tier-1 2024)"
            className={getInputClass('pyq_source')}
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            QA Status
          </label>
          {isAdmin ? (
            <select
              value={draft.qa_status}
              onChange={(e) => handleFieldChange('qa_status', e.target.value)}
              className={getInputClass('qa_status')}
            >
              <option value="">Keep existing</option>
              {QA_STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : (
            <div className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-[#2c323d] bg-stone-100/80 dark:bg-[#1b1f27] text-stone-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Draft (Admin only to Approve)</span>
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions & Live Change Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
        <div className="text-xs text-slate-600 dark:text-slate-300 min-w-0">
          {activeEntries.length === 0 ? (
            <span className="text-slate-400 dark:text-slate-500">
              Choose at least one field above to apply a bulk update.
            </span>
          ) : (
            <span className="truncate block">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Pending update:
              </span>{' '}
              {activeEntries
                .map(([key, val]) => `${FIELD_LABELS[key]} → ${val}`)
                .join(' · ')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            disabled={activeEntries.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="submit"
            disabled={selectedCount === 0 || activeEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-lg hover:bg-[#162c49] dark:hover:bg-[#315eb8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            Apply to {selectedCount} Question{selectedCount === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </form>
  );
};
