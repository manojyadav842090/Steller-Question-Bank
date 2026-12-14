import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  CheckSquare,
  CloudUpload,
  FileText,
  Languages,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  EXAM_STAGE_OPTIONS,
  EXAM_VERTICALS,
  ExamVerticalName,
  QuestionRecord,
  SUBJECT_CODES,
  SUBJECT_OPTIONS,
  TARGET_EXAMS_OPTIONS,
  USAGE_CHANNEL_OPTIONS,
  createEmptyQuestion,
  generateNextChildId,
  generateQuestionId,
  getVerticalMeta,
  isCompMainPassage,
  validateQuestion,
} from '../types/question';
import { TeamUser, isAdminUser } from '../types/auth';
import {
  GeminiApiError,
  extractQuestionsFromPdf,
  fixQuestionWithAi,
  generateAiChartMarkup,
  pushQuestionsToSheet,
  translateMissingLanguages,
} from '../services/api';
import {
  autoCropVisualsFromPdf,
  locateQuestionOrSolutionInPdf,
} from '../utils/pdfPageHelper';
import { QuestionEditorCard } from './QuestionEditorCard';
import { BulkMetadataPatch, BulkMetadataUpdater } from './BulkMetadataUpdater';
import { BankUploadModal, BankUploadState } from './BankUploadModal';
import {
  CropTargetField,
  PdfCanvasCropper,
  PdfFocusTarget,
} from './PdfCanvasCropper';
import { ApiKeyAlertReason } from './ApiKeyModal';
import {
  INITIAL_PDF_PIPELINE_STATE,
  PdfPipelineProgress,
  PdfPipelineState,
} from './PdfPipelineProgress';
import { DraggableQcPopup, QcIssuePoint } from './DraggableQcPopup';
import { StellarLogo, StellarProcessBadge } from './StellarBrand';
import {
  MAX_BASE64_CHARS,
  extractSolutionVisualBlocks,
  isSafeDataImageUrl,
} from '../utils/visualHelpers';

interface PdfExtractorWorkspaceProps {
  currentUser: TeamUser;
  draftQuestions: QuestionRecord[];
  onChangeDrafts: (next: QuestionRecord[]) => void;
  existingCount: number;
  activeVertical: ExamVerticalName;
  onChangeActiveVertical: (vertical: ExamVerticalName) => void;
  sheetsUrl: string;
  personalApiKey: string;
  hasServerFallbackKey: boolean;
  onPromptApiKey: (reason?: ApiKeyAlertReason) => void;
  onOpenSettings: () => void;
  onViewMasterBank: () => void;
  onSaveToLocalBank: (approved: QuestionRecord[]) => void;
  onAfterSheetUpload?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ReviewFilter = 'all' | 'issues' | 'approved';

const SAMPLE_UNTRANSLATED_BATCH: QuestionRecord[] = [
  createEmptyQuestion({
    question_id: 'BNKQA0101',
    parent_id: '',
    exam_vertical: 'Banking',
    target_exams: 'IBPS Clerk',
    exam_stage: 'Prelims',
    subject: 'Quant',
    topic: 'Simple & Compound Interest',
    sub_topic: '',
    difficulty: 'Moderate',
    question_type: 'MCQ_5_Opt',
    question_en:
      'A sum of Rs. 8,000 amounts to Rs. 9,261 in 3 years at a certain rate of compound interest compounded annually. Find the rate of interest per annum.',
    question_hi: '',
    opt_a_en: '4%',
    opt_b_en: '5%',
    opt_c_en: '6%',
    opt_d_en: '8%',
    opt_e_en: '10%',
    opt_a_hi: '',
    opt_b_hi: '',
    opt_c_hi: '',
    opt_d_hi: '',
    opt_e_hi: '',
    correct_opt: 'B',
    solution_en:
      'A = P(1 + r/100)^3 ⇒ 9261/8000 = (21/20)^3 ⇒ 1 + r/100 = 21/20 ⇒ r = 5% per annum.',
    solution_hi: '',
    pyq_source: 'IBPS Clerk Prelims 2024',
    usage_channel: 'Unused',
    author: 'Amit',
    qa_status: 'Draft',
  }),
  createEmptyQuestion({
    question_id: 'SSCRE0102',
    parent_id: '',
    exam_vertical: 'SSC',
    target_exams: 'SSC CGL',
    exam_stage: 'Tier-1',
    subject: 'Reasoning',
    topic: '',
    sub_topic: '',
    difficulty: '',
    question_type: 'MCQ_4_Opt',
    question_en:
      'Select the number from among the given options that can replace the question mark (?) in the following series: 7, 15, 31, 63, 127, ?',
    question_hi: '',
    opt_a_en: '251',
    opt_b_en: '253',
    opt_c_en: '255',
    opt_d_en: '257',
    opt_e_en: '',
    opt_a_hi: '',
    opt_b_hi: '',
    opt_c_hi: '',
    opt_d_hi: '',
    opt_e_hi: '',
    correct_opt: '',
    solution_en:
      'Each term follows the pattern (previous term × 2) + 1. So next term = (127 × 2) + 1 = 255.',
    solution_hi: '',
    pyq_source: 'SSC CGL Tier-1 2023',
    usage_channel: 'Unused',
    author: 'Manoj',
    qa_status: 'Draft',
  }),
];

const INITIAL_UPLOAD_STATE: BankUploadState = {
  phase: 'idle',
  stepIndex: 0,
  progress: 0,
  questions: [],
  destination: 'local_bank',
};

function categorizeFieldIssue(field: string): string {
  if (field === 'question_id' || field === 'parent_id') return 'Question ID';
  if (field === 'question_hi' || field === 'solution_hi' || field.endsWith('_hi')) {
    return 'Hindi Translation';
  }
  if (field === 'question_en' || field === 'solution_en') {
    return 'Question / Solution';
  }
  if (field.startsWith('opt_')) return 'Options';
  if (field === 'correct_opt') return 'Answer Key';
  if (
    field === 'exam_vertical' ||
    field === 'target_exams' ||
    field === 'exam_stage' ||
    field === 'subject' ||
    field === 'topic' ||
    field === 'difficulty'
  ) {
    return 'Metadata Tagging';
  }
  return 'Field Check';
}

function runQcAudit(items: QuestionRecord[]): QcIssuePoint[] {
  const issues: QcIssuePoint[] = [];
  const idCounts = new Map<string, number>();

  for (const q of items) {
    const key = q.question_id.trim().toUpperCase();
    if (key) {
      idCounts.set(key, (idCounts.get(key) ?? 0) + 1);
    }
  }

  items.forEach((q, idx) => {
    const qId = q.question_id.trim() || `Q#${idx + 1}`;
    const v = validateQuestion(q, items);

    if (q.question_id.trim() && (idCounts.get(q.question_id.trim().toUpperCase()) ?? 0) > 1) {
      issues.push({
        id: `${qId}-${idx}-dup-id`,
        questionIndex: idx,
        questionId: qId,
        severity: 'error',
        category: 'Duplicate ID',
        message: `Duplicate Question ID "${qId}" found in this batch. Assign a unique ID before upload.`,
      });
    }

    for (const err of v.errors) {
      issues.push({
        id: `${qId}-${idx}-err-${err.field}`,
        questionIndex: idx,
        questionId: qId,
        severity: 'error',
        category: categorizeFieldIssue(err.field),
        message: `Missing or invalid: ${err.label}`,
      });
    }

    for (const warn of v.warnings) {
      issues.push({
        id: `${qId}-${idx}-warn-${warn.field}`,
        questionIndex: idx,
        questionId: qId,
        severity: 'warning',
        category: categorizeFieldIssue(warn.field),
        message: `Needs review: ${warn.label}`,
      });
    }

    if (q.has_image && !q.image_url.trim()) {
      issues.push({
        id: `${qId}-${idx}-warn-visual-missing`,
        questionIndex: idx,
        questionId: qId,
        severity: 'warning',
        category: 'Chart / Diagram',
        message: `Visual detected (${q.visual_hint || 'chart/diagram'}) — upload/crop image, generate AI SVG, or click "Not Needed" if text-only.`,
      });
    }

    const oversizedField = (
      [
        ['image_url', 'Chart / Image'],
        ['solution_en', 'English Solution'],
        ['solution_hi', 'Hindi Solution'],
      ] as const
    ).find(([key]) => (q[key] || '').length > MAX_BASE64_CHARS);

    if (oversizedField) {
      issues.push({
        id: `${qId}-${idx}-err-limit-${oversizedField[0]}`,
        questionIndex: idx,
        questionId: qId,
        severity: 'error',
        category: 'Sheet Cell Limit',
        message: `${oversizedField[1]} exceeds Google Sheet's 45,000-character limit.`,
      });
    }
  });

  return issues;
}

export const PdfExtractorWorkspace: React.FC<PdfExtractorWorkspaceProps> = ({
  currentUser,
  draftQuestions,
  onChangeDrafts,
  existingCount,
  activeVertical,
  onChangeActiveVertical,
  sheetsUrl,
  personalApiKey,
  hasServerFallbackKey,
  onPromptApiKey,
  onOpenSettings,
  onViewMasterBank,
  onSaveToLocalBank,
  onAfterSheetUpload,
  onNotify,
}) => {
  const isAdmin = isAdminUser(currentUser);
  const autoAuthor = currentUser.full_name;

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfBase64, setPdfBase64] = useState<string>('');

  const activeVerticalMeta = getVerticalMeta(activeVertical);

  const [targetExam, setTargetExam] = useState<string>(
    activeVerticalMeta?.targetExams[0] ?? 'SBI PO'
  );
  const [examStage, setExamStage] = useState<string>(
    activeVerticalMeta?.stages[0] ?? 'Prelims'
  );
  const [subjectHint, setSubjectHint] = useState<string>(
    activeVerticalMeta?.subjects[0] ?? 'Quant'
  );
  const [usageChannel, setUsageChannel] = useState<string>('Unused');
  const [startSeq, setStartSeq] = useState<number>(existingCount + 1);
  const [extraInstructions, setExtraInstructions] = useState<string>('');
  const [autoGenerateCharts, setAutoGenerateCharts] = useState<boolean>(true);
  const [showAdvancedTags, setShowAdvancedTags] = useState(false);

  const [isExtracting, setIsExtracting] = useState(false);
  const [isBulkTranslating, setIsBulkTranslating] = useState(false);
  const [translatingIndex, setTranslatingIndex] = useState<number | null>(null);
  const [activeCropTargetIndex, setActiveCropTargetIndex] = useState<number | null>(null);
  const [activeCropField, setActiveCropField] = useState<CropTargetField>('image_url');
  const [pdfFocusTarget, setPdfFocusTarget] = useState<PdfFocusTarget | null>(null);
  const focusRequestIdRef = useRef<number>(0);
  const pdfPanelRef = useRef<HTMLElement | null>(null);
  const [generatingChartIndex, setGeneratingChartIndex] = useState<number | null>(null);
  const [uploadState, setUploadState] = useState<BankUploadState>(
    INITIAL_UPLOAD_STATE
  );
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [showBulkPanel, setShowBulkPanel] = useState(false);

  const [pipelineState, setPipelineState] = useState<PdfPipelineState>(
    INITIAL_PDF_PIPELINE_STATE
  );
  const [dismissedQcIds, setDismissedQcIds] = useState<string[]>([]);
  const [isQcPopupOpen, setIsQcPopupOpen] = useState(false);
  const [fixingQcIndex, setFixingQcIndex] = useState<number | null>(null);
  const [isFixingAllQc, setIsFixingAllQc] = useState(false);
  const [highlightedCardIndex, setHighlightedCardIndex] = useState<number | null>(
    null
  );

  const isPushing = uploadState.phase === 'uploading';

  const qcIssues = useMemo(() => runQcAudit(draftQuestions), [draftQuestions]);
  const activeQcIssueCount = useMemo(() => {
    const dismissed = new Set(dismissedQcIds);
    return qcIssues.filter((issue) => !dismissed.has(issue.id)).length;
  }, [qcIssues, dismissedQcIds]);

  const handleJumpToQuestionCard = (questionIndex: number) => {
    setFilter('all');
    setHighlightedCardIndex(questionIndex);
    window.setTimeout(() => {
      const el = document.querySelector(
        `[data-question-card-index="${questionIndex}"]`
      );
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    window.setTimeout(() => {
      setHighlightedCardIndex((curr) => (curr === questionIndex ? null : curr));
    }, 2400);
  };

  const focusPdfOnQuestion = async (
    targetIndex: number,
    field: CropTargetField,
    announceToast = true
  ) => {
    setActiveCropField(field);
    setActiveCropTargetIndex(targetIndex);

    const targetQ = draftQuestions[targetIndex];
    if (!pdfFile || !targetQ) return;

    // On narrower screens where PDF sits above the cards, bring PDF preview gently into view
    if (window.innerWidth < 1280) {
      pdfPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    const qLabel = targetQ.question_id || `#${targetIndex + 1}`;
    const located = await locateQuestionOrSolutionInPdf(
      pdfFile,
      targetQ,
      field,
      targetIndex
    );

    if (located) {
      focusRequestIdRef.current += 1;
      setPdfFocusTarget({
        page: located.page,
        scrollRatioY: located.scrollRatioY,
        highlightBox: located.highlightBox,
        label: `${qLabel} · ${field === 'solution' ? 'Solution' : 'Question'}`,
        requestId: focusRequestIdRef.current,
      });

      if (announceToast) {
        onNotify(
          'info',
          `Opened Page ${located.page} directly at ${qLabel}'s ${
            field === 'solution' ? 'solution' : 'question'
          }. Drag a box to crop & auto-insert.`
        );
      }
    } else if (announceToast) {
      onNotify(
        'info',
        `${
          field === 'solution' ? 'Solution Diagram' : 'Question Chart'
        } crop mode active for ${qLabel}. Drag a box on the left PDF canvas.`
      );
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync default exam/stage/subject when user switches active vertical from Default Tag bar
  useEffect(() => {
    const meta = getVerticalMeta(activeVertical);
    if (meta) {
      setTargetExam(meta.targetExams[0] || '');
      setExamStage(meta.stages[0] || '');
      if (!meta.subjects.includes(subjectHint)) {
        setSubjectHint(meta.subjects[0] || 'Quant');
      }
    }
  }, [activeVertical]);

  useEffect(() => {
    setSelectedIndices((prev) =>
      prev.filter((i) => i >= 0 && i < draftQuestions.length)
    );
  }, [draftQuestions.length]);

  useEffect(() => {
    if (selectedIndices.length === 0) {
      setShowBulkPanel(false);
    }
  }, [selectedIndices.length]);

  useEffect(() => {
    if (
      activeCropTargetIndex !== null &&
      activeCropTargetIndex >= draftQuestions.length
    ) {
      setActiveCropTargetIndex(null);
    }
  }, [activeCropTargetIndex, draftQuestions.length]);

  const currentIdPrefix = useMemo(() => {
    const meta = getVerticalMeta(activeVertical);
    const vCode = meta?.code ?? 'GEN';
    const sCode =
      SUBJECT_CODES[subjectHint] ??
      (subjectHint.trim().slice(0, 2).toUpperCase() || 'GN');
    return `${vCode}${sCode}`;
  }, [activeVertical, subjectHint]);

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      onNotify('error', 'Please upload a valid PDF document (.pdf).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onNotify(
        'error',
        'PDF exceeds the 15 MB limit. Split into smaller batches first.'
      );
      return;
    }

    setPdfFile(file);
    setPdfBase64('');

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.trim()) {
        setPdfBase64(reader.result);
      } else {
        onNotify('error', 'FileReader returned empty data for the selected PDF.');
      }
    };
    reader.onerror = () => {
      const errDetail = reader.error?.message || 'Unknown file read error';
      onNotify('error', `Could not read PDF file: ${errDetail}`);
    };
    reader.readAsDataURL(file);
  };

  const ensureAiKeyReady = (): boolean => {
    if (!personalApiKey.trim() && !hasServerFallbackKey) {
      onPromptApiKey({
        kind: 'missing',
        message:
          'No Gemini API key is configured yet. Paste your free personal Gemini API key from Google AI Studio to run AI extraction, translation, and SVG generation.',
      });
      return false;
    }
    return true;
  };

  const handleAiError = (err: unknown, fallback: string) => {
    const exactMessage =
      err instanceof Error && err.message.trim()
        ? err.message.trim()
        : fallback;

    if (err instanceof GeminiApiError) {
      if (err.status === 429 || err.code === 'QUOTA_EXCEEDED') {
        onNotify('error', exactMessage);
        onPromptApiKey({
          kind: 'quota',
          message: exactMessage,
        });
        return;
      }
      if (err.code === 'API_KEY_REQUIRED') {
        onNotify('error', exactMessage);
        onPromptApiKey({
          kind: 'missing',
          message: exactMessage,
        });
        return;
      }
      if (
        err.status === 401 ||
        err.status === 403 ||
        err.code === 'INVALID_API_KEY'
      ) {
        onNotify('error', exactMessage);
        onPromptApiKey({
          kind: 'invalid',
          message: exactMessage,
        });
        return;
      }
    }
    onNotify('error', exactMessage);
  };

  const handleExtractPdf = async () => {
    if (!pdfFile) {
      onNotify('error', 'Upload a PDF file on the left panel first.');
      return;
    }
    if (!pdfBase64) {
      onNotify(
        'error',
        'PDF file is still being read into memory. Wait a second and click Auto-Break PDF again.'
      );
      return;
    }
    if (!ensureAiKeyReady()) return;

    setIsExtracting(true);
    setIsQcPopupOpen(false);
    setDismissedQcIds([]);
    setPipelineState({
      active: true,
      stepIndex: 0,
      progress: 8,
      statusText: 'Reading PDF pages, equations, tables, and visual diagrams...',
      fileName: pdfFile.name,
    });

    // Smoothly advance visual progress across Step 1 (Reading PDF) -> Step 2 (Extracting & Tagging)
    let tickProgress = 8;
    const progressTimer = window.setInterval(() => {
      tickProgress = tickProgress < 24 ? tickProgress + 4 : Math.min(52, tickProgress + 2);
      setPipelineState((prev) => {
        if (!prev.active || prev.stepIndex > 1) return prev;
        if (tickProgress >= 24) {
          return {
            ...prev,
            stepIndex: 1,
            progress: Math.max(prev.progress, tickProgress),
            statusText:
              'Breaking PDF into questions & auto-tagging exam, subject, topic, difficulty, and IDs...',
          };
        }
        return {
          ...prev,
          stepIndex: 0,
          progress: Math.max(prev.progress, tickProgress),
        };
      });
    }, 650);

    try {
      // STEP 1 & STEP 2: Read PDF + Extract Questions & Auto-Tag (with automatic Vercel page batching for large PDFs)
      const extracted = await extractQuestionsFromPdf({
        pdfBase64,
        pdfFile,
        fileName: pdfFile.name,
        defaultVertical: activeVertical,
        defaultTargetExam: targetExam,
        defaultStage: examStage,
        defaultAuthor: autoAuthor,
        defaultSubject: subjectHint,
        defaultUsageChannel: usageChannel,
        idPrefix: currentIdPrefix,
        startSequence: startSeq,
        instructions: extraInstructions,
        autoGenerateCharts,
        onBatchProgress: (batchIdx, totalBatches) => {
          setPipelineState((prev) => ({
            ...prev,
            stepIndex: 1,
            progress: Math.min(52, 16 + Math.round((batchIdx / Math.max(totalBatches, 1)) * 34)),
            statusText: `Processing large PDF batch ${batchIdx}/${totalBatches} cleanly via server...`,
          }));
        },
      });

      window.clearInterval(progressTimer);

      if (extracted.length === 0) {
        setPipelineState(INITIAL_PDF_PIPELINE_STATE);
        onNotify(
          'info',
          'Gemini found no exam questions in this PDF. Try a clearer text/scanned question PDF.'
        );
        return;
      }

      let workingQuestions = extracted.map((q) => ({
        ...q,
        author: autoAuthor,
        qa_status: isAdmin ? q.qa_status || 'Draft' : 'Draft',
      }));

      // Automatically crop detected solution diagrams & un-vectorized question figures directly from the PDF
      setPipelineState({
        active: true,
        stepIndex: 1,
        progress: 54,
        statusText: 'Auto-extracting solution & question diagrams directly from PDF...',
        fileName: pdfFile.name,
      });

      let croppedSolutionCount = 0;
      let croppedQuestionCount = 0;
      try {
        const cropResult = await autoCropVisualsFromPdf(pdfFile, workingQuestions);
        workingQuestions = cropResult.questions;
        croppedSolutionCount = cropResult.croppedSolutionCount;
        croppedQuestionCount = cropResult.croppedQuestionCount;
      } catch (cropErr) {
        console.warn('[handleExtractPdf] auto-crop skipped:', cropErr);
      }

      onChangeDrafts(workingQuestions);

      setPipelineState({
        active: true,
        stepIndex: 2,
        progress: 58,
        statusText: `Extracted & tagged ${workingQuestions.length} question${
          workingQuestions.length === 1 ? '' : 's'
        }${
          croppedSolutionCount > 0
            ? ` (+${croppedSolutionCount} solution image${croppedSolutionCount === 1 ? '' : 's'})`
            : ''
        }. Checking Hindi translations...`,
        fileName: pdfFile.name,
      });

      // STEP 3: Auto-Translate any missing Hindi / English fields
      const missingIndices: number[] = [];
      const missingSubset: QuestionRecord[] = [];
      workingQuestions.forEach((q, idx) => {
        if (validateQuestion(q, workingQuestions).missingLanguage) {
          missingIndices.push(idx);
          missingSubset.push(q);
        }
      });

      let translatedCount = 0;
      if (missingSubset.length > 0) {
        const CHUNK_SIZE = 3;
        const totalChunks = Math.ceil(missingSubset.length / CHUNK_SIZE);

        for (let c = 0; c < totalChunks; c++) {
          const start = c * CHUNK_SIZE;
          const chunk = missingSubset.slice(start, start + CHUNK_SIZE);
          const chunkIdx = missingIndices.slice(start, start + CHUNK_SIZE);

          const chunkPct = 60 + Math.round(((c + 0.5) / totalChunks) * 26);
          setPipelineState({
            active: true,
            stepIndex: 2,
            progress: chunkPct,
            statusText: `Translating questions, options & solutions into Hindi (${Math.min(
              start + chunk.length,
              missingSubset.length
            )}/${missingSubset.length})...`,
            fileName: pdfFile.name,
          });

          try {
            const translatedChunk = await translateMissingLanguages(chunk);
            chunkIdx.forEach((origIdx, pos) => {
              if (translatedChunk[pos]) {
                workingQuestions[origIdx] = translatedChunk[pos];
                translatedCount += 1;
              }
            });
            onChangeDrafts([...workingQuestions]);
          } catch (translateErr: unknown) {
            if (
              translateErr instanceof GeminiApiError &&
              (translateErr.status === 429 ||
                translateErr.status === 401 ||
                translateErr.status === 403 ||
                translateErr.code === 'QUOTA_EXCEEDED' ||
                translateErr.code === 'INVALID_API_KEY')
            ) {
              handleAiError(
                translateErr,
                'Step 3 Hindi translation paused due to API key limit.'
              );
              break;
            }
            const exactTranslateMsg =
              translateErr instanceof Error && translateErr.message.trim()
                ? translateErr.message.trim()
                : 'Unknown translation error';
            onNotify(
              'error',
              `Step 3 Hindi translation warning (batch ${c + 1}/${totalChunks}): ${exactTranslateMsg}`
            );
          }
        }
      } else {
        setPipelineState({
          active: true,
          stepIndex: 2,
          progress: 82,
          statusText: 'All questions already contain proper English & Hindi text.',
          fileName: pdfFile.name,
        });
        await new Promise((r) => window.setTimeout(r, 320));
      }

      // STEP 4: Quality Control (QC) Audit
      setPipelineState({
        active: true,
        stepIndex: 3,
        progress: 92,
        statusText: 'Running Quality Control (QC) check across all extracted questions...',
        fileName: pdfFile.name,
      });

      await new Promise((r) => window.setTimeout(r, 380));
      const auditResults = runQcAudit(workingQuestions);

      setPipelineState({
        active: true,
        stepIndex: 3,
        progress: 100,
        statusText:
          auditResults.length === 0
            ? 'QC Check passed with 0 errors!'
            : `QC Audit complete — ${auditResults.length} point${
                auditResults.length === 1 ? '' : 's'
              } ready in movable QC popup.`,
        fileName: pdfFile.name,
      });

      await new Promise((r) => window.setTimeout(r, 520));
      setPipelineState(INITIAL_PDF_PIPELINE_STATE);
      setIsQcPopupOpen(true);

      const generatedCharts = workingQuestions.filter((q) =>
        Boolean(q.image_url.trim())
      ).length;
      const flaggedForCrop = workingQuestions.filter(
        (q) => q.has_image && !q.image_url.trim()
      ).length;
      const extras: string[] = [];
      if (translatedCount > 0) extras.push(`${translatedCount} translated to Hindi`);
      if (croppedSolutionCount > 0) {
        extras.push(`${croppedSolutionCount} solution image(s) auto-cropped`);
      }
      if (generatedCharts > 0) {
        extras.push(
          `${generatedCharts} chart(s) ready${
            croppedQuestionCount > 0 ? ` (${croppedQuestionCount} auto-cropped)` : ''
          }`
        );
      }
      if (flaggedForCrop > 0) extras.push(`${flaggedForCrop} flagged for crop`);
      extras.push(
        auditResults.length === 0
          ? 'QC Passed'
          : `${auditResults.length} QC point${auditResults.length === 1 ? '' : 's'}`
      );

      onNotify(
        'success',
        `Processed ${workingQuestions.length} question${
          workingQuestions.length === 1 ? '' : 's'
        } (${extras.join(' · ')}).`
      );
    } catch (err: unknown) {
      window.clearInterval(progressTimer);
      setPipelineState(INITIAL_PDF_PIPELINE_STATE);
      handleAiError(
        err,
        err instanceof Error ? err.message : String(err || 'Unknown PDF extraction error')
      );
    } finally {
      window.clearInterval(progressTimer);
      setIsExtracting(false);
    }
  };

  const handleAttachCroppedImage = (
    targetIndex: number,
    base64DataUrl: string,
    meta: { chars: number; width: number; height: number; format: 'webp' | 'jpeg' }
  ) => {
    const target = draftQuestions[targetIndex];
    if (!target) return;
    const next = [...draftQuestions];
    next[targetIndex] = {
      ...target,
      image_url: base64DataUrl,
      has_image: true,
    };
    onChangeDrafts(next);
    onNotify(
      'success',
      `Attached cropped chart to ${target.question_id || `#${targetIndex + 1}`} — Code Ready: ${meta.chars.toLocaleString('en-US')} chars (${meta.width}×${meta.height} ${meta.format.toUpperCase()}).`
    );
  };

  const handleApplyChartToNextFour = (sourceIndex: number, visualOverride?: string) => {
    const source = draftQuestions[sourceIndex];
    const visualCode = (visualOverride ?? source?.image_url ?? '').trim();
    if (!visualCode) {
      onNotify('error', 'Attach or generate a chart first before copying to the next 4 questions.');
      return;
    }

    const endIdx = Math.min(draftQuestions.length - 1, sourceIndex + 4);
    if (endIdx <= sourceIndex) {
      onNotify('info', 'There are no subsequent question cards below this card to apply the chart to.');
      return;
    }

    const next = [...draftQuestions];
    const updatedIds: string[] = [];
    for (let i = sourceIndex + 1; i <= endIdx; i++) {
      next[i] = {
        ...next[i],
        image_url: visualCode,
        has_image: true,
      };
      updatedIds.push(next[i].question_id || `#${i + 1}`);
    }
    onChangeDrafts(next);
    onNotify(
      'success',
      `Applied chart to next ${updatedIds.length} question${
        updatedIds.length === 1 ? '' : 's'
      }: ${updatedIds.join(', ')}.`
    );
  };

  const handleAttachSolutionDiagram = (
    targetIndex: number,
    base64DataUrl: string,
    meta: { chars: number; width: number; height: number; format: 'webp' | 'jpeg' }
  ) => {
    const target = draftQuestions[targetIndex];
    if (!target) return;

    const imgTag = `<img src="${base64DataUrl}" alt="Solution Diagram" />`;
    const nextEn = target.solution_en.trim()
      ? `${target.solution_en.trim()}\n${imgTag}`
      : imgTag;
    const nextHi = target.solution_hi.trim()
      ? `${target.solution_hi.trim()}\n${imgTag}`
      : imgTag;

    if (nextEn.length > MAX_BASE64_CHARS || nextHi.length > MAX_BASE64_CHARS) {
      onNotify(
        'error',
        `Appending this diagram would exceed the 45,000-character Google Sheets limit for ${
          target.question_id || `#${targetIndex + 1}`
        }. Crop a smaller area or trim existing solution text.`
      );
      return;
    }

    const next = [...draftQuestions];
    next[targetIndex] = {
      ...target,
      solution_en: nextEn,
      solution_hi: nextHi,
    };
    onChangeDrafts(next);
    onNotify(
      'success',
      `Added solution diagram (${meta.chars.toLocaleString('en-US')} chars, ${meta.width}×${meta.height} ${meta.format.toUpperCase()}) into solution_en & solution_hi for ${
        target.question_id || `#${targetIndex + 1}`
      }.`
    );
  };

  const handleApplySolutionToNextFour = (sourceIndex: number) => {
    const source = draftQuestions[sourceIndex];
    if (!source) return;

    const enVisual = extractSolutionVisualBlocks(source.solution_en);
    const hiVisual = extractSolutionVisualBlocks(source.solution_hi);
    const hasVisualBlocks = Boolean(enVisual || hiVisual);

    const snippetEn = hasVisualBlocks
      ? enVisual || hiVisual
      : source.solution_en.trim() || source.solution_hi.trim();
    const snippetHi = hasVisualBlocks
      ? hiVisual || enVisual
      : source.solution_hi.trim() || source.solution_en.trim();

    if (!snippetEn && !snippetHi) {
      onNotify(
        'error',
        'Add a solution table, diagram, or explanation first before applying to the next 4 questions.'
      );
      return;
    }

    const endIdx = Math.min(draftQuestions.length - 1, sourceIndex + 4);
    if (endIdx <= sourceIndex) {
      onNotify(
        'info',
        'There are no subsequent question cards below this card to apply the solution table to.'
      );
      return;
    }

    const next = [...draftQuestions];
    const updatedIds: string[] = [];
    const skippedOverLimit: string[] = [];

    for (let i = sourceIndex + 1; i <= endIdx; i++) {
      const card = next[i];
      let nextEn = card.solution_en;
      let nextHi = card.solution_hi;

      if (snippetEn && !card.solution_en.includes(snippetEn)) {
        nextEn = card.solution_en.trim()
          ? `${snippetEn}\n${card.solution_en.trim()}`
          : snippetEn;
      }
      if (snippetHi && !card.solution_hi.includes(snippetHi)) {
        nextHi = card.solution_hi.trim()
          ? `${snippetHi}\n${card.solution_hi.trim()}`
          : snippetHi;
      }

      if (nextEn.length > MAX_BASE64_CHARS || nextHi.length > MAX_BASE64_CHARS) {
        skippedOverLimit.push(card.question_id || `#${i + 1}`);
        continue;
      }

      next[i] = {
        ...card,
        solution_en: nextEn,
        solution_hi: nextHi,
      };
      updatedIds.push(card.question_id || `#${i + 1}`);
    }

    if (updatedIds.length > 0) {
      onChangeDrafts(next);
      onNotify(
        'success',
        `Applied solution ${hasVisualBlocks ? 'table/diagram' : 'block'} to next ${
          updatedIds.length
        } question${updatedIds.length === 1 ? '' : 's'}: ${updatedIds.join(', ')}.${
          skippedOverLimit.length > 0
            ? ` Skipped (45k char limit): ${skippedOverLimit.join(', ')}.`
            : ''
        }`
      );
    } else if (skippedOverLimit.length > 0) {
      onNotify(
        'error',
        `Could not apply to next questions because total solution length would exceed 45,000 chars (${skippedOverLimit.join(', ')}).`
      );
    }
  };

  const handleGenerateAiSvg = async (
    targetIndex: number,
    croppedOverrideBase64?: string
  ) => {
    const target = draftQuestions[targetIndex];
    if (!target) return;
    if (!ensureAiKeyReady()) return;

    setGeneratingChartIndex(targetIndex);
    try {
      const existingBase64 = isSafeDataImageUrl(target.image_url)
        ? target.image_url.trim()
        : undefined;

      const result = await generateAiChartMarkup({
        questionId: target.question_id,
        questionEn: target.question_en,
        questionHi: target.question_hi,
        subject: target.subject,
        topic: target.topic,
        visualHint: target.visual_hint,
        preferredType: 'auto',
        croppedImageBase64: croppedOverrideBase64 || existingBase64,
        pdfBase64: !croppedOverrideBase64 && !existingBase64 && pdfBase64 ? pdfBase64 : undefined,
      });

      const next = [...draftQuestions];
      next[targetIndex] = {
        ...target,
        image_url: result.markup,
        has_image: true,
        visual_hint: target.visual_hint || result.chartType,
      };
      onChangeDrafts(next);
      onNotify(
        'success',
        `Generated ${result.chartType} (${result.charCount.toLocaleString('en-US')} chars) for ${
          target.question_id || `#${targetIndex + 1}`
        }.`
      );
    } catch (err: unknown) {
      handleAiError(err, 'Failed to generate AI SVG/Table chart.');
    } finally {
      setGeneratingChartIndex(null);
    }
  };

  const handleTranslateAllMissing = async () => {
    const indicesToTranslate: number[] = [];
    const subset: QuestionRecord[] = [];

    draftQuestions.forEach((q, idx) => {
      if (validateQuestion(q).missingLanguage) {
        indicesToTranslate.push(idx);
        subset.push(q);
      }
    });

    if (subset.length === 0) {
      onNotify(
        'info',
        'All questions already have matching English and Hindi fields.'
      );
      return;
    }
    if (!ensureAiKeyReady()) return;

    setIsBulkTranslating(true);
    try {
      const translated = await translateMissingLanguages(subset);
      const next = [...draftQuestions];
      indicesToTranslate.forEach((origIdx, pos) => {
        next[origIdx] = translated[pos];
      });
      onChangeDrafts(next);
      onNotify(
        'success',
        `Translated missing English/Hindi fields for ${subset.length} question${
          subset.length === 1 ? '' : 's'
        }.`
      );
    } catch (err: unknown) {
      handleAiError(err, 'Auto-translation failed.');
    } finally {
      setIsBulkTranslating(false);
    }
  };

  const handleTranslateSingle = async (idx: number) => {
    const target = draftQuestions[idx];
    if (!target) return;
    if (!ensureAiKeyReady()) return;
    setTranslatingIndex(idx);
    try {
      const [translated] = await translateMissingLanguages([target]);
      const next = [...draftQuestions];
      next[idx] = translated;
      onChangeDrafts(next);
      onNotify(
        'success',
        `Translated missing language fields for ${
          target.question_id || 'question'
        }.`
      );
    } catch (err: unknown) {
      handleAiError(err, 'Translation failed.');
    } finally {
      setTranslatingIndex(null);
    }
  };

  const repairSingleQuestionFromList = async (
    workingList: QuestionRecord[],
    questionIndex: number,
    targetIssues: QcIssuePoint[]
  ): Promise<{ updatedList: QuestionRecord[]; summary: string }> => {
    const current = workingList[questionIndex];
    if (!current) {
      return { updatedList: workingList, summary: 'Question not found.' };
    }

    let nextList = [...workingList];
    let updatedQ: QuestionRecord = { ...current };
    const actionsDone: string[] = [];

    const hasDupIdIssue = targetIssues.some((i) => i.category === 'Duplicate ID');
    const hasInvalidIdChars = targetIssues.some(
      (i) => i.category === 'Question ID'
    );
    const hasCellLimitIssue = targetIssues.some(
      (i) => i.category === 'Sheet Cell Limit'
    );
    const hasVisualMissingIssue = targetIssues.some(
      (i) => i.category === 'Chart / Diagram'
    );
    const hasLangIssue = targetIssues.some(
      (i) => i.category === 'Hindi Translation'
    );
    const nonHandledByShortcuts = targetIssues.filter(
      (i) =>
        i.category !== 'Duplicate ID' &&
        i.category !== 'Question ID' &&
        i.category !== 'Sheet Cell Limit' &&
        i.category !== 'Chart / Diagram' &&
        i.category !== 'Hindi Translation'
    );

    // 1. Fix Duplicate ID or Invalid ID characters locally & instantly
    if (hasDupIdIssue || hasInvalidIdChars) {
      const used = new Set(
        nextList
          .filter((_, idx) => idx !== questionIndex)
          .map((q) => q.question_id.trim().toUpperCase())
          .filter(Boolean)
      );
      const oldId = updatedQ.question_id.trim();
      let newId = '';
      if (updatedQ.parent_id.trim()) {
        const cleanParent = updatedQ.parent_id
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase();
        updatedQ.parent_id = cleanParent;
        let childNum = 1;
        while (used.has(`${cleanParent}Q${childNum}`)) {
          childNum += 1;
        }
        newId = `${cleanParent}Q${childNum}`;
      } else {
        let seq = Math.max(1, existingCount + nextList.length + 1);
        while (
          used.has(
            generateQuestionId(
              updatedQ.exam_vertical || activeVertical,
              updatedQ.subject || subjectHint,
              seq
            ).toUpperCase()
          )
        ) {
          seq += 1;
        }
        newId = generateQuestionId(
          updatedQ.exam_vertical || activeVertical,
          updatedQ.subject || subjectHint,
          seq
        );
      }
      updatedQ.question_id = newId;
      // Update any child rows if oldId was a non-duplicate Comp Main that had invalid symbols
      if (!hasDupIdIssue && oldId && !updatedQ.parent_id) {
        nextList = nextList.map((row, idx) =>
          idx !== questionIndex &&
          row.parent_id.trim().toUpperCase() === oldId.toUpperCase()
            ? { ...row, parent_id: newId }
            : row
        );
      }
      actionsDone.push(`ID → ${newId}`);
    }

    // 2. Fix Google Sheet 45,000-char cell limit locally
    if (hasCellLimitIssue) {
      for (const key of ['image_url', 'solution_en', 'solution_hi'] as const) {
        if ((updatedQ[key] || '').length > MAX_BASE64_CHARS) {
          const trimmed = updatedQ[key]
            .replace(/<svg[\s\S]*?<\/svg>/gi, '')
            .replace(/<img[^>]*>/gi, '')
            .trim();
          updatedQ[key] =
            trimmed.length <= MAX_BASE64_CHARS
              ? trimmed
              : trimmed.slice(0, MAX_BASE64_CHARS);
        }
      }
      actionsDone.push('trimmed to <45k chars');
    }

    // 3. Fix missing Chart / Diagram (auto-crop from PDF first, else AI SVG/Table)
    if (hasVisualMissingIssue && updatedQ.has_image && !updatedQ.image_url.trim()) {
      let visualFixed = false;
      if (pdfFile && updatedQ.question_visual_page && updatedQ.question_visual_box) {
        const cropRes = await autoCropVisualsFromPdf(pdfFile, [updatedQ]);
        if (cropRes.questions[0]?.image_url.trim()) {
          updatedQ = cropRes.questions[0];
          visualFixed = true;
          actionsDone.push('auto-cropped diagram');
        }
      }
      if (!visualFixed) {
        const chartRes = await generateAiChartMarkup({
          questionId: updatedQ.question_id,
          questionEn: updatedQ.question_en,
          questionHi: updatedQ.question_hi,
          subject: updatedQ.subject,
          topic: updatedQ.topic,
          visualHint: updatedQ.visual_hint,
          preferredType: 'auto',
          pdfBase64:
            pdfBase64 && pdfBase64.length < 3_500_000 ? pdfBase64 : undefined,
        });
        updatedQ = {
          ...updatedQ,
          image_url: chartRes.markup,
          has_image: true,
        };
        actionsDone.push(`generated ${chartRes.chartType}`);
      }
    }

    // 4. Fix Answer Key, Metadata Tagging, Options, or Question/Solution via AI QC Fixer
    if (nonHandledByShortcuts.length > 0) {
      const parentRow = updatedQ.parent_id.trim()
        ? nextList.find(
            (r) =>
              r.question_id.trim().toUpperCase() ===
              updatedQ.parent_id.trim().toUpperCase()
          )
        : undefined;
      const parentContext = parentRow
        ? [parentRow.question_en, parentRow.question_hi]
            .filter(Boolean)
            .join('\n')
        : undefined;

      const fixResult = await fixQuestionWithAi({
        question: updatedQ,
        issues: targetIssues.map((i) => `${i.category}: ${i.message}`),
        parentContext,
        defaultVertical: activeVertical,
        defaultStage: examStage,
      });

      const patch = fixResult.patch || {};
      const existingEnImg =
        updatedQ.solution_en.match(/<img\b[^>]*>/gi)?.join('\n') || '';
      const existingHiImg =
        updatedQ.solution_hi.match(/<img\b[^>]*>/gi)?.join('\n') || '';

      for (const [k, v] of Object.entries(patch)) {
        if (typeof v !== 'string' || !v.trim()) continue;
        const key = k as keyof QuestionRecord;
        if (key === 'solution_en') {
          updatedQ.solution_en =
            existingEnImg && !v.includes('<img')
              ? `${v}\n${existingEnImg}`
              : v;
        } else if (key === 'solution_hi') {
          updatedQ.solution_hi =
            existingHiImg && !v.includes('<img')
              ? `${v}\n${existingHiImg}`
              : v;
        } else if (
          key === 'question_en' ||
          key === 'question_hi' ||
          key.startsWith('opt_')
        ) {
          if (!String(updatedQ[key] ?? '').trim()) {
            (updatedQ as Record<string, unknown>)[key] = v;
          }
        } else {
          (updatedQ as Record<string, unknown>)[key] = v;
        }
      }

      actionsDone.push(fixResult.summary || 'repaired fields');
    }

    // 5. Fix any remaining missing Hindi / English translation fields
    if (hasLangIssue || validateQuestion(updatedQ, nextList).missingLanguage) {
      const [translated] = await translateMissingLanguages([updatedQ]);
      if (translated) {
        updatedQ = translated;
        actionsDone.push('translated Hindi/English');
      }
    }

    nextList[questionIndex] = updatedQ;
    return {
      updatedList: nextList,
      summary:
        actionsDone.length > 0
          ? `${updatedQ.question_id}: ${actionsDone.join(', ')}`
          : `${updatedQ.question_id}: checked`,
    };
  };

  const handleFixQcPoint = async (point: QcIssuePoint) => {
    const idx = point.questionIndex;
    const target = draftQuestions[idx];
    if (!target) return;

    const needsAi =
      point.category !== 'Duplicate ID' &&
      point.category !== 'Question ID' &&
      point.category !== 'Sheet Cell Limit';
    if (needsAi && !ensureAiKeyReady()) return;

    setFixingQcIndex(idx);
    try {
      const dismissedSet = new Set(dismissedQcIds);
      const issuesForThisId = qcIssues.filter(
        (i) => i.questionIndex === idx && !dismissedSet.has(i.id)
      );
      const activeTargetIssues =
        issuesForThisId.length > 0 ? issuesForThisId : [point];

      const { updatedList, summary } = await repairSingleQuestionFromList(
        draftQuestions,
        idx,
        activeTargetIssues
      );
      onChangeDrafts(updatedList);
      onNotify('success', `Fixed ${summary}`);
    } catch (err: unknown) {
      handleAiError(
        err,
        `Could not auto-fix ${point.questionId || `Q#${idx + 1}`}.`
      );
    } finally {
      setFixingQcIndex(null);
    }
  };

  const handleFixAllQcPoints = async (visibleIssues: QcIssuePoint[]) => {
    if (visibleIssues.length === 0) return;
    if (!ensureAiKeyReady()) return;

    // Group issues by questionIndex so each flagged Question ID is repaired cleanly in one pass
    const issuesByIndex = new Map<number, QcIssuePoint[]>();
    for (const issue of visibleIssues) {
      const list = issuesByIndex.get(issue.questionIndex) ?? [];
      list.push(issue);
      issuesByIndex.set(issue.questionIndex, list);
    }

    setIsFixingAllQc(true);
    let workingList = [...draftQuestions];
    let fixedIds = 0;
    let failedIds = 0;

    try {
      for (const [qIdx, idIssues] of issuesByIndex.entries()) {
        setFixingQcIndex(qIdx);
        try {
          const { updatedList } = await repairSingleQuestionFromList(
            workingList,
            qIdx,
            idIssues
          );
          workingList = updatedList;
          onChangeDrafts(workingList);
          fixedIds += 1;
        } catch (err: unknown) {
          failedIds += 1;
          if (
            err instanceof GeminiApiError &&
            (err.status === 401 ||
              err.status === 403 ||
              err.status === 429 ||
              err.code === 'API_KEY_REQUIRED' ||
              err.code === 'INVALID_API_KEY' ||
              err.code === 'QUOTA_EXCEEDED')
          ) {
            handleAiError(err, 'QC Fix All paused due to API key limit.');
            break;
          }
        }
      }

      if (fixedIds > 0) {
        onNotify(
          'success',
          `Auto-fixed ${fixedIds} flagged question ID${fixedIds === 1 ? '' : 's'}${
            failedIds > 0 ? ` (${failedIds} need manual review)` : ''
          }.`
        );
      } else if (failedIds > 0) {
        onNotify(
          'error',
          `Could not auto-fix ${failedIds} question ID(s). Check individual cards for details.`
        );
      }
    } finally {
      setFixingQcIndex(null);
      setIsFixingAllQc(false);
    }
  };

  const stats = useMemo(() => {
    let approved = 0;
    let readyDrafts = 0;
    let issues = 0;
    let missingLang = 0;
    for (const q of draftQuestions) {
      const v = validateQuestion(q, draftQuestions);
      if (q.qa_status === 'Approved') approved += 1;
      if (v.isReadyToPush) readyDrafts += 1;
      if (v.errors.length > 0 || v.warnings.length > 0) issues += 1;
      if (v.missingLanguage) missingLang += 1;
    }
    return {
      total: draftQuestions.length,
      approved,
      readyDrafts,
      issues,
      missingLang,
    };
  }, [draftQuestions]);

  const availableParentIds = useMemo(() => {
    return draftQuestions
      .filter((q) => isCompMainPassage(q, draftQuestions) && q.question_id.trim())
      .map((q) => q.question_id.trim());
  }, [draftQuestions]);

  const handleApproveAllReady = () => {
    if (!isAdmin) return;
    let changed = 0;
    const next = draftQuestions.map((q) => {
      const v = validateQuestion(q, draftQuestions);
      if (v.isReadyToPush && q.qa_status !== 'Approved') {
        changed += 1;
        return { ...q, qa_status: 'Approved' };
      }
      return q;
    });
    if (changed === 0) {
      onNotify(
        'info',
        'No unapproved questions have all required fields filled yet.'
      );
      return;
    }
    onChangeDrafts(next);
    onNotify(
      'success',
      `Marked ${changed} complete question${
        changed === 1 ? '' : 's'
      } as Approved.`
    );
  };

  const handleFinalUploadToBank = async () => {
    const uploadList = isAdmin
      ? draftQuestions
          .filter(
            (q) =>
              q.qa_status === 'Approved' &&
              validateQuestion(q, draftQuestions).isReadyToPush
          )
          .map((q) => ({ ...q, author: q.author.trim() || autoAuthor }))
      : draftQuestions
          .filter((q) => validateQuestion(q, draftQuestions).isReadyToPush)
          .map((q) => ({
            ...q,
            author: autoAuthor,
            qa_status: 'Draft',
          }));

    if (uploadList.length === 0) {
      onNotify(
        'error',
        isAdmin
          ? 'Approve at least one complete question (no red required warnings) before uploading to the Bank.'
          : 'Complete all red required fields on at least one Draft question before uploading to the Bank.'
      );
      return;
    }

    const hasSheetUrl = Boolean(sheetsUrl.trim());
    const destination: 'sheet_and_bank' | 'local_bank' = hasSheetUrl
      ? 'sheet_and_bank'
      : 'local_bank';

    const wait = (ms: number) =>
      new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    setUploadState({
      phase: 'uploading',
      stepIndex: 0,
      progress: 22,
      questions: uploadList,
      destination,
    });

    try {
      await wait(420);
      setUploadState((prev) => ({
        ...prev,
        stepIndex: 1,
        progress: 60,
      }));

      let serverMessage: string | undefined;
      if (hasSheetUrl) {
        const result = await pushQuestionsToSheet(sheetsUrl, uploadList);
        serverMessage =
          result.message ||
          `Successfully uploaded ${result.added ?? uploadList.length} ${
            isAdmin ? 'approved' : 'draft'
          } question${
            uploadList.length === 1 ? '' : 's'
          } to Google Sheet & Stellar Exam Prep Master Bank.`;
      } else {
        await wait(520);
        serverMessage = `Successfully uploaded ${uploadList.length} ${
          isAdmin ? 'approved' : 'draft'
        } question${
          uploadList.length === 1 ? '' : 's'
        } to your Stellar Exam Prep Master Question Bank.`;
      }

      setUploadState((prev) => ({
        ...prev,
        stepIndex: 2,
        progress: 90,
      }));

      onSaveToLocalBank(uploadList);
      if (hasSheetUrl) {
        onAfterSheetUpload?.();
      }
      await wait(360);

      setUploadState({
        phase: 'success',
        stepIndex: 3,
        progress: 100,
        questions: uploadList,
        destination,
        serverMessage,
      });
    } catch (err: unknown) {
      const exactError =
        err instanceof Error
          ? err.message
          : 'Failed to upload questions to Google Sheet.';
      onNotify('error', `Google Sheet upload failed: ${exactError}`);
      setUploadState({
        phase: 'error',
        stepIndex: 1,
        progress: 60,
        questions: uploadList,
        destination,
        errorMessage: exactError,
      });
    }
  };

  const handleAddManualQuestion = () => {
    const nextSeq = existingCount + draftQuestions.length + 1;
    const meta = getVerticalMeta(activeVertical);
    const newQ = createEmptyQuestion({
      question_id: generateQuestionId(activeVertical, subjectHint, nextSeq),
      parent_id: '',
      exam_vertical: activeVertical,
      target_exams: targetExam,
      exam_stage: examStage,
      subject: subjectHint,
      question_type: meta?.defaultQuestionType ?? 'MCQ_4_Opt',
      usage_channel: usageChannel,
      author: autoAuthor,
      qa_status: 'Draft',
    });
    onChangeDrafts([...draftQuestions, newQ]);
  };

  const handleAddCompSet = () => {
    const nextSeq = existingCount + draftQuestions.length + 1;
    const meta = getVerticalMeta(activeVertical);
    const vCode = meta?.code ?? 'BNK';
    const mainId = `${vCode}DI${String(nextSeq).padStart(4, '0')}`;
    const childType = meta?.defaultQuestionType ?? 'MCQ_5_Opt';

    const mainPassage = createEmptyQuestion({
      question_id: mainId,
      parent_id: '',
      exam_vertical: activeVertical,
      target_exams: targetExam,
      exam_stage: examStage,
      subject: subjectHint,
      topic: subjectHint === 'Reasoning' ? 'Puzzle / Seating Arrangement' : 'Data Interpretation',
      question_type: 'Caselet_Set',
      usage_channel: usageChannel,
      author: autoAuthor,
      qa_status: 'Draft',
    });

    const child1 = createEmptyQuestion({
      question_id: `${mainId}Q1`,
      parent_id: mainId,
      exam_vertical: activeVertical,
      target_exams: targetExam,
      exam_stage: examStage,
      subject: subjectHint,
      topic: mainPassage.topic,
      question_type: childType,
      usage_channel: usageChannel,
      author: autoAuthor,
      qa_status: 'Draft',
    });

    const child2 = createEmptyQuestion({
      question_id: `${mainId}Q2`,
      parent_id: mainId,
      exam_vertical: activeVertical,
      target_exams: targetExam,
      exam_stage: examStage,
      subject: subjectHint,
      topic: mainPassage.topic,
      question_type: childType,
      usage_channel: usageChannel,
      author: autoAuthor,
      qa_status: 'Draft',
    });

    onChangeDrafts([...draftQuestions, mainPassage, child1, child2]);
    onNotify(
      'success',
      `Created Comp Set ${mainId} with 2 linked child questions (${mainId}Q1, ${mainId}Q2).`
    );
  };

  const handleAddChildQuestion = (parentQuestion: QuestionRecord) => {
    const parentId = parentQuestion.question_id.trim() || 'BNKDI0001';
    const nextChildId = generateNextChildId(parentId, draftQuestions);
    const meta = getVerticalMeta(parentQuestion.exam_vertical || activeVertical);

    const newChild = createEmptyQuestion({
      question_id: nextChildId,
      parent_id: parentId,
      exam_vertical: parentQuestion.exam_vertical || activeVertical,
      target_exams: parentQuestion.target_exams || targetExam,
      exam_stage: parentQuestion.exam_stage || examStage,
      subject: parentQuestion.subject || subjectHint,
      topic: parentQuestion.topic,
      sub_topic: parentQuestion.sub_topic,
      difficulty: parentQuestion.difficulty || 'Moderate',
      question_type: meta?.defaultQuestionType ?? 'MCQ_5_Opt',
      pyq_source: parentQuestion.pyq_source,
      usage_channel: parentQuestion.usage_channel || usageChannel,
      author: autoAuthor,
      qa_status: 'Draft',
    });

    // Insert right after the last existing child of this parent (or right after the parent)
    let insertAt = draftQuestions.findIndex(
      (q) => q.question_id.trim().toLowerCase() === parentId.toLowerCase()
    );
    if (insertAt === -1) {
      onChangeDrafts([...draftQuestions, newChild]);
    } else {
      let lastRelated = insertAt;
      draftQuestions.forEach((q, idx) => {
        if (q.parent_id.trim().toLowerCase() === parentId.toLowerCase()) {
          lastRelated = idx;
        }
      });
      const next = [...draftQuestions];
      next.splice(lastRelated + 1, 0, newChild);
      onChangeDrafts(next);
    }
    onNotify('success', `Added child question ${nextChildId} linked to ${parentId}.`);
  };

  const filteredEntries = useMemo(() => {
    return draftQuestions
      .map((q, originalIndex) => ({ q, originalIndex }))
      .filter(({ q }) => {
        if (filter === 'approved') return q.qa_status === 'Approved';
        if (filter === 'issues') {
          const v = validateQuestion(q, draftQuestions);
          return v.errors.length > 0 || v.warnings.length > 0;
        }
        return true;
      });
  }, [draftQuestions, filter]);

  const selectedIndexSet = useMemo(
    () => new Set(selectedIndices),
    [selectedIndices]
  );

  const toggleDraftSelection = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const allVisibleSelected =
    filteredEntries.length > 0 &&
    filteredEntries.every(({ originalIndex }) =>
      selectedIndexSet.has(originalIndex)
    );

  const handleToggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredEntries.map((e) => e.originalIndex));
      setSelectedIndices((prev) => prev.filter((i) => !visibleSet.has(i)));
    } else {
      const merged = new Set([
        ...selectedIndices,
        ...filteredEntries.map((e) => e.originalIndex),
      ]);
      setSelectedIndices(Array.from(merged));
    }
  };

  const handleBulkUpdateDrafts = (patch: BulkMetadataPatch) => {
    if (selectedIndices.length === 0) return;
    const safePatch: BulkMetadataPatch = { ...patch };
    if (!isAdmin) {
      delete safePatch.qa_status;
    }
    const keys = Object.keys(safePatch);
    if (keys.length === 0) return;

    const targetSet = new Set(selectedIndices);
    const next = draftQuestions.map((q, idx) =>
      targetSet.has(idx) ? { ...q, ...safePatch } : q
    );
    onChangeDrafts(next);
    const fieldsChanged = keys.join(', ');
    onNotify(
      'success',
      `Updated ${fieldsChanged} across ${selectedIndices.length} question${
        selectedIndices.length === 1 ? '' : 's'
      }.`
    );
    setShowBulkPanel(false);
  };

  return (
    <div className="space-y-4">
      {/* Hidden shared PDF input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => handleFileSelected(e.target.files?.[0])}
        className="hidden"
      />

      {/* TOP HORIZONTAL ACTION TOOLBAR */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Primary Upload PDF Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              {pdfFile ? 'Replace PDF' : 'Upload Question PDF'}
            </button>

            {/* Inline Default Tag Selector Bar */}
            <div className="inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f5f3ef] dark:bg-[#13161b] border border-stone-200/90 dark:border-[#282d36] text-xs">
              <span className="text-stone-500 dark:text-zinc-500 font-medium whitespace-nowrap">
                Default Tag:
              </span>

              <select
                value={activeVertical}
                onChange={(e) =>
                  onChangeActiveVertical(e.target.value as ExamVerticalName)
                }
                aria-label="Default Exam Vertical"
                className="bg-transparent font-semibold text-stone-800 dark:text-zinc-100 focus:outline-none cursor-pointer pr-1"
              >
                {EXAM_VERTICALS.map((v) => (
                  <option
                    key={v.code}
                    value={v.name}
                    className="bg-white dark:bg-[#181b21] text-stone-900 dark:text-zinc-100"
                  >
                    {v.name}
                  </option>
                ))}
              </select>

              <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                |
              </span>

              <select
                value={subjectHint}
                onChange={(e) => setSubjectHint(e.target.value)}
                aria-label="Default Subject"
                className="bg-transparent font-semibold text-stone-800 dark:text-zinc-100 focus:outline-none cursor-pointer pr-1"
              >
                {SUBJECT_OPTIONS.map((subj) => (
                  <option
                    key={subj}
                    value={subj}
                    className="bg-white dark:bg-[#181b21] text-stone-900 dark:text-zinc-100"
                  >
                    {subj}
                  </option>
                ))}
              </select>

              <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                |
              </span>

              <select
                value={examStage}
                onChange={(e) => setExamStage(e.target.value)}
                aria-label="Default Exam Stage"
                className="bg-transparent font-medium text-stone-700 dark:text-zinc-300 focus:outline-none cursor-pointer pr-1"
              >
                {(activeVerticalMeta?.stages ?? EXAM_STAGE_OPTIONS).map(
                  (st) => (
                    <option
                      key={st}
                      value={st}
                      className="bg-white dark:bg-[#181b21] text-stone-900 dark:text-zinc-100"
                    >
                      {st}
                    </option>
                  )
                )}
              </select>

              <span className="text-stone-300 dark:text-zinc-700" aria-hidden="true">
                |
              </span>

              <select
                value={targetExam}
                onChange={(e) => setTargetExam(e.target.value)}
                aria-label="Default Target Exam"
                className="bg-transparent font-medium text-stone-700 dark:text-zinc-300 focus:outline-none cursor-pointer pr-1"
              >
                {(activeVerticalMeta?.targetExams ?? TARGET_EXAMS_OPTIONS).map(
                  (exam) => (
                    <option
                      key={exam}
                      value={exam}
                      className="bg-white dark:bg-[#181b21] text-stone-900 dark:text-zinc-100"
                    >
                      {exam}
                    </option>
                  )
                )}
              </select>

              <button
                type="button"
                onClick={() => setShowAdvancedTags((prev) => !prev)}
                className="ml-1 text-[11px] font-medium text-[#1e3a5f] dark:text-[#7da5f2] hover:underline whitespace-nowrap"
              >
                {showAdvancedTags ? 'Less' : 'More'}
              </button>
            </div>

            {/* Auto-Break PDF with AI Button */}
            <button
              type="button"
              onClick={handleExtractPdf}
              disabled={!pdfFile || isExtracting}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                pdfFile
                  ? 'bg-stone-900 dark:bg-[#2a3344] text-white hover:bg-stone-800 dark:hover:bg-[#354055]'
                  : 'bg-stone-100 dark:bg-[#222731] text-stone-400 dark:text-zinc-500 cursor-not-allowed'
              }`}
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Breaking PDF with AI...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Auto-Break PDF with AI
                </>
              )}
            </button>
          </div>

          {/* Right Actions: + Add Comp Set (DI/Puzzle) & + Add Manual SCQ */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAddCompSet}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1e3a5f] dark:text-[#8eb3f8] bg-[#f5f3ef] dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-xl hover:bg-stone-200/70 dark:hover:bg-[#2a303c] transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              + Comp Set (DI/Puzzle)
            </button>

            <button
              type="button"
              onClick={handleAddManualQuestion}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-white dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-xl hover:bg-stone-50 dark:hover:bg-[#222731] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Manual SCQ
            </button>
          </div>
        </div>

        {/* Optional Extra Extraction Controls */}
        {showAdvancedTags && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2.5 border-t border-stone-100 dark:border-[#242932]">
            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-zinc-400 mb-1">
                Usage Channel
              </label>
              <select
                value={usageChannel}
                onChange={(e) => setUsageChannel(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#13161b] text-stone-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f]"
              >
                {USAGE_CHANNEL_OPTIONS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-zinc-400 mb-1">
                Author (Auto-Assigned)
              </label>
              <div className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#2c323d] bg-stone-50 dark:bg-[#191d25] text-stone-700 dark:text-zinc-300 flex items-center justify-between gap-2">
                <span className="truncate">{autoAuthor}</span>
                <span className="text-[10px] text-stone-400 dark:text-zinc-500 shrink-0">
                  {currentUser.role}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-zinc-400 mb-1">
                ID Start Sequence ({currentIdPrefix})
              </label>
              <input
                type="number"
                min={1}
                value={startSeq}
                onChange={(e) =>
                  setStartSeq(Math.max(1, Number(e.target.value) || 1))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#13161b] text-stone-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                AI Extraction Note
              </label>
              <input
                type="text"
                value={extraInstructions}
                onChange={(e) => setExtraInstructions(e.target.value)}
                placeholder="e.g., Extract Q1–Q15 only"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoGenerateCharts}
                  onChange={(e) => setAutoGenerateCharts(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  Auto-generate compact Vector SVG / HTML Tables for detected DI charts &amp; tables during AI PDF break (under 15,000 chars)
                </span>
              </label>
            </div>
          </div>
        )}
      </section>

      {/* SPLIT-SCREEN WORKSPACE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: PDF Document Previewer */}
        <section
          ref={pdfPanelRef}
          className="xl:col-span-5 flex flex-col bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl overflow-hidden min-h-[540px] xl:h-[calc(100vh-188px)] xl:sticky xl:top-[92px]"
        >
          {/* Classic Slate-Navy Previewer Header Bar */}
          <div className="px-4 py-3 bg-[#1e293b] dark:bg-[#13161b] text-white flex items-center justify-between gap-2 shrink-0 border-b border-stone-800/40 dark:border-[#282d36]">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-stone-300 shrink-0" />
              <span className="text-xs font-semibold tracking-tight truncate">
                {pdfFile ? pdfFile.name : 'PDF Document Previewer'}
              </span>
            </div>
            {pdfFile && (
              <span className="font-mono text-[11px] text-stone-300 tabular-nums shrink-0">
                {(pdfFile.size / 1024 / 1024).toFixed(2)} MB
              </span>
            )}
          </div>

          {/* Live Interactive PDF Canvas Cropper or Dashed Dropzone */}
          <div className="flex-1 flex flex-col bg-white dark:bg-[#181b21] min-h-[460px] overflow-hidden">
            {pdfFile ? (
              <PdfCanvasCropper
                pdfFile={pdfFile}
                draftQuestions={draftQuestions}
                activeCropTargetIndex={activeCropTargetIndex}
                activeCropField={activeCropField}
                focusTarget={pdfFocusTarget}
                onChangeCropTargetIndex={(nextIdx) => {
                  if (nextIdx === null) {
                    setActiveCropTargetIndex(null);
                    return;
                  }
                  void focusPdfOnQuestion(nextIdx, activeCropField, false);
                }}
                onChangeCropField={(nextField) => {
                  if (activeCropTargetIndex !== null) {
                    void focusPdfOnQuestion(activeCropTargetIndex, nextField, false);
                  } else {
                    setActiveCropField(nextField);
                  }
                }}
                onAttachCroppedImage={handleAttachCroppedImage}
                onAttachSolutionDiagram={handleAttachSolutionDiagram}
                onApplyToNextFour={(sourceIdx, code) =>
                  handleApplyChartToNextFour(sourceIdx, code)
                }
                onApplySolutionToNextFour={(sourceIdx) =>
                  handleApplySolutionToNextFour(sourceIdx)
                }
                onConvertCropToSvg={async (targetIdx, croppedBase64) => {
                  await handleGenerateAiSvg(targetIdx, croppedBase64);
                }}
                isConvertingSvg={generatingChartIndex !== null}
                onNotify={onNotify}
              />
            ) : (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileSelected(e.dataTransfer.files?.[0]);
                }}
                className="flex-1 m-4 rounded-xl border-2 border-dashed border-stone-200 dark:border-[#2c323d] bg-[#faf9f6] dark:bg-[#13161b]/70 flex flex-col items-center justify-center p-8 text-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#f0f4f8] dark:bg-[#222731] border border-stone-200 dark:border-[#323946] flex items-center justify-center text-[#1e3a5f] dark:text-[#7da5f2] mb-4">
                  <Upload className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-stone-900 dark:text-zinc-50">
                  Drop Exam PDF Here to Preview &amp; Parse
                </h2>
                <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
                  Upload any SSC, Banking, Railway, or UP State PDF. Side-by-side preview will open here while AI breaks questions into your exact sheet columns.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors"
                >
                  Select PDF File
                </button>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANEL: AI Question Extractor Workspace */}
        <section className="xl:col-span-7 flex flex-col gap-4">
          {/* Show Workbench Header Bar when drafts exist */}
          {draftQuestions.length > 0 && (
            <div className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    AI Question Extractor Workspace
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {stats.total} extracted ·{' '}
                    {isAdmin
                      ? `${stats.approved} approved`
                      : `${stats.readyDrafts} draft-ready`}{' '}
                    · {stats.issues} needing review · {stats.missingLang} missing
                    translation
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsQcPopupOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                      activeQcIssueCount > 0
                        ? 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                        : 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    QC Popup ({activeQcIssueCount})
                  </button>

                  <button
                    type="button"
                    onClick={handleTranslateAllMissing}
                    disabled={isBulkTranslating || stats.missingLang === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                  >
                    {isBulkTranslating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Languages className="w-3.5 h-3.5" />
                    )}
                    Auto-Translate Missing Language
                  </button>

                  <button
                    type="button"
                    onClick={handleFinalUploadToBank}
                    disabled={
                      isPushing ||
                      (isAdmin ? stats.approved === 0 : stats.readyDrafts === 0)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shadow-xs"
                  >
                    {isPushing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    {isAdmin
                      ? `Final Upload to the Bank (${stats.approved})`
                      : `Upload Drafts to Bank (${stats.readyDrafts})`}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {/* Segmented Filter */}
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                  {(
                    isAdmin
                      ? ([
                          ['all', `All (${stats.total})`],
                          ['issues', `Needs Attention (${stats.issues})`],
                          ['approved', `Approved (${stats.approved})`],
                        ] as const)
                      : ([
                          ['all', `All Drafts (${stats.total})`],
                          ['issues', `Needs Attention (${stats.issues})`],
                        ] as const)
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                        filter === key
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllVisible}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    {allVisibleSelected
                      ? 'Deselect Visible'
                      : `Select Visible (${filteredEntries.length})`}
                  </button>

                  {selectedIndices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowBulkPanel((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        showBulkPanel
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Bulk Update ({selectedIndices.length})
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={handleApproveAllReady}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Approve All Complete
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Bulk Metadata Update Panel */}
          {showBulkPanel && selectedIndices.length > 0 && (
            <BulkMetadataUpdater
              selectedCount={selectedIndices.length}
              contextLabel="selected workbench drafts"
              isAdmin={isAdmin}
              onApply={handleBulkUpdateDrafts}
              onClose={() => setShowBulkPanel(false)}
            />
          )}

          {/* 4-Step Live Percentage PDF Pipeline Progress */}
          {isExtracting && <PdfPipelineProgress state={pipelineState} />}

          {/* Empty State */}
          {!isExtracting && draftQuestions.length === 0 && (
            <div className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-10 min-h-[540px] xl:h-[calc(100vh-188px)] flex flex-col items-center justify-center text-center">
              <div className="mb-5 px-5 py-3 rounded-2xl bg-white dark:bg-[#0c1a30] border border-stone-200/80 dark:border-[#24344d] shadow-2xs">
                <StellarLogo
                  variant="horizontal"
                  className="w-52 sm:w-60 h-auto mx-auto"
                />
              </div>
              <h2 className="text-lg font-bold text-stone-900 dark:text-zinc-50">
                AI Question Extractor Workspace
              </h2>
              <div className="text-sm text-stone-500 dark:text-zinc-400 mt-3 max-w-md space-y-1.5 leading-relaxed">
                <p>1. Upload a PDF on the left.</p>
                <p>
                  2. Click{' '}
                  <strong className="font-semibold text-stone-800 dark:text-zinc-200">
                    &ldquo;Auto-Break PDF with AI&rdquo;
                  </strong>
                  .
                </p>
                <p>
                  3. Track all 4 live steps (Read PDF · Extract &amp; Tag · Hindi
                  Translation · QC Audit) and review flagged points in the movable QC popup.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleAddManualQuestion}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Or Create a Question Manually
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeDrafts(
                      SAMPLE_UNTRANSLATED_BATCH.map((q) => ({
                        ...q,
                        author: autoAuthor,
                        qa_status: 'Draft',
                      }))
                    );
                    onNotify(
                      'info',
                      'Loaded 2 sample drafts with missing Hindi & metadata fields so you can test validation and Auto-Translate.'
                    );
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-xl hover:bg-stone-50 dark:hover:bg-[#2a303c] transition-colors"
                >
                  Load Sample Drafts
                </button>
              </div>
            </div>
          )}

          {/* Question Editor Cards */}
          {!isExtracting && filteredEntries.length > 0 && (
            <div className="space-y-4 pb-8">
              {filteredEntries.map(({ q, originalIndex }) => (
                <div
                  key={`${q.question_id || 'row'}-${originalIndex}`}
                  data-question-card-index={originalIndex}
                  className={`rounded-2xl transition-shadow ${
                    highlightedCardIndex === originalIndex
                      ? 'ring-2 ring-[#1e3a5f] dark:ring-[#5b8def] ring-offset-2 dark:ring-offset-[#0f1115]'
                      : ''
                  }`}
                >
                <QuestionEditorCard
                  question={q}
                  allDrafts={draftQuestions}
                  availableParentIds={availableParentIds}
                  index={originalIndex}
                  selected={selectedIndexSet.has(originalIndex)}
                  isTranslating={
                    isBulkTranslating || translatingIndex === originalIndex
                  }
                  isCropTarget={
                    activeCropTargetIndex === originalIndex &&
                    activeCropField === 'image_url'
                  }
                  isSolutionCropTarget={
                    activeCropTargetIndex === originalIndex &&
                    activeCropField === 'solution'
                  }
                  hasPdfLoaded={Boolean(pdfFile)}
                  isGeneratingChart={generatingChartIndex === originalIndex}
                  remainingCountAfter={draftQuestions.length - 1 - originalIndex}
                  isAdmin={isAdmin}
                  currentUserName={autoAuthor}
                  onToggleSelect={() => toggleDraftSelection(originalIndex)}
                  onChange={(updated) => {
                    const next = [...draftQuestions];
                    next[originalIndex] = {
                      ...updated,
                      author: updated.author.trim() || autoAuthor,
                      qa_status: isAdmin ? updated.qa_status : 'Draft',
                    };
                    onChangeDrafts(next);
                  }}
                  onDelete={() => {
                    setSelectedIndices((prev) =>
                      prev
                        .filter((i) => i !== originalIndex)
                        .map((i) => (i > originalIndex ? i - 1 : i))
                    );
                    onChangeDrafts(
                      draftQuestions.filter((_, i) => i !== originalIndex)
                    );
                  }}
                  onAutoTranslate={() => handleTranslateSingle(originalIndex)}
                  onAddChildQuestion={handleAddChildQuestion}
                  onStartCropFromPdf={() => {
                    if (!pdfFile) {
                      onNotify(
                        'info',
                        'Upload a PDF file on the left panel first to drag-and-crop charts or diagrams.'
                      );
                      fileInputRef.current?.click();
                      return;
                    }
                    void focusPdfOnQuestion(originalIndex, 'image_url', true);
                  }}
                  onStartCropSolutionDiagram={() => {
                    if (!pdfFile) {
                      onNotify(
                        'info',
                        'Upload a PDF file on the left panel first to drag-and-crop solution diagrams.'
                      );
                      fileInputRef.current?.click();
                      return;
                    }
                    void focusPdfOnQuestion(originalIndex, 'solution', true);
                  }}
                  onGenerateAiSvg={() => handleGenerateAiSvg(originalIndex)}
                  onApplyChartToNextFour={() =>
                    handleApplyChartToNextFour(originalIndex)
                  }
                  onApplySolutionToNextFour={() =>
                    handleApplySolutionToNextFour(originalIndex)
                  }
                  onNotify={onNotify}
                />
                </div>
              ))}
            </div>
          )}

          {!isExtracting &&
            draftQuestions.length > 0 &&
            filteredEntries.length === 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No extracted questions match the selected filter.
              </div>
            )}
        </section>
      </div>

      {/* Final Upload to the Bank — Animated Progress & Success Modal */}
      <BankUploadModal
        state={uploadState}
        onClose={() => setUploadState(INITIAL_UPLOAD_STATE)}
        onRetry={handleFinalUploadToBank}
        onViewMasterBank={onViewMasterBank}
        onConnectSheet={onOpenSettings}
      />

      {/* Branded Live Processing Indicator for Translation / AI SVG / QC Auto-Fix */}
      {!isExtracting &&
        (isBulkTranslating ||
          translatingIndex !== null ||
          generatingChartIndex !== null ||
          fixingQcIndex !== null ||
          isFixingAllQc) && (
          <div
            role="status"
            aria-live="polite"
            className="no-print fixed bottom-5 left-5 z-40 bg-white dark:bg-[#1c2028] border border-stone-200 dark:border-[#2c323d] shadow-lg rounded-2xl px-4 py-2.5 flex items-center gap-3"
          >
            <StellarProcessBadge size="sm" active />
            <div>
              <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100 leading-tight">
                {fixingQcIndex !== null || isFixingAllQc
                  ? `Auto-Fixing QC Issues${
                      fixingQcIndex !== null && draftQuestions[fixingQcIndex]?.question_id
                        ? ` (${draftQuestions[fixingQcIndex].question_id})`
                        : ''
                    }...`
                  : generatingChartIndex !== null
                    ? 'Generating AI SVG / Chart Diagram...'
                    : isBulkTranslating
                      ? 'Auto-Translating Missing Hindi / English...'
                      : 'Translating Question...'}
              </p>
              <p className="text-[10px] text-stone-500 dark:text-zinc-400 leading-tight mt-0.5">
                Stellar Exam Prep · AI Studio
              </p>
            </div>
          </div>
        )}

      {/* Draggable Floating QC Audit Popup (Move anywhere, Fix per ID / Fix All, or cross off points) */}
      <DraggableQcPopup
        isOpen={isQcPopupOpen && draftQuestions.length > 0}
        issues={qcIssues}
        dismissedIds={dismissedQcIds}
        totalQuestionsAudited={draftQuestions.length}
        fixingQuestionIndex={fixingQcIndex}
        isFixingAll={isFixingAllQc}
        onFixPoint={handleFixQcPoint}
        onFixAll={handleFixAllQcPoints}
        onDismissPoint={(issueId) =>
          setDismissedQcIds((prev) =>
            prev.includes(issueId) ? prev : [...prev, issueId]
          )
        }
        onRestoreDismissed={() => setDismissedQcIds([])}
        onJumpToQuestion={handleJumpToQuestionCard}
        onClose={() => setIsQcPopupOpen(false)}
      />
    </div>
  );
};
