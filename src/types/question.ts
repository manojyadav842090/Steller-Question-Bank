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
] as const;

export type QuestionColumn = (typeof QUESTION_COLUMNS)[number];

export type QuestionRecord = Record<QuestionColumn, string> & {
  /** UI-only flag set by AI when a question/DI set has a chart, table, or diagram needing crop/SVG */
  has_image?: boolean;
  /** UI-only description of the detected visual (e.g., "Bar graph of monthly sales") */
  visual_hint?: string;
  /** UI-only 1-indexed PDF page number where this question appears */
  question_page?: number;
  /** UI-only 1-indexed PDF page number where this question's solution appears */
  solution_page?: number;
  /** UI-only 1-indexed PDF page number for auto-cropping question visual */
  question_visual_page?: number;
  /** UI-only [ymin, xmin, ymax, xmax] 0..1000 bounding box for question visual */
  question_visual_box?: [number, number, number, number];
  /** UI-only 1-indexed PDF page number for auto-cropping solution diagram/image */
  solution_visual_page?: number;
  /** UI-only [ymin, xmin, ymax, xmax] 0..1000 bounding box for solution diagram/image */
  solution_visual_box?: [number, number, number, number];
};

/** Returns strictly the Google Sheet columns (excludes UI-only flags like has_image/visual_hint) */
export function toSheetPayload(q: QuestionRecord): Record<QuestionColumn, string> {
  const row = {} as Record<QuestionColumn, string>;
  for (const col of QUESTION_COLUMNS) {
    row[col] = (q[col] ?? '').trim();
  }
  return row;
}

// Exact Google Sheets Data Validation Dropdown Lists
export const EXAM_VERTICAL_OPTIONS = ['Banking', 'SSC', 'Railway_UP'] as const;
export type ExamVerticalName = (typeof EXAM_VERTICAL_OPTIONS)[number];

export const TARGET_EXAMS_OPTIONS = [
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
] as const;

export const EXAM_STAGE_OPTIONS = [
  'Prelims',
  'Mains',
  'Tier-1',
  'Tier-2',
  'CBT-1',
  'CBT-2',
  'One-Day Exam',
] as const;

export const SUBJECT_OPTIONS = [
  'Quant',
  'Reasoning',
  'English',
  'General Awareness',
  'UP GK',
  'General Science',
  'Current Affairs',
  'Computer',
] as const;

export const DIFFICULTY_OPTIONS = ['Easy', 'Moderate', 'Hard'] as const;

export const QUESTION_TYPE_OPTIONS = [
  'MCQ_4_Opt',
  'MCQ_5_Opt',
  'Caselet_Set',
  'Data_Sufficiency',
  'Quantity_Comparison',
] as const;

export const CORRECT_OPT_OPTIONS = ['A', 'B', 'C', 'D', 'E'] as const;

export const USAGE_CHANNEL_OPTIONS = [
  'Unused',
  'YT_Live',
  'Telegram_Poll',
  'Free_Quiz',
  'Paid_Mock_01',
  'Paid_Mock_02',
] as const;

export const AUTHOR_OPTIONS = [
  'Sachin',
  'Amit',
  'Manoj',
  'SME_1',
  'SME_2',
] as const;

export const QA_STATUS_OPTIONS = ['Draft', 'Needs_Fix', 'Approved'] as const;

export interface VerticalMeta {
  name: ExamVerticalName;
  displayName: string;
  shortName: string;
  lead: (typeof AUTHOR_OPTIONS)[number];
  code: string;
  targetExams: readonly string[];
  stages: readonly string[];
  subjects: readonly string[];
  defaultQuestionType: (typeof QUESTION_TYPE_OPTIONS)[number];
}

export const EXAM_VERTICALS: VerticalMeta[] = [
  {
    name: 'Banking',
    displayName: 'Banking & Insurance (Banking)',
    shortName: 'Banking',
    lead: 'Amit',
    code: 'BNK',
    targetExams: [
      'SBI PO',
      'SBI Clerk',
      'IBPS PO',
      'IBPS Clerk',
      'RRB PO',
      'LIC AAO',
    ],
    stages: ['Prelims', 'Mains'],
    subjects: [
      'Quant',
      'Reasoning',
      'English',
      'General Awareness',
      'Current Affairs',
      'Computer',
    ],
    defaultQuestionType: 'MCQ_5_Opt',
  },
  {
    name: 'SSC',
    displayName: 'SSC Exams (SSC)',
    shortName: 'SSC',
    lead: 'Manoj',
    code: 'SSC',
    targetExams: ['SSC CGL', 'SSC CHSL', 'SSC MTS', 'SSC GD'],
    stages: ['Tier-1', 'Tier-2', 'One-Day Exam'],
    subjects: [
      'Quant',
      'Reasoning',
      'English',
      'General Awareness',
      'General Science',
      'Current Affairs',
      'Computer',
    ],
    defaultQuestionType: 'MCQ_4_Opt',
  },
  {
    name: 'Railway_UP',
    displayName: 'Railway & UP State (Railway_UP)',
    shortName: 'Railway_UP',
    lead: 'Sachin',
    code: 'RLY',
    targetExams: [
      'RRB NTPC',
      'RRB ALP',
      'RRB Group D',
      'UP Police Constable',
      'UP SI',
      'UPSSSC PET',
    ],
    stages: ['CBT-1', 'CBT-2', 'One-Day Exam'],
    subjects: [
      'Quant',
      'Reasoning',
      'General Science',
      'General Awareness',
      'UP GK',
      'Current Affairs',
      'Computer',
    ],
    defaultQuestionType: 'MCQ_4_Opt',
  },
];

export const SUBJECT_CODES: Record<string, string> = {
  Quant: 'QA',
  Reasoning: 'RE',
  English: 'EN',
  'General Awareness': 'GA',
  'UP GK': 'UP',
  'General Science': 'GS',
  'Current Affairs': 'CA',
  Computer: 'CK',
};

// Case-insensitive lookup helpers to map legacy or Gemini variants to exact Sheet values
function matchExactOption(
  val: string,
  allowed: readonly string[]
): string | null {
  const cleaned = val.trim().toLowerCase();
  if (!cleaned) return null;
  for (const opt of allowed) {
    if (opt.toLowerCase() === cleaned) return opt;
  }
  return null;
}

export function coerceVertical(val: string): string {
  const exact = matchExactOption(val, EXAM_VERTICAL_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase();
  if (!low) return '';
  if (low.includes('bank') || low.includes('insur') || low === 'bnk') return 'Banking';
  if (low.includes('ssc')) return 'SSC';
  if (low.includes('rail') || low.includes('up') || low === 'rly') return 'Railway_UP';
  return val.trim();
}

export function coerceExamStage(val: string): string {
  const exact = matchExactOption(val, EXAM_STAGE_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!low) return '';
  if (low.includes('prelim')) return 'Prelims';
  if (low.includes('main')) return 'Mains';
  if (low === 'tier 1' || low === 'tier-i' || low === 'tier i') return 'Tier-1';
  if (low === 'tier 2' || low === 'tier-ii' || low === 'tier ii') return 'Tier-2';
  if (low === 'cbt 1' || low === 'cbt-i' || low === 'cbt i') return 'CBT-1';
  if (low === 'cbt 2' || low === 'cbt-ii' || low === 'cbt ii') return 'CBT-2';
  if (low.includes('one') || low.includes('written') || low.includes('final')) {
    return 'One-Day Exam';
  }
  return val.trim();
}

export function coerceSubject(val: string): string {
  const exact = matchExactOption(val, SUBJECT_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase();
  if (!low) return '';
  if (low.includes('quant') || low.includes('math') || low.includes('di')) return 'Quant';
  if (low.includes('reason') || low.includes('intelligence') || low.includes('puzzle')) return 'Reasoning';
  if (low.includes('english')) return 'English';
  if (low.includes('up gk') || low.includes('uttar pradesh')) return 'UP GK';
  if (low.includes('science') || low.includes('physics') || low.includes('chem') || low.includes('bio')) {
    return 'General Science';
  }
  if (low.includes('current')) return 'Current Affairs';
  if (low.includes('computer')) return 'Computer';
  if (low.includes('general') || low.includes('awareness') || low.includes('gk') || low.includes('polity') || low.includes('history')) {
    return 'General Awareness';
  }
  return val.trim();
}

export function coerceDifficulty(val: string): string {
  const exact = matchExactOption(val, DIFFICULTY_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase();
  if (!low) return '';
  if (low.includes('easy') || low.includes('basic')) return 'Easy';
  if (low.includes('mod') || low.includes('med')) return 'Moderate';
  if (low.includes('hard') || low.includes('diff') || low.includes('tough')) return 'Hard';
  return val.trim();
}

export function coerceQuestionType(
  val: string,
  hasOptionE: boolean,
  vertical: string
): string {
  const exact = matchExactOption(val, QUESTION_TYPE_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase();
  if (
    low.includes('caselet') ||
    low.includes('comp') ||
    low.includes('di') ||
    low.includes('puzzle') ||
    low.includes('data interpretation') ||
    low.includes('passage')
  ) {
    return 'Caselet_Set';
  }
  if (low.includes('suffic')) return 'Data_Sufficiency';
  if (low.includes('quantity') || low.includes('compar')) return 'Quantity_Comparison';
  if (low.includes('5')) return 'MCQ_5_Opt';
  if (low.includes('4')) return 'MCQ_4_Opt';
  if (low.includes('mcq') || low.includes('scq') || low.includes('statement') || low.includes('assertion') || !low) {
    return hasOptionE || vertical === 'Banking' ? 'MCQ_5_Opt' : 'MCQ_4_Opt';
  }
  return val.trim();
}

export function coerceQaStatus(val: string): string {
  const exact = matchExactOption(val, QA_STATUS_OPTIONS);
  if (exact) return exact;
  const low = val.trim().toLowerCase();
  if (!low || low.includes('draft') || low.includes('pending')) return 'Draft';
  if (low.includes('fix') || low.includes('reject')) return 'Needs_Fix';
  if (low.includes('approv')) return 'Approved';
  return 'Draft';
}

export function coerceUsageChannel(val: string): string {
  const exact = matchExactOption(val, USAGE_CHANNEL_OPTIONS);
  if (exact) return exact;
  if (!val.trim()) return 'Unused';
  return val.trim();
}

export function coerceAuthor(val: string, vertical: string): string {
  const exact = matchExactOption(val, AUTHOR_OPTIONS);
  if (exact) return exact;
  if (!val.trim()) {
    const meta = getVerticalMeta(vertical);
    return meta?.lead ?? 'Amit';
  }
  return val.trim();
}

export function coerceTargetExam(val: string, pyqSource?: string): string {
  const exact = matchExactOption(val, TARGET_EXAMS_OPTIONS);
  if (exact) return exact;
  const haystack = `${val} ${pyqSource ?? ''}`.toLowerCase();
  if (!haystack.trim()) return '';
  for (const exam of TARGET_EXAMS_OPTIONS) {
    if (haystack.includes(exam.toLowerCase())) {
      return exam;
    }
  }
  return val.trim();
}

// ============================================================
// SCQ vs Comprehension (DI / Puzzle / Caselet) Parent-Child Helpers
// ============================================================

export function hasAnyOptionText(q: QuestionRecord): boolean {
  return Boolean(
    q.opt_a_en.trim() ||
      q.opt_b_en.trim() ||
      q.opt_c_en.trim() ||
      q.opt_d_en.trim() ||
      q.opt_e_en.trim() ||
      q.opt_a_hi.trim() ||
      q.opt_b_hi.trim() ||
      q.opt_c_hi.trim() ||
      q.opt_d_hi.trim() ||
      q.opt_e_hi.trim()
  );
}

/**
 * Checks whether a question is a Comp Main Passage (DI / Puzzle / Caselet parent)
 * that holds shared directions/data while its Child questions hold individual options & answer keys.
 */
export function isCompMainPassage(
  q: QuestionRecord,
  allQuestions?: QuestionRecord[]
): boolean {
  if (q.parent_id && q.parent_id.trim()) return false;
  if (allQuestions && q.question_id.trim()) {
    const children = getChildQuestions(q.question_id, allQuestions);
    if (children.length > 0) return true;
  }
  return (
    q.question_type === 'Caselet_Set' &&
    !hasAnyOptionText(q) &&
    !q.correct_opt.trim()
  );
}

export function isCompChildQuestion(q: QuestionRecord): boolean {
  return Boolean(q.parent_id && q.parent_id.trim());
}

export function sanitizeAlphanumericId(raw: string): string {
  return (raw ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/**
 * Checks whether `candidate` belongs to `mainId` either via explicit `parent_id`
 * or via child ID naming convention (`<MAIN_ID>Q1`, `<MAIN_ID>C1`, or legacy `<MAIN_ID>_Q1`).
 */
export function isChildOfMainId(
  candidate: QuestionRecord,
  mainId: string
): boolean {
  const normMain = mainId.trim().toLowerCase();
  const normCand = candidate.question_id.trim().toLowerCase();
  if (!normMain || !normCand || normCand === normMain) return false;

  if (candidate.parent_id.trim().toLowerCase() === normMain) {
    return true;
  }

  // Fallback ID-prefix convention if sheet does not yet store parent_id
  if (!candidate.parent_id.trim() && normCand.startsWith(normMain)) {
    const suffix = normCand.slice(normMain.length);
    return /^([_-]?q|[_-]?c|\.)\d+[a-z]?$/i.test(suffix);
  }

  return false;
}

export function getChildQuestions(
  mainId: string,
  allQuestions: QuestionRecord[]
): QuestionRecord[] {
  const normMain = mainId.trim();
  if (!normMain) return [];
  return allQuestions
    .filter((q) => isChildOfMainId(q, normMain))
    .sort((a, b) =>
      a.question_id.localeCompare(b.question_id, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
}

export function getParentQuestion(
  child: QuestionRecord,
  allQuestions: QuestionRecord[]
): QuestionRecord | null {
  const pid = child.parent_id.trim();
  if (pid) {
    return (
      allQuestions.find(
        (q) => q.question_id.trim().toLowerCase() === pid.toLowerCase()
      ) ?? null
    );
  }
  // Fallback convention match (supports alphanumeric BNKDI0003Q1 and legacy BNK_DI_0003_Q1)
  const trimmedId = child.question_id.trim();
  const match =
    trimmedId.match(/^(.+?\d)[qc]\d+[a-z]?$/i) ||
    trimmedId.match(/^(.+?)(?:[_-][qc]|\.)\d+[a-z]?$/i);
  if (match && match[1]) {
    const inferred = match[1].toLowerCase();
    return (
      allQuestions.find(
        (q) => q.question_id.trim().toLowerCase() === inferred
      ) ?? null
    );
  }
  return null;
}

/**
 * Given a list of IDs, automatically appends all linked child IDs immediately after
 * any Main Comp Question ID, preserving order and avoiding duplicates.
 */
export function expandIdsWithChildren(
  ids: string[],
  allQuestions: QuestionRecord[]
): { expandedIds: string[]; autoAddedChildIds: string[] } {
  const result: string[] = [];
  const seen = new Set<string>();
  const autoAddedChildIds: string[] = [];

  for (const id of ids) {
    const key = id.trim().toUpperCase();
    if (!key) continue;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(id);
    }
    const children = getChildQuestions(id, allQuestions);
    for (const child of children) {
      const cKey = child.question_id.trim().toUpperCase();
      if (!seen.has(cKey)) {
        seen.add(cKey);
        result.push(child.question_id);
        autoAddedChildIds.push(child.question_id);
      }
    }
  }

  return { expandedIds: result, autoAddedChildIds };
}

export function generateNextChildId(
  parentId: string,
  existingQuestions: QuestionRecord[]
): string {
  const cleanParent = sanitizeAlphanumericId(parentId) || 'BNKDI0001';
  const existingChildren = getChildQuestions(parentId.trim() || cleanParent, existingQuestions);
  const existingIds = new Set(
    existingQuestions.map((q) => q.question_id.trim().toUpperCase())
  );
  let num = existingChildren.length + 1;
  while (existingIds.has(`${cleanParent}Q${num}`.toUpperCase())) {
    num += 1;
  }
  return `${cleanParent}Q${num}`;
}

export interface FieldIssue {
  field: QuestionColumn;
  label: string;
  severity: 'error' | 'warning';
}

export interface QuestionValidation {
  errors: FieldIssue[];
  warnings: FieldIssue[];
  missingLanguage: boolean;
  missingFieldsSet: Set<QuestionColumn>;
  errorFieldsSet: Set<QuestionColumn>;
  warningFieldsSet: Set<QuestionColumn>;
  isReadyToPush: boolean;
  isMainPassage: boolean;
}

export function createEmptyQuestion(
  overrides?: Partial<QuestionRecord>
): QuestionRecord {
  const base: QuestionRecord = {
    question_id: '',
    parent_id: '',
    exam_vertical: 'Banking',
    target_exams: 'SBI PO',
    exam_stage: 'Prelims',
    subject: 'Quant',
    topic: '',
    sub_topic: '',
    difficulty: 'Moderate',
    question_type: 'MCQ_5_Opt',
    question_en: '',
    question_hi: '',
    image_url: '',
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
    solution_en: '',
    solution_hi: '',
    pyq_source: '',
    usage_channel: 'Unused',
    author: 'Amit',
    qa_status: 'Draft',
  };
  return { ...base, ...overrides };
}

/**
 * Strips stray HTML tags (like <br>, <p>, <b>) and decodes common HTML entities
 * from plain-text exam fields (question_en, question_hi, opt_a..opt_e).
 * Converts line-break tags to real newlines for questions/passages or spaces for options.
 */
export function cleanPlainExamText(
  raw: string,
  preserveNewlines = true
): string {
  if (!raw) return '';
  let text = String(raw);

  // Convert explicit HTML line breaks & block separators into clean newlines or spaces
  const sep = preserveNewlines ? '\n' : ' ';
  text = text
    .replace(/<\s*br\s*\/?\s*>/gi, sep)
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>\s*<\s*(?:p|div|li|tr|h[1-6])\b[^>]*>/gi, sep)
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, sep)
    .replace(/<\s*(?:p|div|li|ul|ol|span|b|strong|i|em|u|font|h[1-6])\b[^>]*>/gi, '')
    .replace(/<\/\s*(?:ul|ol|span|b|strong|i|em|u|font)\s*>/gi, '');

  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&times;/gi, '×')
    .replace(/&divide;/gi, '÷');

  if (preserveNewlines) {
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return text.replace(/\s+/g, ' ').trim();
}

export function normalizeQuestionRecord(
  raw: Partial<Record<string, unknown>>
): QuestionRecord {
  const rec = createEmptyQuestion({
    parent_id: '',
    exam_vertical: '',
    target_exams: '',
    exam_stage: '',
    subject: '',
    difficulty: '',
    question_type: '',
    usage_channel: '',
    author: '',
    qa_status: '',
  });
  for (const col of QUESTION_COLUMNS) {
    const val = raw[col];
    rec[col] = val === undefined || val === null ? '' : String(val).trim();
  }

  // Strip any stray <br> or HTML tags from plain-text question stems and options
  rec.question_en = cleanPlainExamText(rec.question_en, true);
  rec.question_hi = cleanPlainExamText(rec.question_hi, true);
  rec.opt_a_en = cleanPlainExamText(rec.opt_a_en, false);
  rec.opt_b_en = cleanPlainExamText(rec.opt_b_en, false);
  rec.opt_c_en = cleanPlainExamText(rec.opt_c_en, false);
  rec.opt_d_en = cleanPlainExamText(rec.opt_d_en, false);
  rec.opt_e_en = cleanPlainExamText(rec.opt_e_en, false);
  rec.opt_a_hi = cleanPlainExamText(rec.opt_a_hi, false);
  rec.opt_b_hi = cleanPlainExamText(rec.opt_b_hi, false);
  rec.opt_c_hi = cleanPlainExamText(rec.opt_c_hi, false);
  rec.opt_d_hi = cleanPlainExamText(rec.opt_d_hi, false);
  rec.opt_e_hi = cleanPlainExamText(rec.opt_e_hi, false);

  rec.exam_vertical = coerceVertical(rec.exam_vertical);
  rec.target_exams = coerceTargetExam(rec.target_exams, rec.pyq_source);
  rec.exam_stage = coerceExamStage(rec.exam_stage);
  rec.subject = coerceSubject(rec.subject);
  rec.difficulty = coerceDifficulty(rec.difficulty);
  const hasOptE = Boolean(rec.opt_e_en.trim() || rec.opt_e_hi.trim());
  rec.question_type = coerceQuestionType(
    rec.question_type,
    hasOptE,
    rec.exam_vertical
  );
  rec.usage_channel = coerceUsageChannel(rec.usage_channel);
  rec.author = coerceAuthor(rec.author, rec.exam_vertical);
  rec.qa_status = coerceQaStatus(rec.qa_status);

  if (rec.correct_opt) {
    rec.correct_opt = rec.correct_opt
      .toUpperCase()
      .replace(/[^A-E]/g, '')
      .slice(0, 1);
  }

  if (raw.has_image === true || raw.has_image === 'true') {
    rec.has_image = true;
  } else if (raw.has_image === false || raw.has_image === 'false') {
    rec.has_image = false;
  }

  if (typeof raw.visual_hint === 'string' && raw.visual_hint.trim()) {
    rec.visual_hint = raw.visual_hint.trim();
  }

  const parseBox = (val: unknown): [number, number, number, number] | undefined => {
    if (!Array.isArray(val) || val.length !== 4) return undefined;
    const nums = val.map((n) => Number(n));
    if (nums.some((n) => !Number.isFinite(n))) return undefined;
    const [ymin, xmin, ymax, xmax] = nums.map((n) =>
      Math.max(0, Math.min(1000, Math.round(n)))
    );
    if (ymax - ymin < 25 || xmax - xmin < 25) return undefined;
    return [ymin, xmin, ymax, xmax];
  };

  const qTextPage = Number(raw.question_page);
  if (Number.isFinite(qTextPage) && qTextPage > 0) {
    rec.question_page = Math.floor(qTextPage);
  }

  const sTextPage = Number(raw.solution_page);
  if (Number.isFinite(sTextPage) && sTextPage > 0) {
    rec.solution_page = Math.floor(sTextPage);
  }

  const qPage = Number(raw.question_visual_page);
  const qBox = parseBox(raw.question_visual_box);
  if (Number.isFinite(qPage) && qPage > 0) {
    rec.question_visual_page = Math.floor(qPage);
    if (!rec.question_page) rec.question_page = Math.floor(qPage);
    if (qBox) rec.question_visual_box = qBox;
  }

  const solPage = Number(raw.solution_visual_page);
  const solBox = parseBox(raw.solution_visual_box);
  if (Number.isFinite(solPage) && solPage > 0) {
    rec.solution_visual_page = Math.floor(solPage);
    if (!rec.solution_page) rec.solution_page = Math.floor(solPage);
    if (solBox) rec.solution_visual_box = solBox;
  }

  return rec;
}

export function getVerticalMeta(verticalName: string): VerticalMeta | undefined {
  const normalized = coerceVertical(verticalName);
  return EXAM_VERTICALS.find(
    (v) => v.name.toLowerCase() === normalized.trim().toLowerCase()
  );
}

export function generateQuestionId(
  verticalName: string,
  subject: string,
  sequenceNumber: number
): string {
  const vertical = getVerticalMeta(verticalName);
  const vCode = sanitizeAlphanumericId(vertical?.code ?? 'GEN') || 'GEN';
  const normSubj = coerceSubject(subject);
  const sCode =
    sanitizeAlphanumericId(
      SUBJECT_CODES[normSubj] ?? (normSubj.slice(0, 2).toUpperCase() || 'GN')
    ) || 'GN';
  return `${vCode}${sCode}${String(sequenceNumber).padStart(4, '0')}`;
}

export function validateQuestion(
  q: QuestionRecord,
  allQuestions?: QuestionRecord[]
): QuestionValidation {
  const errors: FieldIssue[] = [];
  const warnings: FieldIssue[] = [];
  const isMainPassage = isCompMainPassage(q, allQuestions);

  const isBlank = (v: string) => !v || v.trim().length === 0;
  const isInList = (v: string, list: readonly string[]) =>
    list.includes(v.trim());

  // Critical required fields & strict Google Sheets dropdown validation (Red border)
  if (isBlank(q.question_id)) {
    errors.push({ field: 'question_id', label: 'Question ID', severity: 'error' });
  } else if (/[^A-Za-z0-9]/.test(q.question_id.trim())) {
    warnings.push({
      field: 'question_id',
      label: 'Question ID (letters & numbers only)',
      severity: 'warning',
    });
  }
  if (!isInList(q.exam_vertical, EXAM_VERTICAL_OPTIONS)) {
    errors.push({
      field: 'exam_vertical',
      label: isBlank(q.exam_vertical) ? 'Exam Vertical' : 'Invalid Vertical (Sheet Dropdown)',
      severity: 'error',
    });
  }
  if (!isBlank(q.target_exams) && !isInList(q.target_exams, TARGET_EXAMS_OPTIONS)) {
    errors.push({
      field: 'target_exams',
      label: 'Invalid Target Exam',
      severity: 'error',
    });
  }
  if (!isBlank(q.exam_stage) && !isInList(q.exam_stage, EXAM_STAGE_OPTIONS)) {
    errors.push({
      field: 'exam_stage',
      label: 'Invalid Exam Stage',
      severity: 'error',
    });
  }
  if (!isInList(q.subject, SUBJECT_OPTIONS)) {
    errors.push({
      field: 'subject',
      label: isBlank(q.subject) ? 'Subject' : 'Invalid Subject (Sheet Dropdown)',
      severity: 'error',
    });
  }
  if (!isBlank(q.difficulty) && !isInList(q.difficulty, DIFFICULTY_OPTIONS)) {
    errors.push({
      field: 'difficulty',
      label: 'Invalid Difficulty',
      severity: 'error',
    });
  }
  if (!isInList(q.question_type, QUESTION_TYPE_OPTIONS)) {
    errors.push({
      field: 'question_type',
      label: isBlank(q.question_type) ? 'Question Type' : 'Invalid Question Type',
      severity: 'error',
    });
  }
  if (!isInList(q.usage_channel, USAGE_CHANNEL_OPTIONS)) {
    errors.push({
      field: 'usage_channel',
      label: 'Invalid Usage Channel',
      severity: 'error',
    });
  }
  if (isBlank(q.author)) {
    errors.push({
      field: 'author',
      label: 'Author',
      severity: 'error',
    });
  }
  if (!isInList(q.qa_status, QA_STATUS_OPTIONS)) {
    errors.push({
      field: 'qa_status',
      label: 'Invalid QA Status',
      severity: 'error',
    });
  }

  if (isBlank(q.question_en) && isBlank(q.question_hi)) {
    errors.push({
      field: 'question_en',
      label: isMainPassage ? 'Passage / Directions (EN)' : 'Question Text (EN)',
      severity: 'error',
    });
  }

  if (q.image_url && q.image_url.length > 49500) {
    errors.push({
      field: 'image_url',
      label: `Chart/Image exceeds 49,500 chars (${q.image_url.length.toLocaleString()})`,
      severity: 'error',
    });
  }
  if (q.solution_en && q.solution_en.length > 45000) {
    errors.push({
      field: 'solution_en',
      label: `Solution (EN) exceeds 45,000 chars (${q.solution_en.length.toLocaleString()})`,
      severity: 'error',
    });
  }
  if (q.solution_hi && q.solution_hi.length > 45000) {
    errors.push({
      field: 'solution_hi',
      label: `Solution (HI) exceeds 45,000 chars (${q.solution_hi.length.toLocaleString()})`,
      severity: 'error',
    });
  }

  // Only require Options A-D and Correct Option for SCQ / Child questions (NOT Comp Main Passages)
  if (!isMainPassage) {
    if (isBlank(q.opt_a_en) && isBlank(q.opt_a_hi)) {
      errors.push({ field: 'opt_a_en', label: 'Option A', severity: 'error' });
    }
    if (isBlank(q.opt_b_en) && isBlank(q.opt_b_hi)) {
      errors.push({ field: 'opt_b_en', label: 'Option B', severity: 'error' });
    }
    if (isBlank(q.opt_c_en) && isBlank(q.opt_c_hi)) {
      errors.push({ field: 'opt_c_en', label: 'Option C', severity: 'error' });
    }
    if (isBlank(q.opt_d_en) && isBlank(q.opt_d_hi)) {
      errors.push({ field: 'opt_d_en', label: 'Option D', severity: 'error' });
    }
    if (!isInList(q.correct_opt.toUpperCase(), CORRECT_OPT_OPTIONS)) {
      errors.push({ field: 'correct_opt', label: 'Correct Option', severity: 'error' });
    }
  }

  // Important metadata & bilingual completeness warnings (Amber border)
  if (isBlank(q.target_exams)) {
    warnings.push({ field: 'target_exams', label: 'Target Exam', severity: 'warning' });
  }
  if (isBlank(q.exam_stage)) {
    warnings.push({ field: 'exam_stage', label: 'Exam Stage', severity: 'warning' });
  }
  if (isBlank(q.topic)) {
    warnings.push({ field: 'topic', label: 'Topic', severity: 'warning' });
  }
  if (isBlank(q.sub_topic)) {
    warnings.push({ field: 'sub_topic', label: 'Sub-topic', severity: 'warning' });
  }
  if (isBlank(q.difficulty)) {
    warnings.push({ field: 'difficulty', label: 'Difficulty', severity: 'warning' });
  }

  // Bilingual checks
  let missingLanguage = false;
  if (!isBlank(q.question_en) && isBlank(q.question_hi)) {
    warnings.push({
      field: 'question_hi',
      label: isMainPassage ? 'Missing Hindi Passage' : 'Missing Hindi Question',
      severity: 'warning',
    });
    missingLanguage = true;
  }
  if (!isBlank(q.question_hi) && isBlank(q.question_en)) {
    warnings.push({
      field: 'question_en',
      label: isMainPassage ? 'Missing English Passage' : 'Missing English Question',
      severity: 'warning',
    });
    missingLanguage = true;
  }

  if (!isMainPassage) {
    const optPairs: [QuestionColumn, QuestionColumn, string][] = [
      ['opt_a_en', 'opt_a_hi', 'Option A'],
      ['opt_b_en', 'opt_b_hi', 'Option B'],
      ['opt_c_en', 'opt_c_hi', 'Option C'],
      ['opt_d_en', 'opt_d_hi', 'Option D'],
      ['opt_e_en', 'opt_e_hi', 'Option E'],
    ];

    for (const [enKey, hiKey, label] of optPairs) {
      if (!isBlank(q[enKey]) && isBlank(q[hiKey])) {
        warnings.push({ field: hiKey, label: `${label} (HI)`, severity: 'warning' });
        missingLanguage = true;
      } else if (!isBlank(q[hiKey]) && isBlank(q[enKey])) {
        warnings.push({ field: enKey, label: `${label} (EN)`, severity: 'warning' });
        missingLanguage = true;
      }
    }

    if (isBlank(q.solution_en) && isBlank(q.solution_hi)) {
      warnings.push({ field: 'solution_en', label: 'Solution (EN)', severity: 'warning' });
      warnings.push({ field: 'solution_hi', label: 'Solution (HI)', severity: 'warning' });
    } else {
      if (!isBlank(q.solution_en) && isBlank(q.solution_hi)) {
        warnings.push({ field: 'solution_hi', label: 'Solution (HI)', severity: 'warning' });
        missingLanguage = true;
      }
      if (!isBlank(q.solution_hi) && isBlank(q.solution_en)) {
        warnings.push({ field: 'solution_en', label: 'Solution (EN)', severity: 'warning' });
        missingLanguage = true;
      }
    }
  }

  const errorFieldsSet = new Set<QuestionColumn>(errors.map((e) => e.field));
  const warningFieldsSet = new Set<QuestionColumn>(warnings.map((w) => w.field));
  const missingFieldsSet = new Set<QuestionColumn>([
    ...errorFieldsSet,
    ...warningFieldsSet,
  ]);

  return {
    errors,
    warnings,
    missingLanguage,
    missingFieldsSet,
    errorFieldsSet,
    warningFieldsSet,
    isReadyToPush: errors.length === 0,
    isMainPassage,
  };
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
