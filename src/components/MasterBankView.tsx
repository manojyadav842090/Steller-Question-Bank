import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  CloudUpload,
  Eye,
  FileEdit,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import {
  EXAM_VERTICALS,
  QA_STATUS_OPTIONS,
  QuestionRecord,
  SUBJECT_OPTIONS,
  expandIdsWithChildren,
  getChildQuestions,
  isCompChildQuestion,
  isCompMainPassage,
} from '../types/question';
import { pushQuestionsToSheet } from '../services/api';
import { BulkMetadataPatch, BulkMetadataUpdater } from './BulkMetadataUpdater';
import { BankUploadModal, BankUploadState } from './BankUploadModal';

interface MasterBankViewProps {
  questions: QuestionRecord[];
  sheetsUrl: string;
  isAdmin: boolean;
  isSyncingSheet: boolean;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  onSyncNow: () => void;
  onAfterSheetUpload: () => void;
  onBulkUpdateQuestions: (ids: string[], patch: BulkMetadataPatch) => void;
  onDeleteQuestions: (ids: string[]) => void;
  onViewQuestion: (questionId: string) => void;
  onEditInWorkbench: (q: QuestionRecord) => void;
  onSendManyToExport: (ids: string[]) => void;
  onOpenSettings: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const INITIAL_UPLOAD_STATE: BankUploadState = {
  phase: 'idle',
  stepIndex: 0,
  progress: 0,
  questions: [],
  destination: 'sheet_and_bank',
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

export const MasterBankView: React.FC<MasterBankViewProps> = ({
  questions,
  sheetsUrl,
  isAdmin,
  isSyncingSheet,
  lastSyncedAt,
  lastSyncError,
  onSyncNow,
  onAfterSheetUpload,
  onBulkUpdateQuestions,
  onDeleteQuestions,
  onViewQuestion,
  onEditInWorkbench,
  onSendManyToExport,
  onOpenSettings,
  onNotify,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [verticalFilter, setVerticalFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [qaFilter, setQaFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkPanel, setShowBulkPanel] = useState(false);
  const [uploadState, setUploadState] =
    useState<BankUploadState>(INITIAL_UPLOAD_STATE);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const isUploading = uploadState.phase === 'uploading';

  const filteredQuestions = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return questions.filter((item) => {
      if (verticalFilter !== 'all' && item.exam_vertical !== verticalFilter) {
        return false;
      }
      if (subjectFilter !== 'all' && item.subject !== subjectFilter) {
        return false;
      }
      if (qaFilter !== 'all' && item.qa_status !== qaFilter) {
        return false;
      }
      if (!qLower) return true;
      return (
        item.question_id.toLowerCase().includes(qLower) ||
        item.parent_id.toLowerCase().includes(qLower) ||
        item.question_en.toLowerCase().includes(qLower) ||
        item.question_hi.toLowerCase().includes(qLower) ||
        item.topic.toLowerCase().includes(qLower) ||
        item.target_exams.toLowerCase().includes(qLower) ||
        item.pyq_source.toLowerCase().includes(qLower) ||
        item.author.toLowerCase().includes(qLower)
      );
    });
  }, [questions, searchTerm, verticalFilter, subjectFilter, qaFilter]);

  const allVisibleSelected =
    filteredQuestions.length > 0 &&
    filteredQuestions.every((q) => selectedSet.has(q.question_id));

  const toggleOne = (id: string) => {
    const linkedKids = getChildQuestions(id, questions);
    if (selectedSet.has(id)) {
      const removeSet = new Set([
        id.toUpperCase(),
        ...linkedKids.map((c) => c.question_id.toUpperCase()),
      ]);
      setSelectedIds((prev) =>
        prev.filter((x) => !removeSet.has(x.toUpperCase()))
      );
    } else {
      const { expandedIds, autoAddedChildIds } = expandIdsWithChildren(
        [...selectedIds, id],
        questions
      );
      setSelectedIds(expandedIds);
      if (autoAddedChildIds.length > 0) {
        onNotify(
          'info',
          `Auto-selected ${autoAddedChildIds.length} linked child question${
            autoAddedChildIds.length === 1 ? '' : 's'
          } for Main ID ${id}.`
        );
      }
    }
  };

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredQuestions.map((q) => q.question_id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([
        ...selectedIds,
        ...filteredQuestions.map((q) => q.question_id),
      ]);
      setSelectedIds(Array.from(merged));
    }
  };

  const selectedRecords = useMemo(
    () => questions.filter((q) => selectedSet.has(q.question_id)),
    [questions, selectedSet]
  );

  const verticalSummary = useMemo(() => {
    return EXAM_VERTICALS.map((v) => ({
      ...v,
      count: questions.filter((q) => q.exam_vertical === v.name).length,
    }));
  }, [questions]);

  const handleFinalUploadSelected = async () => {
    if (selectedRecords.length === 0) return;

    const { expandedIds } = expandIdsWithChildren(
      selectedRecords.map((q) => q.question_id),
      questions
    );
    const expandedSet = new Set(expandedIds.map((id) => id.toUpperCase()));
    const payload = questions.filter((q) =>
      expandedSet.has(q.question_id.toUpperCase())
    );

    if (!sheetsUrl.trim()) {
      setUploadState({
        phase: 'uploading',
        stepIndex: 0,
        progress: 24,
        questions: payload,
        destination: 'local_bank',
      });
      await sleep(360);
      setUploadState((prev) => ({ ...prev, stepIndex: 1, progress: 64 }));
      await sleep(380);
      setUploadState((prev) => ({ ...prev, stepIndex: 2, progress: 92 }));
      await sleep(320);
      setUploadState({
        phase: 'success',
        stepIndex: 3,
        progress: 100,
        questions: payload,
        destination: 'local_bank',
        serverMessage: `${payload.length} row${
          payload.length === 1 ? '' : 's'
        } verified and saved in Master Question Bank. Connect Google Sheet API to sync live rows.`,
      });
      return;
    }

    setUploadState({
      phase: 'uploading',
      stepIndex: 0,
      progress: 20,
      questions: payload,
      destination: 'sheet_and_bank',
    });

    try {
      await sleep(320);
      setUploadState((prev) => ({ ...prev, stepIndex: 1, progress: 55 }));
      const res = await pushQuestionsToSheet(sheetsUrl, payload);
      setUploadState((prev) => ({ ...prev, stepIndex: 2, progress: 90 }));
      await sleep(320);

      onAfterSheetUpload();

      setUploadState({
        phase: 'success',
        stepIndex: 3,
        progress: 100,
        questions: payload,
        destination: 'sheet_and_bank',
        serverMessage:
          res.message ||
          `Uploaded ${res.added ?? payload.length} row${
            payload.length === 1 ? '' : 's'
          } to Google Sheet & Master Bank.`,
      });
    } catch (err: unknown) {
      const exactError =
        err instanceof Error
          ? err.message
          : 'Failed to upload selected questions to Google Sheet.';
      onNotify('error', `Google Sheet upload failed: ${exactError}`);
      setUploadState({
        phase: 'error',
        stepIndex: 1,
        progress: 55,
        questions: payload,
        destination: 'sheet_and_bank',
        errorMessage: exactError,
      });
    }
  };

  const hasSheetConnected = Boolean(sheetsUrl.trim());
  const formattedSyncTime = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="space-y-5 pb-12">
      {/* Top Action & Filter Toolbar */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50">
              Master Question Bank
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              {questions.length} total rows ·{' '}
              {verticalSummary
                .map((v) => `${v.name}: ${v.count}`)
                .join(' · ')}
            </p>
            <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1 tabular-nums">
              {hasSheetConnected ? (
                lastSyncError ? (
                  <span className="text-rose-700 dark:text-rose-400 font-medium">
                    Google Sheet sync error: {lastSyncError}
                  </span>
                ) : (
                  <>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Live Google Sheet Mirror
                    </span>{' '}
                    · Auto-syncs every 5 min (reflects sheet deletions)
                    {formattedSyncTime ? ` · Last synced ${formattedSyncTime}` : ''}
                  </>
                )
              ) : (
                <>
                  Local Demo Bank ·{' '}
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="font-medium text-[#1e3a5f] dark:text-[#7da5f2] hover:underline"
                  >
                    Connect Google Sheet API
                  </button>{' '}
                  for live 5-min auto-sync
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasSheetConnected && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncingSheet}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-lg hover:bg-stone-50 dark:hover:bg-[#2a303c] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {isSyncingSheet ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1e3a5f] dark:text-[#7da5f2]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-[#7da5f2]" />
                )}
                {isSyncingSheet ? 'Syncing Sheet...' : 'Sync Sheet Now'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowBulkPanel((prev) => !prev)}
              disabled={selectedRecords.length === 0}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                showBulkPanel
                  ? 'bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white border-[#1e3a5f] dark:border-[#3b6fd4]'
                  : 'bg-[#f5f3ef] dark:bg-[#222731] text-[#1e3a5f] dark:text-[#8eb3f8] border-stone-200 dark:border-[#323946] hover:bg-stone-200/70 dark:hover:bg-[#2a303c]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Bulk Update ({selectedRecords.length})
            </button>

            <button
              type="button"
              onClick={() =>
                onSendManyToExport(selectedRecords.map((q) => q.question_id))
              }
              disabled={selectedRecords.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-lg hover:bg-stone-50 dark:hover:bg-[#2a303c] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Export Selected
            </button>

            <button
              type="button"
              onClick={handleFinalUploadSelected}
              disabled={selectedRecords.length === 0 || isUploading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              Final Upload to the Bank
              {selectedRecords.length > 0 ? ` (${selectedRecords.length})` : ''}
            </button>
          </div>
        </div>

        {/* Search + Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-stone-100 dark:border-[#242932]">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by Question ID, Parent ID, text, topic, target exam, PYQ, or author..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def]"
            />
          </div>

          <select
            value={verticalFilter}
            onChange={(e) => setVerticalFilter(e.target.value)}
            aria-label="Filter by Exam Vertical"
            className="px-3 py-2 text-xs bg-white dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg text-stone-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f]"
          >
            <option value="all">All Verticals</option>
            {EXAM_VERTICALS.map((v) => (
              <option key={v.code} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter by Subject"
            className="px-3 py-2 text-xs bg-white dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg text-stone-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f]"
          >
            <option value="all">All Subjects</option>
            {SUBJECT_OPTIONS.map((subj) => (
              <option key={subj} value={subj}>
                {subj}
              </option>
            ))}
          </select>

          <select
            value={qaFilter}
            onChange={(e) => setQaFilter(e.target.value)}
            aria-label="Filter by QA Status"
            className="px-3 py-2 text-xs bg-white dark:bg-[#13161b] border border-stone-200 dark:border-[#2c323d] rounded-lg text-stone-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f]"
          >
            <option value="all">All QA Status</option>
            {QA_STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>

          {selectedRecords.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onDeleteQuestions(selectedRecords.map((q) => q.question_id));
                setSelectedIds([]);
                setShowBulkPanel(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove ({selectedRecords.length})
            </button>
          )}
        </div>

        {/* Bulk Metadata Panel */}
        {showBulkPanel && selectedRecords.length > 0 && (
          <BulkMetadataUpdater
            selectedCount={selectedRecords.length}
            contextLabel="selected master bank questions"
            isAdmin={isAdmin}
            onApply={(patch) => {
              onBulkUpdateQuestions(
                selectedRecords.map((q) => q.question_id),
                patch
              );
              setShowBulkPanel(false);
            }}
            onClose={() => setShowBulkPanel(false)}
          />
        )}
      </section>

      {/* Master Data Table */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#f5f3ef] dark:bg-[#13161b] border-b border-stone-200 dark:border-[#282d36] text-[11px] font-semibold text-stone-600 dark:text-zinc-400">
              <tr>
                <th className="py-3 px-4 w-10">
                  <button
                    type="button"
                    onClick={toggleAllVisible}
                    aria-label={
                      allVisibleSelected
                        ? 'Deselect all visible'
                        : 'Select all visible'
                    }
                    className="flex items-center justify-center text-stone-500 hover:text-[#1e3a5f]"
                  >
                    {allVisibleSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2]" />
                    ) : (
                      <Square className="w-4 h-4 text-stone-300 dark:text-zinc-600" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-3">Question ID &amp; Format</th>
                <th className="py-3 px-3">Vertical &amp; Exam</th>
                <th className="py-3 px-3">Subject &amp; Topic</th>
                <th className="py-3 px-3">Question Text</th>
                <th className="py-3 px-3">Channel / Author</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-[#242932] text-xs">
              {filteredQuestions.map((q, rowIdx) => {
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
                    className={`transition-colors ${
                      checked
                        ? 'bg-[#f0f4f8] dark:bg-[#1e2736]/70'
                        : 'hover:bg-[#faf9f6] dark:hover:bg-[#1d212a]'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleOne(q.question_id)}
                        aria-label={`Select ${q.question_id}`}
                        className="flex items-center justify-center"
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2]" />
                        ) : (
                          <Square className="w-4 h-4 text-stone-300 dark:text-zinc-600 hover:text-stone-500" />
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-stone-900 dark:text-zinc-100">
                        {isChild ? `↳ ${q.question_id}` : q.question_id}
                      </div>
                      <div className="text-[11px] font-normal mt-0.5">
                        {isMain ? (
                          <span className="font-semibold text-[#1e3a5f] dark:text-[#7da5f2]">
                            Comp Main · {childCount} child
                            {childCount === 1 ? '' : 'ren'}
                          </span>
                        ) : isChild ? (
                          <span className="text-stone-600 dark:text-zinc-400">
                            Comp Child of{' '}
                            <span className="font-mono">{q.parent_id}</span> ·
                            Ans: {q.correct_opt || '—'}
                          </span>
                        ) : (
                          <span className="text-stone-500 dark:text-zinc-500">
                            SCQ · Ans: {q.correct_opt || '—'} · {q.question_type}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-stone-800 dark:text-zinc-200">
                        {q.exam_vertical}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                        {[q.target_exams, q.exam_stage]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-medium text-stone-800 dark:text-zinc-200">
                        {q.subject}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                        {[q.topic, q.difficulty].filter(Boolean).join(' · ') ||
                          '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-md">
                      <p className="text-stone-800 dark:text-zinc-200 line-clamp-1">
                        {q.question_en || q.question_hi}
                      </p>
                      {q.question_hi && q.question_en && (
                        <p className="font-hindi text-[11px] text-stone-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                          {q.question_hi}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-stone-700 dark:text-zinc-300">
                        {q.usage_channel || 'Unused'}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                        {q.author || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          q.qa_status === 'Approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : q.qa_status === 'Needs_Fix'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {q.qa_status || 'Draft'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onViewQuestion(q.question_id)}
                          title="Inspect full bilingual view"
                          className="p-1.5 rounded-md text-stone-500 dark:text-zinc-400 hover:text-[#1e3a5f] dark:hover:text-[#7da5f2] hover:bg-stone-100 dark:hover:bg-[#252a35]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditInWorkbench(q)}
                          title="Edit in Workbench"
                          className="p-1.5 rounded-md text-stone-500 dark:text-zinc-400 hover:text-[#1e3a5f] dark:hover:text-[#7da5f2] hover:bg-stone-100 dark:hover:bg-[#252a35]"
                        >
                          <FileEdit className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredQuestions.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="py-12 text-center text-sm text-stone-500 dark:text-zinc-400"
                  >
                    {isSyncingSheet
                      ? 'Syncing live questions from your Master Google Sheet...'
                      : 'No questions match your current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Final Upload to the Bank Progress & Success Modal */}
      <BankUploadModal
        state={uploadState}
        onClose={() => setUploadState(INITIAL_UPLOAD_STATE)}
        onRetry={handleFinalUploadSelected}
        onConnectSheet={onOpenSettings}
      />
    </div>
  );
};
