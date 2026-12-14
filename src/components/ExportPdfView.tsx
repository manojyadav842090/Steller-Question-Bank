import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileDown,
  Loader2,
  Printer,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import {
  EXAM_VERTICALS,
  QuestionRecord,
  expandIdsWithChildren,
  getChildQuestions,
  isCompChildQuestion,
  isCompMainPassage,
} from '../types/question';
import { fetchQuestionBundleByIdFromSheet } from '../services/api';
import { BulkMetadataPatch, BulkMetadataUpdater } from './BulkMetadataUpdater';
import { QuestionVisualRenderer } from './QuestionVisualRenderer';
import { RichSolutionRenderer } from './RichSolutionRenderer';
import { hasRenderableVisual } from '../utils/visualHelpers';
import { downloadA4PdfFromElement } from '../utils/pdfExporter';
import { parseQuestionIds } from '../utils/idParser';
import {
  STELLAR_LOGO_BADGE_LIGHT,
  StellarProcessBadge,
} from './StellarBrand';

export type ExportLanguage = 'bilingual' | 'english' | 'hindi';
export type ExportFormat = 'questions_only' | 'with_answer_key' | 'full_handout';

interface ExportPdfViewProps {
  questions: QuestionRecord[];
  selectedIds: string[];
  onChangeSelectedIds: (ids: string[]) => void;
  sheetsUrl: string;
  isAdmin: boolean;
  onUpsertQuestions: (qs: QuestionRecord[]) => void;
  onBulkUpdateQuestions: (ids: string[], patch: BulkMetadataPatch) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const ExportPdfView: React.FC<ExportPdfViewProps> = ({
  questions,
  selectedIds,
  onChangeSelectedIds,
  sheetsUrl,
  isAdmin,
  onUpsertQuestions,
  onBulkUpdateQuestions,
  onNotify,
}) => {
  const [pastedIds, setPastedIds] = useState<string>('');
  const [verticalFilter, setVerticalFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [language, setLanguage] = useState<ExportLanguage>('bilingual');
  const [format, setFormat] = useState<ExportFormat>('with_answer_key');
  const [handoutTitle, setHandoutTitle] = useState<string>(
    'Stellar Exam Prep — Practice Handout'
  );
  const [handoutSubtitle, setHandoutSubtitle] = useState<string>(
    'Curated Competitive Exam Question Set'
  );
  const [isLoadingIds, setIsLoadingIds] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showBulkPanel, setShowBulkPanel] = useState(false);
  const previewSheetRef = useRef<HTMLDivElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    if (selectedIds.length === 0) {
      setShowBulkPanel(false);
    }
  }, [selectedIds.length]);

  const questionMap = useMemo(() => {
    const map = new Map<string, QuestionRecord>();
    for (const q of questions) {
      map.set(q.question_id.toUpperCase(), q);
    }
    return map;
  }, [questions]);

  const visibleList = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return questions.filter((q) => {
      if (verticalFilter !== 'all' && q.exam_vertical !== verticalFilter) {
        return false;
      }
      if (!term) return true;
      return (
        q.question_id.toLowerCase().includes(term) ||
        q.parent_id.toLowerCase().includes(term) ||
        q.subject.toLowerCase().includes(term) ||
        q.topic.toLowerCase().includes(term) ||
        q.target_exams.toLowerCase().includes(term) ||
        q.question_en.toLowerCase().includes(term) ||
        q.pyq_source.toLowerCase().includes(term)
      );
    });
  }, [questions, verticalFilter, searchTerm]);

  const orderedSelectedQuestions = useMemo(() => {
    const list: QuestionRecord[] = [];
    for (const id of selectedIds) {
      const found = questionMap.get(id.toUpperCase());
      if (found) list.push(found);
    }
    return list;
  }, [selectedIds, questionMap]);

  // Build printable sequence: Main Comp Passages render without a Q# number; only actual SCQ & Child questions increment Q1..QN
  const printableItems = useMemo(() => {
    let qCounter = 0;
    return orderedSelectedQuestions.map((q) => {
      const isMain = isCompMainPassage(q, orderedSelectedQuestions);
      if (isMain) {
        return {
          record: q,
          isMainPassage: true,
          questionNumber: null as number | null,
        };
      }
      qCounter += 1;
      return {
        record: q,
        isMainPassage: false,
        questionNumber: qCounter,
      };
    });
  }, [orderedSelectedQuestions]);

  const answerableItems = useMemo(
    () => printableItems.filter((item) => !item.isMainPassage),
    [printableItems]
  );

  const compPassageCount = useMemo(
    () => printableItems.filter((item) => item.isMainPassage).length,
    [printableItems]
  );

  const toggleId = (id: string) => {
    const linkedKids = getChildQuestions(id, questions);
    if (selectedSet.has(id)) {
      const removeSet = new Set([
        id.toUpperCase(),
        ...linkedKids.map((c) => c.question_id.toUpperCase()),
      ]);
      onChangeSelectedIds(
        selectedIds.filter((item) => !removeSet.has(item.toUpperCase()))
      );
    } else {
      const { expandedIds, autoAddedChildIds } = expandIdsWithChildren(
        [...selectedIds, id],
        questions
      );
      onChangeSelectedIds(expandedIds);
      if (autoAddedChildIds.length > 0) {
        onNotify(
          'info',
          `Auto-included ${autoAddedChildIds.length} linked child question${
            autoAddedChildIds.length === 1 ? '' : 's'
          } for Main ID ${id}.`
        );
      }
    }
  };

  const handleLoadPastedIds = async () => {
    const uniqueOrdered = parseQuestionIds(pastedIds);

    if (uniqueOrdered.length === 0) {
      onNotify('error', 'Paste one or more Question IDs first (any separator works).');
      return;
    }
    const missingFromLocal = uniqueOrdered.filter(
      (id) => !questionMap.has(id.toUpperCase())
    );

    const resolvedIds: string[] = [];
    const notFound: string[] = [];
    const fetchedExtras: QuestionRecord[] = [];

    for (const id of uniqueOrdered) {
      const match = questionMap.get(id.toUpperCase());
      if (match) resolvedIds.push(match.question_id);
    }

    if (missingFromLocal.length > 0 && sheetsUrl.trim()) {
      setIsLoadingIds(true);
      try {
        for (const id of missingFromLocal) {
          try {
            const bundle = await fetchQuestionBundleByIdFromSheet(sheetsUrl, id);
            if (bundle && bundle.question) {
              const bundleRows = [
                bundle.question,
                ...bundle.children,
                ...(bundle.parent ? [bundle.parent] : []),
              ];
              fetchedExtras.push(...bundleRows);
              resolvedIds.push(bundle.question.question_id);
            } else {
              notFound.push(id);
            }
          } catch {
            notFound.push(id);
          }
        }
      } finally {
        setIsLoadingIds(false);
      }
    } else if (missingFromLocal.length > 0) {
      notFound.push(...missingFromLocal);
    }

    if (fetchedExtras.length > 0) {
      onUpsertQuestions(fetchedExtras);
    }

    const combinedPool = [...questions, ...fetchedExtras];
    const { expandedIds, autoAddedChildIds } = expandIdsWithChildren(
      resolvedIds,
      combinedPool
    );

    if (expandedIds.length > 0) {
      const merged = Array.from(new Set([...selectedIds, ...expandedIds]));
      onChangeSelectedIds(merged);
    }

    const childSuffix =
      autoAddedChildIds.length > 0
        ? ` (auto-included ${autoAddedChildIds.length} linked child ID${
            autoAddedChildIds.length === 1 ? '' : 's'
          })`
        : '';

    if (notFound.length > 0) {
      onNotify(
        'info',
        `Loaded ${expandedIds.length} row(s)${childSuffix}. Not found: ${notFound.join(', ')}.`
      );
    } else {
      onNotify(
        'success',
        `Selected ${expandedIds.length} row${
          expandedIds.length === 1 ? '' : 's'
        }${childSuffix} for PDF export.`
      );
    }
  };

  const handleDownloadPdf = async () => {
    if (orderedSelectedQuestions.length === 0) {
      onNotify('error', 'Select at least one question before exporting PDF.');
      return;
    }
    if (!previewSheetRef.current) {
      onNotify('error', 'A4 preview sheet is not ready yet. Please try again.');
      return;
    }

    setIsExportingPdf(true);
    try {
      const { pageCount, fileName } = await downloadA4PdfFromElement(
        previewSheetRef.current,
        {
          fileName: handoutTitle || 'Stellar_Exam_Prep_Handout',
          footerLabel: `${handoutTitle || 'Stellar Exam Prep'} · Question Bank`,
        }
      );
      onNotify(
        'success',
        `Downloaded ${fileName} (${pageCount} A4 page${pageCount === 1 ? '' : 's'}).`
      );
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error
          ? `PDF export failed: ${err.message}`
          : 'Could not generate PDF. Try Print Sheet instead.'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    if (orderedSelectedQuestions.length === 0) {
      onNotify('error', 'Select at least one question before printing.');
      return;
    }
    try {
      window.print();
    } catch {
      onNotify(
        'info',
        'Direct browser print is restricted in this embedded view. Click "Download A4 PDF" to save your PDF file directly.'
      );
    }
  };

  const formatLabel =
    format === 'questions_only'
      ? 'Questions Only Worksheet'
      : format === 'with_answer_key'
        ? 'Worksheet + Answer Key'
        : 'Full Handout with Solutions';

  const languageLabel =
    language === 'bilingual'
      ? 'Bilingual (EN + HI)'
      : language === 'english'
        ? 'English Only'
        : 'Hindi Only';

  return (
    <div className="space-y-6 pb-12">
      {/* Screen-only Configuration & Selection Workspace */}
      <div className="no-print grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Paste IDs + Checkbox Selector */}
        <section className="xl:col-span-7 bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Select Questions to Export
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {answerableItems.length} question
                {answerableItems.length === 1 ? '' : 's'}
                {compPassageCount > 0
                  ? ` + ${compPassageCount} Comp passage${
                      compPassageCount === 1 ? '' : 's'
                    }`
                  : ''}{' '}
                selected · Selecting a Main Comp ID auto-includes all its child IDs
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPanel((prev) => !prev)}
                disabled={orderedSelectedQuestions.length === 0}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                  showBulkPanel
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Bulk Edit Metadata ({orderedSelectedQuestions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  const { expandedIds } = expandIdsWithChildren(
                    visibleList.map((q) => q.question_id),
                    questions
                  );
                  onChangeSelectedIds(expandedIds);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                Select Visible ({visibleList.length})
              </button>
              <button
                type="button"
                onClick={() => onChangeSelectedIds([])}
                disabled={selectedIds.length === 0}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Bulk Metadata Updater for Saved Question Bank Rows */}
          {showBulkPanel && orderedSelectedQuestions.length > 0 && (
            <BulkMetadataUpdater
              selectedCount={orderedSelectedQuestions.length}
              contextLabel="selected bank questions"
              isAdmin={isAdmin}
              onApply={(patch) => {
                onBulkUpdateQuestions(
                  orderedSelectedQuestions.map((q) => q.question_id),
                  patch
                );
                setShowBulkPanel(false);
              }}
              onClose={() => setShowBulkPanel(false)}
            />
          )}

          {/* Paste Comma-Separated IDs */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={pastedIds}
              onChange={(e) => setPastedIds(e.target.value)}
              placeholder="Paste IDs (e.g., BNKDI0003, SSCQA0001 — Main Comp IDs auto-add children)"
              className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-[#14171d] border border-stone-300 dark:border-[#2d333d] rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def]"
            />
            <button
              type="button"
              onClick={handleLoadPastedIds}
              disabled={isLoadingIds}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLoadingIds ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Load &amp; Select IDs
            </button>
          </div>

          {/* Filter Row */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter by ID, parent ID, subject, target exam, topic, or PYQ..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            />
            <select
              value={verticalFilter}
              onChange={(e) => setVerticalFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            >
              <option value="all">All Verticals</option>
              {EXAM_VERTICALS.map((v) => (
                <option key={v.code} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          {/* High-Density Selection Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
                <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-10" />
                  <th className="py-2.5 px-3">Question ID</th>
                  <th className="py-2.5 px-3">Subject &amp; Metadata</th>
                  <th className="py-2.5 px-3">Question Preview</th>
                  <th className="py-2.5 px-3 text-right">Ans</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {visibleList.map((q, rowIdx) => {
                  const checked = selectedSet.has(q.question_id);
                  const childCount = getChildQuestions(
                    q.question_id,
                    questions
                  ).length;
                  const isMain = isCompMainPassage(q, questions);
                  const isChild = isCompChildQuestion(q);

                  return (
                    <tr
                      key={`${q.question_id || 'row'}-${rowIdx}`}
                      onClick={() => toggleId(q.question_id)}
                      className={`cursor-pointer transition-colors ${
                        checked
                          ? 'bg-indigo-50/60 dark:bg-indigo-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-3 text-slate-600">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {isChild ? `↳ ${q.question_id}` : q.question_id}
                        </div>
                        <div className="text-[10px] font-medium mt-0.5">
                          {isMain ? (
                            <span className="text-violet-700 dark:text-violet-400">
                              Comp Main · {childCount} child
                              {childCount === 1 ? '' : 'ren'}
                            </span>
                          ) : isChild ? (
                            <span className="text-indigo-600 dark:text-indigo-400 font-mono">
                              of {q.parent_id}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">
                              SCQ
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {q.subject}
                          {q.topic ? ` · ${q.topic}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {q.exam_vertical}
                          {q.target_exams ? ` · ${q.target_exams}` : ''}
                          {q.exam_stage ? ` · ${q.exam_stage}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                        {q.question_en || q.question_hi}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {isMain ? (
                          <span className="text-[10px] font-sans font-semibold text-violet-600 dark:text-violet-400">
                            Passage
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {q.correct_opt || '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visibleList.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      No questions match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Print & Layout Options */}
        <section className="xl:col-span-5 bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                A4 PDF Export Settings
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Choose language, handout format, and custom header before downloading
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Language Mode
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl">
                {(
                  [
                    ['bilingual', 'Bilingual'],
                    ['english', 'English Only'],
                    ['hindi', 'Hindi Only'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setLanguage(val)}
                    className={`py-2 px-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      language === val
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Document Format
              </label>
              <div className="space-y-1.5">
                {(
                  [
                    [
                      'questions_only',
                      'Questions Only Worksheet',
                      'Clean student test sheet with no answers revealed',
                    ],
                    [
                      'with_answer_key',
                      'With Answer Key',
                      'Questions followed by a compact Answer Key grid at the end',
                    ],
                    [
                      'full_handout',
                      'Full Handout with Solutions',
                      'Questions with correct option highlighted and step-by-step solutions',
                    ],
                  ] as const
                ).map(([val, title, desc]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFormat(val)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                      format === val
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <p
                      className={`text-xs font-semibold ${
                        format === val
                          ? 'text-indigo-900 dark:text-indigo-200'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Handout Header Title
                </label>
                <input
                  type="text"
                  value={handoutTitle}
                  onChange={(e) => setHandoutTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Batch / Subtitle Line
                </label>
                <input
                  type="text"
                  value={handoutSubtitle}
                  onChange={(e) => setHandoutSubtitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={orderedSelectedQuestions.length === 0 || isExportingPdf}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1e3a5f] hover:bg-[#162c49] dark:bg-[#3b6fd4] dark:hover:bg-[#315fba] rounded-lg disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating A4 PDF...
                </>
              ) : (
                <>
                  <FileDown className="w-4 h-4" />
                  Download A4 PDF ({answerableItems.length} Qs)
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={orderedSelectedQuestions.length === 0 || isExportingPdf}
              title="Open native browser print dialog"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 bg-stone-50 dark:bg-[#14171d] border border-stone-300 dark:border-[#2d333d] rounded-lg hover:bg-stone-100 dark:hover:bg-[#22262e] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
          </div>
        </section>
      </div>

      {/* LIVE A4 PRINT PREVIEW & PRINTABLE SHEET (Always crisp A4 paper white) */}
      <section className="space-y-3">
        <div className="no-print max-w-[210mm] mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-xl">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Live A4 Print Preview
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
              {languageLabel} · {formatLabel} · {answerableItems.length} question
              {answerableItems.length === 1 ? '' : 's'}
              {compPassageCount > 0
                ? ` · ${compPassageCount} Comp set${compPassageCount === 1 ? '' : 's'}`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={orderedSelectedQuestions.length === 0 || isExportingPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] hover:bg-[#162c49] dark:bg-[#3b6fd4] dark:hover:bg-[#315fba] rounded-lg disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Exporting PDF...
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5" />
                  Export / Download PDF
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={orderedSelectedQuestions.length === 0 || isExportingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 bg-stone-50 dark:bg-[#14171d] border border-stone-300 dark:border-[#2d333d] rounded-lg hover:bg-stone-100 dark:hover:bg-[#22262e] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {isExportingPdf && (
          <div className="no-print max-w-[210mm] mx-auto bg-white dark:bg-[#181b21] border border-stone-200 dark:border-[#2c323d] rounded-xl px-4 py-3 flex items-center gap-3 shadow-xs">
            <StellarProcessBadge size="sm" active />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                Building Branded A4 PDF Handout...
              </p>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                Embedding Stellar Exam Prep header, watermark, bilingual typography &amp; charts
              </p>
            </div>
          </div>
        )}

        <div
          ref={previewSheetRef}
          className="relative overflow-hidden bg-white border border-stone-200 dark:border-[#2d333d] print:border-0 rounded-xl print:rounded-none max-w-[210mm] mx-auto px-8 py-8 print:px-0 print:py-0 text-slate-900 shadow-sm print:shadow-none"
        >
          {/* Subtle A4 Sheet Watermark */}
          {orderedSelectedQuestions.length > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-[0.055] z-0"
            >
              <img
                src={STELLAR_LOGO_BADGE_LIGHT}
                alt=""
                className="w-72 h-72 object-contain rounded-full"
              />
            </div>
          )}

          {orderedSelectedQuestions.length === 0 ? (
            <div className="no-print py-14 text-center text-sm text-stone-500">
              Select one or more questions above to preview your print-ready A4 PDF sheet.
            </div>
          ) : (
            <div className="relative z-10 space-y-6">
              {/* Sheet Header */}
              <header
                data-pdf-block="true"
                className="pb-4 border-b-2 border-slate-900 flex items-center justify-between gap-4 bg-white"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={STELLAR_LOGO_BADGE_LIGHT}
                    alt="Stellar Exam Prep"
                    className="w-14 h-14 object-contain rounded-full shrink-0"
                  />
                  <div className="min-w-0">
                    <h1 className="text-xl font-bold tracking-tight text-slate-950">
                      {handoutTitle || 'Stellar Exam Prep Practice Sheet'}
                    </h1>
                    {handoutSubtitle && (
                      <p className="text-xs text-slate-600 mt-1">
                        {handoutSubtitle}
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right text-xs text-slate-600 tabular-nums shrink-0">
                  <p className="font-semibold text-slate-900">
                    Total Questions: {answerableItems.length}
                  </p>
                  <p>
                    {languageLabel} · {formatLabel}
                  </p>
                </div>
              </header>

              {/* Questions & Comp Passages List */}
              <div className="space-y-6">
                {printableItems.map(({ record: q, isMainPassage, questionNumber }, itemIdx) => {
                  const showEn = language === 'bilingual' || language === 'english';
                  const showHi = language === 'bilingual' || language === 'hindi';

                  if (isMainPassage) {
                    const setChildren = getChildQuestions(
                      q.question_id,
                      orderedSelectedQuestions
                    );
                    return (
                      <div
                        key={`main-${q.question_id || 'row'}-${itemIdx}`}
                        data-pdf-block="true"
                        className="print-question-block p-4 rounded-lg bg-slate-50 border border-slate-300 space-y-2"
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-xs font-bold uppercase tracking-wide text-slate-900">
                            Directions / Comprehension Set
                            {setChildren.length > 0
                              ? ` (${setChildren.length} Questions)`
                              : ''}
                          </span>
                          <span className="text-[11px] text-slate-500 font-mono">
                            {q.question_id}
                            {q.pyq_source ? ` · ${q.pyq_source}` : ''}
                            {q.topic ? ` · ${q.topic}` : ''}
                          </span>
                        </div>

                        {hasRenderableVisual(q.image_url) && (
                          <QuestionVisualRenderer
                            value={q.image_url}
                            alt={`Chart or table for ${q.question_id}`}
                            variant="print"
                          />
                        )}

                        <div className="space-y-2 text-[13.5px] leading-relaxed text-slate-900">
                          {showEn && q.question_en && (
                            <p className="whitespace-pre-line">{q.question_en}</p>
                          )}
                          {showHi && q.question_hi && (
                            <p className="font-hindi whitespace-pre-line text-slate-800">
                              {q.question_hi}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const opts = [
                    { letter: 'A', en: q.opt_a_en, hi: q.opt_a_hi },
                    { letter: 'B', en: q.opt_b_en, hi: q.opt_b_hi },
                    { letter: 'C', en: q.opt_c_en, hi: q.opt_c_hi },
                    { letter: 'D', en: q.opt_d_en, hi: q.opt_d_hi },
                    { letter: 'E', en: q.opt_e_en, hi: q.opt_e_hi },
                  ].filter(
                    (o) => o.letter !== 'E' || Boolean(o.en.trim() || o.hi.trim())
                  );

                  return (
                    <div
                      key={`q-${q.question_id || 'row'}-${itemIdx}`}
                      data-pdf-block="true"
                      className="print-question-block pb-5 border-b border-slate-200 last:border-b-0 bg-white"
                    >
                      <div className="flex items-baseline justify-between gap-3 mb-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          Q{questionNumber}.
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          {q.question_id}
                          {q.parent_id ? ` · Set ${q.parent_id}` : ''}
                          {q.pyq_source ? ` · ${q.pyq_source}` : ''}
                          {q.topic ? ` · ${q.topic}` : ''}
                        </span>
                      </div>

                      {hasRenderableVisual(q.image_url) && (
                        <QuestionVisualRenderer
                          value={q.image_url}
                          alt={`Chart or diagram for Q${questionNumber}`}
                          variant="print"
                        />
                      )}

                      <div className="space-y-1.5 text-[13.5px] leading-relaxed text-slate-900">
                        {showEn && q.question_en && (
                          <p className="whitespace-pre-line">{q.question_en}</p>
                        )}
                        {showHi && q.question_hi && (
                          <p className="font-hindi whitespace-pre-line text-slate-800">
                            {q.question_hi}
                          </p>
                        )}
                      </div>

                      {/* Options Grid */}
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 mt-3 text-[13px]">
                        {opts.map((opt) => {
                          const highlightCorrect =
                            format === 'full_handout' &&
                            q.correct_opt.toUpperCase() === opt.letter;
                          const displayEn = showEn ? opt.en : '';
                          const displayHi =
                            showHi && (!showEn || opt.hi !== opt.en) ? opt.hi : '';
                          const fallbackText =
                            displayEn || displayHi || opt.en || opt.hi || '—';

                          return (
                            <div
                              key={opt.letter}
                              className={`flex items-baseline gap-1.5 px-1.5 py-0.5 rounded ${
                                highlightCorrect
                                  ? 'bg-emerald-50 font-semibold text-emerald-900'
                                  : 'text-slate-800'
                              }`}
                            >
                              <span className="font-mono text-xs font-semibold shrink-0">
                                ({opt.letter})
                              </span>
                              <span>
                                {displayEn && displayHi ? (
                                  <>
                                    <span>{displayEn}</span>
                                    <span className="text-slate-400 mx-1">/</span>
                                    <span className="font-hindi">{displayHi}</span>
                                  </>
                                ) : (
                                  <span
                                    className={
                                      language === 'hindi' ? 'font-hindi' : ''
                                    }
                                  >
                                    {fallbackText}
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Inline Solution for Full Handout */}
                      {format === 'full_handout' && (
                        <div className="mt-3 pt-2.5 border-t border-dashed border-slate-200 text-xs space-y-2.5 bg-slate-50/70 p-3 rounded-md">
                          <p className="font-semibold text-emerald-800">
                            Correct Answer: Option ({q.correct_opt || '—'})
                          </p>
                          {showEn && q.solution_en && (
                            <div className="space-y-1">
                              <p className="text-[11px] font-semibold text-slate-600">
                                Solution (English):
                              </p>
                              <RichSolutionRenderer
                                content={q.solution_en}
                                lang="en"
                                variant="print"
                              />
                            </div>
                          )}
                          {showHi && q.solution_hi && (
                            <div className="space-y-1 pt-1.5 border-t border-slate-200/70">
                              <p className="text-[11px] font-semibold font-hindi text-slate-600">
                                समाधान (हिंदी):
                              </p>
                              <RichSolutionRenderer
                                content={q.solution_hi}
                                lang="hi"
                                variant="print"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Answer Key Table for "With Answer Key" mode */}
              {format === 'with_answer_key' && answerableItems.length > 0 && (
                <div
                  data-pdf-block="true"
                  className="print-question-block pt-5 border-t-2 border-slate-900 bg-white"
                >
                  <h2 className="text-sm font-bold text-slate-950 mb-3">
                    Answer Key
                  </h2>
                  <div className="grid grid-cols-5 sm:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
                    {answerableItems.map(({ record: q, questionNumber }, ansIdx) => (
                      <div
                        key={`ans-${q.question_id || 'row'}-${ansIdx}`}
                        className="flex items-center justify-between px-2.5 py-1.5 border border-slate-300 rounded"
                      >
                        <span className="text-slate-600">Q{questionNumber}</span>
                        <span className="font-bold text-slate-950">
                          {q.correct_opt || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
