import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  AUTHOR_OPTIONS,
  DIFFICULTY_OPTIONS,
  EXAM_STAGE_OPTIONS,
  EXAM_VERTICALS,
  QA_STATUS_OPTIONS,
  QUESTION_COLUMNS,
  QUESTION_TYPE_OPTIONS,
  SUBJECT_OPTIONS,
  TARGET_EXAMS_OPTIONS,
  USAGE_CHANNEL_OPTIONS,
} from '../types/question';
import { TeamUser } from '../types/auth';
import { testSheetsConnection } from '../services/api';
import { DEFAULT_MASTER_SHEETS_URL } from '../config/sheets';

interface SettingsViewProps {
  sheetsUrl: string;
  isSyncingSheet: boolean;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  personalApiKey: string;
  hasServerFallbackKey: boolean;
  currentUser: TeamUser;
  onSavePersonalApiKey: (key: string) => void;
  onClearPersonalApiKey: () => void;
  onLogout: () => void;
  onSaveSheetsUrl: (url: string) => void;
  onSyncNow: (urlOverride?: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const APPS_SCRIPT_TEMPLATE = `const SHEET_NAME = 'QuestionBank';
const HEADERS = ${JSON.stringify(QUESTION_COLUMNS)};

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  const sheet = getOrCreateSheet();
  const values = sheet.getDataRange().getValues();
  const headers = values[0] || HEADERS;

  if (action === 'ping') {
    return jsonOut({
      success: true,
      message: 'Connected to QuestionBank sheet',
      totalRows: Math.max(0, values.length - 1),
    });
  }

  if (action === 'getById') {
    const targetId = String((e.parameter && e.parameter.id) || '').trim().toLowerCase();
    const rowToObj = (row) => {
      const obj = {};
      headers.forEach((h, idx) => (obj[h] = row[idx] !== undefined ? String(row[idx]) : ''));
      return obj;
    };
    const isChildMatch = (obj, mainIdLower) => {
      const qid = String(obj.question_id || '').trim().toLowerCase();
      const pid = String(obj.parent_id || '').trim().toLowerCase();
      if (!qid || qid === mainIdLower) return false;
      if (pid === mainIdLower) return true;
      if (!pid && qid.indexOf(mainIdLower) === 0) {
        const suffix = qid.slice(mainIdLower.length);
        return /^([_-]?q|[_-]?c|\\.)\\d+[a-z]?$/i.test(suffix);
      }
      return false;
    };

    let mainObj = null;
    const allObjs = [];
    for (let i = 1; i < values.length; i++) {
      const obj = rowToObj(values[i]);
      if (!obj.question_id) continue;
      allObjs.push(obj);
      if (String(obj.question_id).trim().toLowerCase() === targetId) {
        mainObj = obj;
      }
    }

    if (mainObj) {
      const children = allObjs.filter((o) => isChildMatch(o, targetId));
      let parent = null;
      const parentIdLower = String(mainObj.parent_id || '').trim().toLowerCase();
      if (parentIdLower) {
        parent = allObjs.find((o) => String(o.question_id).trim().toLowerCase() === parentIdLower) || null;
      }
      return jsonOut({ success: true, question: mainObj, children: children, parent: parent });
    }
    return jsonOut({ success: false, question: null, children: [], error: 'Question ID not found' });
  }

  if (action === 'listAll') {
    const rows = [];
    for (let i = 1; i < values.length; i++) {
      const obj = {};
      headers.forEach((h, idx) => (obj[h] = values[i][idx] !== undefined ? String(values[i][idx]) : ''));
      if (obj.question_id) rows.push(obj);
    }
    return jsonOut({ success: true, questions: rows });
  }

  return jsonOut({ success: false, error: 'Unknown action' });
}

function doPost(e) {
  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (payload.action === 'login') {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const usersSheet = ss.getSheetByName('Users');
    if (!usersSheet) {
      return jsonOut({ success: false, error: 'Users sheet tab not found.' });
    }
    const rows = usersSheet.getDataRange().getValues();
    const userHeaders = (rows[0] || []).map((h) => String(h).trim().toLowerCase());
    const idxId = userHeaders.indexOf('user_id');
    const idxPwd = userHeaders.indexOf('password');
    const idxName = userHeaders.indexOf('full_name');
    const idxRole = userHeaders.indexOf('role');
    const idxVert = userHeaders.indexOf('default_vertical');
    const inputId = String(payload.user_id || '').trim().toLowerCase();
    const inputPwd = String(payload.password || '');
    for (let i = 1; i < rows.length; i++) {
      const rId = String(rows[i][idxId] || '').trim().toLowerCase();
      const rPwd = String(rows[i][idxPwd] || '');
      if (rId && rId === inputId && rPwd === inputPwd) {
        return jsonOut({
          success: true,
          user: {
            user_id: String(rows[i][idxId] || '').trim(),
            full_name: String(rows[i][idxName] || '').trim(),
            role: String(rows[i][idxRole] || 'SME').trim(),
            default_vertical: String(rows[i][idxVert] || 'Banking').trim(),
          },
        });
      }
    }
    return jsonOut({ success: false, error: 'Invalid User ID or Password.' });
  }
  if (payload.action === 'addQuestions' && Array.isArray(payload.questions)) {
    const sheet = getOrCreateSheet();
    const values = sheet.getDataRange().getValues();
    const activeHeaders = values.length > 0 && values[0].length > 0 ? values[0] : HEADERS;
    const rowsToAdd = payload.questions.map((q) =>
      activeHeaders.map((col) => (q[col] !== undefined && q[col] !== null ? String(q[col]) : ''))
    );
    if (rowsToAdd.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, activeHeaders.length).setValues(rowsToAdd);
    }
    return jsonOut({
      success: true,
      added: rowsToAdd.length,
      message: 'Added ' + rowsToAdd.length + ' question(s) to Google Sheet.',
    });
  }
  return jsonOut({ success: false, error: 'Unsupported POST action' });
}`;

const DROPDOWN_REFERENCE: { column: string; values: readonly string[] }[] = [
  { column: 'exam_vertical', values: EXAM_VERTICALS.map((v) => v.name) },
  { column: 'target_exams', values: TARGET_EXAMS_OPTIONS },
  { column: 'exam_stage', values: EXAM_STAGE_OPTIONS },
  { column: 'subject', values: SUBJECT_OPTIONS },
  { column: 'difficulty', values: DIFFICULTY_OPTIONS },
  { column: 'question_type', values: QUESTION_TYPE_OPTIONS },
  { column: 'usage_channel', values: USAGE_CHANNEL_OPTIONS },
  { column: 'author', values: AUTHOR_OPTIONS },
  { column: 'qa_status', values: QA_STATUS_OPTIONS },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  sheetsUrl,
  isSyncingSheet,
  lastSyncedAt,
  lastSyncError,
  personalApiKey,
  hasServerFallbackKey,
  currentUser,
  onSavePersonalApiKey,
  onClearPersonalApiKey,
  onLogout,
  onSaveSheetsUrl,
  onSyncNow,
  onNotify,
}) => {
  const [urlDraft, setUrlDraft] = useState<string>(sheetsUrl);
  const [apiKeyDraft, setApiKeyDraft] = useState<string>(personalApiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setUrlDraft(sheetsUrl);
  }, [sheetsUrl]);

  useEffect(() => {
    setApiKeyDraft(personalApiKey);
  }, [personalApiKey]);

  const handleSaveApiKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) {
      onNotify('error', 'Paste your Gemini API key (starts with AIza...) before saving.');
      return;
    }
    if (trimmed.length < 20) {
      onNotify('error', 'That API key looks too short. Paste the full key from Google AI Studio.');
      return;
    }
    onSavePersonalApiKey(trimmed);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlDraft.trim();
    if (trimmed && !trimmed.startsWith('https://script.google.com/macros/')) {
      onNotify(
        'error',
        'Please enter a valid Google Apps Script Web App URL starting with https://script.google.com/macros/'
      );
      return;
    }
    onSaveSheetsUrl(trimmed);
    setTestResult(null);
    onNotify(
      'success',
      trimmed
        ? 'Google Sheet URL saved. Auto-sync every 5 minutes is now active.'
        : 'Cleared Google Sheet URL.'
    );
  };

  const handleTest = async () => {
    const target = urlDraft.trim();
    if (!target) {
      onNotify('error', 'Paste your Google Apps Script Web App URL first.');
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testSheetsConnection(target);
      onSaveSheetsUrl(target);
      const detail =
        res.rowCount !== undefined
          ? `${res.message} (${res.rowCount} rows in sheet)`
          : res.message;
      setTestResult({ ok: true, message: detail });
      onNotify('success', detail);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Connection test failed.';
      setTestResult({ ok: false, message: msg });
      onNotify('error', msg);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSyncAll = async () => {
    const target = urlDraft.trim();
    if (!target) {
      onNotify('error', 'Save a Google Apps Script Web App URL first.');
      return;
    }
    if (target !== sheetsUrl) {
      onSaveSheetsUrl(target);
    }
    await onSyncNow(target);
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedCode(true);
      onNotify('success', 'Copied header-aware Google Apps Script template.');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onNotify('error', 'Unable to copy to clipboard.');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Personal Gemini API Key (BYOK) Card */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2]" />
              Personal Gemini API Key (BYOK)
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1 leading-relaxed">
              Each team member (Sachin, Amit, Manoj, or SMEs) can save their own free Google AI Studio key in this browser so everyone gets an independent quota for PDF extraction, translation, and SVG chart generation.
            </p>
          </div>
          <div className="shrink-0">
            {personalApiKey.trim() ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Using Personal Key
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/80">
                <AlertTriangle className="w-3.5 h-3.5" />
                API Key Required
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveApiKeySubmit} className="space-y-3">
          <div>
            <label
              htmlFor="settings-gemini-key-input"
              className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1.5"
            >
              Your Personal Gemini API Key
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="settings-gemini-key-input"
                type={showApiKey ? 'text' : 'password'}
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                spellCheck={false}
                className="w-full pl-10 pr-10 py-2.5 text-sm font-mono bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def]"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((prev) => !prev)}
                aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1.5">
              Saved locally in <code className="font-mono">localStorage</code> (<code className="font-mono">user_gemini_api_key</code>) and prioritized automatically with <code className="font-mono">gemini-2.5-flash</code>.
              {!personalApiKey.trim() && hasServerFallbackKey && (
                <span> A shared default fallback key is active until you save your own key.</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors whitespace-nowrap"
            >
              Save Key
            </button>

            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1e3a5f] dark:text-[#8eb3f8] bg-[#f5f3ef] dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-xl hover:bg-stone-200/70 dark:hover:bg-[#2a303c] transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Get Free Gemini API Key from Google AI Studio
            </a>

            {personalApiKey.trim() && (
              <button
                type="button"
                onClick={() => {
                  setApiKeyDraft('');
                  onClearPersonalApiKey();
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors whitespace-nowrap ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Key
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Signed-In Team Member Session Card */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-stone-900 dark:text-zinc-50 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1e3a5f] dark:text-[#7da5f2]" />
            Team Account &amp; Permissions
          </h2>
          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
            Signed in as{' '}
            <strong className="font-semibold text-stone-800 dark:text-zinc-200">
              {currentUser.full_name}
            </strong>{' '}
            (<code className="font-mono">{currentUser.user_id}</code>) · Role:{' '}
            <strong className="font-semibold text-stone-800 dark:text-zinc-200">
              {currentUser.role}
            </strong>{' '}
            · Default Vertical:{' '}
            <strong className="font-semibold text-stone-800 dark:text-zinc-200">
              {currentUser.default_vertical}
            </strong>
            .{' '}
            {currentUser.role === 'Admin'
              ? 'You can approve questions and publish them to the Master Sheet.'
              : 'Questions you create are automatically stamped with your name and saved as Draft for Admin review.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 rounded-xl hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          Logout
        </button>
      </section>

      {/* Google Sheet API Connection Card */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50">
              Google Sheet API Connection
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1 leading-relaxed">
              Your shared Master Google Sheet is pre-attached for everyone who opens this app. Any question uploaded by you or anyone you share this link with saves straight to this sheet and auto-syncs every{' '}
              <strong className="font-semibold text-stone-700 dark:text-zinc-200">
                5 minutes
              </strong>{' '}
              (and whenever you return to the tab).
            </p>
          </div>
          {sheetsUrl.trim() && (
            <div className="text-right text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums shrink-0">
              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                {sheetsUrl.trim() === DEFAULT_MASTER_SHEETS_URL
                  ? 'Shared Master Sheet Attached'
                  : 'Custom Sheet Connected'}
              </div>
              {lastSyncedAt && (
                <div>
                  Last synced{' '}
                  {lastSyncedAt.toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label
              htmlFor="sheets-url-input"
              className="block text-xs font-medium text-stone-700 dark:text-zinc-300 mb-1.5"
            >
              Google Apps Script Web App URL
            </label>
            <div className="relative">
              <Link2 className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="sheets-url-input"
                type="url"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/20 focus:border-[#1e3a5f] dark:focus:border-[#5b8def]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] transition-colors whitespace-nowrap"
            >
              Save Connection URL
            </button>

            <button
              type="button"
              onClick={handleTest}
              disabled={isTesting || !urlDraft.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-800 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-300 dark:border-[#323946] rounded-xl hover:bg-stone-50 dark:hover:bg-[#2a303c] disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              {isTesting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Test Connection
            </button>

            <button
              type="button"
              onClick={handleSyncAll}
              disabled={isSyncingSheet || !urlDraft.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-800 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-300 dark:border-[#323946] rounded-xl hover:bg-stone-50 dark:hover:bg-[#2a303c] disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              {isSyncingSheet ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Sync Master Sheet Now
            </button>

            {sheetsUrl.trim() !== DEFAULT_MASTER_SHEETS_URL && (
              <button
                type="button"
                onClick={() => {
                  setUrlDraft(DEFAULT_MASTER_SHEETS_URL);
                  onSaveSheetsUrl(DEFAULT_MASTER_SHEETS_URL);
                  setTestResult(null);
                  onNotify('success', 'Restored default shared Master Google Sheet.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1e3a5f] dark:text-[#7da5f2] bg-[#f5f3ef] dark:bg-[#222731] border border-stone-200 dark:border-[#323946] rounded-xl hover:bg-stone-200/70 dark:hover:bg-[#2a303c] transition-colors whitespace-nowrap"
              >
                Restore Shared Master Sheet
              </button>
            )}

            {sheetsUrl && (
              <button
                type="button"
                onClick={() => {
                  setUrlDraft('');
                  onSaveSheetsUrl('');
                  setTestResult(null);
                  onNotify('info', 'Disconnected Google Sheet URL.');
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors whitespace-nowrap ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>
        </form>

        {lastSyncError && (
          <div className="px-3.5 py-2.5 rounded-xl border text-xs font-medium bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300">
            Last auto-sync failed: {lastSyncError}
          </div>
        )}

        {testResult && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
              testResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
            }`}
          >
            {testResult.message}
          </div>
        )}
      </section>

      {/* Master Dropdown Validation Contract */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50">
            Google Sheet Master Dropdown Validation Rules
          </h2>
          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1">
            AI PDF extraction, inline editors, and bulk updates strictly enforce these exact values so Google Sheets never flags a Data Validation error on upload. Question IDs use letters and numbers only (no symbols).
          </p>
        </div>

        <div className="border border-stone-200/90 dark:border-[#282d36] rounded-xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#f5f3ef] dark:bg-[#13161b] border-b border-stone-200 dark:border-[#282d36] text-stone-600 dark:text-zinc-400 font-semibold">
              <tr>
                <th className="py-2.5 px-4 w-44">Sheet Column</th>
                <th className="py-2.5 px-4">Allowed Exact Values</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-[#242932] text-stone-700 dark:text-zinc-300">
              {DROPDOWN_REFERENCE.map((row) => (
                <tr key={row.column}>
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#1e3a5f] dark:text-[#7da5f2] align-top">
                    {row.column}
                  </td>
                  <td className="py-2.5 px-4 leading-relaxed">
                    {row.values.join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <p className="text-xs font-semibold text-stone-700 dark:text-zinc-300 mb-2">
            Supported Header Columns ({QUESTION_COLUMNS.length})
          </p>
          <div className="p-3.5 bg-[#f5f3ef] dark:bg-[#13161b] border border-stone-200/90 dark:border-[#282d36] rounded-xl font-mono text-[11px] leading-relaxed text-stone-700 dark:text-zinc-300 break-words">
            {QUESTION_COLUMNS.join(', ')}
          </div>
        </div>
      </section>

      {/* Ready-to-Deploy Google Apps Script Backend */}
      <section className="bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-50">
              Google Apps Script Reference (Code.gs)
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
              Reads your sheet&apos;s Row 1 headers automatically and supports alphanumeric Comp Main/Child IDs (e.g. <code className="font-mono">BNKDI0003</code> &amp; <code className="font-mono">BNKDI0003Q1</code>).
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyScript}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-zinc-200 bg-white dark:bg-[#222731] border border-stone-300 dark:border-[#323946] rounded-lg hover:bg-stone-50 dark:hover:bg-[#2a303c] whitespace-nowrap shrink-0"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Code.gs
              </>
            )}
          </button>
        </div>

        <pre className="p-4 rounded-xl bg-[#111317] text-zinc-100 text-[11px] font-mono overflow-x-auto max-h-72 leading-relaxed border border-[#282d36]">
          <code>{APPS_SCRIPT_TEMPLATE}</code>
        </pre>
      </section>
    </div>
  );
};
