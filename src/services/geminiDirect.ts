import {
  CORRECT_OPT_OPTIONS,
  DIFFICULTY_OPTIONS,
  EXAM_STAGE_OPTIONS,
  EXAM_VERTICAL_OPTIONS,
  QA_STATUS_OPTIONS,
  QUESTION_COLUMNS,
  QUESTION_TYPE_OPTIONS,
  QuestionRecord,
  SUBJECT_OPTIONS,
  TARGET_EXAMS_OPTIONS,
  USAGE_CHANNEL_OPTIONS,
  cleanPlainExamText,
  isSafeHttpUrl,
  normalizeQuestionRecord,
} from '../types/question';
import {
  isSafeDataImageUrl,
  sanitizeSolutionEditorHtml,
  sanitizeVisualMarkup,
} from '../utils/visualHelpers';

export const GEMINI_DIRECT_MODEL = 'gemini-2.5-flash';
const GEMINI_REST_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_DIRECT_MODEL}:generateContent`;

export type GeminiErrorCode =
  | 'API_KEY_REQUIRED'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'SERVICE_BUSY'
  | 'JSON_PARSE_ERROR'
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

/**
 * Strips ```json ... ``` or ``` ... ``` markdown code fences and BOM/whitespace
 * from a Gemini text response before JSON.parse().
 */
export function stripJsonMarkdownFences(rawText: string): string {
  let text = (rawText || '').replace(/^\uFEFF/, '').trim();

  // If the whole response or an embedded section is wrapped in a fenced code block
  const fencedMatch = text.match(/```(?:json|JSON)?\s*([\s\S]*?)\s*```/);
  if (fencedMatch && fencedMatch[1]) {
    text = fencedMatch[1].trim();
  } else {
    text = text
      .replace(/^```(?:json|JSON)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  return text;
}

/**
 * Parses Gemini JSON output cleanly after stripping markdown fences.
 * Throws a GeminiApiError with the exact underlying JSON.parse error message on failure.
 */
export function parseGeminiJsonStrict<T>(rawText: string, context: string): T {
  const cleaned = stripJsonMarkdownFences(rawText);
  if (!cleaned) {
    throw new GeminiApiError(
      `JSON parse error (${context}): Gemini returned an empty response.`,
      502,
      'JSON_PARSE_ERROR'
    );
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch (firstErr: unknown) {
    // Attempt to isolate outermost JSON object/array if Gemini prepended or appended prose
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');

    let candidate = '';
    if (firstObj !== -1 && lastObj > firstObj) {
      candidate = cleaned.slice(firstObj, lastObj + 1);
    } else if (firstArr !== -1 && lastArr > firstArr) {
      candidate = cleaned.slice(firstArr, lastArr + 1);
    }

    if (candidate && candidate !== cleaned) {
      try {
        return JSON.parse(candidate) as T;
      } catch {
        // Fall through to report exact parse error
      }
    }

    const parseMessage =
      firstErr instanceof Error ? firstErr.message : String(firstErr);
    throw new GeminiApiError(
      `JSON parse error (${context}): ${parseMessage}. Response preview: "${cleaned.slice(0, 140)}"`,
      502,
      'JSON_PARSE_ERROR'
    );
  }
}

function sanitizeClientVisualMarkup(raw: string, maxChars = 15000): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (isSafeDataImageUrl(trimmed) || isSafeHttpUrl(trimmed)) {
    return trimmed.length <= 49500 ? trimmed : '';
  }

  const lower = trimmed.toLowerCase();
  const isSvg = lower.includes('<svg') && lower.includes('</svg>');
  const isTable = lower.includes('<table') && lower.includes('</table>');
  if (!isSvg && !isTable) return '';

  const cleaned = sanitizeVisualMarkup(trimmed);
  if (!cleaned || cleaned.length > maxChars) return '';
  return cleaned;
}

function sanitizeClientSolutionHtml(raw: string, maxChars = 45000): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!/<[a-z][\s\S]*>/i.test(trimmed)) {
    return trimmed.length <= maxChars ? trimmed : trimmed.slice(0, maxChars);
  }
  const cleaned = sanitizeSolutionEditorHtml(trimmed);
  if (!cleaned) return '';
  return cleaned.length <= maxChars ? cleaned : cleaned.slice(0, maxChars);
}

interface GeminiRestErrorPayload {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface GeminiRestSuccessPayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  promptFeedback?: {
    blockReason?: string;
    blockReasonMessage?: string;
  };
}

async function callGeminiDirectRest(
  personalApiKey: string,
  requestBody: Record<string, unknown>,
  context: string
): Promise<string> {
  const cleanKey = personalApiKey.replace(/[\r\n\t]+/g, '').trim();
  if (!cleanKey) {
    throw new GeminiApiError(
      'No personal Gemini API key saved in this browser. Open "API Key Required" to save your key.',
      401,
      'API_KEY_REQUIRED'
    );
  }

  const maxAttempts = 2;
  let lastError: GeminiApiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(GEMINI_REST_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey,
        },
        body: JSON.stringify(requestBody),
      });
    } catch (networkErr: unknown) {
      const msg =
        networkErr instanceof Error ? networkErr.message : String(networkErr);
      throw new GeminiApiError(
        `Network error calling Gemini API (${context}): ${msg}`,
        0,
        'NETWORK_ERROR'
      );
    }

    const rawText = await response.text();

    if (!response.ok) {
      let apiMessage = '';
      let apiStatus = '';
      let apiCode = response.status;

      try {
        const parsedErr = JSON.parse(rawText) as GeminiRestErrorPayload;
        if (parsedErr?.error) {
          if (typeof parsedErr.error.code === 'number') {
            apiCode = parsedErr.error.code;
          }
          if (typeof parsedErr.error.message === 'string') {
            apiMessage = parsedErr.error.message.trim();
          }
          if (typeof parsedErr.error.status === 'string') {
            apiStatus = parsedErr.error.status.trim();
          }
        }
      } catch {
        apiMessage = rawText.trim().slice(0, 240);
      }

      const statusLabel = apiStatus || response.statusText || `HTTP ${apiCode}`;
      const detail = apiMessage || `HTTP ${response.status} ${response.statusText}`;
      const lower = `${detail} ${statusLabel}`.toLowerCase();

      if (
        response.status === 401 ||
        response.status === 403 ||
        lower.includes('api_key_invalid') ||
        lower.includes('api key not valid') ||
        lower.includes('invalid api key') ||
        lower.includes('permission_denied') ||
        lower.includes('unauthenticated')
      ) {
        throw new GeminiApiError(
          `Gemini API Key Error (${apiCode} ${statusLabel}): ${detail}`,
          response.status === 403 ? 403 : 401,
          'INVALID_API_KEY'
        );
      }

      if (
        response.status === 429 ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota') ||
        lower.includes('rate limit')
      ) {
        throw new GeminiApiError(
          `Gemini Quota Exceeded (${apiCode} ${statusLabel}): ${detail}`,
          429,
          'QUOTA_EXCEEDED'
        );
      }

      const isTransient =
        response.status === 500 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504 ||
        lower.includes('unavailable') ||
        lower.includes('overloaded');

      lastError = new GeminiApiError(
        `Gemini API Error (${apiCode} ${statusLabel}): ${detail}`,
        response.status,
        isTransient ? 'SERVICE_BUSY' : apiStatus || undefined
      );

      if (isTransient && attempt < maxAttempts) {
        await new Promise((resolve) => window.setTimeout(resolve, 1100));
        continue;
      }

      throw lastError;
    }

    let payload: GeminiRestSuccessPayload;
    try {
      payload = JSON.parse(rawText) as GeminiRestSuccessPayload;
    } catch (parseErr: unknown) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      throw new GeminiApiError(
        `Invalid envelope JSON from Gemini API (${context}): ${msg}`,
        502,
        'JSON_PARSE_ERROR'
      );
    }

    const candidate = payload.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const text = parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      const blockReason = payload.promptFeedback?.blockReason;
      const blockMsg = payload.promptFeedback?.blockReasonMessage;
      const finishReason = candidate?.finishReason;
      const reasonParts = [
        blockReason ? `blockReason: ${blockReason}` : '',
        blockMsg ? blockMsg : '',
        finishReason ? `finishReason: ${finishReason}` : '',
      ].filter(Boolean);
      throw new GeminiApiError(
        `Gemini returned no text output (${context})${
          reasonParts.length ? ` — ${reasonParts.join(', ')}` : ''
        }.`,
        502,
        'EMPTY_RESPONSE'
      );
    }

    if (candidate?.finishReason === 'MAX_TOKENS') {
      throw new GeminiApiError(
        `Gemini output reached token limit (${context}, finishReason: MAX_TOKENS). Retrying with a smaller batch...`,
        502,
        'MAX_TOKENS'
      );
    }

    return text;
  }

  throw (
    lastError ??
    new GeminiApiError(`Gemini API request failed (${context}).`, 500)
  );
}

function buildRestQuestionObjectSchema() {
  return {
    type: 'OBJECT',
    properties: {
      question_id: {
        type: 'STRING',
        description:
          'Unique alphanumeric question ID containing ONLY uppercase letters and numbers with NO symbols, underscores, hyphens, or spaces (e.g., BNKQA0001 for SCQ or Comp Main, and BNKQA0001Q1 for Comp Child).',
      },
      parent_id: {
        type: 'STRING',
        description:
          'Empty string "" for standalone SCQ or Comp Main Passage rows. For Child questions belonging to a Comprehension / DI / Puzzle / Caselet set, set this strictly to the Main Passage alphanumeric question_id with NO symbols (e.g., BNKQA0001).',
      },
      exam_vertical: {
        type: 'STRING',
        enum: [...EXAM_VERTICAL_OPTIONS],
      },
      target_exams: {
        type: 'STRING',
        enum: [...TARGET_EXAMS_OPTIONS],
        nullable: true,
      },
      exam_stage: {
        type: 'STRING',
        enum: [...EXAM_STAGE_OPTIONS],
        nullable: true,
      },
      subject: {
        type: 'STRING',
        enum: [...SUBJECT_OPTIONS],
      },
      topic: { type: 'STRING' },
      sub_topic: { type: 'STRING' },
      difficulty: {
        type: 'STRING',
        enum: [...DIFFICULTY_OPTIONS],
        nullable: true,
      },
      question_type: {
        type: 'STRING',
        enum: [...QUESTION_TYPE_OPTIONS],
      },
      question_en: { type: 'STRING' },
      question_hi: { type: 'STRING' },
      image_url: { type: 'STRING' },
      opt_a_en: { type: 'STRING' },
      opt_b_en: { type: 'STRING' },
      opt_c_en: { type: 'STRING' },
      opt_d_en: { type: 'STRING' },
      opt_e_en: { type: 'STRING' },
      opt_a_hi: { type: 'STRING' },
      opt_b_hi: { type: 'STRING' },
      opt_c_hi: { type: 'STRING' },
      opt_d_hi: { type: 'STRING' },
      opt_e_hi: { type: 'STRING' },
      correct_opt: {
        type: 'STRING',
        enum: [...CORRECT_OPT_OPTIONS],
        nullable: true,
      },
      solution_en: { type: 'STRING' },
      solution_hi: { type: 'STRING' },
      pyq_source: { type: 'STRING' },
      usage_channel: {
        type: 'STRING',
        enum: [...USAGE_CHANNEL_OPTIONS],
      },
      author: { type: 'STRING' },
      qa_status: {
        type: 'STRING',
        enum: [...QA_STATUS_OPTIONS],
      },
      has_image: { type: 'BOOLEAN' },
      visual_hint: { type: 'STRING' },
    },
    required: [
      'question_id',
      'parent_id',
      'exam_vertical',
      'subject',
      'question_type',
      'question_en',
      'question_hi',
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
      'solution_en',
      'solution_hi',
      'usage_channel',
      'author',
      'qa_status',
      'has_image',
      'visual_hint',
    ],
  };
}

export interface DirectExtractPdfParams {
  pdfBase64: string;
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
}

export async function extractQuestionsFromPdfDirect(
  personalApiKey: string,
  params: DirectExtractPdfParams
): Promise<QuestionRecord[]> {
  if (!params.pdfBase64 || !params.pdfBase64.trim()) {
    throw new GeminiApiError(
      'PDF base64 data is empty. Please re-upload the PDF file and try again.',
      400,
      'INVALID_INPUT'
    );
  }

  const rawBase64 = params.pdfBase64.includes(',')
    ? params.pdfBase64.split(',')[1]
    : params.pdfBase64;
  const cleanBase64 = rawBase64.replace(/\s+/g, '');

  if (!cleanBase64) {
    throw new GeminiApiError(
      'Could not read base64 bytes from the selected PDF file.',
      400,
      'INVALID_INPUT'
    );
  }

  // Inline PDF limit: 15 MB raw PDF (~20.5 MB base64)
  if (cleanBase64.length > 21 * 1024 * 1024) {
    throw new GeminiApiError(
      'PDF exceeds the 15 MB inline limit for Gemini. Split the PDF into smaller page batches and try again.',
      413,
      'PAYLOAD_TOO_LARGE'
    );
  }

  const vertical = (EXAM_VERTICAL_OPTIONS as readonly string[]).includes(
    params.defaultVertical.trim()
  )
    ? params.defaultVertical.trim()
    : 'Banking';
  const targetExam =
    params.defaultTargetExam &&
    (TARGET_EXAMS_OPTIONS as readonly string[]).includes(
      params.defaultTargetExam.trim()
    )
      ? params.defaultTargetExam.trim()
      : '';
  const stage = (EXAM_STAGE_OPTIONS as readonly string[]).includes(
    params.defaultStage.trim()
  )
    ? params.defaultStage.trim()
    : 'Prelims';
  const author = params.defaultAuthor.trim().slice(0, 60) || 'Team';
  const subjectHint =
    params.defaultSubject &&
    (SUBJECT_OPTIONS as readonly string[]).includes(params.defaultSubject.trim())
      ? params.defaultSubject.trim()
      : 'Quant';
  const usageChannel =
    params.defaultUsageChannel &&
    (USAGE_CHANNEL_OPTIONS as readonly string[]).includes(
      params.defaultUsageChannel.trim()
    )
      ? params.defaultUsageChannel.trim()
      : 'Unused';
  const rawPrefix = params.idPrefix
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);
  const prefix = rawPrefix.length >= 2 ? rawPrefix : 'BNKQA';
  const seqStart =
    Number.isFinite(params.startSequence) && params.startSequence > 0
      ? Math.floor(params.startSequence)
      : 1;
  const extraNote = (params.instructions || '').trim().slice(0, 600);
  const shouldAutoGenCharts = params.autoGenerateCharts !== false;

  const promptText = [
    'Extract ALL exam questions from this PDF into the exact Google Sheets JSON schema.',
    'Context Defaults (use these exact enum strings):',
    `- exam_vertical: "${vertical}" (allowed: ${EXAM_VERTICAL_OPTIONS.join(', ')})`,
    targetExam
      ? `- target_exams: "${targetExam}"`
      : `- target_exams: pick exact exam from (${TARGET_EXAMS_OPTIONS.join(', ')}) or null`,
    `- exam_stage: "${stage}" (allowed: ${EXAM_STAGE_OPTIONS.join(', ')})`,
    `- subject: "${subjectHint}" (allowed: ${SUBJECT_OPTIONS.join(', ')})`,
    `- usage_channel: "${usageChannel}" (allowed: ${USAGE_CHANNEL_OPTIONS.join(', ')})`,
    `- author: "${author}"`,
    `- question_id numbering: MUST contain ONLY letters and numbers (NO symbols, NO underscores, NO hyphens, NO spaces). Start from "${prefix}${String(seqStart).padStart(4, '0')}" and increment sequentially (${prefix}${String(seqStart + 1).padStart(4, '0')}, etc.).`,
    `- qa_status: Always set to "Draft" (allowed: ${QA_STATUS_OPTIONS.join(', ')}).`,
    extraNote ? `Additional Editor Instructions: ${extraNote}` : '',
    '',
    'Extraction Rules:',
    '1. Preserve exact mathematical expressions, symbols, fractions, currency (Rs. / ₹), tables, and punctuation. STRICT PLAIN TEXT FOR QUESTIONS & OPTIONS: NEVER output <br>, <p>, <b>, or ANY HTML tags inside question_en, question_hi, or opt_a..opt_e — use plain text with real newline characters (\\n) only! HTML tags (<br>, <b>, <table>) are ONLY allowed inside solution_en and solution_hi.',
    '2. SCQ vs Comprehension (DI / Puzzle / Caselet / RC) Parent-Child Structure:',
    '   - For standalone Single Choice Questions (SCQ): set parent_id to "" and question_type to "MCQ_5_Opt" (Banking 5-option) or "MCQ_4_Opt" (4-option).',
    '   - For Comprehension / DI / Puzzle / Seating Arrangement / Caselet sets (one common direction/passage/data table followed by multiple sub-questions):',
    `     a) First emit 1 Main Parent row with alphanumeric question_id (e.g. ${prefix}${String(seqStart).padStart(4, '0')}), parent_id: "", question_type: "Caselet_Set", putting the FULL shared directions/passage/data in question_en / question_hi, leaving opt_a..opt_e empty "" and correct_opt: null.`,
    `     b) Then emit each sub-question as a separate Child row with its own alphanumeric ID (<MAINID>Q1, <MAINID>Q2, e.g. ${prefix}${String(seqStart).padStart(4, '0')}Q1 with NO underscores or symbols), parent_id set strictly to <MAINID>, question_type set to "MCQ_5_Opt" or "MCQ_4_Opt", and its own question text, options, correct_opt, and solution.`,
    '3. Charts, Graphs, Tables & Diagrams Auto-Detection:',
    '   - Carefully inspect every page for data tables, bar graphs, pie charts, line graphs, Venn diagrams, geometry figures, mirror/paper-folding figures, or scanned diagrams.',
    '   - Whenever a question or DI Main Passage depends on ANY visual element, set has_image: true and set visual_hint to a short clear label (e.g., "Bar graph of monthly sales", "Data table of bank loans", "Geometry circle figure"). Otherwise set has_image: false and visual_hint: "".',
    shouldAutoGenCharts
      ? '   - If the visual is a DATA TABLE or a STANDARD CHART (bar graph, pie chart, line graph) with clearly readable values, generate clean, compact, self-contained HTML <table>...</table> OR crisp vector <svg viewBox="0 0 560 300" xmlns="http://www.w3.org/2000/svg">...</svg> code (STRICTLY under 12,000 characters, light white background, clear dark axis/data labels, no scripts/events) directly inside image_url! For complex visual/geometry/non-verbal reasoning diagrams or blurry scans, leave image_url as "" with has_image: true so the editor knows to crop it from the PDF preview.'
      : '   - Leave image_url as "" (unless a clean URL is printed) and flag has_image: true with a clear visual_hint so the editor can crop it or generate an AI SVG on demand.',
    '4. Do NOT fabricate missing translations during initial extraction: if the PDF only contains English, leave question_hi, opt_*_hi, and solution_hi as empty strings "" so our QA reviewer clearly sees missing language warnings. If the PDF only contains Hindi, leave *_en fields empty "". If the PDF is bilingual, extract BOTH English and Hindi cleanly.',
    '5. Strip option prefixes like "(a)", "A.", "1)", "(1)" from opt_a_en..opt_e_en and opt_a_hi..opt_e_hi.',
    '6. Set correct_opt strictly to a single uppercase letter ("A", "B", "C", "D", or "E") if an answer key is present in the PDF; otherwise return null.',
    '7. Infer subject (from allowed list), topic, sub_topic, difficulty ("Easy" | "Moderate" | "Hard" | null), and pyq_source accurately when determinable from the PDF.',
    '8. Step-by-Step Solutions with Line-by-Line Calculations, Tables & Compact Diagrams (solution_en / solution_hi):',
    '   - Extract step-by-step solutions into solution_en / solution_hi if solutions appear in the PDF; otherwise leave "".',
    '   - STRICT LINE-BY-LINE FORMATTING: NEVER collapse calculation steps into a single paragraph! Put headings like <b>Solution:</b><br> or <b>हल:</b><br> on their own line, and place EVERY calculation line, formula, bullet point, and final conclusion ("Hence, option (C) is correct." / "अतः, विकल्प (C) सही है।") on its OWN separate line separated by <br> tags so it looks neat, clean, and matches the PDF line-by-line.',
    '   - PUZZLE / SEATING / DI TABLES: Whenever a Reasoning Puzzle, Floor/Box/Seating Arrangement, Scheduling Puzzle, or DI calculation solution contains a table or grid, format that table as clean, compact HTML (<table class="sol-table"><thead><tr><th>...</th></tr></thead><tbody>...</tbody></table>) directly inside solution_en and solution_hi alongside the line-by-line calculation steps.',
    '   - SIMPLE SOLUTION DIAGRAMS: Whenever a solution has a simple visual diagram (Direction Sense path map, Blood Relation family tree, or Syllogism Venn diagram), include a compact inline <svg viewBox="0 0 380 200" width="100%" xmlns="http://www.w3.org/2000/svg">...</svg> (white background <rect>, crisp strokes, readable dark labels, no scripts/events) directly inside solution_en and solution_hi.',
    '   - Keep every solution_en and solution_hi cell string compact (prefer under 10,000 chars, STRICTLY under 45,000 characters) for Google Sheets compatibility.',
    params.fileName ? `Source PDF filename: ${params.fileName.slice(0, 120)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const rawText = await callGeminiDirectRest(
    personalApiKey,
    {
      systemInstruction: {
        parts: [
          {
            text: 'You are an expert Indian competitive exam (SSC, Banking, Railway, UP State) question bank digitizer. Output strictly valid JSON matching the provided schema (supporting SCQ, Comp DI/Puzzle Parent-Child linking via parent_id, strictly alphanumeric question_id/parent_id with no symbols, compact print-ready SVG/HTML table code inside image_url, and clean <table class="sol-table"> + compact inline <svg> diagrams inside solution_en / solution_hi).',
          },
        ],
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: cleanBase64,
              },
            },
            { text: promptText },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: 32768,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            questions: {
              type: 'ARRAY',
              items: buildRestQuestionObjectSchema(),
            },
          },
          required: ['questions'],
        },
      },
    },
    'PDF extraction'
  );

  const parsed = parseGeminiJsonStrict<{ questions?: Record<string, unknown>[] }>(
    rawText,
    'PDF extraction'
  );

  const rawExtracted = Array.isArray(parsed.questions) ? parsed.questions : [];
  const extracted = rawExtracted.map((item) => {
    const sanitized: Record<string, unknown> = {};
    for (const col of QUESTION_COLUMNS) {
      const val = item?.[col];
      const strVal = val == null ? '' : String(val).trim();
      if (col === 'question_id' || col === 'parent_id') {
        sanitized[col] = strVal.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      } else if (col === 'image_url') {
        sanitized[col] = sanitizeClientVisualMarkup(strVal, 15000);
      } else if (col === 'solution_en' || col === 'solution_hi') {
        sanitized[col] = sanitizeClientSolutionHtml(strVal, 45000);
      } else {
        sanitized[col] = strVal;
      }
    }
    sanitized.has_image = Boolean(item?.has_image || sanitized.image_url);
    sanitized.visual_hint =
      typeof item?.visual_hint === 'string' ? item.visual_hint.trim() : '';
    return sanitized;
  });

  // Guarantee strictly unique alphanumeric question_id values within the extracted batch
  const usedIds = new Set<string>();
  const remappedParents = new Map<string, string>();
  let nextFreeSeq = seqStart;

  const allocateNextMainId = (): string => {
    while (true) {
      const candidate = `${prefix}${String(nextFreeSeq).padStart(4, '0')}`;
      nextFreeSeq += 1;
      if (!usedIds.has(candidate)) return candidate;
    }
  };

  for (const row of extracted) {
    const origId = String(row.question_id || '').trim();
    const origParent = String(row.parent_id || '').trim();

    if (origParent) {
      const effectiveParent = remappedParents.get(origParent) || origParent;
      row.parent_id = effectiveParent;

      let candidateId =
        origParent !== effectiveParent && origId.startsWith(origParent)
          ? `${effectiveParent}${origId.slice(origParent.length)}`
          : origId;

      if (!candidateId || usedIds.has(candidateId)) {
        let childNum = 1;
        while (usedIds.has(`${effectiveParent}Q${childNum}`)) {
          childNum += 1;
        }
        candidateId = `${effectiveParent}Q${childNum}`;
      }
      row.question_id = candidateId;
      usedIds.add(candidateId);
    } else {
      let candidateId = origId;
      if (!candidateId || usedIds.has(candidateId)) {
        candidateId = allocateNextMainId();
        if (origId) {
          remappedParents.set(origId, candidateId);
        }
      }
      row.question_id = candidateId;
      usedIds.add(candidateId);
    }
  }

  return extracted.map((item) => normalizeQuestionRecord(item));
}

export async function translateMissingLanguagesDirect(
  personalApiKey: string,
  questions: QuestionRecord[]
): Promise<Record<string, unknown>[]> {
  // Temporarily replace embedded base64 <img> tags inside solutions with compact tokens
  // so Gemini never wastes output tokens or triggers repetition loops on base64 data.
  const imgTokenMaps: Array<Map<string, string>> = [];

  const protectImages = (text: string, tokenMap: Map<string, string>): string => {
    if (!text || !text.includes('data:image/')) return text;
    return text.replace(
      /<img\b[^>]*src=["']data:image\/[^"']+["'][^>]*\/?>/gi,
      (match) => {
        const token = `__STELLAR_SOL_IMG_${tokenMap.size}__`;
        tokenMap.set(token, match);
        return token;
      }
    );
  };

  const restoreImages = (text: string, tokenMap: Map<string, string>): string => {
    let out = text;
    tokenMap.forEach((origTag, token) => {
      out = out.split(token).join(origTag);
    });
    return out;
  };

  // Build compact translation tasks containing ONLY the pairs that actually need translation
  const compactTasks = questions.map((q, idx) => {
    const tokenMap = new Map<string, string>();
    imgTokenMaps.push(tokenMap);

    const task: Record<string, unknown> = {
      index: idx,
      subject: String(q.subject ?? ''),
    };

    const qEn = cleanPlainExamText(String(q.question_en ?? ''), true);
    const qHi = cleanPlainExamText(String(q.question_hi ?? ''), true);
    if (qEn && !qHi) task.translate_to_hi_question = qEn;
    else if (qHi && !qEn) task.translate_to_en_question = qHi;

    const optKeys = ['a', 'b', 'c', 'd', 'e'] as const;
    for (const letter of optKeys) {
      const enVal = cleanPlainExamText(
        String(q[`opt_${letter}_en` as keyof QuestionRecord] ?? ''),
        false
      );
      const hiVal = cleanPlainExamText(
        String(q[`opt_${letter}_hi` as keyof QuestionRecord] ?? ''),
        false
      );
      if (enVal && !hiVal) {
        task[`translate_to_hi_opt_${letter}`] = enVal;
      } else if (hiVal && !enVal) {
        task[`translate_to_en_opt_${letter}`] = hiVal;
      }
    }

    const solEn = protectImages(String(q.solution_en ?? '').trim(), tokenMap);
    const solHi = protectImages(String(q.solution_hi ?? '').trim(), tokenMap);
    if (solEn && !solHi) task.translate_to_hi_solution = solEn;
    else if (solHi && !solEn) task.translate_to_en_solution = solHi;

    return task;
  });

  const prompt = [
    'You are translating Indian competitive exam (SSC, Banking, Railway, UP State) questions between English and standard exam-grade Hindi (Devanagari script).',
    'Each input object lists ONLY the missing target fields to translate (keys starting with `translate_to_hi_*` need Hindi output in `*_hi`; keys starting with `translate_to_en_*` need English output in `*_en`).',
    'STRICT RULES:',
    '1. For `translate_to_hi_question` -> output accurate exam-grade Hindi in `question_hi`. For `translate_to_en_question` -> output crisp English in `question_en`.',
    '2. MANDATORY OPTION TRANSLATION: For every `translate_to_hi_opt_a..e` -> output Hindi in `opt_a_hi..opt_e_hi` (and `translate_to_en_opt_a..e` -> `opt_a_en..opt_e_en`). Translate option text/units accurately (e.g., "None of these" -> "इनमें से कोई नहीं", "Cannot be determined" -> "निर्धारित नहीं किया जा सकता", "25 km/h" -> "25 किमी/घंटा", "Rs. 1,200" -> "₹ 1,200", "45 minutes" -> "45 मिनट"). If an option is a pure number/ratio/percentage (e.g. "680", "45%", "3:4"), STILL copy that exact value into the target option field—NEVER leave it blank!',
    '3. For `translate_to_hi_solution` -> output Hindi in `solution_hi` (and `translate_to_en_solution` -> `solution_en`). Keep solutions concise, preserve HTML tables (`<table class="sol-table">`), inline `<svg>`, `__STELLAR_SOL_IMG_*__` tokens, and line breaks (`<br>`) with each calculation step on its own line.',
    '4. NO HTML TAGS IN QUESTIONS OR OPTIONS: NEVER output `<br>`, `<p>`, `<b>`, or ANY HTML tags inside `question_en`, `question_hi`, or `opt_a..opt_e`! Use plain text with standard `\\n` newlines only.',
    '5. Leave fields that were NOT requested for translation as empty string "". Keep output concise and never repeat text.',
    '',
    'Translation Tasks JSON:',
    JSON.stringify(compactTasks),
  ].join('\n');

  const rawText = await callGeminiDirectRest(
    personalApiKey,
    {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 8192,
        thinkingConfig: { thinkingBudget: 0 },
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            translations: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  index: { type: 'INTEGER' },
                  question_en: { type: 'STRING' },
                  question_hi: { type: 'STRING' },
                  opt_a_en: { type: 'STRING' },
                  opt_b_en: { type: 'STRING' },
                  opt_c_en: { type: 'STRING' },
                  opt_d_en: { type: 'STRING' },
                  opt_e_en: { type: 'STRING' },
                  opt_a_hi: { type: 'STRING' },
                  opt_b_hi: { type: 'STRING' },
                  opt_c_hi: { type: 'STRING' },
                  opt_d_hi: { type: 'STRING' },
                  opt_e_hi: { type: 'STRING' },
                  solution_en: { type: 'STRING' },
                  solution_hi: { type: 'STRING' },
                },
                required: ['index'],
              },
            },
          },
          required: ['translations'],
        },
      },
    },
    'bilingual translation'
  );

  const parsed = parseGeminiJsonStrict<{ translations?: Record<string, unknown>[] }>(
    rawText,
    'bilingual translation'
  );

  const list = Array.isArray(parsed.translations) ? parsed.translations : [];
  return list.map((item) => {
    const idx = typeof item.index === 'number' ? item.index : -1;
    const tokenMap =
      idx >= 0 && idx < imgTokenMaps.length
        ? imgTokenMaps[idx]
        : new Map<string, string>();
    return {
      ...item,
      question_en: cleanPlainExamText(String(item.question_en ?? ''), true),
      question_hi: cleanPlainExamText(String(item.question_hi ?? ''), true),
      opt_a_en: cleanPlainExamText(String(item.opt_a_en ?? ''), false),
      opt_b_en: cleanPlainExamText(String(item.opt_b_en ?? ''), false),
      opt_c_en: cleanPlainExamText(String(item.opt_c_en ?? ''), false),
      opt_d_en: cleanPlainExamText(String(item.opt_d_en ?? ''), false),
      opt_e_en: cleanPlainExamText(String(item.opt_e_en ?? ''), false),
      opt_a_hi: cleanPlainExamText(String(item.opt_a_hi ?? ''), false),
      opt_b_hi: cleanPlainExamText(String(item.opt_b_hi ?? ''), false),
      opt_c_hi: cleanPlainExamText(String(item.opt_c_hi ?? ''), false),
      opt_d_hi: cleanPlainExamText(String(item.opt_d_hi ?? ''), false),
      opt_e_hi: cleanPlainExamText(String(item.opt_e_hi ?? ''), false),
      solution_en: sanitizeClientSolutionHtml(
        restoreImages(String(item.solution_en ?? ''), tokenMap),
        45000
      ),
      solution_hi: sanitizeClientSolutionHtml(
        restoreImages(String(item.solution_hi ?? ''), tokenMap),
        45000
      ),
    };
  });
}

export interface DirectGenerateChartParams {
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

export async function generateAiChartMarkupDirect(
  personalApiKey: string,
  params: DirectGenerateChartParams
): Promise<{
  markup: string;
  chartType: string;
  summary: string;
  charCount: number;
}> {
  const qEn = (params.questionEn || '').trim().slice(0, 6000);
  const qHi = (params.questionHi || '').trim().slice(0, 6000);
  const hint = (params.visualHint || '').trim().slice(0, 400);

  if (!qEn && !qHi && !params.croppedImageBase64 && !params.pdfBase64) {
    throw new GeminiApiError(
      'Provide question text, a PDF, or a cropped image to generate a chart or table.',
      400,
      'INVALID_INPUT'
    );
  }

  const mode =
    params.preferredType === 'svg' || params.preferredType === 'table'
      ? params.preferredType
      : 'auto';

  const parts: Array<
    { inlineData: { mimeType: string; data: string } } | { text: string }
  > = [];

  if (
    typeof params.croppedImageBase64 === 'string' &&
    params.croppedImageBase64.startsWith('data:image/')
  ) {
    const mimeMatch = params.croppedImageBase64.match(
      /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i
    );
    if (mimeMatch) {
      parts.push({
        inlineData: {
          mimeType:
            mimeMatch[1].toLowerCase() === 'image/jpg'
              ? 'image/jpeg'
              : mimeMatch[1].toLowerCase(),
          data: mimeMatch[2].replace(/\s+/g, ''),
        },
      });
    }
  } else if (typeof params.pdfBase64 === 'string' && params.pdfBase64.trim()) {
    const cleanPdf = (
      params.pdfBase64.includes(',')
        ? params.pdfBase64.split(',')[1]
        : params.pdfBase64
    ).replace(/\s+/g, '');
    if (cleanPdf) {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanPdf,
        },
      });
    }
  }

  const promptLines = [
    'Generate clean, crisp, print-ready visual source code for this Indian competitive exam question / DI set.',
    params.questionId ? `Question ID: ${params.questionId.slice(0, 60)}` : '',
    params.subject ? `Subject: ${params.subject.slice(0, 60)}` : '',
    params.topic ? `Topic: ${params.topic.slice(0, 80)}` : '',
    hint ? `Visual Hint: ${hint}` : '',
    qEn ? `Question Text (English):\n${qEn}` : '',
    qHi ? `Question Text (Hindi):\n${qHi}` : '',
    '',
    'Output Requirements (STRICT):',
    mode === 'table'
      ? '1. Output a clean semantic HTML <table>...</table> with crisp borders, light header shading (#f1f5f9), dark readable text (#0f172a), and right/center-aligned numbers.'
      : mode === 'svg'
        ? '1. Output a crisp, self-contained vector <svg viewBox="0 0 560 320" width="100%" xmlns="http://www.w3.org/2000/svg">...</svg> (bar chart, pie chart, line graph, Venn diagram, or clean geometry figure) with a white background <rect>, clear axes/gridlines, distinct accessible colors (#4f46e5, #0ea5e9, #10b981, #f59e0b, #ef4444), legible font-size (11-13px), exact data value labels, and legend.'
        : '1. Choose the BEST crisp format: if the data is tabular, output a clean HTML <table>...</table>; if it is a bar graph, pie chart, line graph, Venn diagram, or geometric figure, output a crisp self-contained <svg viewBox="0 0 560 320" width="100%" xmlns="http://www.w3.org/2000/svg">...</svg> with white background, axes/gridlines, exact numeric data labels, and legend.',
    '2. The final markup MUST be compact and strictly under 12,000 characters (hard max 15,000 chars) so it fits effortlessly in a Google Sheet cell.',
    '3. Use ONLY standard SVG or HTML table tags and inline styling/attributes. NEVER include <script>, <style>, <foreignObject>, external URLs, or event handlers (onclick/onload).',
    '4. Preserve every exact number, percentage, label, and unit from the PDF/image/question text accurately.',
  ]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: promptLines });

  const rawText = await callGeminiDirectRest(
    personalApiKey,
    {
      systemInstruction: {
        parts: [
          {
            text: 'You are a precision data-visualization & exam typesetting engineer. Return strictly valid JSON containing compact, publication-grade SVG or HTML table markup ready for A4 print.',
          },
        ],
      },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            markup: { type: 'STRING' },
            chartType: { type: 'STRING' },
            summary: { type: 'STRING' },
          },
          required: ['markup', 'chartType', 'summary'],
        },
      },
    },
    'AI chart generation'
  );

  const parsed = parseGeminiJsonStrict<{
    markup?: string;
    chartType?: string;
    summary?: string;
  }>(rawText, 'AI chart generation');

  const cleanedMarkup = sanitizeClientVisualMarkup(parsed.markup ?? '', 15000);
  if (!cleanedMarkup) {
    throw new GeminiApiError(
      'Gemini did not return valid SVG or HTML Table markup under 15,000 characters. Use "Crop from PDF" to attach it as compressed Base64 instead.',
      422,
      'INVALID_MARKUP'
    );
  }

  return {
    markup: cleanedMarkup,
    chartType: String(parsed.chartType ?? 'Chart').trim(),
    summary: String(parsed.summary ?? 'Generated compact chart markup.').trim(),
    charCount: cleanedMarkup.length,
  };
}
