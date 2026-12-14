import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Code2,
  CopyPlus,
  CornerDownRight,
  Crop,
  Image as ImageIcon,
  Languages,
  Layers,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { QuestionVisualRenderer } from './QuestionVisualRenderer';
import { RichSolutionEditor } from './RichSolutionEditor';
import {
  MAX_BASE64_CHARS,
  compressImageFileToSheetBase64,
  getVisualSizeInfo,
  hasRenderableVisual,
  hasRichSolutionHtml,
} from '../utils/visualHelpers';
import {
  CORRECT_OPT_OPTIONS,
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
  getChildQuestions,
  getVerticalMeta,
  isCompChildQuestion,
  isCompMainPassage,
  sanitizeAlphanumericId,
  validateQuestion,
} from '../types/question';

interface QuestionEditorCardProps {
  question: QuestionRecord;
  allDrafts?: QuestionRecord[];
  availableParentIds?: string[];
  index: number;
  selected: boolean;
  isTranslating: boolean;
  isCropTarget?: boolean;
  isSolutionCropTarget?: boolean;
  hasPdfLoaded?: boolean;
  isGeneratingChart?: boolean;
  remainingCountAfter?: number;
  isAdmin?: boolean;
  currentUserName?: string;
  onToggleSelect: () => void;
  onChange: (updated: QuestionRecord) => void;
  onDelete: () => void;
  onAutoTranslate: () => void;
  onAddChildQuestion?: (parentQuestion: QuestionRecord) => void;
  onStartCropFromPdf?: () => void;
  onStartCropSolutionDiagram?: () => void;
  onGenerateAiSvg?: () => void;
  onApplyChartToNextFour?: () => void;
  onApplySolutionToNextFour?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const QuestionEditorCard: React.FC<QuestionEditorCardProps> = ({
  question,
  allDrafts,
  availableParentIds = [],
  index,
  selected,
  isTranslating,
  isCropTarget = false,
  isSolutionCropTarget = false,
  hasPdfLoaded = false,
  isGeneratingChart = false,
  remainingCountAfter = 0,
  isAdmin = false,
  currentUserName = '',
  onToggleSelect,
  onChange,
  onDelete,
  onAutoTranslate,
  onAddChildQuestion,
  onStartCropFromPdf,
  onStartCropSolutionDiagram,
  onGenerateAiSvg,
  onApplyChartToNextFour,
  onApplySolutionToNextFour,
  onNotify,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [forceShowOptions, setForceShowOptions] = useState(false);
  const [showRawVisualCode, setShowRawVisualCode] = useState(false);
  const [showRawSolutionCode, setShowRawSolutionCode] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const chartFileInputRef = useRef<HTMLInputElement | null>(null);

  const visualInfo = getVisualSizeInfo(question.image_url);
  const hasVisualAttached = hasRenderableVisual(question.image_url);
  const needsVisualCrop = Boolean(question.has_image && !hasVisualAttached);
  const hasRichSolution =
    hasRichSolutionHtml(question.solution_en) ||
    hasRichSolutionHtml(question.solution_hi);

  const handleUploadChartFile = async (file: File | undefined) => {
    if (!file) return;
    setImageUploadError(null);
    setIsUploadingImage(true);
    try {
      const result = await compressImageFileToSheetBase64(file, {
        maxWidth: 640,
        maxChars: MAX_BASE64_CHARS,
        initialQuality: 0.85,
      });
      onChange({
        ...question,
        image_url: result.dataUrl,
        has_image: true,
        visual_hint: question.visual_hint || file.name,
      });
      const sizeSummary =
        result.format === 'svg'
          ? `${result.chars.toLocaleString('en-US')} chars SVG`
          : `${result.chars.toLocaleString('en-US')} chars · ${result.width}×${result.height} ${result.format.toUpperCase()}`;
      onNotify?.(
        'success',
        `Uploaded chart/graph image (${sizeSummary}) to ${question.question_id || `#${index + 1}`}.`
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to process the uploaded image.';
      setImageUploadError(msg);
      onNotify?.('error', msg);
    } finally {
      setIsUploadingImage(false);
      if (chartFileInputRef.current) {
        chartFileInputRef.current.value = '';
      }
    }
  };

  const validation = validateQuestion(question, allDrafts);
  const isChild = isCompChildQuestion(question);
  const isMainPassage = isCompMainPassage(question, allDrafts);
  const linkedChildren =
    allDrafts && question.question_id.trim()
      ? getChildQuestions(question.question_id, allDrafts)
      : [];

  const structureMode: 'scq' | 'comp_main' | 'comp_child' = isChild
    ? 'comp_child'
    : isMainPassage
      ? 'comp_main'
      : 'scq';

  const updateField = (field: QuestionColumn, value: string) => {
    if (field === 'qa_status' && !isAdmin) {
      return;
    }
    if (field === 'author') {
      return;
    }
    const cleanValue =
      field === 'question_id' || field === 'parent_id'
        ? sanitizeAlphanumericId(value)
        : value;
    const next = { ...question, [field]: cleanValue };
    if (!next.author.trim() && currentUserName.trim()) {
      next.author = currentUserName.trim();
    }
    onChange(next);
  };

  const handleStructureChange = (mode: 'scq' | 'comp_main' | 'comp_child') => {
    const meta = getVerticalMeta(question.exam_vertical);
    if (mode === 'scq') {
      setForceShowOptions(false);
      onChange({
        ...question,
        parent_id: '',
        question_type:
          question.question_type === 'Caselet_Set'
            ? meta?.defaultQuestionType ?? 'MCQ_5_Opt'
            : question.question_type,
      });
    } else if (mode === 'comp_main') {
      setForceShowOptions(false);
      onChange({
        ...question,
        parent_id: '',
        question_type: 'Caselet_Set',
        opt_a_en: '',
        opt_b_en: '',
        opt_c_en: '',
        opt_d_en: '',
        opt_e_en: '',
        opt_a_hi: '',
        opt_b_hi: '',
        opt_c_hi: '',
        opt_d_hi: '',
        opt_e_hi: '',
        correct_opt: '',
      });
    } else {
      const fallbackParent =
        availableParentIds.find((id) => id !== question.question_id) ||
        question.parent_id ||
        '';
      onChange({
        ...question,
        parent_id: fallbackParent,
        question_type:
          question.question_type === 'Caselet_Set'
            ? meta?.defaultQuestionType ?? 'MCQ_5_Opt'
            : question.question_type,
      });
    }
  };

  const getFieldStyle = (field: QuestionColumn) => {
    if (validation.errorFieldsSet.has(field)) {
      return 'border-rose-500 dark:border-rose-500/80 bg-rose-50/50 dark:bg-rose-950/30 text-slate-900 dark:text-slate-100 focus:border-rose-600 focus:ring-rose-200 dark:focus:ring-rose-900/50';
    }
    if (validation.warningFieldsSet.has(field)) {
      return 'border-amber-400 dark:border-amber-500/80 bg-amber-50/50 dark:bg-amber-950/25 text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:ring-amber-200 dark:focus:ring-amber-900/50';
    }
    return 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:border-indigo-600 dark:focus:border-indigo-400 focus:ring-indigo-100 dark:focus:ring-indigo-900/40';
  };

  const renderFieldLabel = (label: string, field: QuestionColumn) => {
    const isErr = validation.errorFieldsSet.has(field);
    const isWarn = validation.warningFieldsSet.has(field);
    return (
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
          {label}
        </label>
        {isErr && (
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
            Required
          </span>
        )}
        {!isErr && isWarn && (
          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
            Missing
          </span>
        )}
      </div>
    );
  };

  const cardBorderClass = isSolutionCropTarget
    ? 'border-violet-500 dark:border-violet-400 ring-2 ring-violet-300/70 dark:ring-violet-800'
    : isCropTarget
      ? 'border-indigo-500 dark:border-indigo-400 ring-2 ring-indigo-300/70 dark:ring-indigo-800'
      : selected
      ? 'border-indigo-500 dark:border-indigo-400 ring-1 ring-indigo-200 dark:ring-indigo-900'
      : validation.errors.length > 0
        ? 'border-rose-300 dark:border-rose-800'
        : validation.warnings.length > 0
          ? 'border-amber-300 dark:border-amber-800/80'
          : question.qa_status === 'Approved'
            ? 'border-emerald-300 dark:border-emerald-800'
            : isMainPassage
              ? 'border-indigo-200 dark:border-indigo-800/80'
              : 'border-slate-200 dark:border-slate-800';

  const isApproved = question.qa_status === 'Approved';

  return (
    <article
      className={`bg-white dark:bg-[#181b21] rounded-2xl border ${cardBorderClass} transition-colors ${
        isChild ? 'ml-4 sm:ml-6' : ''
      }`}
    >
      {/* Card Header */}
      <div
        className={`px-4 py-3 border-b border-stone-200/90 dark:border-[#282d36] flex flex-wrap items-center justify-between gap-3 rounded-t-2xl ${
          selected
            ? 'bg-[#f0f4f8] dark:bg-[#1e2736]/70'
            : isMainPassage
              ? 'bg-[#f5f3ef] dark:bg-[#13161b]'
              : ''
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={onToggleSelect}
            aria-label={
              selected
                ? 'Deselect question for bulk edit'
                : 'Select question for bulk edit'
            }
            aria-pressed={selected}
            className="p-0.5 rounded text-slate-500 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shrink-0"
          >
            {selected ? (
              <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Square className="w-4 h-4 text-slate-300 dark:text-slate-600 hover:text-slate-500" />
            )}
          </button>

          {isChild && (
            <CornerDownRight className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
          )}

          <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
            #{String(index + 1).padStart(2, '0')}
          </span>
          <input
            type="text"
            value={question.question_id}
            onChange={(e) => updateField('question_id', e.target.value)}
            placeholder="BNKQA0001"
            aria-label="Question ID"
            className={`font-mono text-sm font-semibold px-2.5 py-1 rounded-lg border w-40 focus:outline-none focus:ring-2 ${getFieldStyle(
              'question_id'
            )}`}
          />

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            {isMainPassage && (
              <span className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                <Layers className="w-3.5 h-3.5" />
                Comp Main ({linkedChildren.length} child
                {linkedChildren.length === 1 ? '' : 'ren'})
              </span>
            )}
            {isChild && (
              <span className="font-mono text-[11px] font-medium text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                Child of {question.parent_id}
              </span>
            )}
            {!isMainPassage && !isChild && (
              <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                SCQ
              </span>
            )}

            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>

            {validation.errors.length > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
                <AlertTriangle className="w-3.5 h-3.5" />
                {validation.errors.length} required
              </span>
            )}
            {validation.warnings.length > 0 && (
              <span className="font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                {validation.warnings.length} missing
              </span>
            )}
            {validation.errors.length === 0 && validation.warnings.length === 0 && (
              <span className="font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                Sheet-ready
              </span>
            )}
            {needsVisualCrop && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                  <ImageIcon className="w-3.5 h-3.5" />
                  Needs Chart Crop
                </span>
              </>
            )}
            {hasVisualAttached && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                  <ImageIcon className="w-3 h-3" />
                  {visualInfo.formattedChars} chars
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {isMainPassage && onAddChildQuestion && (
            <button
              type="button"
              onClick={() => onAddChildQuestion(question)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Child Q
            </button>
          )}

          {validation.missingLanguage && (
            <button
              type="button"
              onClick={onAutoTranslate}
              disabled={isTranslating}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {isTranslating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Languages className="w-3.5 h-3.5" />
              )}
              Translate Missing
            </button>
          )}

          {isAdmin ? (
            <>
              <select
                value={question.qa_status}
                onChange={(e) => updateField('qa_status', e.target.value)}
                aria-label="QA Status"
                className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-600"
              >
                {QA_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() =>
                  updateField('qa_status', isApproved ? 'Draft' : 'Approved')
                }
                disabled={!validation.isReadyToPush && !isApproved}
                title={
                  !validation.isReadyToPush
                    ? 'Fix all red required/validation fields before approving'
                    : isApproved
                      ? 'Revert to Draft'
                      : 'Approve for Bank upload'
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  isApproved
                    ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                {isApproved ? 'Approved' : 'Approve'}
              </button>
            </>
          ) : (
            <span
              title="SME accounts submit questions as Draft. An Admin reviews and approves them."
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 whitespace-nowrap"
            >
              <Lock className="w-3 h-3" />
              Draft
            </span>
          )}

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse question' : 'Expand question'}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {expanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onDelete}
            aria-label="Remove question"
            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsed Preview */}
      {!expanded && (
        <div className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isMainPassage
              ? `Comp Main (${linkedChildren.length} children)`
              : isChild
                ? `Comp Child of ${question.parent_id}`
                : 'SCQ'}{' '}
            · {question.exam_vertical || 'No Vertical'} ·{' '}
            {question.target_exams || 'No Exam'} · {question.subject || 'No Subject'} ·{' '}
            {question.topic || 'No Topic'}
            {!isMainPassage && ` · Answer: ${question.correct_opt || 'Unset'}`}
          </p>
          <p className="line-clamp-2">
            {question.question_en || question.question_hi || 'Empty question text'}
          </p>
        </div>
      )}

      {/* Expanded Editor */}
      {expanded && (
        <div className="p-4 space-y-5">
          {/* Missing Summary Notice */}
          {(validation.errors.length > 0 || validation.warnings.length > 0) && (
            <div
              className={`px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-x-3 gap-y-1 border ${
                validation.errors.length > 0
                  ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300'
              }`}
            >
              <span className="font-semibold">Needs review:</span>
              {validation.errors.length > 0 && (
                <span>
                  Required ({validation.errors.map((e) => e.label).join(', ')})
                </span>
              )}
              {validation.warnings.length > 0 && (
                <span>
                  Missing (
                  {validation.warnings
                    .slice(0, 6)
                    .map((w) => w.label)
                    .join(', ')}
                  {validation.warnings.length > 6
                    ? ` +${validation.warnings.length - 6} more`
                    : ''}
                  )
                </span>
              )}
            </div>
          )}

          {/* SCQ vs Comp (DI / Puzzle) Format Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Question Structure:
              </span>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                {(
                  [
                    ['scq', 'SCQ (Single)'],
                    ['comp_main', 'Comp Main (DI / Puzzle)'],
                    ['comp_child', 'Comp Child'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleStructureChange(mode)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      structureMode === mode
                        ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {structureMode === 'comp_child' && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  Main Comp ID:
                </label>
                <input
                  type="text"
                  list={`parent-ids-${index}`}
                  value={question.parent_id}
                  onChange={(e) => updateField('parent_id', e.target.value)}
                  placeholder="e.g., BNKDI0003"
                  className="w-40 px-2.5 py-1 text-xs font-mono rounded-lg border border-stone-300 dark:border-[#323946] bg-[#f5f3ef] dark:bg-[#13161b] text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20"
                />
                {availableParentIds.length > 0 && (
                  <datalist id={`parent-ids-${index}`}>
                    {Array.from(new Set(availableParentIds))
                      .filter((id) => id !== question.question_id)
                      .map((id, optIdx) => (
                        <option key={`${id}-${optIdx}`} value={id} />
                      ))}
                  </datalist>
                )}
              </div>
            )}
          </div>

          {/* 1. Classification & Metadata Grid */}
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              Classification &amp; Metadata
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              <div>
                {renderFieldLabel('Exam Vertical', 'exam_vertical')}
                <select
                  value={question.exam_vertical}
                  onChange={(e) => updateField('exam_vertical', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'exam_vertical'
                  )}`}
                >
                  <option value="">Select vertical</option>
                  {EXAM_VERTICALS.map((v) => (
                    <option key={v.code} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Target Exam', 'target_exams')}
                <select
                  value={question.target_exams}
                  onChange={(e) => updateField('target_exams', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'target_exams'
                  )}`}
                >
                  <option value="">Select target exam</option>
                  {TARGET_EXAMS_OPTIONS.map((exam) => (
                    <option key={exam} value={exam}>
                      {exam}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Exam Stage', 'exam_stage')}
                <select
                  value={question.exam_stage}
                  onChange={(e) => updateField('exam_stage', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'exam_stage'
                  )}`}
                >
                  <option value="">Select stage</option>
                  {EXAM_STAGE_OPTIONS.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Subject', 'subject')}
                <select
                  value={question.subject}
                  onChange={(e) => updateField('subject', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'subject'
                  )}`}
                >
                  <option value="">Select subject</option>
                  {SUBJECT_OPTIONS.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Topic', 'topic')}
                <input
                  type="text"
                  value={question.topic}
                  onChange={(e) => updateField('topic', e.target.value)}
                  placeholder="Percentage / Data Interpretation"
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'topic'
                  )}`}
                />
              </div>

              <div>
                {renderFieldLabel('Sub-topic', 'sub_topic')}
                <input
                  type="text"
                  value={question.sub_topic}
                  onChange={(e) => updateField('sub_topic', e.target.value)}
                  placeholder="Successive Change / Caselet DI"
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'sub_topic'
                  )}`}
                />
              </div>

              <div>
                {renderFieldLabel('Difficulty', 'difficulty')}
                <select
                  value={question.difficulty}
                  onChange={(e) => updateField('difficulty', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'difficulty'
                  )}`}
                >
                  <option value="">Select difficulty</option>
                  {DIFFICULTY_OPTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Question Type', 'question_type')}
                <select
                  value={question.question_type}
                  onChange={(e) => updateField('question_type', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'question_type'
                  )}`}
                >
                  <option value="">Select type</option>
                  {QUESTION_TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('Usage Channel', 'usage_channel')}
                <select
                  value={question.usage_channel}
                  onChange={(e) => updateField('usage_channel', e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'usage_channel'
                  )}`}
                >
                  {USAGE_CHANNEL_OPTIONS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderFieldLabel('PYQ Source', 'pyq_source')}
                <input
                  type="text"
                  value={question.pyq_source}
                  onChange={(e) => updateField('pyq_source', e.target.value)}
                  placeholder="SBI PO Prelims 2024"
                  className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-indigo-600 focus:ring-indigo-100 dark:focus:ring-indigo-900/40"
                />
              </div>

              <div>
                {renderFieldLabel('Author (Auto-Assigned)', 'author')}
                <div className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium truncate">
                    <UserCheck className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-[#7da5f2] shrink-0" />
                    {question.author || currentUserName || 'Team Member'}
                  </span>
                  <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
                    Auto
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 1b. Storage-Free Chart / Diagram / Table Studio (Base64 / SVG / HTML stored in image_url) */}
          <div
            className="pt-4 border-t border-slate-100 dark:border-slate-800"
          >
            <input
              ref={chartFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg"
              onChange={(e) => void handleUploadChartFile(e.target.files?.[0])}
              className="hidden"
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isDraggingImage) setIsDraggingImage(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setIsDraggingImage(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingImage(false);
                const droppedFile = e.dataTransfer.files?.[0];
                if (droppedFile) {
                  void handleUploadChartFile(droppedFile);
                }
              }}
              className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                isDraggingImage
                  ? 'border-[#1e3a5f] dark:border-[#5b8def] bg-indigo-50/70 dark:bg-indigo-950/50 ring-2 ring-indigo-300/70 dark:ring-indigo-700'
                  : isCropTarget
                    ? 'border-indigo-400 dark:border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30'
                    : needsVisualCrop
                      ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      {isMainPassage
                        ? 'Comp Chart / Graph / Image'
                        : 'Chart / Diagram / Image'}
                    </span>

                    {!hasVisualAttached && !needsVisualCrop && (
                      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        (Optional — only if this question has a chart/figure)
                      </span>
                    )}

                    {hasVisualAttached && (
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                          visualInfo.chars <= MAX_BASE64_CHARS
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : visualInfo.withinSheetLimit
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {visualInfo.label}
                      </span>
                    )}

                    {needsVisualCrop && (
                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        Visual detected in PDF — upload, crop, generate SVG, or dismiss if not needed
                      </span>
                    )}
                  </div>

                  {question.visual_hint && (hasVisualAttached || needsVisualCrop) && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      Detected: {question.visual_hint}
                    </p>
                  )}
                </div>

                {/* Action Buttons: Upload Image, Crop from PDF, Generate AI SVG, Apply to Next 4, Not Needed / Remove */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isUploadingImage}
                    onClick={() => chartFileInputRef.current?.click()}
                    title="Optional: upload a chart, graph, table, or diagram image from your computer (PNG, JPG, WebP, SVG)"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 ${
                      needsVisualCrop
                        ? 'bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white border-[#1e3a5f] dark:border-[#3b6fd4] hover:bg-[#162c49] dark:hover:bg-[#315eb8]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#1e3a5f] dark:hover:border-[#5b8def] hover:text-[#1e3a5f] dark:hover:text-[#7da5f2]'
                    }`}
                  >
                    {isUploadingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {isUploadingImage
                      ? 'Uploading...'
                      : hasVisualAttached
                        ? 'Replace Image'
                        : 'Upload Image'}
                  </button>

                  {onStartCropFromPdf && (
                    <button
                      type="button"
                      onClick={onStartCropFromPdf}
                      title={
                        hasPdfLoaded
                          ? 'Drag-and-crop a chart or diagram directly from the left PDF canvas'
                          : 'Upload a PDF on the left panel to crop figures'
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        isCropTarget
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300'
                      }`}
                    >
                      <Crop className="w-3.5 h-3.5" />
                      {isCropTarget ? 'Cropping on PDF...' : 'Crop from PDF'}
                    </button>
                  )}

                  {onGenerateAiSvg && (
                    <button
                      type="button"
                      onClick={onGenerateAiSvg}
                      disabled={isGeneratingChart}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {isGeneratingChart ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isGeneratingChart ? 'Generating...' : 'Generate AI SVG'}
                    </button>
                  )}

                  {needsVisualCrop && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUploadError(null);
                        onChange({
                          ...question,
                          has_image: false,
                          visual_hint: '',
                          question_visual_page: undefined,
                          question_visual_box: undefined,
                        });
                      }}
                      title="Mark this question as text-only (no chart or image required)"
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Not Needed
                    </button>
                  )}

                  {hasVisualAttached &&
                    onApplyChartToNextFour &&
                    remainingCountAfter > 0 && (
                      <button
                        type="button"
                        onClick={onApplyChartToNextFour}
                        title={`Attach this chart to the next ${Math.min(4, remainingCountAfter)} question card(s) in this DI set`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                        Apply Chart to Next 4 Questions
                      </button>
                    )}

                  {question.image_url.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUploadError(null);
                        onChange({
                          ...question,
                          image_url: '',
                          has_image: false,
                          visual_hint: '',
                          question_visual_page: undefined,
                          question_visual_box: undefined,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/80 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowRawVisualCode((prev) => !prev)}
                    title="Inspect or paste raw Base64, SVG, HTML table, or image URL"
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    {showRawVisualCode ? 'Hide Code' : 'Code'}
                  </button>
                </div>
              </div>

              {imageUploadError && (
                <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {imageUploadError}
                </p>
              )}

              {/* Expanded Local File Dropzone ONLY when a visual was detected in PDF or user drags an image over */}
              {!hasVisualAttached && (needsVisualCrop || isDraggingImage) && (
                <button
                  type="button"
                  disabled={isUploadingImage}
                  onClick={() => chartFileInputRef.current?.click()}
                  className={`w-full rounded-xl border-2 border-dashed px-4 py-3.5 flex flex-col sm:flex-row items-center justify-center gap-3 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    isDraggingImage
                      ? 'border-[#1e3a5f] dark:border-[#5b8def] bg-white/90 dark:bg-slate-900/90'
                      : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 hover:border-[#1e3a5f] dark:hover:border-[#5b8def] hover:bg-white dark:hover:bg-slate-900'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-[#f0f4f8] dark:bg-[#1e2736] text-[#1e3a5f] dark:text-[#7da5f2] flex items-center justify-center shrink-0">
                    {isUploadingImage ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                  </div>
                  <div className="text-center sm:text-left">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {isDraggingImage
                        ? 'Drop chart or graph image here'
                        : 'Click to upload Chart / Graph image from your computer (or drag & drop)'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Supports PNG, JPG, WebP, GIF &amp; SVG · Optional — skip if this question has no chart
                    </p>
                  </div>
                </button>
              )}

              {/* Live Visual Preview */}
              {hasVisualAttached && (
                <QuestionVisualRenderer
                  value={question.image_url}
                  alt={`Chart preview for ${question.question_id || 'question'}`}
                  variant="card"
                />
              )}

              {/* Optional Raw Source Code / URL Editor */}
              {showRawVisualCode && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      Stored directly in <code className="font-mono">image_url</code>{' '}
                      (Base64 WebP/JPEG, clean SVG, HTML Table, or HTTPS URL)
                    </span>
                    <span className="font-mono tabular-nums">
                      {question.image_url.length.toLocaleString('en-US')} / 49,500 chars
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={question.image_url}
                    onChange={(e) => updateField('image_url', e.target.value)}
                    placeholder="Paste <svg>...</svg>, <table>...</table>, data:image/webp;base64,..., or https://..."
                    className={`w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                      'image_url'
                    )}`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* 2. Bilingual Question / Passage Stem */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2.5">
              {isMainPassage
                ? 'Comprehension / DI / Puzzle Main Directions & Data (Bilingual)'
                : 'Question Statement (Bilingual)'}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                {renderFieldLabel(
                  isMainPassage
                    ? 'Main Passage / Directions (English)'
                    : 'Question (English)',
                  'question_en'
                )}
                <textarea
                  rows={isMainPassage ? 5 : 3}
                  value={question.question_en}
                  onChange={(e) => updateField('question_en', e.target.value)}
                  placeholder={
                    isMainPassage
                      ? 'Paste the common DI table, caselet, seating puzzle, or comprehension passage in English...'
                      : 'Enter question statement in English...'
                  }
                  className={`w-full px-3 py-2 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'question_en'
                  )}`}
                />
              </div>
              <div>
                {renderFieldLabel(
                  isMainPassage
                    ? 'Main Passage / Directions (Hindi / हिंदी)'
                    : 'Question (Hindi / हिंदी)',
                  'question_hi'
                )}
                <textarea
                  rows={isMainPassage ? 5 : 3}
                  value={question.question_hi}
                  onChange={(e) => updateField('question_hi', e.target.value)}
                  placeholder={
                    isMainPassage
                      ? 'हिंदी में सामान्य निर्देश / DI / पहेली गद्यांश लिखें या Auto-Translate का उपयोग करें...'
                      : 'हिंदी में प्रश्न लिखें या Auto-Translate का उपयोग करें...'
                  }
                  className={`w-full px-3 py-2 text-sm font-hindi rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                    'question_hi'
                  )}`}
                />
              </div>
            </div>
          </div>

          {/* Comp Main Passage Footer Notice OR Options A-E + Solutions */}
          {isMainPassage && !forceShowOptions ? (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                  Comp Main Passage:
                </span>{' '}
                Options &amp; Answer Keys belong to its linked Child Questions
                {linkedChildren.length > 0
                  ? ` (${linkedChildren.map((c) => c.question_id).join(', ')})`
                  : '.'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setForceShowOptions(true)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:underline"
                >
                  Show options anyway
                </button>
                {onAddChildQuestion && (
                  <button
                    type="button"
                    onClick={() => onAddChildQuestion(question)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Child Question
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* 3. Options A–E + Correct Option */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Options A–E &amp; Answer Key
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-xs font-medium mr-1 ${
                        validation.errorFieldsSet.has('correct_opt')
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Correct Answer
                      {validation.errorFieldsSet.has('correct_opt')
                        ? ' (Required):'
                        : ':'}
                    </span>
                    {CORRECT_OPT_OPTIONS.map((opt) => {
                      const selectedOpt = question.correct_opt === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updateField('correct_opt', opt)}
                          className={`w-7 h-7 rounded-md text-xs font-mono font-semibold border transition-colors ${
                            selectedOpt
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : validation.errorFieldsSet.has('correct_opt')
                                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                                : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  {(
                    [
                      ['A', 'opt_a_en', 'opt_a_hi'],
                      ['B', 'opt_b_en', 'opt_b_hi'],
                      ['C', 'opt_c_en', 'opt_c_hi'],
                      ['D', 'opt_d_en', 'opt_d_hi'],
                      ['E', 'opt_e_en', 'opt_e_hi'],
                    ] as const
                  ).map(([letter, enKey, hiKey]) => {
                    const isCorrect = question.correct_opt === letter;
                    return (
                      <div
                        key={letter}
                        className={`grid grid-cols-1 md:grid-cols-[28px_1fr_1fr] gap-2 items-center p-1.5 rounded-lg ${
                          isCorrect
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                            : ''
                        }`}
                      >
                        <span
                          className={`font-mono text-xs font-semibold text-center ${
                            isCorrect
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          ({letter})
                        </span>
                        <input
                          type="text"
                          value={question[enKey]}
                          onChange={(e) => updateField(enKey, e.target.value)}
                          placeholder={
                            letter === 'E'
                              ? 'Option E (English, optional)'
                              : `Option ${letter} (English)`
                          }
                          className={`w-full px-2.5 py-1.5 text-sm rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                            enKey
                          )}`}
                        />
                        <input
                          type="text"
                          value={question[hiKey]}
                          onChange={(e) => updateField(hiKey, e.target.value)}
                          placeholder={
                            letter === 'E'
                              ? 'विकल्प E (हिंदी, वैकल्पिक)'
                              : `विकल्प ${letter} (हिंदी)`
                          }
                          className={`w-full px-2.5 py-1.5 text-sm font-hindi rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                            hiKey
                          )}`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 4. Bilingual Solutions (with Tables, SVGs & Cropped Solution Diagrams) */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Step-by-Step Solution
                    </p>
                    {hasRichSolution && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        · Rich Table / Diagram detected
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onStartCropSolutionDiagram && (
                      <button
                        type="button"
                        onClick={onStartCropSolutionDiagram}
                        title={
                          hasPdfLoaded
                            ? 'Crop a solution diagram from the left PDF (400px WebP) and append into solution_en & solution_hi'
                            : 'Upload a PDF on the left panel to crop solution diagrams'
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                          isSolutionCropTarget
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800 hover:bg-violet-50 dark:hover:bg-violet-950/50'
                        }`}
                      >
                        <Crop className="w-3.5 h-3.5" />
                        {isSolutionCropTarget
                          ? 'Cropping Solution on PDF...'
                          : '+ Crop Solution Diagram'}
                      </button>
                    )}

                    {onApplySolutionToNextFour &&
                      remainingCountAfter > 0 &&
                      (hasRichSolution ||
                        question.solution_en.trim() ||
                        question.solution_hi.trim()) && (
                        <button
                          type="button"
                          onClick={onApplySolutionToNextFour}
                          title={`Copy this solution table/diagram to the next ${Math.min(4, remainingCountAfter)} question(s) in this Puzzle/DI set`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap"
                        >
                          <CopyPlus className="w-3.5 h-3.5" />
                          Apply Solution Table to Next 4 Questions
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => setShowRawSolutionCode((prev) => !prev)}
                      title="Show or hide underlying HTML code for solution_en and solution_hi"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        showRawSolutionCode
                          ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900 dark:border-slate-200'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      {showRawSolutionCode ? 'Hide HTML Code' : 'Show HTML Code'}
                    </button>
                  </div>
                </div>

                {/* Direct Visual WYSIWYG Solution Editors (Clean PDF-like preview, directly editable) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Solution (English)
                      </label>
                      <div className="flex items-center gap-2">
                        {(hasRichSolutionHtml(question.solution_en) ||
                          question.solution_en.length > 800) && (
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              question.solution_en.length > MAX_BASE64_CHARS
                                ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {question.solution_en.length.toLocaleString('en-US')} / 45,000 chars
                          </span>
                        )}
                        {validation.errorFieldsSet.has('solution_en') && (
                          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                            Limit Exceeded
                          </span>
                        )}
                        {!validation.errorFieldsSet.has('solution_en') &&
                          validation.warningFieldsSet.has('solution_en') && (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Missing
                            </span>
                          )}
                      </div>
                    </div>
                    <RichSolutionEditor
                      value={question.solution_en}
                      onChange={(nextHtml) => updateField('solution_en', nextHtml)}
                      lang="en"
                      placeholder="Click here to write or edit step-by-step explanation in English..."
                      borderClassName={
                        validation.errorFieldsSet.has('solution_en')
                          ? 'border-rose-400 dark:border-rose-500/80 bg-rose-50/40 dark:bg-rose-950/20 text-slate-900 dark:text-slate-100 focus-within:ring-2 focus-within:ring-rose-200 dark:focus-within:ring-rose-900/50'
                          : validation.warningFieldsSet.has('solution_en')
                            ? 'border-amber-400 dark:border-amber-500/80 bg-amber-50/30 dark:bg-amber-950/15 text-slate-900 dark:text-slate-100 focus-within:ring-2 focus-within:ring-amber-200 dark:focus-within:ring-amber-900/50'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-within:border-indigo-600 focus-within:ring-2 focus-within:ring-indigo-100 dark:focus-within:ring-indigo-900/40'
                      }
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Solution (Hindi / हिंदी)
                      </label>
                      <div className="flex items-center gap-2">
                        {(hasRichSolutionHtml(question.solution_hi) ||
                          question.solution_hi.length > 800) && (
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              question.solution_hi.length > MAX_BASE64_CHARS
                                ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {question.solution_hi.length.toLocaleString('en-US')} / 45,000 chars
                          </span>
                        )}
                        {validation.errorFieldsSet.has('solution_hi') && (
                          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                            Limit Exceeded
                          </span>
                        )}
                        {!validation.errorFieldsSet.has('solution_hi') &&
                          validation.warningFieldsSet.has('solution_hi') && (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Missing
                            </span>
                          )}
                      </div>
                    </div>
                    <RichSolutionEditor
                      value={question.solution_hi}
                      onChange={(nextHtml) => updateField('solution_hi', nextHtml)}
                      lang="hi"
                      placeholder="हिंदी में विस्तृत समाधान लिखें या सीधे यहीं एडिट करें..."
                      borderClassName={
                        validation.errorFieldsSet.has('solution_hi')
                          ? 'border-rose-400 dark:border-rose-500/80 bg-rose-50/40 dark:bg-rose-950/20 text-slate-900 dark:text-slate-100 focus-within:ring-2 focus-within:ring-rose-200 dark:focus-within:ring-rose-900/50'
                          : validation.warningFieldsSet.has('solution_hi')
                            ? 'border-amber-400 dark:border-amber-500/80 bg-amber-50/30 dark:bg-amber-950/15 text-slate-900 dark:text-slate-100 focus-within:ring-2 focus-within:ring-amber-200 dark:focus-within:ring-amber-900/50'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-within:border-indigo-600 focus-within:ring-2 focus-within:ring-indigo-100 dark:focus-within:ring-indigo-900/40'
                      }
                    />
                  </div>
                </div>

                {/* Optional Raw HTML Source Code Editors (Hidden by default; two-way synced with visual editors above) */}
                {showRawSolutionCode && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Raw HTML Source Code (Auto-synced with Visual Preview above)
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowRawSolutionCode(false)}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        Hide Code
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
                          solution_en (HTML)
                        </p>
                        <textarea
                          rows={5}
                          value={question.solution_en}
                          onChange={(e) => updateField('solution_en', e.target.value)}
                          placeholder='Raw HTML for solution_en (supports <p>, <b>, <table class="sol-table">, <svg>, <img>)...'
                          className={`w-full px-3 py-2 text-xs font-mono rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                            'solution_en'
                          )}`}
                        />
                      </div>
                      <div>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
                          solution_hi (HTML)
                        </p>
                        <textarea
                          rows={5}
                          value={question.solution_hi}
                          onChange={(e) => updateField('solution_hi', e.target.value)}
                          placeholder="Raw HTML for solution_hi..."
                          className={`w-full px-3 py-2 text-xs font-mono rounded-lg border focus:outline-none focus:ring-2 ${getFieldStyle(
                            'solution_hi'
                          )}`}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
};
