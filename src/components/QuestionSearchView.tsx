import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  FileEdit,
  Layers,
  Loader2,
  Printer,
  Search,
} from 'lucide-react';
import {
  EXAM_VERTICALS,
  QuestionRecord,
  expandIdsWithChildren,
  getChildQuestions,
  getParentQuestion,
  hasAnyOptionText,
  isCompChildQuestion,
  isCompMainPassage,
} from '../types/question';
import { fetchQuestionBundleByIdFromSheet } from '../services/api';
import { QuestionVisualRenderer } from './QuestionVisualRenderer';
import { RichSolutionRenderer } from './RichSolutionRenderer';
import { hasRenderableVisual } from '../utils/visualHelpers';
import { formatQuestionIdsComma, parseQuestionIds } from '../utils/idParser';
import { StellarProcessBadge } from './StellarBrand';

interface QuestionSearchViewProps {
  questions: QuestionRecord[];
  sheetsUrl: string;
  initialQuestionId?: string | null;
  onUpsertQuestions: (qs: QuestionRecord[]) => void;
  onSendManyToExport: (ids: string[]) => void;
  onEditManyInWorkbench: (qs: QuestionRecord[]) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

function getOptionsList(q: QuestionRecord) {
  const raw = [
    { letter: 'A', en: q.opt_a_en, hi: q.opt_a_hi },
    { letter: 'B', en: q.opt_b_en, hi: q.opt_b_hi },
    { letter: 'C', en: q.opt_c_en, hi: q.opt_c_hi },
    { letter: 'D', en: q.opt_d_en, hi: q.opt_d_hi },
    { letter: 'E', en: q.opt_e_en, hi: q.opt_e_hi },
  ];
  return raw.filter(
    (opt) => opt.letter !== 'E' || Boolean(opt.en.trim() || opt.hi.trim())
  );
}

export const QuestionSearchView: React.FC<QuestionSearchViewProps> = ({
  questions,
  sheetsUrl,
  initialQuestionId,
  onUpsertQuestions,
  onSendManyToExport,
  onEditManyInWorkbench,
  onNotify,
}) => {
  const [queryId, setQueryId] = useState<string>(
    initialQuestionId || questions[0]?.question_id || ''
  );
  const [verticalFilter, setVerticalFilter] = useState<string>('all');
  const [remoteExtras, setRemoteExtras] = useState<QuestionRecord[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<QuestionRecord | null>(
    () => {
      if (initialQuestionId) {
        return (
          questions.find(
            (q) => q.question_id.toLowerCase() === initialQuestionId.toLowerCase()
          ) ??
          questions[0] ??
          null
        );
      }
      return questions[0] ?? null;
    }
  );
  const [sourceLabel, setSourceLabel] = useState<'Local Bank' | 'Google Sheet'>(
    'Local Bank'
  );
  const [isSearching, setIsSearching] = useState(false);
  const [notFoundIds, setNotFoundIds] = useState<string[]>([]);
  const [matchedBatch, setMatchedBatch] = useState<QuestionRecord[]>([]);

  const allKnownQuestions = useMemo(() => {
    const map = new Map<string, QuestionRecord>();
    for (const q of questions) {
      map.set(q.question_id.toUpperCase(), q);
    }
    for (const q of remoteExtras) {
      map.set(q.question_id.toUpperCase(), q);
    }
    return Array.from(map.values());
  }, [questions, remoteExtras]);

  useEffect(() => {
    if (!initialQuestionId) return;
    setQueryId(initialQuestionId);
    const found = allKnownQuestions.find(
      (q) => q.question_id.toLowerCase() === initialQuestionId.toLowerCase()
    );
    if (found) {
      setActiveQuestion(found);
      setMatchedBatch([found]);
      setSourceLabel('Local Bank');
      setNotFoundIds([]);
    }
  }, [initialQuestionId, allKnownQuestions]);

  // Keep activeQuestion synced with latest updates from Master Bank
  useEffect(() => {
    if (!activeQuestion) return;
    const updated = allKnownQuestions.find(
      (q) =>
        q.question_id.toUpperCase() === activeQuestion.question_id.toUpperCase()
    );
    if (updated && updated !== activeQuestion) {
      setActiveQuestion(updated);
    }
  }, [allKnownQuestions, activeQuestion]);

  const linkedChildren = useMemo(() => {
    if (!activeQuestion) return [];
    return getChildQuestions(activeQuestion.question_id, allKnownQuestions);
  }, [activeQuestion, allKnownQuestions]);

  const linkedParent = useMemo(() => {
    if (!activeQuestion) return null;
    return getParentQuestion(activeQuestion, allKnownQuestions);
  }, [activeQuestion, allKnownQuestions]);

  const activeIsMainPassage = useMemo(() => {
    if (!activeQuestion) return false;
    return isCompMainPassage(activeQuestion, allKnownQuestions);
  }, [activeQuestion, allKnownQuestions]);

  const filteredQuickList = useMemo(() => {
    return allKnownQuestions.filter((q) => {
      if (verticalFilter !== 'all' && q.exam_vertical !== verticalFilter) {
        return false;
      }
      return true;
    });
  }, [allKnownQuestions, verticalFilter]);

  const detectedInputIds = useMemo(() => parseQuestionIds(queryId), [queryId]);

  const handleSearch = async (targetInput?: string) => {
    const raw = targetInput ?? queryId;
    const parsedIds = parseQuestionIds(raw);
    if (parsedIds.length === 0) {
      onNotify(
        'error',
        'Paste or enter one or more Question IDs (spaces, new lines, commas, or dots all work).'
      );
      return;
    }

    setNotFoundIds([]);
    if (targetInput !== undefined) {
      setQueryId(targetInput);
    }

    const localMap = new Map<string, QuestionRecord>();
    for (const q of allKnownQuestions) {
      localMap.set(q.question_id.trim().toUpperCase(), q);
    }

    const fetchedExtras: QuestionRecord[] = [];
    const foundMap = new Map<string, QuestionRecord>();
    const missing: string[] = [];
    let usedSheet = false;
    let sheetWarningShown = false;

    const shouldQuerySheet = Boolean(sheetsUrl.trim());
    if (shouldQuerySheet) {
      setIsSearching(true);
    }

    try {
      for (const id of parsedIds) {
        const key = id.toUpperCase();
        const existingLocal = localMap.get(key);

        // Single-ID lookup refreshes from Google Sheet if connected; multi-ID fetches missing from Sheet
        if (shouldQuerySheet && (parsedIds.length === 1 || !existingLocal)) {
          try {
            const bundle = await fetchQuestionBundleByIdFromSheet(sheetsUrl, id);
            if (bundle && bundle.question) {
              const bundleRecords: QuestionRecord[] = [
                bundle.question,
                ...bundle.children,
                ...(bundle.parent ? [bundle.parent] : []),
              ];
              for (const rec of bundleRecords) {
                fetchedExtras.push(rec);
                localMap.set(rec.question_id.trim().toUpperCase(), rec);
              }
              foundMap.set(
                bundle.question.question_id.trim().toUpperCase(),
                bundle.question
              );
              usedSheet = true;
              continue;
            }
          } catch (err: unknown) {
            if (!sheetWarningShown) {
              sheetWarningShown = true;
              onNotify(
                'info',
                `Live sheet lookup unavailable (${
                  err instanceof Error ? err.message : 'network error'
                }). Checking local bank.`
              );
            }
          }
        }

        const matchedLocal = localMap.get(key);
        if (matchedLocal) {
          foundMap.set(matchedLocal.question_id.trim().toUpperCase(), matchedLocal);
        } else {
          missing.push(id);
        }
      }

      if (fetchedExtras.length > 0) {
        setRemoteExtras((prev) => {
          const merged = new Map<string, QuestionRecord>();
          for (const q of prev) merged.set(q.question_id.toUpperCase(), q);
          for (const q of fetchedExtras) merged.set(q.question_id.toUpperCase(), q);
          return Array.from(merged.values());
        });
        onUpsertQuestions(fetchedExtras);
      }

      const foundList = Array.from(foundMap.values());
      setMatchedBatch(foundList);
      setNotFoundIds(missing);

      if (foundList.length === 0) {
        setActiveQuestion(null);
        return;
      }

      const firstMatch = foundList[0];
      setActiveQuestion(firstMatch);
      setSourceLabel(usedSheet ? 'Google Sheet' : 'Local Bank');

      const combinedPool = Array.from(localMap.values());
      if (parsedIds.length === 1) {
        const kids = getChildQuestions(firstMatch.question_id, combinedPool);
        if (kids.length > 0) {
          onNotify(
            'success',
            `Loaded ${firstMatch.question_id} with ${kids.length} linked child question${
              kids.length === 1 ? '' : 's'
            }${usedSheet ? ' from Google Sheet' : ''}.`
          );
        }
      } else {
        onNotify(
          missing.length > 0 ? 'info' : 'success',
          `Found ${foundList.length} of ${parsedIds.length} pasted Question IDs.${
            missing.length > 0 ? ` Not found: ${formatQuestionIdsComma(missing)}` : ''
          }`
        );
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('success', `Copied ${label} to clipboard.`);
    } catch {
      onNotify('info', `${label}: ${text}`);
    }
  };

  const optionsList = useMemo(
    () => (activeQuestion ? getOptionsList(activeQuestion) : []),
    [activeQuestion]
  );

  const activeSetRecords = useMemo(() => {
    if (!activeQuestion) return [];
    return [activeQuestion, ...linkedChildren];
  }, [activeQuestion, linkedChildren]);

  const activeSetIds = useMemo(
    () => activeSetRecords.map((q) => q.question_id),
    [activeSetRecords]
  );

  const showActiveOptions = Boolean(
    activeQuestion &&
      (!activeIsMainPassage || hasAnyOptionText(activeQuestion))
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-10">
      {/* Search Bar Section */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50">
            Lookup by Question ID (SCQ &amp; Comp Sets)
          </h2>
          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
            Paste 1 or more Question IDs in any format — spaces, new lines, commas, dots, or Excel columns all work automatically. Main Comp IDs (like{' '}
            <span className="font-mono text-stone-700 dark:text-zinc-200">
              BNKDI0003
            </span>
            ) auto-load all linked Child Questions.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-start gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3 pointer-events-none" />
            <textarea
              rows={2}
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Paste Question ID(s) in any format — e.g. BNKQA0001 BNKQA0002 or one per line or comma-separated..."
              className="w-full pl-10 pr-4 py-2.5 text-sm font-mono text-stone-900 dark:text-zinc-100 bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def] resize-y min-h-[46px]"
            />
            {detectedInputIds.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-zinc-400">
                <span>
                  Detected{' '}
                  <strong className="font-semibold text-stone-700 dark:text-zinc-200 tabular-nums">
                    {detectedInputIds.length}
                  </strong>{' '}
                  ID{detectedInputIds.length === 1 ? '' : 's'} (no comma required · press Enter to search)
                </span>
                {detectedInputIds.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        formatQuestionIdsComma(detectedInputIds),
                        `${detectedInputIds.length} formatted IDs`
                      )
                    }
                    className="font-medium text-[#1e3a5f] dark:text-[#7da5f2] hover:underline"
                  >
                    Copy as comma list
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            {detectedInputIds.length > 1
              ? `Fetch ${detectedInputIds.length} IDs`
              : 'Fetch Question'}
          </button>
        </form>

        {/* Quick Browse Controls */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              Quick Browse Loaded Bank ({filteredQuickList.length})
            </span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setVerticalFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  verticalFilter === 'all'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                All
              </button>
              {EXAM_VERTICALS.map((v) => (
                <button
                  key={v.code}
                  type="button"
                  onClick={() => setVerticalFilter(v.name)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    verticalFilter === v.name
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {v.name}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {filteredQuickList.slice(0, 20).map((q, qIdx) => {
              const isSelected = activeQuestion?.question_id === q.question_id;
              const childCount = getChildQuestions(
                q.question_id,
                allKnownQuestions
              ).length;
              const isChild = isCompChildQuestion(q);

              return (
                <button
                  key={`${q.question_id || 'row'}-${qIdx}`}
                  type="button"
                  onClick={() => handleSearch(q.question_id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-800 dark:text-indigo-300 font-semibold'
                      : childCount > 0
                        ? 'bg-violet-50/70 dark:bg-violet-950/35 border-violet-300 dark:border-violet-800 text-violet-800 dark:text-violet-300 hover:bg-violet-100/70 dark:hover:bg-violet-900/40'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{isChild ? `↳ ${q.question_id}` : q.question_id}</span>
                  {childCount > 0 && (
                    <span className="font-sans text-[10px] font-semibold opacity-80">
                      Comp · {childCount}Q
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Loading State */}
      {isSearching && (
        <div className="bg-white dark:bg-[#181b21] border border-stone-200 dark:border-[#282d36] rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3.5">
            <StellarProcessBadge size="md" active />
            <div>
              <p className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                Searching Stellar Exam Prep Question Bank...
              </p>
              <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
                Fetching Question ID(s) &amp; linked Comprehension sets from Master Sheet
              </p>
            </div>
          </div>
          <div className="animate-pulse space-y-3 pt-2">
            <div className="h-4 w-3/4 bg-stone-100 dark:bg-[#242932] rounded" />
            <div className="h-20 w-full bg-stone-100 dark:bg-[#242932] rounded" />
          </div>
        </div>
      )}

      {/* Multi-ID Match Bar (when user pastes multiple IDs at once) */}
      {!isSearching && matchedBatch.length > 1 && (
        <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-stone-900 dark:text-zinc-100 tabular-nums">
                Matched {matchedBatch.length} Question IDs
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                Click any ID below to preview it, or send all matched questions directly to PDF Export / Workbench.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const { expandedIds } = expandIdsWithChildren(
                    matchedBatch.map((q) => q.question_id),
                    allKnownQuestions
                  );
                  handleCopyText(
                    formatQuestionIdsComma(expandedIds),
                    `${expandedIds.length} Matched IDs`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-stone-50 dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg hover:bg-stone-100 dark:hover:bg-[#222731] whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy All IDs (,)
              </button>
              <button
                type="button"
                onClick={() => {
                  const { expandedIds } = expandIdsWithChildren(
                    matchedBatch.map((q) => q.question_id),
                    allKnownQuestions
                  );
                  const byId = new Map(
                    allKnownQuestions.map((q) => [q.question_id.toUpperCase(), q])
                  );
                  const records = expandedIds
                    .map((id) => byId.get(id.toUpperCase()))
                    .filter((r): r is QuestionRecord => Boolean(r));
                  onEditManyInWorkbench(records.length > 0 ? records : matchedBatch);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-stone-50 dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg hover:bg-stone-100 dark:hover:bg-[#222731] whitespace-nowrap"
              >
                <FileEdit className="w-3.5 h-3.5" />
                Edit All ({matchedBatch.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  const { expandedIds } = expandIdsWithChildren(
                    matchedBatch.map((q) => q.question_id),
                    allKnownQuestions
                  );
                  onSendManyToExport(expandedIds);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-lg hover:bg-[#162c49] dark:hover:bg-[#315eb8] whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Export All to PDF
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {matchedBatch.map((item, idx) => {
              const isCurrent =
                activeQuestion?.question_id.toUpperCase() ===
                item.question_id.toUpperCase();
              return (
                <button
                  key={`matched-${item.question_id}-${idx}`}
                  type="button"
                  onClick={() => setActiveQuestion(item)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors ${
                    isCurrent
                      ? 'bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white border-[#1e3a5f] dark:border-[#3b6fd4] font-semibold'
                      : 'bg-stone-50 dark:bg-[#13161b] text-stone-700 dark:text-zinc-300 border-stone-200 dark:border-[#2c323d] hover:bg-stone-100 dark:hover:bg-[#222731]'
                  }`}
                >
                  {item.question_id}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Not Found State / Partial Missing Banner */}
      {!isSearching && notFoundIds.length > 0 && (
        <div
          className={`bg-white dark:bg-slate-900 border rounded-2xl ${
            activeQuestion
              ? 'border-amber-200 dark:border-amber-800/70 px-5 py-3.5 text-left'
              : 'border-slate-200 dark:border-slate-800 p-10 text-center'
          }`}
        >
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {notFoundIds.length === 1
              ? 'No question found for ID '
              : `${notFoundIds.length} Question IDs not found: `}
            <span className="font-mono text-rose-700 dark:text-rose-400">
              {formatQuestionIdsComma(notFoundIds)}
            </span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Verify the Question ID spelling or sync your Google Sheet via Connect Sheet API.
          </p>
        </div>
      )}

      {/* Linked Parent Banner (when user directly looks up a Child Question ID) */}
      {!isSearching && activeQuestion && linkedParent && (
        <section className="bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 rounded-2xl p-4 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-violet-800 dark:text-violet-300">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Child Question of Main Comp ID</span>
              <span className="font-mono font-bold">
                {linkedParent.question_id}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
              {linkedParent.question_en || linkedParent.question_hi}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSearch(linkedParent.question_id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-violet-800 dark:text-violet-200 bg-white dark:bg-slate-900 border border-violet-300 dark:border-violet-700 rounded-lg hover:bg-violet-100/70 dark:hover:bg-violet-900/40 whitespace-nowrap shrink-0"
          >
            Open Full Comp Set
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Exam-Ready Bilingual Card (SCQ or Comp Main Passage) */}
      {!isSearching && activeQuestion && (
        <article className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl overflow-hidden">
          {/* Card Header with Unboxed Metadata */}
          <div className="px-6 py-4 border-b border-stone-200/90 dark:border-[#282d36] flex flex-wrap items-start justify-between gap-4 bg-[#f5f3ef] dark:bg-[#13161b]">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h3 className="font-mono text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                  {activeQuestion.question_id}
                </h3>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`text-xs font-semibold ${
                    activeIsMainPassage
                      ? 'text-violet-700 dark:text-violet-400'
                      : isCompChildQuestion(activeQuestion)
                        ? 'text-indigo-700 dark:text-indigo-400'
                        : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {activeIsMainPassage
                    ? `Comp Main · ${linkedChildren.length} Child Question${
                        linkedChildren.length === 1 ? '' : 's'
                      }`
                    : isCompChildQuestion(activeQuestion)
                      ? `Comp Child of ${activeQuestion.parent_id}`
                      : 'SCQ (Single)'}
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Source: {sourceLabel}
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`text-xs font-semibold ${
                    activeQuestion.qa_status === 'Approved'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : activeQuestion.qa_status === 'Needs_Fix'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  QA: {activeQuestion.qa_status || 'Draft'}
                </span>
              </div>

              {/* Unboxed Metadata Trail */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {activeQuestion.exam_vertical || 'Unassigned Vertical'}
                </span>
                {activeQuestion.target_exams && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {activeQuestion.target_exams}
                    </span>
                  </>
                )}
                {activeQuestion.exam_stage && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>{activeQuestion.exam_stage}</span>
                  </>
                )}
                {activeQuestion.subject && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>{activeQuestion.subject}</span>
                  </>
                )}
                {(activeQuestion.topic || activeQuestion.sub_topic) && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>
                      {[activeQuestion.topic, activeQuestion.sub_topic]
                        .filter(Boolean)
                        .join(' / ')}
                    </span>
                  </>
                )}
                {activeQuestion.difficulty && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        activeQuestion.difficulty === 'Hard'
                          ? 'text-rose-700 dark:text-rose-400'
                          : activeQuestion.difficulty === 'Easy'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {activeQuestion.difficulty}
                    </span>
                  </>
                )}
                {activeQuestion.question_type && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>{activeQuestion.question_type}</span>
                  </>
                )}
                {activeQuestion.usage_channel && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>Channel: {activeQuestion.usage_channel}</span>
                  </>
                )}
                {activeQuestion.pyq_source && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      PYQ: {activeQuestion.pyq_source}
                    </span>
                  </>
                )}
                {activeQuestion.author && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>Author: {activeQuestion.author}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleCopyText(
                    linkedChildren.length > 0
                      ? activeSetIds.join(', ')
                      : activeQuestion.question_id,
                    linkedChildren.length > 0
                      ? `${activeSetIds.length} Comp Set IDs`
                      : activeQuestion.question_id
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                {linkedChildren.length > 0 ? 'Copy All IDs' : 'Copy ID'}
              </button>
              <button
                type="button"
                onClick={() => onEditManyInWorkbench(activeSetRecords)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <FileEdit className="w-3.5 h-3.5" />
                {linkedChildren.length > 0
                  ? `Edit Full Set (${activeSetRecords.length})`
                  : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => onSendManyToExport(activeSetIds)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-lg hover:bg-[#162c49] dark:hover:bg-[#315eb8] whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                {linkedChildren.length > 0
                  ? `Export Comp Set (${activeSetIds.length})`
                  : 'Export PDF'}
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Attached Chart / SVG / HTML Table / Base64 Image (Rendered Above Question Text) */}
            {hasRenderableVisual(activeQuestion.image_url) && (
              <QuestionVisualRenderer
                value={activeQuestion.image_url}
                alt={`Chart or diagram for ${activeQuestion.question_id}`}
                variant="search"
              />
            )}

            {/* Bilingual Question / Directions Body */}
            <div className="space-y-3">
              {activeQuestion.question_en && (
                <div>
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1">
                    {activeIsMainPassage
                      ? 'Directions / Passage / DI Data (English)'
                      : 'English'}
                  </p>
                  <p className="text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-line">
                    {activeQuestion.question_en}
                  </p>
                </div>
              )}

              {activeQuestion.question_hi && (
                <div
                  className={
                    activeQuestion.question_en
                      ? 'pt-3 border-t border-slate-100 dark:border-slate-800'
                      : ''
                  }
                >
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1">
                    {activeIsMainPassage
                      ? 'निर्देश / गद्यांश / डेटा (Hindi)'
                      : 'Hindi (हिंदी)'}
                  </p>
                  <p className="text-[15px] leading-relaxed font-hindi text-slate-900 dark:text-slate-100 whitespace-pre-line">
                    {activeQuestion.question_hi}
                  </p>
                </div>
              )}
            </div>

            {/* Options A–E (only for SCQ / Child or Main with options) */}
            {showActiveOptions && (
              <div className="space-y-2.5 pt-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Options
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {optionsList.map((opt) => {
                    const isCorrect =
                      activeQuestion.correct_opt.toUpperCase() === opt.letter;
                    return (
                      <div
                        key={opt.letter}
                        className={`p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                          isCorrect
                            ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span
                          className={`font-mono text-xs font-bold shrink-0 mt-0.5 ${
                            isCorrect
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          ({opt.letter})
                        </span>
                        <div className="flex-1 min-w-0 space-y-0.5">
                          {opt.en && (
                            <p className="text-sm font-medium leading-snug">
                              {opt.en}
                            </p>
                          )}
                          {opt.hi && opt.hi !== opt.en && (
                            <p className="text-sm font-hindi text-slate-600 dark:text-slate-400 leading-snug">
                              {opt.hi}
                            </p>
                          )}
                        </div>
                        {isCorrect && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 whitespace-nowrap">
                            <CheckCircle2 className="w-4 h-4" />
                            Correct
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Detailed Step-by-Step Solutions */}
            {showActiveOptions && (
              <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Detailed Step-by-Step Solution
                  </p>
                  {activeQuestion.correct_opt && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 font-mono">
                      Answer Key: Option ({activeQuestion.correct_opt})
                    </span>
                  )}
                </div>

                {!activeQuestion.solution_en && !activeQuestion.solution_hi ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 italic">
                    No solution has been added for this question yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                        English Explanation
                      </p>
                      <RichSolutionRenderer
                        content={activeQuestion.solution_en}
                        lang="en"
                        variant="search"
                        emptyFallback="Not available in English."
                      />
                    </div>
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                        Hindi Explanation (हिंदी समाधान)
                      </p>
                      <RichSolutionRenderer
                        content={activeQuestion.solution_hi}
                        lang="hi"
                        variant="search"
                        emptyFallback="हिंदी समाधान उपलब्ध नहीं है।"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </article>
      )}

      {/* AUTO-LOADED LINKED CHILD QUESTIONS FOR MAIN COMP ID */}
      {!isSearching && activeQuestion && linkedChildren.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                Linked Child Questions ({linkedChildren.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                Auto-loaded from Main ID {activeQuestion.question_id}:{' '}
                {linkedChildren.map((c) => c.question_id).join(', ')}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleCopyText(
                  linkedChildren.map((c) => c.question_id).join(', '),
                  `${linkedChildren.length} Child IDs`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Child IDs
            </button>
          </div>

          <div className="space-y-4">
            {linkedChildren.map((child, idx) => {
              const childOpts = getOptionsList(child);
              return (
                <article
                  key={`${child.question_id || 'child'}-${idx}`}
                  className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 border-b border-stone-200/90 dark:border-[#282d36] bg-[#f5f3ef] dark:bg-[#13161b] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-mono text-xs font-bold text-violet-700 dark:text-violet-400">
                        Child Q{idx + 1}
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {child.question_id}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-slate-600 dark:text-slate-400">
                        {[child.difficulty, child.topic, child.question_type]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {child.correct_opt && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            Ans: ({child.correct_opt})
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(child.question_id, child.question_id)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        <Copy className="w-3 h-3" />
                        Copy ID
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditManyInWorkbench([child])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        <FileEdit className="w-3 h-3" />
                        Edit
                      </button>
                    </div>
                  </div>

                  <div className="p-5 space-y-5">
                    {hasRenderableVisual(child.image_url) &&
                      child.image_url.trim() !== activeQuestion.image_url.trim() && (
                        <QuestionVisualRenderer
                          value={child.image_url}
                          alt={`Chart or diagram for ${child.question_id}`}
                          variant="search"
                        />
                      )}

                    <div className="space-y-2.5">
                      {child.question_en && (
                        <p className="text-[14.5px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-line">
                          {child.question_en}
                        </p>
                      )}
                      {child.question_hi && (
                        <p className="text-[14.5px] leading-relaxed font-hindi text-slate-700 dark:text-slate-300 whitespace-pre-line">
                          {child.question_hi}
                        </p>
                      )}
                    </div>

                    {childOpts.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {childOpts.map((opt) => {
                          const isCorrect =
                            child.correct_opt.toUpperCase() === opt.letter;
                          return (
                            <div
                              key={opt.letter}
                              className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                                isCorrect
                                  ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <span
                                className={`font-mono text-xs font-bold shrink-0 mt-0.5 ${
                                  isCorrect
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                ({opt.letter})
                              </span>
                              <div className="flex-1 min-w-0 space-y-0.5">
                                {opt.en && (
                                  <p className="text-sm font-medium leading-snug">
                                    {opt.en}
                                  </p>
                                )}
                                {opt.hi && opt.hi !== opt.en && (
                                  <p className="text-sm font-hindi text-slate-600 dark:text-slate-400 leading-snug">
                                    {opt.hi}
                                  </p>
                                )}
                              </div>
                              {isCorrect && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {(child.solution_en || child.solution_hi) && (
                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                            English Solution
                          </p>
                          <RichSolutionRenderer
                            content={child.solution_en}
                            lang="en"
                            variant="card"
                            emptyFallback="Not available in English."
                          />
                        </div>
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                            Hindi Solution (हिंदी समाधान)
                          </p>
                          <RichSolutionRenderer
                            content={child.solution_hi}
                            lang="hi"
                            variant="card"
                            emptyFallback="हिंदी समाधान उपलब्ध नहीं है।"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
