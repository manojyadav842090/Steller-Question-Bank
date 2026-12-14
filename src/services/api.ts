import {
  cleanPlainExamText,
  coerceVertical,
  EXAM_VERTICAL_OPTIONS,
  ExamVerticalName,
  normalizeQuestionRecord,
  QuestionRecord,
  toSheetPayload,
} from '../types/question';
import { TeamUser, UserRole } from '../types/auth';
import { DEFAULT_MASTER_SHEETS_URL } from '../config/sheets';
import {
  RenderedPdfPageImage,
  renderPdfToUploadBatches,
} from '../utils/pdfPageHelper';

export type GeminiErrorCode =
  | 'API_KEY_REQUIRED'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'SERVICE_BUSY'
  | 'JSON_PARSE_ERROR'
  | 'MAX_TOKENS'
  | 'NETWORK_ERROR'
  | string;

export class GeminiApiError extends Error {
  status: number;
  code?: GeminiErrorCode;

  constructor(message: string, status: number, code?: GeminiErrorCode) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
  }
}

export const USER_GEMINI_API_KEY_STORAGE = 'user_gemini_api_key';

export function getPersonalGeminiApiKey(): string {
  try {
    return (localStorage.getItem(USER_GEMINI_API_KEY_STORAGE) || '')
      .replace(/[\r\n\t]+/g, '')
      .trim();
  } catch {
    return '';
  }
}

export function savePersonalGeminiApiKey(key: string): string {
  const trimmed = key.replace(/[\r\n\t]+/g, '').trim();
  try {
    if (trimmed) {
      localStorage.setItem(USER_GEMINI_API_KEY_STORAGE, trimmed);
    } else {
      localStorage.removeItem(USER_GEMINI_API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage errors
  }
  return trimmed;
}

export function clearPersonalGeminiApiKey(): void {
  try {
    localStorage.removeItem(USER_GEMINI_API_KEY_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

function buildGeminiHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const personalKey = getPersonalGeminiApiKey();
  if (personalKey) {
    headers['X-User-Gemini-Key'] = personalKey;
  }
  return headers;
}

function isHtmlPayload(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return lower.startsWith('<!doctype html') || lower.startsWith('<html');
}

async function parseBackendGeminiResponse(
  response: Response,
  actionLabel: string
): Promise<Record<string, unknown>> {
  const rawText = await response.text();
  let payload: Record<string, unknown> = {};

  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      if (response.status === 413) {
        throw new GeminiApiError(
          `File is too large for the server upload limit during ${actionLabel} (HTTP 413). Automatically splitting into smaller page batches...`,
          413,
          'PAYLOAD_TOO_LARGE'
        );
      }
      if (
        response.status === 504 ||
        /FUNCTION_INVOCATION_TIMEOUT|GATEWAY_TIMEOUT|timed out/i.test(rawText)
      ) {
        throw new GeminiApiError(
          `Server request timed out during ${actionLabel} (HTTP 504). Automatically retrying in smaller page batches...`,
          504,
          'TIMEOUT'
        );
      }
      if (response.status === 404 || isHtmlPayload(rawText)) {
        throw new GeminiApiError(
          `Backend Gemini API endpoint is unavailable for ${actionLabel} (HTTP ${response.status} ${response.statusText || 'Not Found'}). Please ensure the latest deployment with /api serverless routes is live.`,
          response.status || 502,
          'SERVER_UNAVAILABLE'
        );
      }
      if (!response.ok) {
        throw new GeminiApiError(
          `${actionLabel} failed (HTTP ${response.status} ${response.statusText}): ${rawText.trim().slice(0, 200)}`,
          response.status
        );
      }
      throw new GeminiApiError(
        `Invalid non-JSON response during ${actionLabel} (HTTP ${response.status}): ${rawText.trim().slice(0, 180)}`,
        502,
        'JSON_PARSE_ERROR'
      );
    }
  }

  if (!response.ok) {
    if (response.status === 404 && !payload.error) {
      throw new GeminiApiError(
        `Backend Gemini API endpoint not found for ${actionLabel} (HTTP 404). Please ensure the app server is running.`,
        404,
        'SERVER_UNAVAILABLE'
      );
    }
    const exactMessage =
      (typeof payload.error === 'string' && payload.error.trim()) ||
      (typeof payload.message === 'string' && payload.message.trim()) ||
      `${actionLabel} failed (HTTP ${response.status} ${response.statusText || 'Error'})`;
    throw new GeminiApiError(
      exactMessage,
      response.status,
      typeof payload.code === 'string' ? payload.code : undefined
    );
  }

  return payload;
}

export async function fetchServerHealth(): Promise<{
  ok: boolean;
  hasServerFallbackKey: boolean;
  model?: string;
}> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, hasServerFallbackKey: false };
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { ok: false, hasServerFallbackKey: false };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      hasServerFallbackKey?: boolean;
      model?: string;
    };
    return {
      ok: Boolean(data.ok),
      hasServerFallbackKey: Boolean(data.hasServerFallbackKey),
      model: data.model,
    };
  } catch {
    return { ok: false, hasServerFallbackKey: false };
  }
}

function parseAppsScriptJsonResponse(
  rawText: string,
  httpStatus: number
): Record<string, unknown> {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    if (httpStatus >= 200 && httpStatus < 300) {
      return { success: true };
    }
    throw new Error(
      `Google Apps Script returned an empty response (HTTP ${httpStatus}).`
    );
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
    return { success: true, data: parsed };
  } catch {
    if (
      trimmed.toLowerCase().includes('<!doctype html') ||
      trimmed.toLowerCase().includes('<html')
    ) {
      throw new Error(
        `Google Apps Script returned an HTML error page (HTTP ${httpStatus}). Ensure the Web App is deployed with access set to "Anyone" and handles this action.`
      );
    }
    throw new Error(
      `Unexpected non-JSON response from Google Apps Script (HTTP ${httpStatus}): ${trimmed.slice(0, 180)}`
    );
  }
}

/**
 * Sends a CORS-safe POST request to Google Apps Script using `text/plain;charset=utf-8`
 * and `JSON.stringify(payload)` so browsers skip CORS preflight blocks.
 * If direct browser fetch fails due to strict iframe network policies, falls back to
 * `/api/sheets/proxy` (when running with the full-stack server).
 */
async function postToAppsScript(
  scriptUrl: string,
  bodyPayload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const targetUrl = (scriptUrl || '').trim() || DEFAULT_MASTER_SHEETS_URL;

  try {
    const directRes = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(bodyPayload),
      redirect: 'follow',
    });

    const text = await directRes.text();
    const parsed = parseAppsScriptJsonResponse(text, directRes.status);

    if (!directRes.ok) {
      const errMsg =
        (typeof parsed.error === 'string' && parsed.error) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        `Google Apps Script request failed (HTTP ${directRes.status} ${directRes.statusText}).`;
      throw new Error(errMsg);
    }

    return parsed;
  } catch (directErr: unknown) {
    const isNetworkOrCorsFailure =
      directErr instanceof TypeError ||
      (directErr instanceof Error &&
        /failed to fetch|networkerror|load failed|cors/i.test(directErr.message));

    if (!isNetworkOrCorsFailure) {
      throw directErr;
    }

    const proxyRes = await fetch('/api/sheets/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptUrl: targetUrl,
        method: 'POST',
        body: bodyPayload,
      }),
    });

    const proxyPayload = await proxyRes.json().catch(() => ({}));
    if (!proxyRes.ok) {
      throw new Error(
        proxyPayload.error ||
          (directErr instanceof Error ? directErr.message : '') ||
          `Google Apps Script request failed (HTTP ${proxyRes.status}).`
      );
    }

    const data = proxyPayload.data;
    if (data && typeof data === 'object') {
      return data as Record<string, unknown>;
    }
    return { success: true, data };
  }
}

/**
 * Sends a direct GET request to Google Apps Script (so static Vercel builds work natively),
 * falling back to `/api/sheets/proxy` only if a strict browser/iframe network error occurs.
 */
async function getFromAppsScript(
  scriptUrl: string,
  queryParams: Record<string, string>
): Promise<unknown> {
  const baseUrl = (scriptUrl || '').trim() || DEFAULT_MASTER_SHEETS_URL;
  let targetUrl: URL;
  try {
    targetUrl = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid Google Apps Script URL: "${baseUrl}"`);
  }

  for (const [k, v] of Object.entries(queryParams)) {
    targetUrl.searchParams.set(k, v);
  }

  try {
    const directRes = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
    });

    const text = await directRes.text();
    const trimmed = text.trim();

    if (!directRes.ok) {
      throw new Error(
        `Google Apps Script GET failed (HTTP ${directRes.status} ${directRes.statusText}): ${trimmed.slice(0, 180)}`
      );
    }

    if (!trimmed) return {};
    try {
      return JSON.parse(trimmed);
    } catch {
      if (isHtmlPayload(trimmed)) {
        throw new Error(
          `Google Apps Script returned HTML instead of JSON (HTTP ${directRes.status}). Ensure Web App access is set to "Anyone".`
        );
      }
      throw new Error(
        `Unexpected non-JSON response from Google Apps Script: ${trimmed.slice(0, 180)}`
      );
    }
  } catch (directErr: unknown) {
    const isNetworkOrCorsFailure =
      directErr instanceof TypeError ||
      (directErr instanceof Error &&
        /failed to fetch|networkerror|load failed|cors/i.test(directErr.message));

    if (!isNetworkOrCorsFailure) {
      throw directErr;
    }

    const proxyRes = await fetch('/api/sheets/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptUrl: baseUrl,
        method: 'GET',
        queryParams,
      }),
    });

    const proxyPayload = await proxyRes.json().catch(() => ({}));
    if (!proxyRes.ok) {
      throw new Error(
        proxyPayload.error ||
          (directErr instanceof Error ? directErr.message : '') ||
          `Failed to query Google Sheet (HTTP ${proxyRes.status}).`
      );
    }

    return proxyPayload.data;
  }
}

function normalizeTeamVertical(raw: unknown): ExamVerticalName {
  const coerced = coerceVertical(String(raw ?? '').trim());
  if ((EXAM_VERTICAL_OPTIONS as readonly string[]).includes(coerced)) {
    return coerced as ExamVerticalName;
  }
  return 'Banking';
}

export async function loginTeamMember(
  userId: string,
  password: string,
  scriptUrl?: string
): Promise<TeamUser> {
  const cleanUserId = userId.trim();
  const cleanPassword = password;

  if (!cleanUserId) {
    throw new Error('Please enter your User ID.');
  }
  if (!cleanPassword) {
    throw new Error('Please enter your Password.');
  }

  const data = await postToAppsScript(scriptUrl || DEFAULT_MASTER_SHEETS_URL, {
    action: 'login',
    user_id: cleanUserId,
    password: cleanPassword,
  });

  if (
    data.success === false ||
    data.ok === false ||
    data.status === 'error' ||
    (typeof data.error === 'string' && data.error.trim().length > 0)
  ) {
    throw new Error(
      String(data.error || data.message || 'Invalid User ID or Password.')
    );
  }

  const rawProfile =
    (data.user && typeof data.user === 'object'
      ? (data.user as Record<string, unknown>)
      : null) ||
    (data.profile && typeof data.profile === 'object'
      ? (data.profile as Record<string, unknown>)
      : null) ||
    (data.data && typeof data.data === 'object'
      ? (data.data as Record<string, unknown>)
      : null) ||
    data;

  const hasExplicitSuccess =
    data.success === true ||
    data.ok === true ||
    data.status === 'success' ||
    data.authenticated === true;

  const hasProfileFields = Boolean(
    rawProfile.user_id ||
      rawProfile.userId ||
      rawProfile.full_name ||
      rawProfile.fullName ||
      rawProfile.name ||
      rawProfile.role
  );

  if (!hasExplicitSuccess && !hasProfileFields) {
    throw new Error(
      String(
        data.message ||
          'Invalid User ID or Password. Please check your credentials.'
      )
    );
  }

  const resolvedUserId = String(
    rawProfile.user_id || rawProfile.userId || rawProfile.id || cleanUserId
  ).trim();
  const resolvedFullName = String(
    rawProfile.full_name ||
      rawProfile.fullName ||
      rawProfile.name ||
      rawProfile.author ||
      resolvedUserId
  ).trim();
  const rawRole = String(rawProfile.role || 'SME').trim().toLowerCase();
  const resolvedRole: UserRole = rawRole === 'admin' ? 'Admin' : 'SME';
  const resolvedVertical = normalizeTeamVertical(
    rawProfile.default_vertical ||
      rawProfile.defaultVertical ||
      rawProfile.vertical ||
      'Banking'
  );

  return {
    user_id: resolvedUserId,
    full_name: resolvedFullName,
    role: resolvedRole,
    default_vertical: resolvedVertical,
  };
}

export interface ExtractPdfParams {
  pdfBase64: string;
  pdfFile?: File;
  pageImages?: RenderedPdfPageImage[];
  fileName: string;
  defaultVertical: string;
  defaultTargetExam?: string;
  defaultStage: string;
  defaultAuthor: string;
  defaultSubject?: string;
  defaultUsageChannel?: string;
  idPrefix: string;
  startSequence: number;
  instructions?: string;
  autoGenerateCharts?: boolean;
  onBatchProgress?: (batchIndex: number, totalBatches: number) => void;
}

export interface GenerateChartParams {
  questionId?: string;
  questionEn?: string;
  questionHi?: string;
  subject?: string;
  topic?: string;
  visualHint?: string;
  preferredType?: 'auto' | 'svg' | 'table';
  pdfBase64?: string;
  croppedImageBase64?: string;
}

export interface GenerateChartResult {
  markup: string;
  chartType: string;
  summary: string;
  charCount: number;
}

export interface FixQuestionParams {
  question: QuestionRecord;
  issues: string[];
  parentContext?: string;
  defaultVertical?: string;
  defaultStage?: string;
}

export interface FixQuestionResult {
  patch: Partial<QuestionRecord>;
  summary: string;
}

function isTransientRetryableError(err: unknown): boolean {
  if (!(err instanceof GeminiApiError)) return false;
  return (
    err.status === 503 ||
    err.status === 504 ||
    err.code === 'SERVICE_BUSY' ||
    err.code === 'TIMEOUT' ||
    err.code === 'NETWORK_ERROR'
  );
}

async function withTransientRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastErr = err;
      if (!isTransientRetryableError(err) || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = attempt === 1 ? 1500 : 3000;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

async function postExtractPdfRequest(
  payloadBody: Record<string, unknown>,
  maxAttempts = 2
): Promise<QuestionRecord[]> {
  return withTransientRetry(async () => {
    let response: Response;
    try {
      response = await fetch('/api/gemini/extract-pdf', {
        method: 'POST',
        headers: buildGeminiHeaders(),
        body: JSON.stringify(payloadBody),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new GeminiApiError(
        `Network error reaching /api/gemini/extract-pdf: ${msg}`,
        0,
        'NETWORK_ERROR'
      );
    }

    const payload = await parseBackendGeminiResponse(response, 'PDF extraction');
    const rawQuestions = Array.isArray(payload.questions) ? payload.questions : [];
    return rawQuestions.map((item: Record<string, unknown>) =>
      normalizeQuestionRecord(item)
    );
  }, maxAttempts);
}

// Keep raw JSON request safely below Vercel's 4.5 MB serverless body limit (~3.4 MB base64 ≈ 2.5 MB PDF)
const VERCEL_SAFE_BASE64_LIMIT = 3_400_000;

export async function extractQuestionsFromPdf(
  params: ExtractPdfParams
): Promise<QuestionRecord[]> {
  const { pdfFile, onBatchProgress, ...serializable } = params;

  const runChunkedPageExtraction = async (
    maxPagesPerBatch = 3
  ): Promise<QuestionRecord[]> => {
    if (!pdfFile) {
      throw new GeminiApiError(
        'PDF is too large for a single request. Please split the PDF into smaller page batches.',
        413,
        'PAYLOAD_TOO_LARGE'
      );
    }
    const batches = await renderPdfToUploadBatches(
      pdfFile,
      2_200_000,
      maxPagesPerBatch
    );
    const allExtracted: QuestionRecord[] = [];
    let runningSeq = Math.max(1, Math.floor(params.startSequence || 1));

    for (let i = 0; i < batches.length; i++) {
      onBatchProgress?.(i + 1, batches.length);
      const batchQuestions = await postExtractPdfRequest(
        {
          ...serializable,
          pdfBase64: '',
          pageImages: batches[i],
          startSequence: runningSeq,
        },
        3
      );
      allExtracted.push(...batchQuestions);
      const mainCount = batchQuestions.filter((q) => !q.parent_id.trim()).length;
      runningSeq += Math.max(mainCount, 1);
    }

    return allExtracted;
  };

  if (pdfFile && params.pdfBase64.length > VERCEL_SAFE_BASE64_LIMIT) {
    return runChunkedPageExtraction(3);
  }

  try {
    return await postExtractPdfRequest(serializable, 2);
  } catch (err: unknown) {
    const shouldFallbackToPageBatches =
      Boolean(pdfFile) &&
      err instanceof GeminiApiError &&
      (err.status === 413 ||
        err.status === 502 ||
        err.status === 503 ||
        err.status === 504 ||
        err.code === 'PAYLOAD_TOO_LARGE' ||
        err.code === 'TIMEOUT' ||
        err.code === 'SERVICE_BUSY' ||
        err.code === 'MAX_TOKENS' ||
        err.code === 'JSON_PARSE_ERROR');

    if (shouldFallbackToPageBatches) {
      return runChunkedPageExtraction(3);
    }
    throw err;
  }
}

export async function fixQuestionWithAi(
  params: FixQuestionParams
): Promise<FixQuestionResult> {
  return withTransientRetry(async () => {
    let response: Response;
    try {
      response = await fetch('/api/gemini/fix-question', {
        method: 'POST',
        headers: buildGeminiHeaders(),
        body: JSON.stringify(params),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new GeminiApiError(
        `Network error reaching /api/gemini/fix-question: ${msg}`,
        0,
        'NETWORK_ERROR'
      );
    }

    const payload = await parseBackendGeminiResponse(response, 'QC auto-fix');
    const rawPatch =
      payload.patch && typeof payload.patch === 'object'
        ? (payload.patch as Partial<QuestionRecord>)
        : {};
    return {
      patch: rawPatch,
      summary: String(payload.summary ?? 'Fixed QC issues.'),
    };
  }, 2);
}

const SAFE_TRANSLATE_BATCH_SIZE = 3;

const COMMON_OPTION_EN_TO_HI: Record<string, string> = {
  'none of these': 'इनमें से कोई नहीं',
  'none of the above': 'उपर्युक्त में से कोई नहीं',
  'all of these': 'ये सभी',
  'all of the above': 'उपर्युक्त सभी',
  'cannot be determined': 'निर्धारित नहीं किया जा सकता',
  "can't be determined": 'निर्धारित नहीं किया जा सकता',
  'data inadequate': 'आंकड़े अपर्याप्त हैं',
  'both a and b': 'A और B दोनों',
  'both (a) and (b)': '(A) और (B) दोनों',
  'neither a nor b': 'न तो A और न ही B',
  'either a or b': 'या तो A या B',
};

const EXAM_UNIT_EN_TO_HI: Array<[RegExp, string]> = [
  [/\bkm\s*\/\s*hr?s?\b/gi, 'किमी/घंटा'],
  [/\bkmph\b/gi, 'किमी/घंटा'],
  [/\bm\s*\/\s*sec?s?\b/gi, 'मी/सेकंड'],
  [/\bm\s*\/\s*s\b/gi, 'मी/सेकंड'],
  [/\bRs\.?\s*/gi, '₹ '],
  [/\bINR\s*/gi, '₹ '],
  [/\brupees\b/gi, 'रुपये'],
  [/\bkilometers?\b|\bkilometres?\b|\bkm\b/gi, 'किमी'],
  [/\bmeters?\b|\bmetres?\b/gi, 'मीटर'],
  [/\bcentimeters?\b|\bcentimetres?\b|\bcm\b/gi, 'सेमी'],
  [/\bhours?\b|\bhrs?\b/gi, 'घंटे'],
  [/\bminutes?\b|\bmins?\b/gi, 'मिनट'],
  [/\bseconds?\b|\bsecs?\b/gi, 'सेकंड'],
  [/\bdays?\b/gi, 'दिन'],
  [/\bweeks?\b/gi, 'सप्ताह'],
  [/\bmonths?\b/gi, 'महीने'],
  [/\byears?\b|\byrs?\b/gi, 'वर्ष'],
  [/\bliters?\b|\blitres?\b/gi, 'लीटर'],
  [/\bkilograms?\b|\bkg\b/gi, 'किग्रा'],
  [/\bgrams?\b|\bgm\b/gi, 'ग्राम'],
  [/\bpercent\b|\bper\s+cent\b/gi, '%'],
  [/\bprofit\b/gi, 'लाभ'],
  [/\bloss\b/gi, 'हानि'],
  [/\bmore\b/gi, 'अधिक'],
  [/\bless\b/gi, 'कम'],
  [/\bcrores?\b/gi, 'करोड़'],
  [/\blakhs?\b/gi, 'लाख'],
  [/\bthousands?\b/gi, 'हज़ार'],
];

function fallbackTranslateOptionText(enVal: string): string {
  const clean = cleanPlainExamText(enVal, false);
  if (!clean) return '';
  const exactCommon = COMMON_OPTION_EN_TO_HI[clean.toLowerCase()];
  if (exactCommon) return exactCommon;
  // Pure numeric / ratio / percentage / currency symbol value (no English letters)
  if (!/[A-Za-z]/.test(clean)) {
    return clean;
  }
  // Try deterministic unit replacement (e.g., "10 km/h" -> "10 किमी/घंटा", "Rs. 500" -> "₹ 500")
  let translated = clean;
  for (const [pattern, hiUnit] of EXAM_UNIT_EN_TO_HI) {
    translated = translated.replace(pattern, hiUnit);
  }
  translated = translated.replace(/\s+/g, ' ').trim();
  // Accept fallback if all English words were cleanly converted
  if (!/[A-Za-z]/.test(translated)) {
    return translated;
  }
  return '';
}

function mergeTranslationsIntoQuestions(
  questions: QuestionRecord[],
  translations: Record<string, unknown>[]
): QuestionRecord[] {
  const translationMap = new Map<number, Record<string, unknown>>();
  for (const t of translations) {
    if (typeof t.index === 'number') {
      translationMap.set(t.index, t);
    }
  }

  const questionFields = ['question_en', 'question_hi'] as const;
  const optionFields = [
    'opt_a_en',
    'opt_b_en',
    'opt_c_en',
    'opt_d_en',
    'opt_e_en',
    'opt_a_hi',
    'opt_b_hi',
    'opt_c_hi',
    'opt_d_hi',
    'opt_e_hi',
  ] as const;
  const solutionFields = ['solution_en', 'solution_hi'] as const;

  return questions.map((original, idx) => {
    const tr = translationMap.get(idx);
    const merged: QuestionRecord = { ...original };

    if (tr) {
      for (const key of questionFields) {
        if (!merged[key].trim() && typeof tr[key] === 'string' && tr[key].trim()) {
          merged[key] = cleanPlainExamText(tr[key], true);
        }
      }
      for (const key of optionFields) {
        if (!merged[key].trim() && typeof tr[key] === 'string' && tr[key].trim()) {
          merged[key] = cleanPlainExamText(tr[key], false);
        }
      }
      for (const key of solutionFields) {
        if (!merged[key].trim() && typeof tr[key] === 'string' && tr[key].trim()) {
          merged[key] = tr[key].trim();
        }
      }
    }

    // Safety net: ensure numeric/common options are never left blank in either language
    const optPairs = [
      ['opt_a_en', 'opt_a_hi'],
      ['opt_b_en', 'opt_b_hi'],
      ['opt_c_en', 'opt_c_hi'],
      ['opt_d_en', 'opt_d_hi'],
      ['opt_e_en', 'opt_e_hi'],
    ] as const;

    for (const [enKey, hiKey] of optPairs) {
      if (merged[enKey].trim() && !merged[hiKey].trim()) {
        const fb = fallbackTranslateOptionText(merged[enKey]);
        if (fb) merged[hiKey] = fb;
      } else if (merged[hiKey].trim() && !merged[enKey].trim()) {
        const cleanHi = cleanPlainExamText(merged[hiKey], false);
        if (cleanHi && !/[\u0900-\u097F]/.test(cleanHi)) {
          merged[enKey] = cleanHi;
        }
      }
    }

    // Safety net: ensure auto-cropped solution <img> diagrams are always preserved in BOTH EN & HI
    const enImgs = merged.solution_en.match(/<img\b[^>]*\/?>/gi) || [];
    const hiImgs = merged.solution_hi.match(/<img\b[^>]*\/?>/gi) || [];
    if (enImgs.length > 0 && hiImgs.length === 0 && merged.solution_hi.trim()) {
      const candidate = `${merged.solution_hi.trim()}\n${enImgs.join('\n')}`;
      if (candidate.length <= 45000) {
        merged.solution_hi = candidate;
      }
    } else if (hiImgs.length > 0 && enImgs.length === 0 && merged.solution_en.trim()) {
      const candidate = `${merged.solution_en.trim()}\n${hiImgs.join('\n')}`;
      if (candidate.length <= 45000) {
        merged.solution_en = candidate;
      }
    }

    return merged;
  });
}

async function runSingleTranslationBatch(
  batch: QuestionRecord[]
): Promise<QuestionRecord[]> {
  return withTransientRetry(async () => {
    let response: Response;
    try {
      response = await fetch('/api/gemini/translate-missing', {
        method: 'POST',
        headers: buildGeminiHeaders(),
        body: JSON.stringify({ questions: batch }),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new GeminiApiError(
        `Network error reaching /api/gemini/translate-missing: ${msg}`,
        0,
        'NETWORK_ERROR'
      );
    }

    const payload = await parseBackendGeminiResponse(response, 'auto-translation');
    const translations = Array.isArray(payload.translations)
      ? (payload.translations as Record<string, unknown>[])
      : [];

    return mergeTranslationsIntoQuestions(batch, translations);
  }, 3);
}

function isFatalApiKeyOrQuotaError(err: unknown): boolean {
  if (!(err instanceof GeminiApiError)) return false;
  return (
    err.status === 401 ||
    err.status === 403 ||
    err.status === 429 ||
    err.code === 'API_KEY_REQUIRED' ||
    err.code === 'INVALID_API_KEY' ||
    err.code === 'QUOTA_EXCEEDED'
  );
}

export async function translateMissingLanguages(
  questions: QuestionRecord[]
): Promise<QuestionRecord[]> {
  if (questions.length === 0) return [];

  const results: QuestionRecord[] = [];
  for (let i = 0; i < questions.length; i += SAFE_TRANSLATE_BATCH_SIZE) {
    const batch = questions.slice(i, i + SAFE_TRANSLATE_BATCH_SIZE);
    try {
      const translatedBatch = await runSingleTranslationBatch(batch);
      results.push(...translatedBatch);
    } catch (batchErr: unknown) {
      if (isFatalApiKeyOrQuotaError(batchErr) || batch.length === 1) {
        throw batchErr;
      }
      // If a multi-question batch failed (e.g. JSON truncation / transient error),
      // automatically retry each question 1-by-1 so every question succeeds cleanly!
      for (const singleQ of batch) {
        const [translatedOne] = await runSingleTranslationBatch([singleQ]);
        results.push(translatedOne);
      }
    }
  }

  return results;
}

export async function generateAiChartMarkup(
  params: GenerateChartParams
): Promise<GenerateChartResult> {
  return withTransientRetry(async () => {
    let response: Response;
    try {
      response = await fetch('/api/gemini/generate-chart', {
        method: 'POST',
        headers: buildGeminiHeaders(),
        body: JSON.stringify(params),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new GeminiApiError(
        `Network error reaching /api/gemini/generate-chart: ${msg}`,
        0,
        'NETWORK_ERROR'
      );
    }

    const payload = await parseBackendGeminiResponse(response, 'AI chart generation');
    return {
      markup: String(payload.markup ?? ''),
      chartType: String(payload.chartType ?? 'Chart'),
      summary: String(payload.summary ?? 'Generated chart markup.'),
      charCount: Number(payload.charCount ?? String(payload.markup ?? '').length),
    };
  }, 2);
}

export async function pushQuestionsToSheet(
  scriptUrl: string,
  questions: QuestionRecord[]
): Promise<{ added?: number; message?: string; raw: unknown }> {
  const sanitizedQuestions = questions.map((q) =>
    toSheetPayload(normalizeQuestionRecord(q))
  );

  const data = await postToAppsScript(scriptUrl || DEFAULT_MASTER_SHEETS_URL, {
    action: 'addQuestions',
    questions: sanitizedQuestions,
  });

  if (
    data.success === false ||
    data.ok === false ||
    data.status === 'error' ||
    (typeof data.error === 'string' && data.error.trim().length > 0)
  ) {
    throw new Error(
      String(
        data.error || data.message || 'Google Sheet rejected the question upload.'
      )
    );
  }

  return {
    added:
      typeof data.added === 'number'
        ? data.added
        : typeof data.count === 'number'
          ? data.count
          : questions.length,
    message: typeof data.message === 'string' ? data.message : undefined,
    raw: data,
  };
}

export interface QuestionBundleResult {
  question: QuestionRecord | null;
  children: QuestionRecord[];
  parent: QuestionRecord | null;
}

export async function fetchQuestionBundleByIdFromSheet(
  scriptUrl: string,
  questionId: string
): Promise<QuestionBundleResult> {
  const raw = await getFromAppsScript(scriptUrl, {
    action: 'getById',
    id: questionId.trim(),
  });

  const data =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!data) return { question: null, children: [], parent: null };

  const candidate =
    (data.question as Record<string, unknown> | undefined) ||
    (data.data as Record<string, unknown> | undefined) ||
    (typeof data.question_id === 'string' ? data : undefined);

  const question =
    candidate && candidate.question_id ? normalizeQuestionRecord(candidate) : null;

  const rawChildren = Array.isArray(data.children) ? data.children : [];
  const children = rawChildren
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    )
    .map((item) => normalizeQuestionRecord(item))
    .filter((q) => Boolean(q.question_id));

  const rawParent =
    data.parent && typeof data.parent === 'object'
      ? (data.parent as Record<string, unknown>)
      : null;
  const parent =
    rawParent && rawParent.question_id ? normalizeQuestionRecord(rawParent) : null;

  return { question, children, parent };
}

export async function fetchQuestionByIdFromSheet(
  scriptUrl: string,
  questionId: string
): Promise<QuestionRecord | null> {
  const bundle = await fetchQuestionBundleByIdFromSheet(scriptUrl, questionId);
  return bundle.question;
}

export async function fetchAllQuestionsFromSheet(
  scriptUrl: string
): Promise<QuestionRecord[]> {
  const data = (await getFromAppsScript(scriptUrl, {
    action: 'listAll',
  })) as Record<string, unknown> | unknown[];

  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as Record<string, unknown>)?.questions)
      ? ((data as Record<string, unknown>).questions as unknown[])
      : Array.isArray((data as Record<string, unknown>)?.data)
        ? ((data as Record<string, unknown>).data as unknown[])
        : [];

  return list
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    )
    .map((item) => normalizeQuestionRecord(item))
    .filter((q) => Boolean(q.question_id));
}

export async function testSheetsConnection(
  scriptUrl: string
): Promise<{ connected: boolean; message: string; rowCount?: number }> {
  const raw = await getFromAppsScript(scriptUrl, {
    action: 'ping',
  });

  const data =
    raw && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : undefined;
  const inferredCount =
    typeof data?.totalRows === 'number'
      ? data.totalRows
      : Array.isArray(data?.questions)
        ? data.questions.length
        : undefined;
  return {
    connected: true,
    message:
      typeof data?.message === 'string'
        ? data.message
        : 'Connected to Stellar Exam Prep Master Google Sheet.',
    rowCount: inferredCount,
  };
}
