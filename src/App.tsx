import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileUp,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  ExamVerticalName,
  QuestionRecord,
  expandIdsWithChildren,
  normalizeQuestionRecord,
} from './types/question';
import {
  TeamUser,
  clearStoredTeamUser,
  isAdminUser,
  loadStoredTeamUser,
  saveStoredTeamUser,
} from './types/auth';
import { SEED_QUESTIONS } from './data/seedQuestions';
import {
  clearPersonalGeminiApiKey,
  fetchAllQuestionsFromSheet,
  fetchServerHealth,
  getPersonalGeminiApiKey,
  savePersonalGeminiApiKey,
} from './services/api';
import { PdfExtractorWorkspace } from './components/PdfExtractorWorkspace';
import { QuestionSearchView } from './components/QuestionSearchView';
import { ExportPdfView } from './components/ExportPdfView';
import { MasterBankView } from './components/MasterBankView';
import { SettingsView } from './components/SettingsView';
import { BulkMetadataPatch } from './components/BulkMetadataUpdater';
import { ApiKeyAlertReason, ApiKeyModal } from './components/ApiKeyModal';
import { TeamLoginScreen } from './components/TeamLoginScreen';
import { DEFAULT_MASTER_SHEETS_URL } from './config/sheets';
import {
  StellarLogo,
  StellarProcessBadge,
  WebsiteBrandWatermark,
} from './components/StellarBrand';
import { AppUpdateNotifier } from './components/AppUpdateNotifier';

const STORAGE_SHEETS_URL_KEY = 'stellar_master_sheets_url_v2';
const DISCONNECTED_SENTINEL = '__DISCONNECTED__';
const STORAGE_SHEET_CACHE_KEY = 'rankers_exam_sheet_cache_v1';
const STORAGE_BANK_KEY = 'rankers_exam_question_bank_v6';
const LEGACY_BANK_KEY_V5 = 'rankers_exam_question_bank_v5';
const STORAGE_THEME_KEY = 'rankers_exam_theme';

/** Auto-sync Master Google Sheet every 5 minutes so deletions & uploads always mirror the sheet. */
const SHEET_AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const FOCUS_SYNC_COOLDOWN_MS = 15 * 1000;

export type ActiveTab = 'extract' | 'search' | 'export' | 'bank' | 'settings';

interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

function loadStoredSheetsUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_SHEETS_URL_KEY);
    if (saved === DISCONNECTED_SENTINEL) return '';
    if (saved && saved.trim()) return saved.trim();
    return DEFAULT_MASTER_SHEETS_URL;
  } catch {
    return DEFAULT_MASTER_SHEETS_URL;
  }
}

function dedupeQuestionsById(list: QuestionRecord[]): QuestionRecord[] {
  const byId = new Map<string, QuestionRecord>();
  for (const item of list) {
    const clean = normalizeQuestionRecord(item);
    const key = clean.question_id.trim().toUpperCase();
    if (!key) continue;
    // Keep the latest occurrence if duplicate IDs exist in the sheet/cache
    if (byId.has(key)) {
      byId.delete(key);
    }
    byId.set(key, clean);
  }
  return Array.from(byId.values());
}

function loadStoredSheetCache(): QuestionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_SHEET_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return dedupeQuestionsById(parsed);
      }
    }
  } catch {
    // Ignore storage error
  }
  return [];
}

function loadStoredLocalBank(): QuestionRecord[] {
  try {
    const rawV6 = localStorage.getItem(STORAGE_BANK_KEY);
    if (rawV6) {
      const parsed = JSON.parse(rawV6);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return dedupeQuestionsById(parsed);
      }
    }

    // Gentle migration from v5: preserve custom non-seed records while refreshing seed records to alphanumeric IDs
    const rawV5 = localStorage.getItem(LEGACY_BANK_KEY_V5);
    if (rawV5) {
      const parsed = JSON.parse(rawV5);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const legacySeedIds = new Set([
          'BNK_QA_0001',
          'BNK_RE_0002',
          'BNK_DI_0003',
          'BNK_DI_0003_Q1',
          'BNK_DI_0003_Q2',
          'BNK_DI_0003_Q3',
          'SSC_QA_0001',
          'SSC_GA_0002',
          'RLY_QA_0001',
          'RLY_GS_0002',
        ]);
        const seedIds = new Set(
          SEED_QUESTIONS.map((s) => s.question_id.toUpperCase())
        );

        const customRows: QuestionRecord[] = [];
        for (const item of parsed) {
          const clean = normalizeQuestionRecord(item);
          const idUp = clean.question_id.toUpperCase();
          if (idUp && !legacySeedIds.has(idUp) && !seedIds.has(idUp)) {
            customRows.push(clean);
          }
        }
        return [...SEED_QUESTIONS, ...customRows];
      }
    }
  } catch {
    // Fallback to seed bank
  }
  return SEED_QUESTIONS;
}

function loadInitialBank(): QuestionRecord[] {
  const url = loadStoredSheetsUrl().trim();
  // When a live Google Sheet is connected, show only sheet rows (never mix demo seed data).
  if (url) {
    return loadStoredSheetCache();
  }
  return loadStoredLocalBank();
}

function loadInitialDarkMode(): boolean {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage error
  }
  return false;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<TeamUser | null>(
    loadStoredTeamUser
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('extract');
  const [isDark, setIsDark] = useState<boolean>(loadInitialDarkMode);
  const [activeVertical, setActiveVertical] = useState<ExamVerticalName>(
    () => loadStoredTeamUser()?.default_vertical ?? 'Banking'
  );

  const isAdmin = isAdminUser(currentUser);

  // Personal BYOK Gemini API Key state
  const [personalApiKey, setPersonalApiKey] = useState<string>(
    getPersonalGeminiApiKey
  );
  const [hasServerFallbackKey, setHasServerFallbackKey] =
    useState<boolean>(true);
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState<boolean>(false);
  const [apiKeyAlertReason, setApiKeyAlertReason] =
    useState<ApiKeyAlertReason | null>(null);

  const [sheetsUrl, setSheetsUrl] = useState<string>(loadStoredSheetsUrl);
  const [questionBank, setQuestionBank] =
    useState<QuestionRecord[]>(loadInitialBank);
  const [draftQuestions, setDraftQuestions] = useState<QuestionRecord[]>([]);
  const [searchTargetId, setSearchTargetId] = useState<string | null>(null);
  const [exportSelectedIds, setExportSelectedIds] = useState<string[]>(() =>
    loadInitialBank()
      .slice(0, 3)
      .map((q) => q.question_id)
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Authoritative Master Google Sheet sync state
  const [isSyncingSheet, setIsSyncingSheet] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const lastSyncTimestampRef = useRef<number>(0);

  const sheetsConnected = Boolean(sheetsUrl.trim());
  const hasPersonalKey = Boolean(personalApiKey.trim());

  // Check server health once on mount to detect whether a server fallback key exists
  useEffect(() => {
    void fetchServerHealth().then((info) => {
      setHasServerFallbackKey(Boolean(info.ok && info.hasServerFallbackKey));
    });
  }, []);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [isDark]);

  // Persist bank to the appropriate local storage slot (local bank vs. sheet cache)
  useEffect(() => {
    try {
      const storageKey = sheetsConnected
        ? STORAGE_SHEET_CACHE_KEY
        : STORAGE_BANK_KEY;
      localStorage.setItem(storageKey, JSON.stringify(questionBank));
    } catch {
      // Ignore storage quota errors
    }
  }, [questionBank, sheetsConnected]);

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', message: string) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), type, message });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 5000);
    },
    []
  );

  /**
   * Authoritative Master Sheet sync: replaces the in-app Question Bank with the exact live rows
   * from the connected Google Sheet so any row deleted or edited in Google Sheets reflects immediately.
   */
  const syncFromMasterSheet = useCallback(
    async (opts?: { silent?: boolean; urlOverride?: string }) => {
      const targetUrl = (opts?.urlOverride ?? sheetsUrl).trim();
      if (!targetUrl) return;
      if (syncInFlightRef.current) return;

      syncInFlightRef.current = true;
      setIsSyncingSheet(true);
      try {
        const remoteList = await fetchAllQuestionsFromSheet(targetUrl);
        const normalizedRemote = dedupeQuestionsById(remoteList);
        const remoteIdSet = new Set(
          normalizedRemote.map((q) => q.question_id.toUpperCase())
        );

        // Replace bank authoritatively — rows deleted in Google Sheet are removed here too
        setQuestionBank(normalizedRemote);

        // Prune deleted Question IDs from PDF export selection
        setExportSelectedIds((prev) =>
          prev.filter((id) => remoteIdSet.has(id.toUpperCase()))
        );

        try {
          localStorage.setItem(
            STORAGE_SHEET_CACHE_KEY,
            JSON.stringify(normalizedRemote)
          );
        } catch {
          // Ignore storage error
        }

        lastSyncTimestampRef.current = Date.now();
        setLastSyncedAt(new Date());
        setLastSyncError(null);

        if (!opts?.silent) {
          notify(
            'success',
            `Synced ${normalizedRemote.length} live row${
              normalizedRemote.length === 1 ? '' : 's'
            } from Master Google Sheet.`
          );
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to sync Master Google Sheet.';
        setLastSyncError(message);
        if (!opts?.silent) {
          notify('error', message);
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncingSheet(false);
      }
    },
    [sheetsUrl, notify]
  );

  // Immediately sync on mount/connect, on returning to tab, and automatically every 5 minutes
  useEffect(() => {
    const trimmed = sheetsUrl.trim();
    if (!trimmed) {
      setLastSyncedAt(null);
      setLastSyncError(null);
      return;
    }

    void syncFromMasterSheet({ silent: true, urlOverride: trimmed });

    const intervalId = window.setInterval(() => {
      void syncFromMasterSheet({ silent: true, urlOverride: trimmed });
    }, SHEET_AUTO_SYNC_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastSyncTimestampRef.current > FOCUS_SYNC_COOLDOWN_MS
      ) {
        void syncFromMasterSheet({ silent: true, urlOverride: trimmed });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [sheetsUrl, syncFromMasterSheet]);

  // Refresh Master Sheet automatically when switching to Master Bank / Search / Export if stale
  useEffect(() => {
    const trimmed = sheetsUrl.trim();
    if (!trimmed) return;
    if (
      (activeTab === 'bank' || activeTab === 'search' || activeTab === 'export') &&
      Date.now() - lastSyncTimestampRef.current > FOCUS_SYNC_COOLDOWN_MS
    ) {
      void syncFromMasterSheet({ silent: true, urlOverride: trimmed });
    }
  }, [activeTab, sheetsUrl, syncFromMasterSheet]);

  const handleSaveSheetsUrl = useCallback((url: string) => {
    const trimmed = url.trim();
    setSheetsUrl(trimmed);
    try {
      if (trimmed) {
        localStorage.setItem(STORAGE_SHEETS_URL_KEY, trimmed);
      } else {
        localStorage.setItem(STORAGE_SHEETS_URL_KEY, DISCONNECTED_SENTINEL);
        localStorage.removeItem(STORAGE_SHEET_CACHE_KEY);
      }
    } catch {
      // Ignore storage errors
    }

    if (!trimmed) {
      // Disconnected from Google Sheet: restore local bank cleanly
      const localRows = loadStoredLocalBank();
      setQuestionBank(localRows);
      setExportSelectedIds(localRows.slice(0, 3).map((q) => q.question_id));
      setLastSyncedAt(null);
      setLastSyncError(null);
      lastSyncTimestampRef.current = 0;
    } else {
      // Clear local seed rows immediately while waiting for the authoritative sheet response
      lastSyncTimestampRef.current = 0;
      setQuestionBank(loadStoredSheetCache());
    }
  }, []);

  const upsertQuestionsInBank = useCallback((incoming: QuestionRecord[]) => {
    setQuestionBank((prev) => {
      const map = new Map<string, QuestionRecord>();
      for (const q of prev) {
        map.set(q.question_id.toUpperCase(), q);
      }
      for (const q of incoming) {
        const clean = normalizeQuestionRecord(q);
        if (clean.question_id.trim()) {
          map.set(clean.question_id.toUpperCase(), clean);
        }
      }
      return Array.from(map.values());
    });
  }, []);

  const handleBulkUpdateBank = useCallback(
    (ids: string[], patch: BulkMetadataPatch) => {
      if (ids.length === 0) return;
      const safePatch: BulkMetadataPatch = { ...patch };
      if (!isAdmin) {
        delete safePatch.qa_status;
      }
      const updatedFields = Object.keys(safePatch).join(', ');
      if (!updatedFields) return;

      const targetSet = new Set(ids.map((id) => id.toUpperCase()));
      setQuestionBank((prev) =>
        prev.map((q) =>
          targetSet.has(q.question_id.toUpperCase())
            ? { ...q, ...safePatch }
            : q
        )
      );
      notify(
        'success',
        `Updated ${updatedFields} across ${ids.length} question${
          ids.length === 1 ? '' : 's'
        } in the Master Bank.`
      );
    },
    [notify, isAdmin]
  );

  const handleDeleteFromBank = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const targetSet = new Set(ids.map((id) => id.toUpperCase()));
      setQuestionBank((prev) =>
        prev.filter((q) => !targetSet.has(q.question_id.toUpperCase()))
      );
      setExportSelectedIds((prev) =>
        prev.filter((id) => !targetSet.has(id.toUpperCase()))
      );
      notify(
        'info',
        `Removed ${ids.length} question${ids.length === 1 ? '' : 's'} from view.`
      );
    },
    [notify]
  );

  const handleSendManyToExport = useCallback(
    (ids: string[]) => {
      const { expandedIds } = expandIdsWithChildren(ids, questionBank);
      setExportSelectedIds((prev) =>
        Array.from(new Set([...prev, ...expandedIds]))
      );
      setActiveTab('export');
    },
    [questionBank]
  );

  const handleViewQuestion = useCallback((questionId: string) => {
    setSearchTargetId(questionId);
    setActiveTab('search');
  }, []);

  const handleEditManyInWorkbench = useCallback(
    (incoming: QuestionRecord[]) => {
      if (incoming.length === 0) return;
      setDraftQuestions((prev) => {
        const incomingMap = new Map<string, QuestionRecord>();
        for (const q of incoming) {
          incomingMap.set(q.question_id.toUpperCase(), q);
        }
        const remaining = prev.filter(
          (item) => !incomingMap.has(item.question_id.toUpperCase())
        );
        return [...incoming, ...remaining];
      });
      setActiveTab('extract');
    },
    []
  );

  const handleEditInWorkbench = useCallback(
    (q: QuestionRecord) => {
      handleEditManyInWorkbench([q]);
    },
    [handleEditManyInWorkbench]
  );

  const handleSavePersonalKey = useCallback(
    (rawKey: string) => {
      const saved = savePersonalGeminiApiKey(rawKey);
      setPersonalApiKey(saved);
      setApiKeyAlertReason(null);
      notify(
        'success',
        'Personal Gemini API key saved locally. AI calls will now use your own quota (gemini-2.5-flash).'
      );
    },
    [notify]
  );

  const handleClearPersonalKey = useCallback(() => {
    clearPersonalGeminiApiKey();
    setPersonalApiKey('');
    notify('info', 'Cleared personal Gemini API key from this browser.');
  }, [notify]);

  const handlePromptApiKey = useCallback((reason?: ApiKeyAlertReason) => {
    setApiKeyAlertReason(reason ?? null);
    setIsApiKeyModalOpen(true);
  }, []);

  const handleLoginSuccess = useCallback(
    (user: TeamUser) => {
      saveStoredTeamUser(user);
      setCurrentUser(user);
      setActiveVertical(user.default_vertical);
      notify(
        'success',
        `Welcome, ${user.full_name} (${user.role}) — default vertical set to ${user.default_vertical}.`
      );
    },
    [notify]
  );

  const handleLogout = useCallback(() => {
    clearStoredTeamUser();
    setCurrentUser(null);
  }, []);

  if (!currentUser) {
    return (
      <>
        <TeamLoginScreen
          isDark={isDark}
          sheetsUrl={sheetsUrl}
          onToggleDark={() => setIsDark((prev) => !prev)}
          onLoginSuccess={handleLoginSuccess}
        />
        <AppUpdateNotifier />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col relative bg-[#faf9f6] dark:bg-[#111317] text-stone-900 dark:text-zinc-100 transition-colors print:block print:bg-white print:text-slate-900">
      {/* Subtle Full-Website Stellar Exam Prep Watermark */}
      <WebsiteBrandWatermark />

      {/* CLASSIC FULL-WIDTH TOP NAVIGATION BAR */}
      <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-[#161920]/95 backdrop-blur-xs border-b border-stone-200/90 dark:border-[#282d36]">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-4">
          {/* Left: Official Stellar Exam Prep Badge Logo + Bold Question Bank on the right */}
          <button
            type="button"
            onClick={() => setActiveTab('extract')}
            title="Stellar Exam Prep — Question Bank"
            className="flex items-center gap-3 text-left shrink-0 focus:outline-none group"
          >
            <StellarLogo
              variant="badge"
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full shrink-0 drop-shadow-xs transition-transform group-hover:scale-[1.03]"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-stone-900 dark:text-zinc-50 leading-tight whitespace-nowrap">
              Question Bank
            </span>
          </button>

          {/* Center: 4-Tab Classic Navigation */}
          <nav
            aria-label="Primary workspace tabs"
            className="flex items-center gap-1 p-1 rounded-xl bg-stone-100/90 dark:bg-[#111317] border border-stone-200/80 dark:border-[#282d36] overflow-x-auto max-w-full"
          >
            <button
              type="button"
              onClick={() => setActiveTab('extract')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'extract'
                  ? 'bg-white dark:bg-[#222731] text-[#1e3a5f] dark:text-zinc-50 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              1. PDF AI Upload
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'search'
                  ? 'bg-white dark:bg-[#222731] text-[#1e3a5f] dark:text-zinc-50 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              2. Search by ID
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'export'
                  ? 'bg-white dark:bg-[#222731] text-[#1e3a5f] dark:text-zinc-50 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              3. Export PDF
              {exportSelectedIds.length > 0 && (
                <span className="font-mono text-[11px] opacity-75">
                  ({exportSelectedIds.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('bank')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'bank'
                  ? 'bg-white dark:bg-[#222731] text-[#1e3a5f] dark:text-zinc-50 shadow-2xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Master Bank ({questionBank.length})
            </button>
          </nav>

          {/* Right: API Key Status Pill + Sync + Day/Night + Vertical Lead + Sheet Settings + Lock */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* Personal Gemini API Key Status Pill */}
            <button
              type="button"
              onClick={() => handlePromptApiKey()}
              title={
                hasPersonalKey
                  ? 'Using your personal Gemini API key (click to manage or switch)'
                  : 'Click to add your free personal Gemini API key from Google AI Studio'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap shrink-0 ${
                hasPersonalKey
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/90 dark:border-amber-700/80 hover:bg-amber-100/80 dark:hover:bg-amber-900/50'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{hasPersonalKey ? 'Using Personal Key' : 'API Key Required'}</span>
            </button>

            {sheetsConnected && (
              <button
                type="button"
                onClick={() => void syncFromMasterSheet({ silent: false })}
                disabled={isSyncingSheet}
                title={
                  lastSyncedAt
                    ? `Master Sheet auto-syncs every 5 min · Last synced ${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'Sync Master Google Sheet now'
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#1c2028] text-stone-700 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-[#252a35] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {isSyncingSheet ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1e3a5f] dark:text-[#7da5f2]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-[#7da5f2]" />
                )}
                <span className="hidden xl:inline">Sync</span>
              </button>
            )}

            {/* Day / Night Mode Button */}
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to Day Mode' : 'Switch to Night Mode'}
              title={isDark ? 'Switch to Day Mode' : 'Switch to Night Mode'}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#1c2028] text-stone-700 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-[#252a35] transition-colors whitespace-nowrap shrink-0"
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Day</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#1e3a5f]" />
                  <span className="hidden sm:inline">Night</span>
                </>
              )}
            </button>

            {/* Signed-In Team User Badge */}
            <div
              title={`Signed in as ${currentUser.full_name} (${currentUser.user_id}) · Role: ${currentUser.role} · Vertical: ${currentUser.default_vertical}`}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${
                isAdmin
                  ? 'bg-[#f0f4f8] dark:bg-[#1e2736] text-[#1e3a5f] dark:text-[#93b7fa] border-[#1e3a5f]/20 dark:border-[#3b6fd4]/40'
                  : 'bg-stone-100 dark:bg-[#1c2028] text-stone-800 dark:text-zinc-200 border-stone-200 dark:border-[#2c323d]'
              }`}
            >
              {isAdmin ? (
                <ShieldCheck className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-[#7da5f2] shrink-0" />
              ) : (
                <User className="w-3.5 h-3.5 text-stone-500 dark:text-zinc-400 shrink-0" />
              )}
              <span>
                {currentUser.full_name} &bull; {currentUser.role}
              </span>
            </div>

            {/* Settings / Connect Sheet API Button */}
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white border-[#1e3a5f] dark:border-[#3b6fd4]'
                  : sheetsConnected
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200/90 dark:border-emerald-800/80 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50'
                    : 'bg-white dark:bg-[#1c2028] text-stone-800 dark:text-zinc-200 border-stone-200 dark:border-[#2c323d] hover:bg-stone-50 dark:hover:bg-[#252a35]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {sheetsConnected ? 'Settings' : 'Connect Sheet'}
              </span>
            </button>

            {/* Logout Button */}
            <button
              type="button"
              onClick={handleLogout}
              title={`Logout (${currentUser.full_name})`}
              aria-label="Logout"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#1c2028] text-stone-700 dark:text-zinc-200 hover:text-rose-700 dark:hover:text-rose-300 hover:border-rose-200 dark:hover:border-rose-800/80 hover:bg-rose-50/70 dark:hover:bg-rose-950/30 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT VIEWPORT */}
      <main className="relative z-10 flex-1 w-full max-w-[1600px] mx-auto p-4 sm:p-5 print:max-w-none print:p-0">
        {activeTab === 'extract' && (
          <PdfExtractorWorkspace
            currentUser={currentUser}
            draftQuestions={draftQuestions}
            onChangeDrafts={setDraftQuestions}
            existingCount={questionBank.length}
            activeVertical={activeVertical}
            onChangeActiveVertical={setActiveVertical}
            sheetsUrl={sheetsUrl}
            personalApiKey={personalApiKey}
            hasServerFallbackKey={hasServerFallbackKey}
            onPromptApiKey={handlePromptApiKey}
            onOpenSettings={() => setActiveTab('settings')}
            onViewMasterBank={() => setActiveTab('bank')}
            onSaveToLocalBank={upsertQuestionsInBank}
            onAfterSheetUpload={() =>
              void syncFromMasterSheet({ silent: true })
            }
            onNotify={notify}
          />
        )}

        {activeTab === 'search' && (
          <QuestionSearchView
            questions={questionBank}
            sheetsUrl={sheetsUrl}
            initialQuestionId={searchTargetId}
            onUpsertQuestions={upsertQuestionsInBank}
            onSendManyToExport={handleSendManyToExport}
            onEditManyInWorkbench={handleEditManyInWorkbench}
            onNotify={notify}
          />
        )}

        {activeTab === 'export' && (
          <ExportPdfView
            questions={questionBank}
            selectedIds={exportSelectedIds}
            onChangeSelectedIds={setExportSelectedIds}
            sheetsUrl={sheetsUrl}
            isAdmin={isAdmin}
            onUpsertQuestions={upsertQuestionsInBank}
            onBulkUpdateQuestions={handleBulkUpdateBank}
            onNotify={notify}
          />
        )}

        {activeTab === 'bank' && (
          <MasterBankView
            questions={questionBank}
            sheetsUrl={sheetsUrl}
            isAdmin={isAdmin}
            isSyncingSheet={isSyncingSheet}
            lastSyncedAt={lastSyncedAt}
            lastSyncError={lastSyncError}
            onSyncNow={() => void syncFromMasterSheet({ silent: false })}
            onAfterSheetUpload={() =>
              void syncFromMasterSheet({ silent: true })
            }
            onBulkUpdateQuestions={handleBulkUpdateBank}
            onDeleteQuestions={handleDeleteFromBank}
            onViewQuestion={handleViewQuestion}
            onEditInWorkbench={handleEditInWorkbench}
            onSendManyToExport={handleSendManyToExport}
            onOpenSettings={() => setActiveTab('settings')}
            onNotify={notify}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            sheetsUrl={sheetsUrl}
            isSyncingSheet={isSyncingSheet}
            lastSyncedAt={lastSyncedAt}
            lastSyncError={lastSyncError}
            personalApiKey={personalApiKey}
            hasServerFallbackKey={hasServerFallbackKey}
            currentUser={currentUser}
            onSavePersonalApiKey={handleSavePersonalKey}
            onClearPersonalApiKey={handleClearPersonalKey}
            onLogout={handleLogout}
            onSaveSheetsUrl={handleSaveSheetsUrl}
            onSyncNow={(urlOverride) =>
              syncFromMasterSheet({ silent: false, urlOverride })
            }
            onNotify={notify}
          />
        )}
      </main>

      {/* Subtle Branded Footer */}
      <footer className="no-print relative z-10 border-t border-stone-200/70 dark:border-[#242932] bg-white/75 dark:bg-[#161920]/75 backdrop-blur-xs">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <StellarLogo variant="badge" className="w-5 h-5 rounded-full" />
            <span className="font-semibold text-stone-700 dark:text-zinc-200">
              Stellar Exam Prep
            </span>
            <span>·</span>
            <span>Internal Bilingual Question Bank CMS</span>
          </div>
          <span>A Complete Government Exam Preparation Platform</span>
        </div>
      </footer>

      {/* Branded Live Syncing Indicator */}
      {isSyncingSheet && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 left-5 z-40 bg-white dark:bg-[#1c2028] border border-stone-200 dark:border-[#2c323d] shadow-lg rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5"
        >
          <StellarProcessBadge size="sm" active />
          <div>
            <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100 leading-tight">
              Syncing Master Sheet...
            </p>
            <p className="text-[10px] text-stone-500 dark:text-zinc-400 leading-tight mt-0.5">
              Stellar Exam Prep Question Bank
            </p>
          </div>
        </div>
      )}

      {/* Quick Personal Gemini API Key Modal */}
      <ApiKeyModal
        isOpen={isApiKeyModalOpen}
        currentKey={personalApiKey}
        hasServerFallbackKey={hasServerFallbackKey}
        alertReason={apiKeyAlertReason}
        onSaveKey={handleSavePersonalKey}
        onClearKey={handleClearPersonalKey}
        onClose={() => {
          setIsApiKeyModalOpen(false);
          setApiKeyAlertReason(null);
        }}
      />

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 max-w-md bg-white dark:bg-[#1c2028] border border-stone-200 dark:border-[#2c323d] shadow-lg rounded-xl px-4 py-3 flex items-start gap-3"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          {toast.type === 'info' && (
            <Info className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2] shrink-0 mt-0.5" />
          )}
          <p className="text-xs font-medium text-stone-800 dark:text-zinc-100 leading-relaxed flex-1">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* Non-intrusive bottom-right update banner for new Vercel deployments */}
      <AppUpdateNotifier liftAboveToast={Boolean(toast)} />
    </div>
  );
}
