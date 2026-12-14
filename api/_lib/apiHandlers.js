import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const PERSONAL_KEY_GEMINI_MODEL = 'gemini-2.5-flash';
export const PUBLIC_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];
const unavailableModelsCache = new Set();
export const DEFAULT_MASTER_SHEETS_URL =
  'https://script.google.com/macros/s/AKfycbzf45NuKQAwW_zKAKHY--RviXuKpfxqmq11SPbyfsDjO1Ro_o8ZEi1Z2JAqh0471wbBQg/exec';

export const QUESTION_COLUMNS = [
  'question_id',
  'parent_id',
  'exam_vertical',
  'target_exams',
  'exam_stage',
  'subject',
  'topic',
  'sub_topic',
  'difficulty',
  'question_type',
  'question_en',
  'question_hi',
  'image_url',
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
  'correct_opt',
  'solution_en',
  'solution_hi',
  'pyq_source',
  'usage_channel',
  'author',
  'qa_status',
];

const EXAM_VERTICAL_ENUM = ['Banking', 'SSC', 'Railway_UP'];
const TARGET_EXAMS_ENUM = [
  'SBI PO',
  'SBI Clerk',
  'IBPS PO',
  'IBPS Clerk',
  'RRB PO',
  'LIC AAO',
  'SSC CGL',
  'SSC CHSL',
  'SSC MTS',
  'SSC GD',
  'RRB NTPC',
  'RRB ALP',
  'RRB Group D',
  'UP Police Constable',
  'UP SI',
  'UPSSSC PET',
];
const EXAM_STAGE_ENUM = [
  'Prelims',
  'Mains',
  'Tier-1',
  'Tier-2',
  'CBT-1',
  'CBT-2',
  'One-Day Exam',
];
const SUBJECT_ENUM = [
  'Quant',
  'Reasoning',
  'English',
  'General Awareness',
  'UP GK',
  'General Science',
  'Current Affairs',
  'Computer',
];
const DIFFICULTY_ENUM = ['Easy', 'Moderate', 'Hard'];
const QUESTION_TYPE_ENUM = [
  'MCQ_4_Opt',
  'MCQ_5_Opt',
  'Caselet_Set',
  'Data_Sufficiency',
  'Quantity_Comparison',
];
const CORRECT_OPT_ENUM = ['A', 'B', 'C', 'D', 'E'];
const USAGE_CHANNEL_ENUM = [
  'Unused',
  'YT_Live',
  'Telegram_Poll',
  'Free_Quiz',
  'Paid_Mock_01',
  'Paid_Mock_02',
];
const QA_STATUS_ENUM = ['Draft', 'Needs_Fix', 'Approved'];

const ALLOWED_SHEETS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

export function hasServerFallbackGeminiKey() {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey.trim() && apiKey !== 'MY_GEMINI_API_KEY');
}

export function extractPersonalKeyFromHeaders(headers) {
  if (!headers || typeof headers !== 'object') return '';
  const raw =
    headers['x-user-gemini-key'] ??
    headers['X-User-Gemini-Key'] ??
    headers['X-USER-GEMINI-KEY'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, '').trim().slice(0, 200);
}

export class GeminiRouteError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getGeminiClient(personalApiKey) {
  const cleanPersonalKey = String(personalApiKey ?? '')
    .replace(/[\r\n\t]+/g, '')
    .trim();
  const usingPersonalKey = cleanPersonalKey.length > 0;
  const serverKey = hasServerFallbackGeminiKey()
    ? process.env.GEMINI_API_KEY.trim()
    : '';
  const resolvedKey = usingPersonalKey ? cleanPersonalKey : serverKey;

  if (!resolvedKey) {
    throw new GeminiRouteError(
      'A Gemini API key is required. Paste your free personal Gemini API key in Settings.',
      401,
      'API_KEY_REQUIRED'
    );
  }

  return {
    ai: new GoogleGenAI({
      apiKey: resolvedKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
    usingPersonalKey,
  };
}

function parseGeminiError(err, fallbackMessage, usingPersonalKey = false) {
  if (err instanceof GeminiRouteError) {
    return {
      status: err.status,
      message: err.message,
      code: err.code,
      retryable: false,
      modelNotFound: false,
    };
  }

  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  let status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof err.status === 'number'
      ? err.status
      : 500;
  let message = rawMessage.trim() || fallbackMessage;
  let upstreamStatusText = '';

  if (message.startsWith('{')) {
    try {
      const parsed = JSON.parse(message);
      if (parsed && parsed.error) {
        if (typeof parsed.error.code === 'number') status = parsed.error.code;
        if (
          typeof parsed.error.message === 'string' &&
          parsed.error.message.trim()
        ) {
          message = parsed.error.message.trim();
        }
        if (typeof parsed.error.status === 'string') {
          upstreamStatusText = parsed.error.status.toUpperCase();
        }
      }
    } catch {
      // Keep original message if not valid JSON
    }
  }

  const lower = `${message} ${upstreamStatusText}`.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return {
      status: status === 403 ? 403 : 401,
      code: 'INVALID_API_KEY',
      message: usingPersonalKey
        ? `Personal Gemini API key rejected (${status}): ${message}`
        : `Gemini API key authentication failed (${status}): ${message}`,
      retryable: false,
      modelNotFound: false,
    };
  }

  if (
    status === 404 ||
    lower.includes('not_found') ||
    (lower.includes('models/') && lower.includes('not found')) ||
    lower.includes('is not supported for generatecontent')
  ) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message,
      retryable: true,
      modelNotFound: true,
    };
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: usingPersonalKey
        ? `Gemini API quota exceeded (429): ${message}`
        : `Shared Gemini API quota exceeded (429): ${message}. Add your personal Gemini API key in Settings to continue immediately.`,
      retryable: true,
      modelNotFound: false,
    };
  }

  const retryable =
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('timeout') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset');

  if (
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable')
  ) {
    return {
      status: 503,
      code: 'SERVICE_BUSY',
      message: `AI service is temporarily busy (503): ${message.slice(0, 180)}`,
      retryable: true,
      modelNotFound: false,
    };
  }

  const safeHttpStatus = status >= 400 && status <= 599 ? status : 500;
  return { status: safeHttpStatus, message, retryable, modelNotFound: false };
}

function adaptConfigForModel(model, rawConfig) {
  if (!rawConfig) return rawConfig;
  const config = { ...rawConfig };

  if (model.startsWith('gemini-4-')) {
    delete config.temperature;
    delete config.topP;
    delete config.topK;
    delete config.candidateCount;
    if (config.thinkingConfig && 'thinkingBudget' in config.thinkingConfig) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
  } else if (model.startsWith('gemini-3.5-') || model.startsWith('gemini-3-')) {
    if (config.thinkingConfig && 'thinkingBudget' in config.thinkingConfig) {
      config.thinkingConfig = {
        thinkingLevel: model.includes('flash-lite')
          ? ThinkingLevel.MINIMAL
          : ThinkingLevel.LOW,
      };
    }
  } else if (model.startsWith('gemini-2.0-')) {
    // Gemini 2.0 Flash does not accept thinkingConfig
    delete config.thinkingConfig;
  } else if (model.includes('2.5-pro')) {
    // Gemini 2.5 Pro does not support thinkingBudget: 0
    if (
      config.thinkingConfig &&
      'thinkingBudget' in config.thinkingConfig &&
      Number(config.thinkingConfig.thinkingBudget) === 0
    ) {
      delete config.thinkingConfig;
    }
  }

  return config;
}

async function generateContentWithRetry(ai, params, usingPersonalKey = false) {
  // Use separate serving pools so if gemini-2.5-flash experiences high demand (503) on Vercel,
  // requests immediately succeed on gemini-2.5-flash-lite or gemini-2.0-flash without hanging.
  const rawPlan = usingPersonalKey
    ? [
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
        'gemini-2.5-pro',
        'gemini-2.5-flash',
      ]
    : [
        GEMINI_MODEL,
        GEMINI_FALLBACK_MODEL,
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
      ];

  const modelPlan = rawPlan.filter((m) => !unavailableModelsCache.has(m));
  const activePlan = modelPlan.length > 0 ? modelPlan : rawPlan;
  let lastError = null;
  const attemptedModels = [];

  for (let attempt = 0; attempt < activePlan.length; attempt++) {
    const model = activePlan[attempt];
    attemptedModels.push(model);
    try {
      const response = await ai.models.generateContent({
        ...params,
        config: adaptConfigForModel(model, params.config),
        model,
      });
      return { response, modelUsed: model };
    } catch (err) {
      lastError = err;
      const parsed = parseGeminiError(err, 'AI request failed.', usingPersonalKey);
      if (parsed.modelNotFound) {
        unavailableModelsCache.add(model);
      }

      const isLast = attempt === activePlan.length - 1;
      const isModelConfigReject =
        parsed.status === 400 &&
        /thinking|budget|schema|unsupported|invalid argument/i.test(parsed.message);

      // On 429 quota exceeded on one model (e.g. 2.5-flash RPM), allow trying another model pool
      // like 2.5-flash-lite or 2.0-flash before giving up!
      const canFallbackModel =
        parsed.retryable ||
        parsed.modelNotFound ||
        isModelConfigReject ||
        parsed.code === 'QUOTA_EXCEEDED';

      const shouldStop = !canFallbackModel || isLast;

      if (shouldStop) {
        console.error(
          `[gemini] final attempt ${attempt + 1}/${activePlan.length} on ${model} failed (${parsed.status}): ${parsed.message}`
        );
        if (parsed.code === 'SERVICE_BUSY') {
          const uniqueTried = Array.from(new Set(attemptedModels)).join(', ');
          throw new GeminiRouteError(
            `AI models (${uniqueTried}) are temporarily busy right now (503). Please click retry in a few seconds.`,
            503,
            'SERVICE_BUSY'
          );
        }
        throw err;
      }

      const nextModel = activePlan[attempt + 1];
      console.info(
        `[gemini] ${parsed.modelNotFound ? 'model unavailable (404)' : `status ${parsed.status}`} on ${model}; switching to ${nextModel} (attempt ${attempt + 2}/${activePlan.length})`
      );
      if (!parsed.modelNotFound && nextModel === model) {
        await new Promise((resolve) => setTimeout(resolve, 900));
      } else if (!parsed.modelNotFound) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
  }

  throw lastError ?? new Error('AI request failed.');
}

function safeParseJsonResponse(rawText, errorHint) {
  let cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  const fencedMatch = cleaned.match(/```(?:json|JSON)?\s*([\s\S]*?)\s*```/);
  if (fencedMatch && fencedMatch[1]) {
    cleaned = fencedMatch[1].trim();
  } else {
    cleaned = cleaned
      .replace(/^```(?:json|JSON)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch (firstErr) {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1));
      } catch {
        // Fall through to report exact JSON parse error
      }
    }
    const detail = firstErr instanceof Error ? firstErr.message : String(firstErr);
    throw new Error(`${errorHint} (JSON parse error: ${detail})`);
  }
}

function cleanServerPlainText(raw, preserveNewlines = true) {
  if (!raw) return '';
  const sep = preserveNewlines ? '\n' : ' ';
  const stripped = String(raw)
    .replace(/<\s*br\s*\/?\s*>/gi, sep)
    .replace(
      /<\/\s*(?:p|div|li|tr|h[1-6])\s*>\s*<\s*(?:p|div|li|tr|h[1-6])\b[^>]*>/gi,
      sep
    )
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, sep)
    .replace(
      /<\s*(?:p|div|li|ul|ol|span|b|strong|i|em|u|font|h[1-6])\b[^>]*>/gi,
      ''
    )
    .replace(/<\/\s*(?:ul|ol|span|b|strong|i|em|u|font)\s*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  return preserveNewlines
    ? stripped
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : stripped.replace(/\s+/g, ' ').trim();
}

function sanitizeNormalizedBox(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return undefined;
  const [ymin, xmin, ymax, xmax] = nums.map((n) =>
    Math.max(0, Math.min(1000, Math.round(n)))
  );
  if (ymax - ymin < 25 || xmax - xmin < 25) return undefined;
  return [ymin, xmin, ymax, xmax];
}

function buildQuestionObjectSchema() {
  const properties = {
    question_id: {
      type: Type.STRING,
      description:
        'Unique alphanumeric question ID containing ONLY uppercase letters and numbers with NO symbols, underscores, hyphens, or spaces (e.g., BNKQA0001 for SCQ or Comp Main, and BNKQA0001Q1 for Comp Child).',
    },
    parent_id: {
      type: Type.STRING,
      description:
        'Empty string "" for standalone SCQ or Comp Main Passage rows. For Child questions belonging to a Comprehension / DI / Puzzle / Caselet set, set this strictly to the Main Passage alphanumeric question_id with NO symbols (e.g., BNKQA0001).',
    },
    exam_vertical: {
      type: Type.STRING,
      enum: EXAM_VERTICAL_ENUM,
      description: 'Must be strictly one of: Banking, SSC, Railway_UP.',
    },
    target_exams: {
      type: Type.STRING,
      enum: TARGET_EXAMS_ENUM,
      nullable: true,
      description:
        'Exact target exam name from allowed list (e.g., SBI PO, SSC CGL, RRB NTPC, UP Police Constable), or null if unknown.',
    },
    exam_stage: {
      type: Type.STRING,
      enum: EXAM_STAGE_ENUM,
      nullable: true,
      description:
        'Must be strictly one of: Prelims, Mains, Tier-1, Tier-2, CBT-1, CBT-2, One-Day Exam, or null if unknown.',
    },
    subject: {
      type: Type.STRING,
      enum: SUBJECT_ENUM,
      description:
        'Must be strictly one of: Quant, Reasoning, English, General Awareness, UP GK, General Science, Current Affairs, Computer.',
    },
    topic: {
      type: Type.STRING,
      description:
        'Primary syllabus topic (e.g., Percentage, Syllogism, Trigonometry, Indian Polity). Leave empty if unsure.',
    },
    sub_topic: {
      type: Type.STRING,
      description:
        'Granular sub-topic (e.g., Successive Percentage Change, Fundamental Rights). Leave empty if unsure.',
    },
    difficulty: {
      type: Type.STRING,
      enum: DIFFICULTY_ENUM,
      nullable: true,
      description: 'Strictly one of: Easy, Moderate, Hard, or null if unsure.',
    },
    question_type: {
      type: Type.STRING,
      enum: QUESTION_TYPE_ENUM,
      description:
        'Strictly one of: MCQ_4_Opt, MCQ_5_Opt, Caselet_Set, Data_Sufficiency, Quantity_Comparison.',
    },
    question_en: {
      type: Type.STRING,
      description:
        'Complete question text in English. Empty string if not present in the PDF.',
    },
    question_hi: {
      type: Type.STRING,
      description:
        'Complete question text in Hindi (Devanagari script). Empty string if not present in the PDF.',
    },
    image_url: {
      type: Type.STRING,
      description: 'Image URL, compact HTML <table>, or compact <svg> if applicable, otherwise empty string.',
    },
    opt_a_en: {
      type: Type.STRING,
      description: 'Option A text in English (without "A." prefix).',
    },
    opt_b_en: {
      type: Type.STRING,
      description: 'Option B text in English (without "B." prefix).',
    },
    opt_c_en: {
      type: Type.STRING,
      description: 'Option C text in English (without "C." prefix).',
    },
    opt_d_en: {
      type: Type.STRING,
      description: 'Option D text in English (without "D." prefix).',
    },
    opt_e_en: {
      type: Type.STRING,
      description: 'Option E text in English if 5 options exist, else empty string.',
    },
    opt_a_hi: {
      type: Type.STRING,
      description: 'Option A text in Hindi (Devanagari). Empty string if not in PDF.',
    },
    opt_b_hi: {
      type: Type.STRING,
      description: 'Option B text in Hindi (Devanagari). Empty string if not in PDF.',
    },
    opt_c_hi: {
      type: Type.STRING,
      description: 'Option C text in Hindi (Devanagari). Empty string if not in PDF.',
    },
    opt_d_hi: {
      type: Type.STRING,
      description: 'Option D text in Hindi (Devanagari). Empty string if not in PDF.',
    },
    opt_e_hi: {
      type: Type.STRING,
      description: 'Option E text in Hindi if 5 options exist, else empty string.',
    },
    correct_opt: {
      type: Type.STRING,
      enum: CORRECT_OPT_ENUM,
      nullable: true,
      description:
        'Single capital letter A, B, C, D, or E if answer key is present in PDF, otherwise null.',
    },
    solution_en: {
      type: Type.STRING,
      description:
        'Detailed step-by-step explanation in English if present in PDF (may include compact <table class="sol-table">...</table> for Puzzle/DI arrangements or compact inline <svg>...</svg> for Venn/Direction/Blood-Relation diagrams, total strictly under 45,000 chars), otherwise empty string.',
    },
    solution_hi: {
      type: Type.STRING,
      description:
        'Detailed step-by-step explanation in Hindi if present in PDF (may include compact <table class="sol-table">...</table> for Puzzle/DI arrangements or compact inline <svg>...</svg> for Venn/Direction/Blood-Relation diagrams, total strictly under 45,000 chars), otherwise empty string.',
    },
    pyq_source: {
      type: Type.STRING,
      description:
        'Previous year question exam citation if present (e.g., "SBI PO Prelims 2024"), else empty string.',
    },
    usage_channel: {
      type: Type.STRING,
      enum: USAGE_CHANNEL_ENUM,
      description: 'Default to "Unused" unless specified.',
    },
    author: {
      type: Type.STRING,
      description: 'Auto-assigned name of the signed-in team member.',
    },
    qa_status: {
      type: Type.STRING,
      enum: QA_STATUS_ENUM,
      description: 'Default to "Draft" for newly extracted questions.',
    },
    has_image: {
      type: Type.BOOLEAN,
      description:
        'Set to true if this question or DI set relies on ANY visual element in the PDF (data table, bar graph, pie chart, line graph, Venn diagram, geometry figure, or scanned diagram). Otherwise false.',
    },
    visual_hint: {
      type: Type.STRING,
      description:
        'Short label describing the detected visual (e.g., "Bar graph of monthly sales", "Data table of branch loans", "Scanned geometry triangle diagram"), or empty string "" if none.',
    },
    question_page: {
      type: Type.INTEGER,
      description:
        '1-indexed original PDF page number where this question (or Comp Main passage) appears (or 0 if unknown).',
    },
    solution_page: {
      type: Type.INTEGER,
      description:
        '1-indexed original PDF page number where this question\'s solution/explanation appears (or 0 if no solution exists in the PDF).',
    },
    question_visual_page: {
      type: Type.INTEGER,
      description:
        '1-indexed PDF page number where the question chart/graph/diagram/figure appears (or 0 if none).',
    },
    question_visual_box: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description:
        'Tight normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 coordinates enclosing the question chart/graph/figure on question_visual_page, or empty array [] if none.',
    },
    solution_visual_page: {
      type: Type.INTEGER,
      description:
        '1-indexed PDF page number where ANY diagram, figure, Venn diagram, direction map, blood-relation family tree, geometry sketch, seating/circular arrangement figure, dice/mirror/paper-folding figure, chart, graph, or visual image appears INSIDE THE SOLUTION section for this question (or 0 if the solution has no visual image/diagram).',
    },
    solution_visual_box: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description:
        'Tight normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 coordinates tightly enclosing the solution diagram/figure/image on solution_visual_page so the app AUTOMATICALLY crops and embeds it into solution_en and solution_hi! Empty array [] if none.',
    },
  };

  const nullableEnumFields = new Set([
    'target_exams',
    'exam_stage',
    'difficulty',
    'correct_opt',
  ]);

  return {
    type: Type.OBJECT,
    properties,
    required: [
      ...QUESTION_COLUMNS.filter((col) => !nullableEnumFields.has(col)),
      'has_image',
      'visual_hint',
      'question_page',
      'solution_page',
      'question_visual_page',
      'question_visual_box',
      'solution_visual_page',
      'solution_visual_box',
    ],
  };
}

function sanitizeServerVisualMarkup(raw, maxChars = 15000) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }

  const cleaned = trimmed
    .replace(/^```(?:html|svg|xml)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .trim();

  const lower = cleaned.toLowerCase();
  const isMarkup = lower.includes('<svg') || lower.includes('<table');
  if (!isMarkup || cleaned.length > maxChars) {
    return '';
  }

  return cleaned;
}

function sanitizeServerSolutionHtml(raw, maxChars = 45000) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';

  let cleaned = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/data\s*:\s*image\/svg\+xml/gi, '')
    .trim();

  cleaned = cleaned.replace(/<table(?![^>]*class=)/gi, '<table class="sol-table"');

  if (cleaned.length > maxChars) {
    const withoutHeavyVisuals = cleaned
      .replace(/<svg[\s\S]*?<\/svg>/gi, '')
      .replace(/<img[^>]*>/gi, '')
      .trim();
    cleaned =
      withoutHeavyVisuals.length <= maxChars
        ? withoutHeavyVisuals
        : withoutHeavyVisuals.slice(0, maxChars);
  }

  return cleaned;
}

function validateAllowedSheetsUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    throw new Error('Invalid Google Apps Script URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Google Apps Script URL must use HTTPS.');
  }

  if (!ALLOWED_SHEETS_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      'URL host is not allowed. Only official Google Apps Script URLs (script.google.com) are permitted.'
    );
  }

  if (
    parsed.hostname.toLowerCase() === 'script.google.com' &&
    !parsed.pathname.includes('/macros/')
  ) {
    throw new Error(
      'URL must point to a Google Apps Script Web App deployment (/macros/s/.../exec).'
    );
  }

  return parsed;
}

async function fetchGoogleAppsScriptSafe(targetUrl, method, bodyString) {
  let currentUrl = targetUrl;
  let currentMethod = method;
  let currentBody = bodyString;

  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    try {
      const headers = {
        Accept: 'application/json, text/plain, */*',
      };
      if (currentMethod === 'POST' && currentBody !== undefined) {
        headers['Content-Type'] = 'text/plain;charset=utf-8';
      }

      const response = await fetch(currentUrl.toString(), {
        method: currentMethod,
        headers,
        body: currentMethod === 'POST' ? currentBody : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(
            `Received redirect (${response.status}) without Location header.`
          );
        }
        const nextUrl = new URL(location, currentUrl);
        if (
          nextUrl.protocol !== 'https:' ||
          !ALLOWED_SHEETS_HOSTS.has(nextUrl.hostname.toLowerCase())
        ) {
          throw new Error(
            'Blocked redirect to an untrusted host outside Google Apps Script.'
          );
        }
        currentUrl = nextUrl;
        if (
          response.status === 301 ||
          response.status === 302 ||
          response.status === 303
        ) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        continue;
      }

      const text = await response.text();
      return {
        status: response.status,
        contentType: response.headers.get('content-type') || 'text/plain',
        text,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('Too many redirects while contacting Google Apps Script.');
}

export function getHealthResponse() {
  return {
    status: 200,
    body: {
      ok: true,
      model: GEMINI_MODEL,
      personalKeyModel: PERSONAL_KEY_GEMINI_MODEL,
      fallbackModel: GEMINI_FALLBACK_MODEL,
      hasServerFallbackKey: hasServerFallbackGeminiKey(),
    },
  };
}

export async function handleExtractPdf(body, personalApiKey = '') {
  try {
    const {
      pdfBase64,
      pageImages,
      fileName,
      defaultVertical,
      defaultTargetExam,
      defaultStage,
      defaultAuthor,
      defaultSubject,
      defaultUsageChannel,
      idPrefix,
      startSequence,
      instructions,
      autoGenerateCharts,
    } = body ?? {};

    const hasPdfBase64 =
      typeof pdfBase64 === 'string' && pdfBase64.trim().length > 0;
    const validPageImages = Array.isArray(pageImages)
      ? pageImages.filter(
          (p) =>
            p &&
            typeof p.dataUrl === 'string' &&
            p.dataUrl.startsWith('data:image/')
        )
      : [];

    if (!hasPdfBase64 && validPageImages.length === 0) {
      return { status: 400, body: { error: 'PDF file payload is required.' } };
    }

    if (hasPdfBase64 && pdfBase64.length > 22 * 1024 * 1024) {
      return {
        status: 413,
        body: {
          error: 'PDF file is too large. Please upload a PDF under 15 MB.',
        },
      };
    }

    const vertical =
      typeof defaultVertical === 'string' &&
      EXAM_VERTICAL_ENUM.includes(defaultVertical.trim())
        ? defaultVertical.trim()
        : 'Banking';
    const targetExam =
      typeof defaultTargetExam === 'string' &&
      TARGET_EXAMS_ENUM.includes(defaultTargetExam.trim())
        ? defaultTargetExam.trim()
        : '';
    const stage =
      typeof defaultStage === 'string' &&
      EXAM_STAGE_ENUM.includes(defaultStage.trim())
        ? defaultStage.trim()
        : 'Prelims';
    const defaultLeadForVertical =
      vertical === 'SSC' ? 'Manoj' : vertical === 'Railway_UP' ? 'Sachin' : 'Amit';
    const author =
      typeof defaultAuthor === 'string' && defaultAuthor.trim()
        ? defaultAuthor.trim().slice(0, 60)
        : defaultLeadForVertical;
    const subjectHint =
      typeof defaultSubject === 'string' &&
      SUBJECT_ENUM.includes(defaultSubject.trim())
        ? defaultSubject.trim()
        : 'Quant';
    const usageChannel =
      typeof defaultUsageChannel === 'string' &&
      USAGE_CHANNEL_ENUM.includes(defaultUsageChannel.trim())
        ? defaultUsageChannel.trim()
        : 'Unused';
    const rawPrefix =
      typeof idPrefix === 'string'
        ? idPrefix.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12)
        : '';
    const prefix = rawPrefix.length >= 2 ? rawPrefix : 'BNKQA';
    const seqStart =
      typeof startSequence === 'number' &&
      Number.isFinite(startSequence) &&
      startSequence > 0
        ? Math.floor(startSequence)
        : 1;
    const extraNote =
      typeof instructions === 'string' && instructions.trim()
        ? instructions.trim().slice(0, 600)
        : '';
    const shouldAutoGenCharts = autoGenerateCharts !== false;

    const { ai, usingPersonalKey } = getGeminiClient(personalApiKey);

    const pageNumbersList = validPageImages
      .map((p, i) => Number(p.pageNumber) || i + 1)
      .join(', ');

    const promptText = [
      validPageImages.length > 0
        ? `Extract ALL exam questions from these rendered PDF pages (original PDF page numbers: ${pageNumbersList}) into the exact Google Sheets JSON schema.`
        : 'Extract ALL exam questions from this PDF into the exact Google Sheets JSON schema.',
      'Context Defaults (use these exact enum strings):',
      `- exam_vertical: "${vertical}" (allowed: ${EXAM_VERTICAL_ENUM.join(', ')})`,
      targetExam
        ? `- target_exams: "${targetExam}"`
        : `- target_exams: pick exact exam from (${TARGET_EXAMS_ENUM.join(', ')}) or null`,
      `- exam_stage: "${stage}" (allowed: ${EXAM_STAGE_ENUM.join(', ')})`,
      `- subject: "${subjectHint}" (allowed: ${SUBJECT_ENUM.join(', ')})`,
      `- usage_channel: "${usageChannel}" (allowed: ${USAGE_CHANNEL_ENUM.join(', ')})`,
      `- author: "${author}"`,
      `- question_id numbering: MUST contain ONLY letters and numbers (NO symbols, NO underscores, NO hyphens, NO spaces). Start from "${prefix}${String(seqStart).padStart(4, '0')}" and increment sequentially (${prefix}${String(seqStart + 1).padStart(4, '0')}, etc.).`,
      `- qa_status: Always set to "Draft" (allowed: ${QA_STATUS_ENUM.join(', ')}).`,
      extraNote ? `Additional Editor Instructions: ${extraNote}` : '',
      '',
      'Extraction Rules:',
      '1. Preserve exact mathematical expressions, symbols, fractions, currency (Rs. / ₹), tables, and punctuation. STRICT PLAIN TEXT FOR QUESTIONS & OPTIONS: NEVER output <br>, <p>, <b>, or ANY HTML tags inside question_en, question_hi, or opt_a..opt_e — use plain text with real newline characters (\\n) only! HTML tags (<br>, <b>, <table>) are ONLY allowed inside solution_en and solution_hi.',
      '2. SCQ vs Comprehension (DI / Puzzle / Caselet / RC) Parent-Child Structure:',
      '   - For standalone Single Choice Questions (SCQ): set parent_id to "" and question_type to "MCQ_5_Opt" (Banking 5-option) or "MCQ_4_Opt" (4-option).',
      '   - For Comprehension / DI / Puzzle / Seating Arrangement / Caselet sets (one common direction/passage/data table followed by multiple sub-questions):',
      `     a) First emit 1 Main Parent row with alphanumeric question_id (e.g. ${prefix}${String(seqStart).padStart(4, '0')}), parent_id: "", question_type: "Caselet_Set", putting the FULL shared directions/passage/data in question_en / question_hi, leaving opt_a..opt_e empty "" and correct_opt: null.`,
      `     b) Then emit each sub-question as a separate Child row with its own alphanumeric ID (<MAINID>Q1, <MAINID>Q2, e.g. ${prefix}${String(seqStart).padStart(4, '0')}Q1 with NO underscores or symbols), parent_id set strictly to <MAINID>, question_type set to "MCQ_5_Opt" or "MCQ_4_Opt", and its own question text, options, correct_opt, and solution.`,
      '3. Charts, Graphs, Tables & Diagrams Auto-Detection (STRICTLY OPTIONAL — ONLY when actually printed in the PDF!):',
      '   - Images/charts are OPTIONAL on Comprehension / Caselet / Puzzle / RC questions! Many Comp sets (Reading Comprehension passages, word-problem Caselets, Seating Arrangement / Floor / Box Puzzles, Cloze Tests, Parajumbles) are PURE TEXT with NO chart or figure.',
      '   - For ANY text-only question or Comp Main Passage that does NOT have a printed chart, graph, diagram, figure, or table in the PDF, you MUST set has_image: false, image_url: "", visual_hint: "", question_visual_page: 0, question_visual_box: []. NEVER invent or force a chart/SVG/image if none exists in the PDF!',
      '   - ONLY when a question or DI Main Passage actually contains/depends on a printed visual element (data table, bar graph, pie chart, line graph, Venn diagram, geometry figure, mirror/paper-folding figure, or scanned diagram), set has_image: true, set visual_hint to a short clear label (e.g., "Bar graph of monthly sales", "Geometry circle figure"), AND set question_visual_page (1-indexed original PDF page number) + question_visual_box ([ymin, xmin, ymax, xmax] normalized 0..1000 tightly around the figure/graph/chart so our app can auto-crop it cleanly from the PDF if needed!).',
      shouldAutoGenCharts
        ? '   - If a genuine printed visual IS a DATA TABLE or a STANDARD CHART (bar graph, pie chart, line graph) with clearly readable values, generate clean, compact, self-contained HTML <table>...</table> OR crisp vector <svg viewBox="0 0 560 300" xmlns="http://www.w3.org/2000/svg">...</svg> code (STRICTLY under 12,000 characters, light white background, clear dark axis/data labels, no scripts/events) directly inside image_url AND still provide question_visual_page + question_visual_box. For complex visual/geometry/non-verbal reasoning diagrams or scanned images, leave image_url as "" and provide exact question_visual_page + question_visual_box so the app auto-crops the exact PDF diagram!'
        : '   - If a genuine printed visual exists, leave image_url as "" (unless a clean URL is printed), set has_image: true with visual_hint, and provide exact question_visual_page + question_visual_box so the app auto-crops it automatically from the PDF.',
      '4. Do NOT fabricate missing translations during initial extraction: if the PDF only contains English, leave question_hi, opt_*_hi, and solution_hi as empty strings "" so our QA reviewer clearly sees missing language warnings. If the PDF only contains Hindi, leave *_en fields empty "". If the PDF is bilingual, extract BOTH English and Hindi cleanly.',
      '5. Strip option prefixes like "(a)", "A.", "1)", "(1)" from opt_a_en..opt_e_en and opt_a_hi..opt_e_hi.',
      '6. Set correct_opt strictly to a single uppercase letter ("A", "B", "C", "D", or "E") if an answer key is present in the PDF; otherwise return null.',
      '7. Infer subject (from allowed list), topic, sub_topic, difficulty ("Easy" | "Moderate" | "Hard" | null), and pyq_source accurately when determinable from the PDF.',
      '8. Step-by-Step Solutions, Exact Page Numbers & AUTOMATIC Solution Image/Diagram Extraction:',
      '   - ALWAYS set question_page (1-indexed original PDF page where this question appears) and solution_page (1-indexed original PDF page where this question\'s solution appears, or 0 if no solution is in the PDF) for EVERY extracted item!',
      '   - Extract step-by-step solutions into solution_en / solution_hi if solutions appear in the PDF; otherwise leave "".',
      '   - STRICT LINE-BY-LINE FORMATTING: NEVER collapse calculation steps into a single paragraph! Put headings like <b>Solution:</b><br> or <b>हल:</b><br> on their own line, and place EVERY calculation line, formula, bullet point, and final conclusion ("Hence, option (C) is correct." / "अतः, विकल्प (C) सही है।") on its OWN separate line separated by <br> tags.',
      '   - PUZZLE / SEATING / DI TABLES: Whenever a Reasoning Puzzle, Floor/Box/Seating Arrangement, Scheduling Puzzle, or DI solution contains a table or grid, format that table as clean HTML (<table class="sol-table"><thead><tr><th>...</th></tr></thead><tbody>...</tbody></table>) directly inside solution_en and solution_hi.',
      '   - AUTOMATIC SOLUTION IMAGES & DIAGRAMS (HIGHEST PRIORITY!): Inspect the solution section of EVERY single question visually on the PDF page! Whenever a solution contains ANY visual graphic—including a Venn diagram, syllogism circles, geometry triangle/circle/angle sketch, direction-sense path arrows, blood-relation family tree, circular/linear seating diagram, number-line/alligation cross, mirror/water/dice/paper-folding figure, graph, or embedded image—you MUST set solution_visual_page to its 1-indexed original PDF page number AND solution_visual_box to [ymin, xmin, ymax, xmax] (0..1000 normalized coordinates tightly enclosing the ENTIRE diagram including labels/arrows) so our app AUTOMATICALLY crops and embeds it into BOTH solution_en and solution_hi! If a solution is purely text/math with no diagram/image, set solution_visual_page: 0 and solution_visual_box: [].',
      '   - Keep every solution_en and solution_hi cell string compact (prefer under 10,000 chars, STRICTLY under 45,000 characters).',
      fileName ? `Source PDF filename: ${String(fileName).slice(0, 120)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const contentParts = [];
    if (validPageImages.length > 0) {
      for (let i = 0; i < validPageImages.length; i++) {
        const pageItem = validPageImages[i];
        const pageNum = Number(pageItem.pageNumber) || i + 1;
        const match = pageItem.dataUrl.match(
          /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i
        );
        if (!match) continue;
        contentParts.push({ text: `--- PDF Page ${pageNum} ---` });
        contentParts.push({
          inlineData: {
            mimeType:
              match[1].toLowerCase() === 'image/jpg'
                ? 'image/jpeg'
                : match[1].toLowerCase(),
            data: match[2].replace(/\s+/g, ''),
          },
        });
      }
    } else {
      const cleanBase64 = (
        pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64
      ).replace(/\s+/g, '');
      contentParts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanBase64,
        },
      });
    }
    contentParts.push({ text: promptText });

    const { response, modelUsed } = await generateContentWithRetry(
      ai,
      {
        contents: { parts: contentParts },
        config: {
          temperature: 0.1,
          maxOutputTokens: 16384,
          thinkingConfig: { thinkingBudget: 0 },
          systemInstruction:
            'You are an expert Indian competitive exam (SSC, Banking, Railway, UP State) question bank digitizer. Output strictly valid JSON matching the provided schema (supporting SCQ, Comp DI/Puzzle Parent-Child linking via parent_id, strictly alphanumeric question_id/parent_id with no symbols, compact print-ready SVG/HTML table code inside image_url, clean <table class="sol-table"> in solutions, and exact normalized [ymin, xmin, ymax, xmax] 0..1000 bounding boxes for both question_visual_box and solution_visual_box whenever any diagram/image appears in the PDF).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: buildQuestionObjectSchema(),
              },
            },
            required: ['questions'],
          },
        },
      },
      usingPersonalKey
    );

    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new GeminiRouteError(
        'PDF output exceeded single-pass token limit (MAX_TOKENS). Automatically splitting into smaller page batches...',
        502,
        'MAX_TOKENS'
      );
    }

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return {
        status: 502,
        body: {
          error:
            'AI returned an empty response for this PDF. Try a clearer PDF or fewer pages.',
        },
      };
    }

    const parsed = safeParseJsonResponse(
      rawText,
      'AI response was incomplete for this PDF. Try uploading fewer pages per batch.'
    );
    const rawExtracted = Array.isArray(parsed.questions) ? parsed.questions : [];

    const extracted = rawExtracted.map((item) => {
      const sanitized = {};
      for (const col of QUESTION_COLUMNS) {
        const val = item?.[col];
        const strVal = val == null ? '' : String(val).trim();
        if (col === 'question_id' || col === 'parent_id') {
          sanitized[col] = strVal.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        } else if (col === 'question_en' || col === 'question_hi') {
          sanitized[col] = cleanServerPlainText(strVal, true);
        } else if (col.startsWith('opt_')) {
          sanitized[col] = cleanServerPlainText(strVal, false);
        } else if (col === 'image_url') {
          sanitized[col] = sanitizeServerVisualMarkup(strVal, 15000);
        } else if (col === 'solution_en' || col === 'solution_hi') {
          sanitized[col] = sanitizeServerSolutionHtml(strVal, 45000);
        } else {
          sanitized[col] = strVal;
        }
      }
      sanitized.has_image = Boolean(item?.has_image || sanitized.image_url);
      sanitized.visual_hint =
        typeof item?.visual_hint === 'string' ? item.visual_hint.trim() : '';

      const qTextPage = Number(item?.question_page) || 0;
      if (qTextPage > 0) {
        sanitized.question_page = Math.floor(qTextPage);
      }

      const solTextPage = Number(item?.solution_page) || 0;
      if (solTextPage > 0) {
        sanitized.solution_page = Math.floor(solTextPage);
      }

      const qVisPage = Number(item?.question_visual_page) || 0;
      const qVisBox = sanitizeNormalizedBox(item?.question_visual_box);
      if (qVisPage > 0) {
        sanitized.question_visual_page = Math.floor(qVisPage);
        if (!sanitized.question_page) sanitized.question_page = Math.floor(qVisPage);
        if (qVisBox) sanitized.question_visual_box = qVisBox;
      }

      const solVisPage = Number(item?.solution_visual_page) || 0;
      const solVisBox = sanitizeNormalizedBox(item?.solution_visual_box);
      if (solVisPage > 0) {
        sanitized.solution_visual_page = Math.floor(solVisPage);
        if (!sanitized.solution_page) sanitized.solution_page = Math.floor(solVisPage);
        if (solVisBox) sanitized.solution_visual_box = solVisBox;
      }

      return sanitized;
    });

    const usedIds = new Set();
    const remappedParents = new Map();
    let nextFreeSeq = seqStart;

    const allocateNextMainId = () => {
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

    return {
      status: 200,
      body: {
        model: modelUsed,
        keySource: usingPersonalKey ? 'personal' : 'server',
        count: extracted.length,
        questions: extracted,
      },
    };
  } catch (err) {
    const usingPersonalKey = Boolean(String(personalApiKey || '').trim());
    const parsedErr = parseGeminiError(
      err,
      'PDF extraction failed.',
      usingPersonalKey
    );
    console.error(
      '[extract-pdf] error:',
      parsedErr.status,
      parsedErr.code || '',
      parsedErr.message
    );
    return {
      status: parsedErr.status,
      body: { error: parsedErr.message, code: parsedErr.code },
    };
  }
}

export async function handleGenerateChart(body, personalApiKey = '') {
  try {
    const {
      questionId,
      questionEn,
      questionHi,
      subject,
      topic,
      visualHint,
      preferredType,
      pdfBase64,
      croppedImageBase64,
    } = body ?? {};

    const qEn =
      typeof questionEn === 'string' ? questionEn.trim().slice(0, 6000) : '';
    const qHi =
      typeof questionHi === 'string' ? questionHi.trim().slice(0, 6000) : '';
    const hint =
      typeof visualHint === 'string' ? visualHint.trim().slice(0, 400) : '';

    if (!qEn && !qHi && !croppedImageBase64 && !pdfBase64) {
      return {
        status: 400,
        body: {
          error:
            'Provide question text, a PDF, or a cropped image to generate a chart or table.',
        },
      };
    }

    if (typeof pdfBase64 === 'string' && pdfBase64.length > 22 * 1024 * 1024) {
      return {
        status: 413,
        body: { error: 'PDF payload exceeds maximum size.' },
      };
    }
    if (
      typeof croppedImageBase64 === 'string' &&
      croppedImageBase64.length > 6 * 1024 * 1024
    ) {
      return {
        status: 413,
        body: { error: 'Image payload exceeds maximum size.' },
      };
    }

    const mode =
      preferredType === 'svg' || preferredType === 'table'
        ? preferredType
        : 'auto';

    const parts = [];

    if (
      typeof croppedImageBase64 === 'string' &&
      croppedImageBase64.startsWith('data:image/')
    ) {
      const mimeMatch = croppedImageBase64.match(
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
    } else if (typeof pdfBase64 === 'string' && pdfBase64.trim()) {
      const cleanPdf = (
        pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64
      ).replace(/\s+/g, '');
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanPdf,
        },
      });
    }

    const promptLines = [
      'Generate clean, crisp, print-ready visual source code for this Indian competitive exam question / DI set.',
      questionId ? `Question ID: ${String(questionId).slice(0, 60)}` : '',
      subject ? `Subject: ${String(subject).slice(0, 60)}` : '',
      topic ? `Topic: ${String(topic).slice(0, 80)}` : '',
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

    const { ai, usingPersonalKey } = getGeminiClient(personalApiKey);
    const { response, modelUsed } = await generateContentWithRetry(
      ai,
      {
        contents: { parts },
        config: {
          systemInstruction:
            'You are a precision data-visualization & exam typesetting engineer. Return strictly valid JSON containing compact, publication-grade SVG or HTML table markup ready for A4 print.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              markup: {
                type: Type.STRING,
                description:
                  'Compact, self-contained <svg>...</svg> or <table>...</table> source code strictly under 15,000 characters.',
              },
              chartType: {
                type: Type.STRING,
                description:
                  'Short label like "Bar Chart SVG", "Pie Chart SVG", "Line Graph SVG", or "HTML Data Table".',
              },
              summary: {
                type: Type.STRING,
                description: 'One short sentence describing what was generated.',
              },
            },
            required: ['markup', 'chartType', 'summary'],
          },
        },
      },
      usingPersonalKey
    );

    const rawText = (response.text ?? '').trim();
    const parsed = safeParseJsonResponse(
      rawText || '{}',
      'AI could not produce valid chart JSON. Try again or use "Crop from PDF".'
    );

    const cleanedMarkup = sanitizeServerVisualMarkup(parsed.markup ?? '', 15000);
    if (!cleanedMarkup) {
      return {
        status: 422,
        body: {
          error:
            'Could not produce clean SVG/Table markup under 15,000 characters. Use "Crop from PDF" to attach it as compressed Base64 instead.',
        },
      };
    }

    return {
      status: 200,
      body: {
        model: modelUsed,
        keySource: usingPersonalKey ? 'personal' : 'server',
        markup: cleanedMarkup,
        chartType: String(parsed.chartType ?? 'Chart').trim(),
        summary: String(
          parsed.summary ?? 'Generated compact chart markup.'
        ).trim(),
        charCount: cleanedMarkup.length,
      },
    };
  } catch (err) {
    const usingPersonalKey = Boolean(String(personalApiKey || '').trim());
    const parsedErr = parseGeminiError(
      err,
      'Failed to generate AI SVG/Table chart.',
      usingPersonalKey
    );
    console.error(
      '[generate-chart] error:',
      parsedErr.status,
      parsedErr.code || '',
      parsedErr.message
    );
    return {
      status: parsedErr.status,
      body: { error: parsedErr.message, code: parsedErr.code },
    };
  }
}

export async function handleTranslateMissing(body, personalApiKey = '') {
  try {
    const { questions } = body ?? {};
    if (!Array.isArray(questions) || questions.length === 0) {
      return {
        status: 400,
        body: { error: 'Provide at least one question to translate.' },
      };
    }
    if (questions.length > 40) {
      return {
        status: 400,
        body: { error: 'Please translate up to 40 questions per batch.' },
      };
    }

    const { ai, usingPersonalKey } = getGeminiClient(personalApiKey);

    const imgTokenMaps = [];
    const protectImages = (text, tokenMap) => {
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
    const restoreImages = (text, tokenMap) => {
      let out = text;
      tokenMap.forEach((origTag, token) => {
        out = out.split(token).join(origTag);
      });
      return out;
    };

    const compactTasks = questions.map((q, idx) => {
      const tokenMap = new Map();
      imgTokenMaps.push(tokenMap);
      const neededFields = [];
      const source = {};

      const qEn = cleanServerPlainText(String(q.question_en ?? ''), true);
      const qHi = cleanServerPlainText(String(q.question_hi ?? ''), true);
      if (qEn && !qHi) {
        source.question_en = qEn;
        neededFields.push('question_hi');
      } else if (qHi && !qEn) {
        source.question_hi = qHi;
        neededFields.push('question_en');
      }

      for (const letter of ['a', 'b', 'c', 'd', 'e']) {
        const enVal = cleanServerPlainText(
          String(q[`opt_${letter}_en`] ?? ''),
          false
        );
        const hiVal = cleanServerPlainText(
          String(q[`opt_${letter}_hi`] ?? ''),
          false
        );
        if (enVal && !hiVal) {
          source[`opt_${letter}_en`] = enVal;
          neededFields.push(`opt_${letter}_hi`);
        } else if (hiVal && !enVal) {
          source[`opt_${letter}_hi`] = hiVal;
          neededFields.push(`opt_${letter}_en`);
        }
      }

      const solEn = protectImages(String(q.solution_en ?? '').trim(), tokenMap);
      const solHi = protectImages(String(q.solution_hi ?? '').trim(), tokenMap);
      if (solEn && !solHi) {
        source.solution_en = solEn;
        neededFields.push('solution_hi');
      } else if (solHi && !solEn) {
        source.solution_hi = solHi;
        neededFields.push('solution_en');
      }

      return {
        index: idx,
        subject: String(q.subject ?? ''),
        needed_fields: neededFields,
        source,
      };
    });

    const prompt = [
      'You are translating Indian competitive exam (SSC, Banking, Railway, UP State) questions between English and standard exam-grade Hindi (Devanagari script).',
      'For EACH item in `Translation Tasks JSON`:',
      '- Look at `needed_fields`. You MUST fill EVERY SINGLE field listed in `needed_fields` by translating its counterpart from `source`!',
      '- For fields NOT listed in `needed_fields`, output empty string `""` (do NOT echo existing source fields back).',
      '',
      'MANDATORY RULES:',
      '1. EVERY OPTION MUST BE TRANSLATED: Whenever `opt_a_hi`, `opt_b_hi`, `opt_c_hi`, `opt_d_hi`, or `opt_e_hi` is in `needed_fields`, you MUST provide a non-empty Hindi value! Translate units and phrases properly (e.g., "10 km/h" -> "10 किमी/घंटा", "15 m/s" -> "15 मी/सेकंड", "Rs. 1,200" -> "₹ 1,200", "25 minutes" -> "25 मिनट", "None of these" -> "इनमें से कोई नहीं", "Cannot be determined" -> "निर्धारित नहीं किया जा सकता"). For pure numbers/ratios/percentages (e.g., "680", "45%", "3:4"), output that exact number/ratio/percentage.',
      '2. NO HTML TAGS IN QUESTIONS OR OPTIONS: NEVER output `<br>`, `<p>`, `<b>`, or ANY HTML tags inside `question_en`, `question_hi`, or `opt_a..opt_e`! Use plain text with standard `\\n` newlines only.',
      '3. SOLUTIONS: When `solution_hi` or `solution_en` is in `needed_fields`, keep it concise, preserve HTML tables (`<table class="sol-table">`), inline `<svg>`, `__STELLAR_SOL_IMG_*__` tokens, and line breaks (`<br>`) with each calculation step on its own line.',
      '4. Never repeat text or add commentary.',
      '',
      'Translation Tasks JSON:',
      JSON.stringify(compactTasks),
    ].join('\n');

    const { response, modelUsed } = await generateContentWithRetry(
      ai,
      {
        contents: prompt,
        config: {
          temperature: 0.1,
          maxOutputTokens: 8192,
          thinkingConfig: { thinkingBudget: 0 },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.INTEGER },
                    question_en: { type: Type.STRING },
                    question_hi: { type: Type.STRING },
                    opt_a_en: { type: Type.STRING },
                    opt_b_en: { type: Type.STRING },
                    opt_c_en: { type: Type.STRING },
                    opt_d_en: { type: Type.STRING },
                    opt_e_en: { type: Type.STRING },
                    opt_a_hi: { type: Type.STRING },
                    opt_b_hi: { type: Type.STRING },
                    opt_c_hi: { type: Type.STRING },
                    opt_d_hi: { type: Type.STRING },
                    opt_e_hi: { type: Type.STRING },
                    solution_en: { type: Type.STRING },
                    solution_hi: { type: Type.STRING },
                  },
                  required: [
                    'index',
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
                  ],
                },
              },
            },
            required: ['translations'],
          },
        },
      },
      usingPersonalKey
    );

    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new GeminiRouteError(
        'AI output reached token limit during translation (finishReason: MAX_TOKENS). Retrying with a smaller batch...',
        502,
        'MAX_TOKENS'
      );
    }

    const rawText = (response.text ?? '').trim();
    const parsed = safeParseJsonResponse(
      rawText || '{}',
      'AI returned an incomplete translation response. Try translating a smaller batch.'
    );

    const safeTranslations = (
      Array.isArray(parsed.translations) ? parsed.translations : []
    ).map((item) => {
      const idx = typeof item.index === 'number' ? item.index : -1;
      const tokenMap =
        idx >= 0 && idx < imgTokenMaps.length ? imgTokenMaps[idx] : new Map();
      return {
        ...item,
        question_en: cleanServerPlainText(String(item.question_en ?? ''), true),
        question_hi: cleanServerPlainText(String(item.question_hi ?? ''), true),
        opt_a_en: cleanServerPlainText(String(item.opt_a_en ?? ''), false),
        opt_b_en: cleanServerPlainText(String(item.opt_b_en ?? ''), false),
        opt_c_en: cleanServerPlainText(String(item.opt_c_en ?? ''), false),
        opt_d_en: cleanServerPlainText(String(item.opt_d_en ?? ''), false),
        opt_e_en: cleanServerPlainText(String(item.opt_e_en ?? ''), false),
        opt_a_hi: cleanServerPlainText(String(item.opt_a_hi ?? ''), false),
        opt_b_hi: cleanServerPlainText(String(item.opt_b_hi ?? ''), false),
        opt_c_hi: cleanServerPlainText(String(item.opt_c_hi ?? ''), false),
        opt_d_hi: cleanServerPlainText(String(item.opt_d_hi ?? ''), false),
        opt_e_hi: cleanServerPlainText(String(item.opt_e_hi ?? ''), false),
        solution_en: sanitizeServerSolutionHtml(
          restoreImages(String(item.solution_en ?? ''), tokenMap),
          45000
        ),
        solution_hi: sanitizeServerSolutionHtml(
          restoreImages(String(item.solution_hi ?? ''), tokenMap),
          45000
        ),
      };
    });

    return {
      status: 200,
      body: {
        model: modelUsed,
        keySource: usingPersonalKey ? 'personal' : 'server',
        translations: safeTranslations,
      },
    };
  } catch (err) {
    const usingPersonalKey = Boolean(String(personalApiKey || '').trim());
    const parsedErr = parseGeminiError(
      err,
      'Auto-translation failed.',
      usingPersonalKey
    );
    console.error(
      '[translate-missing] error:',
      parsedErr.status,
      parsedErr.code || '',
      parsedErr.message
    );
    return {
      status: parsedErr.status,
      body: { error: parsedErr.message, code: parsedErr.code },
    };
  }
}

export async function handleFixQuestion(body, personalApiKey = '') {
  try {
    const { question, issues, parentContext, defaultVertical, defaultStage } =
      body ?? {};
    if (!question || typeof question !== 'object') {
      return {
        status: 400,
        body: { error: 'Question object is required to auto-fix QC issues.' },
      };
    }

    const issueList = Array.isArray(issues)
      ? issues.map((s) => String(s)).filter(Boolean)
      : [];

    const { ai, usingPersonalKey } = getGeminiClient(personalApiKey);

    // Strip any huge embedded base64 data URIs before sending to AI so tokens stay small & fast
    const stripBase64ForPrompt = (val) =>
      String(val ?? '')
        .replace(/data:image\/[^"'\s)]+/gi, '[EMBEDDED_IMAGE]')
        .slice(0, 6000);

    const compactQuestion = {
      question_id: String(question.question_id ?? ''),
      parent_id: String(question.parent_id ?? ''),
      exam_vertical: String(question.exam_vertical || defaultVertical || 'Banking'),
      target_exams: String(question.target_exams ?? ''),
      exam_stage: String(question.exam_stage || defaultStage || ''),
      subject: String(question.subject ?? ''),
      topic: String(question.topic ?? ''),
      sub_topic: String(question.sub_topic ?? ''),
      difficulty: String(question.difficulty ?? ''),
      question_type: String(question.question_type ?? ''),
      question_en: cleanServerPlainText(String(question.question_en ?? ''), true),
      question_hi: cleanServerPlainText(String(question.question_hi ?? ''), true),
      opt_a_en: cleanServerPlainText(String(question.opt_a_en ?? ''), false),
      opt_b_en: cleanServerPlainText(String(question.opt_b_en ?? ''), false),
      opt_c_en: cleanServerPlainText(String(question.opt_c_en ?? ''), false),
      opt_d_en: cleanServerPlainText(String(question.opt_d_en ?? ''), false),
      opt_e_en: cleanServerPlainText(String(question.opt_e_en ?? ''), false),
      opt_a_hi: cleanServerPlainText(String(question.opt_a_hi ?? ''), false),
      opt_b_hi: cleanServerPlainText(String(question.opt_b_hi ?? ''), false),
      opt_c_hi: cleanServerPlainText(String(question.opt_c_hi ?? ''), false),
      opt_d_hi: cleanServerPlainText(String(question.opt_d_hi ?? ''), false),
      opt_e_hi: cleanServerPlainText(String(question.opt_e_hi ?? ''), false),
      correct_opt: String(question.correct_opt ?? ''),
      solution_en: stripBase64ForPrompt(question.solution_en),
      solution_hi: stripBase64ForPrompt(question.solution_hi),
    };

    const prompt = [
      'You are an expert Indian competitive exam (SSC, Banking, Railway, UP State) QA Editor.',
      'Fix ALL reported QC issues on this single question cleanly and accurately.',
      '',
      `Reported QC Issues to Fix:\n- ${issueList.length > 0 ? issueList.join('\n- ') : 'Fill any missing required fields, metadata, bilingual translations, answer key, or step-by-step solution.'}`,
      parentContext
        ? `\nShared Comp Main Passage / DI Data Context:\n${stripBase64ForPrompt(parentContext)}`
        : '',
      '',
      'STRICT RULES:',
      `1. Allowed enum values ONLY:`,
      `   - exam_vertical: ${EXAM_VERTICAL_ENUM.join(', ')}`,
      `   - target_exams: ${TARGET_EXAMS_ENUM.join(', ')}`,
      `   - exam_stage: ${EXAM_STAGE_ENUM.join(', ')}`,
      `   - subject: ${SUBJECT_ENUM.join(', ')}`,
      `   - difficulty: ${DIFFICULTY_ENUM.join(', ')}`,
      `   - question_type: ${QUESTION_TYPE_ENUM.join(', ')}`,
      `   - correct_opt: A, B, C, D, or E (leave "" ONLY if this is a Comp Main Passage / Caselet_Set parent row with no options).`,
      '2. NEVER overwrite existing accurate English/Hindi text unless it is blank or broken — only fill MISSING or INVALID fields!',
      '3. If correct_opt is missing on an MCQ, solve the question carefully and set the exact right letter (A/B/C/D/E) and provide a clear line-by-line solution_en and solution_hi (separated by <br> tags).',
      '4. If any Hindi or English question/option/solution field is missing, translate it accurately into standard Indian exam Hindi (Devanagari) or clean English (e.g., "10 km/h" -> "10 किमी/घंटा", "None of these" -> "इनमें से कोई नहीं").',
      '5. NO HTML tags (<br>, <p>, <b>) in question_en, question_hi, or opt_a..opt_e — plain text only! <br>, <b>, <table class="sol-table"> are allowed ONLY in solution_en / solution_hi.',
      '6. Return empty string "" for any field that already exists and does NOT need changes.',
      '',
      'Current Question JSON:',
      JSON.stringify(compactQuestion),
    ].join('\n');

    const { response, modelUsed } = await generateContentWithRetry(
      ai,
      {
        contents: prompt,
        config: {
          temperature: 0.1,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              exam_vertical: { type: Type.STRING },
              target_exams: { type: Type.STRING },
              exam_stage: { type: Type.STRING },
              subject: { type: Type.STRING },
              topic: { type: Type.STRING },
              sub_topic: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              question_type: { type: Type.STRING },
              question_en: { type: Type.STRING },
              question_hi: { type: Type.STRING },
              opt_a_en: { type: Type.STRING },
              opt_b_en: { type: Type.STRING },
              opt_c_en: { type: Type.STRING },
              opt_d_en: { type: Type.STRING },
              opt_e_en: { type: Type.STRING },
              opt_a_hi: { type: Type.STRING },
              opt_b_hi: { type: Type.STRING },
              opt_c_hi: { type: Type.STRING },
              opt_d_hi: { type: Type.STRING },
              opt_e_hi: { type: Type.STRING },
              correct_opt: { type: Type.STRING },
              solution_en: { type: Type.STRING },
              solution_hi: { type: Type.STRING },
              fix_summary: { type: Type.STRING },
            },
            required: [
              'exam_vertical',
              'target_exams',
              'exam_stage',
              'subject',
              'topic',
              'sub_topic',
              'difficulty',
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
              'correct_opt',
              'solution_en',
              'solution_hi',
              'fix_summary',
            ],
          },
        },
      },
      usingPersonalKey
    );

    const rawText = (response.text ?? '').trim();
    const parsed = safeParseJsonResponse(
      rawText || '{}',
      'AI could not generate a valid QC fix response.'
    );

    const patch = {};
    const validEnumMap = {
      exam_vertical: EXAM_VERTICAL_ENUM,
      target_exams: TARGET_EXAMS_ENUM,
      exam_stage: EXAM_STAGE_ENUM,
      subject: SUBJECT_ENUM,
      difficulty: DIFFICULTY_ENUM,
      question_type: QUESTION_TYPE_ENUM,
      correct_opt: CORRECT_OPT_ENUM,
    };

    for (const [k, allowed] of Object.entries(validEnumMap)) {
      const val = String(parsed[k] ?? '').trim();
      if (val && allowed.includes(val)) {
        patch[k] = val;
      }
    }

    for (const k of ['topic', 'sub_topic']) {
      const val = cleanServerPlainText(String(parsed[k] ?? ''), false);
      if (val) patch[k] = val;
    }

    for (const k of ['question_en', 'question_hi']) {
      const val = cleanServerPlainText(String(parsed[k] ?? ''), true);
      if (val) patch[k] = val;
    }

    for (const k of [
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
    ]) {
      const val = cleanServerPlainText(String(parsed[k] ?? ''), false);
      if (val) patch[k] = val;
    }

    for (const k of ['solution_en', 'solution_hi']) {
      const val = sanitizeServerSolutionHtml(String(parsed[k] ?? ''), 45000);
      if (val && !val.includes('[EMBEDDED_IMAGE]')) {
        patch[k] = val;
      }
    }

    return {
      status: 200,
      body: {
        model: modelUsed,
        keySource: usingPersonalKey ? 'personal' : 'server',
        patch,
        summary: String(parsed.fix_summary ?? 'Fixed QC issues.').trim(),
      },
    };
  } catch (err) {
    const usingPersonalKey = Boolean(String(personalApiKey || '').trim());
    const parsedErr = parseGeminiError(
      err,
      'Auto-fix failed for this question.',
      usingPersonalKey
    );
    console.error(
      '[fix-question] error:',
      parsedErr.status,
      parsedErr.code || '',
      parsedErr.message
    );
    return {
      status: parsedErr.status,
      body: { error: parsedErr.message, code: parsedErr.code },
    };
  }
}

export async function handleSheetsProxy(body) {
  try {
    const { scriptUrl, method, queryParams, body: forwardBody } = body ?? {};
    const effectiveScriptUrl =
      typeof scriptUrl === 'string' && scriptUrl.trim()
        ? scriptUrl.trim()
        : DEFAULT_MASTER_SHEETS_URL;

    const validatedUrl = validateAllowedSheetsUrl(effectiveScriptUrl);
    const httpMethod = method === 'POST' ? 'POST' : 'GET';

    if (
      httpMethod === 'GET' &&
      queryParams &&
      typeof queryParams === 'object'
    ) {
      for (const [k, v] of Object.entries(queryParams)) {
        if (typeof v === 'string' && k.length <= 40 && v.length <= 200) {
          validatedUrl.searchParams.set(k, v);
        }
      }
    }

    const serializedBody =
      httpMethod === 'POST' && forwardBody !== undefined
        ? JSON.stringify(forwardBody)
        : undefined;

    const upstream = await fetchGoogleAppsScriptSafe(
      validatedUrl,
      httpMethod,
      serializedBody
    );

    let parsedData = null;
    try {
      parsedData = JSON.parse(upstream.text);
    } catch {
      const looksLikeHtml = upstream.text.trim().startsWith('<');
      return {
        status: 502,
        body: {
          error: looksLikeHtml
            ? 'Google Apps Script returned an HTML page instead of JSON. Ensure the Web App is deployed with access set to "Anyone" and doGet/doPost return ContentService JSON.'
            : `Unexpected non-JSON response from Google Apps Script (HTTP ${upstream.status}).`,
          status: upstream.status,
        },
      };
    }

    if (upstream.status >= 400) {
      return {
        status: upstream.status,
        body: {
          error: `Google Apps Script returned HTTP ${upstream.status}.`,
          data: parsedData,
        },
      };
    }

    return {
      status: 200,
      body: { ok: true, status: upstream.status, data: parsedData },
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Failed to connect to Google Sheet API.';
    return { status: 400, body: { error: message } };
  }
}

export async function readNodeJsonBody(req) {
  if (req && req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      return req.body.trim() ? JSON.parse(req.body) : {};
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf-8').trim();
      return text ? JSON.parse(text) : {};
    }
    if (typeof req.body === 'object') {
      return req.body;
    }
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function sendNodeJson(res, status, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(payload);
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
