import * as pdfjsLib from 'pdfjs-dist';
import { QuestionRecord } from '../types/question';
import { configurePdfWorker } from './pdfWorker';
import { MAX_BASE64_CHARS, cropCanvasToSheetBase64 } from './visualHelpers';

export interface RenderedPdfPageImage {
  pageNumber: number;
  dataUrl: string;
}

export interface PdfFocusLocation {
  page: number;
  /** 0..1 vertical position on the page where the solution/question starts */
  scrollRatioY: number;
  /** Optional normalized [ymin, xmin, ymax, xmax] 0..1000 highlight region */
  highlightBox?: [number, number, number, number];
  label: string;
}

interface PdfTextLine {
  text: string;
  normalized: string;
  yNorm: number;
  xMin: number;
  xMax: number;
}

interface PdfPageTextIndex {
  pageNumber: number;
  lines: PdfTextLine[];
  hasSolutionHeader: boolean;
}

const pdfTextIndexCache = new WeakMap<File, Promise<PdfPageTextIndex[]>>();

export async function openPdfDocumentSafe(
  pdfFile: File
): Promise<pdfjsLib.PDFDocumentProxy> {
  const arrayBuffer = await pdfFile.arrayBuffer();
  const pdfBytes = new Uint8Array(arrayBuffer);

  try {
    configurePdfWorker(false);
    const task = pdfjsLib.getDocument({ data: pdfBytes.slice() });
    return await task.promise;
  } catch {
    // Retry once with version-matched unpkg CDN worker for production deployments
    configurePdfWorker(true);
    const fallbackTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
    return await fallbackTask.promise;
  }
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

function extractDistinctiveNeedles(raw: string): string[] {
  const cleaned = raw
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|tr|h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const rawLines = cleaned
    .split(/\n+/)
    .map((l) => normalizeForMatch(l))
    .filter((l) => l.length >= 10)
    .filter(
      (l) =>
        !/^(?:solution|solutions|sol|answer|ans|explanation|direction|directions|हल|उत्तर|व्याख्या)$/.test(
          l
        )
    );

  const needles: string[] = [];
  for (const line of rawLines) {
    const words = line.split(' ').filter((w) => w.length >= 2);
    if (words.length >= 3) {
      needles.push(words.slice(0, 7).join(' '));
      if (words.length >= 10) {
        needles.push(words.slice(3, 10).join(' '));
      }
    } else if (line.length >= 10) {
      needles.push(line.slice(0, 48));
    }
    if (needles.length >= 5) break;
  }

  return Array.from(new Set(needles.filter((n) => n.length >= 8)));
}

function extractQuestionNumberCandidates(
  question: QuestionRecord,
  questionIndex: number
): number[] {
  const nums: number[] = [];
  const qId = (question.question_id || '').trim();
  const childMatch = qId.match(/Q(\d+)$/i);
  if (childMatch) {
    const n = Number(childMatch[1]);
    if (Number.isFinite(n) && n > 0) nums.push(n);
  }
  const trailingMatch = qId.match(/(\d+)$/);
  if (trailingMatch) {
    const n = Number(trailingMatch[1]);
    if (Number.isFinite(n) && n > 0 && n <= 200) nums.push(n);
  }
  if (questionIndex >= 0) {
    nums.push(questionIndex + 1);
  }
  return Array.from(new Set(nums));
}

async function buildPdfTextIndexFromDoc(
  doc: pdfjsLib.PDFDocumentProxy
): Promise<PdfPageTextIndex[]> {
  const pages: PdfPageTextIndex[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    try {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const rawItems: Array<{
        str: string;
        xNorm: number;
        yNorm: number;
        xEndNorm: number;
      }> = [];

      for (const item of textContent.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const transform = item.transform;
        if (!Array.isArray(transform) || transform.length < 6) continue;
        const [vx, vy] = viewport.convertToViewportPoint(
          transform[4],
          transform[5]
        );
        const w = typeof item.width === 'number' ? item.width : 0;
        const xNorm = Math.max(
          0,
          Math.min(1000, Math.round((vx / Math.max(viewport.width, 1)) * 1000))
        );
        const yNorm = Math.max(
          0,
          Math.min(1000, Math.round((vy / Math.max(viewport.height, 1)) * 1000))
        );
        const xEndNorm = Math.max(
          xNorm,
          Math.min(
            1000,
            Math.round(((vx + w) / Math.max(viewport.width, 1)) * 1000)
          )
        );
        rawItems.push({ str: item.str, xNorm, yNorm, xEndNorm });
      }

      rawItems.sort((a, b) =>
        Math.abs(a.yNorm - b.yNorm) <= 8 ? a.xNorm - b.xNorm : a.yNorm - b.yNorm
      );

      const lines: PdfTextLine[] = [];
      for (const item of rawItems) {
        const prev = lines[lines.length - 1];
        if (prev && Math.abs(prev.yNorm - item.yNorm) <= 10) {
          prev.text = `${prev.text} ${item.str}`.replace(/\s+/g, ' ').trim();
          prev.xMin = Math.min(prev.xMin, item.xNorm);
          prev.xMax = Math.max(prev.xMax, item.xEndNorm);
        } else {
          lines.push({
            text: item.str.trim(),
            normalized: '',
            yNorm: item.yNorm,
            xMin: item.xNorm,
            xMax: item.xEndNorm,
          });
        }
      }

      for (const line of lines) {
        line.normalized = normalizeForMatch(line.text);
      }

      const fullText = lines.map((l) => l.text).join('\n');
      const hasSolutionHeader =
        /\b(?:solutions?|sol\.|explanations?|answer\s*key|s\d+\.)\b|हल|व्याख्या/i.test(
          fullText
        );

      pages.push({ pageNumber: pageNum, lines, hasSolutionHeader });
    } catch {
      pages.push({ pageNumber: pageNum, lines: [], hasSolutionHeader: false });
    }
  }

  return pages;
}

async function getCachedPdfTextIndex(pdfFile: File): Promise<PdfPageTextIndex[]> {
  const existing = pdfTextIndexCache.get(pdfFile);
  if (existing) return existing;

  const promise = (async () => {
    const doc = await openPdfDocumentSafe(pdfFile);
    try {
      return await buildPdfTextIndexFromDoc(doc);
    } finally {
      void doc.cleanup();
    }
  })();

  pdfTextIndexCache.set(pdfFile, promise);
  return promise;
}

function scoreLineMatch(
  windowText: string,
  needles: string[],
  headerPatterns: RegExp[]
): number {
  if (!windowText) return 0;
  let score = 0;

  for (const needle of needles) {
    if (windowText.includes(needle)) {
      score += 45 + Math.min(30, needle.length);
      continue;
    }
    const words = needle.split(' ').filter((w) => w.length >= 3);
    if (words.length >= 2) {
      let hit = 0;
      for (const w of words) {
        if (windowText.includes(w)) hit += 1;
      }
      const ratio = hit / words.length;
      if (ratio >= 0.65) {
        score += Math.round(ratio * 36);
      }
    }
  }

  for (const rx of headerPatterns) {
    if (rx.test(windowText)) {
      score += 26;
      break;
    }
  }

  return score;
}

function locateInTextIndex(
  pages: PdfPageTextIndex[],
  question: QuestionRecord,
  targetField: 'image_url' | 'solution',
  questionIndex: number
): PdfFocusLocation | null {
  const isSol = targetField === 'solution';
  const preferredPage = isSol
    ? question.solution_visual_page || question.solution_page || 0
    : question.question_visual_page || question.question_page || 0;

  const needles = isSol
    ? [
        ...extractDistinctiveNeedles(question.solution_en || ''),
        ...extractDistinctiveNeedles(question.solution_hi || ''),
      ]
    : [
        ...extractDistinctiveNeedles(question.question_en || ''),
        ...extractDistinctiveNeedles(question.question_hi || ''),
      ];

  const numCandidates = extractQuestionNumberCandidates(question, questionIndex);
  const headerPatterns: RegExp[] = [];
  for (const n of numCandidates) {
    if (isSol) {
      headerPatterns.push(
        new RegExp(
          `(?:^|\\b)(?:sol(?:ution)?\\.?\\s*${n}|s\\s*${n}|ans(?:wer)?\\.?\\s*${n}|हल\\s*${n})(?:\\b|\\s|$)`,
          'i'
        ),
        new RegExp(`^${n}\\s+(?:[a-e]|option|ans|sol)\\b`, 'i')
      );
    } else {
      headerPatterns.push(
        new RegExp(`(?:^|\\b)(?:q\\.?\\s*${n}|ques\\.?\\s*${n}|प्रश्न\\s*${n})(?:\\b|\\s|$)`, 'i'),
        new RegExp(`^${n}\\s+`, 'i')
      );
    }
  }

  // Track where solutions section starts if present
  const firstSolutionPage =
    pages.find((p) => p.hasSolutionHeader)?.pageNumber ?? 0;

  let best: {
    page: number;
    yNorm: number;
    score: number;
  } | null = null;

  for (const p of pages) {
    for (let i = 0; i < p.lines.length; i++) {
      const line = p.lines[i];
      const nextLine = p.lines[i + 1];
      const windowNorm = nextLine
        ? `${line.normalized} ${nextLine.normalized}`
        : line.normalized;

      let score = scoreLineMatch(windowNorm, needles, headerPatterns);
      if (score <= 0) continue;

      if (preferredPage > 0 && p.pageNumber === preferredPage) {
        score += 32;
      }
      if (isSol && firstSolutionPage > 0 && p.pageNumber >= firstSolutionPage) {
        score += 12;
      }
      if (!isSol && firstSolutionPage > 1 && p.pageNumber < firstSolutionPage) {
        score += 10;
      }

      if (!best || score > best.score) {
        best = {
          page: p.pageNumber,
          yNorm: line.yNorm,
          score,
        };
      }
    }
  }

  if (best && best.score >= 26) {
    const ymin = Math.max(0, best.yNorm - 18);
    const ymax = Math.min(1000, best.yNorm + 240);
    return {
      page: best.page,
      scrollRatioY: Math.max(0, (best.yNorm - 60) / 1000),
      highlightBox: [ymin, 30, ymax, 970],
      label: `${isSol ? 'Solution' : 'Question'} on Page ${best.page}`,
    };
  }

  if (preferredPage > 0 && preferredPage <= pages.length) {
    return {
      page: preferredPage,
      scrollRatioY: 0.12,
      label: `${isSol ? 'Solution' : 'Question'} Page ${preferredPage}`,
    };
  }

  if (isSol && firstSolutionPage > 0) {
    return {
      page: firstSolutionPage,
      scrollRatioY: 0.08,
      label: `Solutions Section (Page ${firstSolutionPage})`,
    };
  }

  return null;
}

/**
 * Finds the exact PDF page & vertical scroll position of a question or its solution
 * so clicking "+ Crop Solution Diagram" or "Crop from PDF" opens directly at the exact spot.
 */
export async function locateQuestionOrSolutionInPdf(
  pdfFile: File,
  question: QuestionRecord,
  targetField: 'image_url' | 'solution',
  questionIndex: number
): Promise<PdfFocusLocation | null> {
  // 1. If we already have an exact AI or auto-detected visual box, jump straight to it!
  if (
    targetField === 'solution' &&
    question.solution_visual_page &&
    question.solution_visual_box
  ) {
    const box = question.solution_visual_box;
    return {
      page: question.solution_visual_page,
      scrollRatioY: Math.max(0, (box[0] - 50) / 1000),
      highlightBox: box,
      label: `Solution Diagram · Page ${question.solution_visual_page}`,
    };
  }

  if (
    targetField === 'image_url' &&
    question.question_visual_page &&
    question.question_visual_box
  ) {
    const box = question.question_visual_box;
    return {
      page: question.question_visual_page,
      scrollRatioY: Math.max(0, (box[0] - 50) / 1000),
      highlightBox: box,
      label: `Question Visual · Page ${question.question_visual_page}`,
    };
  }

  // 2. Search the cached PDF text layer for the exact solution/question line position
  try {
    const pages = await getCachedPdfTextIndex(pdfFile);
    return locateInTextIndex(pages, question, targetField, questionIndex);
  } catch {
    const fallbackPage =
      targetField === 'solution'
        ? question.solution_visual_page || question.solution_page || 0
        : question.question_visual_page || question.question_page || 0;
    if (fallbackPage > 0) {
      return {
        page: fallbackPage,
        scrollRatioY: 0.12,
        label: `Page ${fallbackPage}`,
      };
    }
    return null;
  }
}

// ============================================================
// Native PDF Embedded Image Bounding-Box Extractor (via OPS)
// ============================================================

type Matrix2D = [number, number, number, number, number, number];

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrixPoint(m: Matrix2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

async function extractEmbeddedImageBoxesOnPage(
  page: pdfjsLib.PDFPageProxy
): Promise<[number, number, number, number][]> {
  try {
    const opList = await page.getOperatorList();
    const viewport = page.getViewport({ scale: 1 });
    const OPS = pdfjsLib.OPS;

    let ctm: Matrix2D = [1, 0, 0, 1, 0, 0];
    const stack: Matrix2D[] = [];
    const boxes: [number, number, number, number][] = [];

    const fnArray = opList.fnArray;
    const argsArray = opList.argsArray;

    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      const args = argsArray[i];

      if (fn === OPS.save) {
        stack.push([...ctm] as Matrix2D);
      } else if (fn === OPS.restore) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (
        fn === OPS.transform &&
        Array.isArray(args) &&
        args.length >= 6
      ) {
        ctm = multiplyMatrix(ctm, [
          Number(args[0]) || 0,
          Number(args[1]) || 0,
          Number(args[2]) || 0,
          Number(args[3]) || 0,
          Number(args[4]) || 0,
          Number(args[5]) || 0,
        ]);
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageXObjectRepeat
      ) {
        // Every PDF image XObject paints onto the unit square [0,0]..[1,1] in CTM space
        const corners = [
          applyMatrixPoint(ctm, 0, 0),
          applyMatrixPoint(ctm, 1, 0),
          applyMatrixPoint(ctm, 0, 1),
          applyMatrixPoint(ctm, 1, 1),
        ].map(([px, py]) => viewport.convertToViewportPoint(px, py));

        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const xmin = Math.max(
          0,
          Math.min(
            1000,
            Math.round((Math.min(...xs) / Math.max(viewport.width, 1)) * 1000)
          )
        );
        const xmax = Math.max(
          0,
          Math.min(
            1000,
            Math.round((Math.max(...xs) / Math.max(viewport.width, 1)) * 1000)
          )
        );
        const ymin = Math.max(
          0,
          Math.min(
            1000,
            Math.round((Math.min(...ys) / Math.max(viewport.height, 1)) * 1000)
          )
        );
        const ymax = Math.max(
          0,
          Math.min(
            1000,
            Math.round((Math.max(...ys) / Math.max(viewport.height, 1)) * 1000)
          )
        );

        const w = xmax - xmin;
        const h = ymax - ymin;

        // Ignore tiny bullets/icons, full-page scan backgrounds, and header/footer bars
        const isTooSmall = w < 70 || h < 42;
        const isFullPageBg = w > 910 && h > 860;
        const isHeaderOrFooterLogo =
          (ymax < 85 && h < 70) || (ymin > 915 && h < 75);

        if (!isTooSmall && !isFullPageBg && !isHeaderOrFooterLogo) {
          boxes.push([ymin, xmin, ymax, xmax]);
        }
      }
    }

    // Deduplicate overlapping boxes on the same page
    const deduped: [number, number, number, number][] = [];
    for (const box of boxes) {
      const dup = deduped.some(
        (b) =>
          Math.abs(b[0] - box[0]) < 20 &&
          Math.abs(b[1] - box[1]) < 20 &&
          Math.abs(b[2] - box[2]) < 20 &&
          Math.abs(b[3] - box[3]) < 20
      );
      if (!dup) deduped.push(box);
    }

    return deduped;
  } catch {
    return [];
  }
}

/**
 * Renders every page of a large PDF into compressed JPEG images and splits them
 * into payload-safe batches (each strictly under ~2.6 MB JSON) so Vercel's
 * 4.5 MB serverless body limit is never exceeded even on large PDFs.
 */
export async function renderPdfToUploadBatches(
  pdfFile: File,
  maxCharsPerBatch = 2_600_000,
  maxPagesPerBatch = 5
): Promise<RenderedPdfPageImage[][]> {
  const doc = await openPdfDocumentSafe(pdfFile);
  const batches: RenderedPdfPageImage[][] = [];
  let currentBatch: RenderedPdfPageImage[] = [];
  let currentChars = 0;

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(
        1.5,
        Math.max(1.0, 1280 / Math.max(baseViewport.width, 1))
      );
      const viewport = page.getViewport({ scale: targetScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;

      let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      if (dataUrl.length > 650_000) {
        dataUrl = canvas.toDataURL('image/jpeg', 0.56);
      }

      if (
        currentBatch.length > 0 &&
        (currentChars + dataUrl.length > maxCharsPerBatch ||
          currentBatch.length >= maxPagesPerBatch)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentChars = 0;
      }

      currentBatch.push({ pageNumber: pageNum, dataUrl });
      currentChars += dataUrl.length;
    }

    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }
  } finally {
    void doc.cleanup();
  }

  return batches;
}

/**
 * Dual-Layer Automatic Visual Cropper:
 * Layer 1 — Crops Gemini-detected `question_visual_box` & `solution_visual_box` coordinates.
 * Layer 2 — Scans native PDF embedded raster images (`getOperatorList`) inside each question's
 *           solution band (filtering out logos/watermarks) so embedded solution diagrams/figures
 *           are automatically captured straight from the PDF into BOTH `solution_en` & `solution_hi`
 *           even when Gemini did not emit explicit bounding boxes.
 */
export async function autoCropVisualsFromPdf(
  pdfFile: File,
  questions: QuestionRecord[]
): Promise<{
  questions: QuestionRecord[];
  croppedSolutionCount: number;
  croppedQuestionCount: number;
}> {
  if (questions.length === 0) {
    return { questions, croppedSolutionCount: 0, croppedQuestionCount: 0 };
  }

  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    doc = await openPdfDocumentSafe(pdfFile);
  } catch (err) {
    console.warn('[autoCropVisualsFromPdf] could not open PDF:', err);
    return { questions, croppedSolutionCount: 0, croppedQuestionCount: 0 };
  }

  const pageCanvasCache = new Map<number, HTMLCanvasElement>();
  const getPageCanvas = async (
    pageNum: number
  ): Promise<HTMLCanvasElement | null> => {
    if (pageNum < 1 || pageNum > doc.numPages) return null;
    const cached = pageCanvasCache.get(pageNum);
    if (cached) return cached;

    try {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      pageCanvasCache.set(pageNum, canvas);
      return canvas;
    } catch {
      return null;
    }
  };

  const toPixelRect = (
    canvas: HTMLCanvasElement,
    box: [number, number, number, number]
  ) => {
    const [ymin, xmin, ymax, xmax] = box;
    // Add a tiny 1.5% breathing margin around detected diagram so axes/labels never clip
    const pad = 15;
    const x1 = Math.max(0, xmin - pad) / 1000;
    const y1 = Math.max(0, ymin - pad) / 1000;
    const x2 = Math.min(1000, xmax + pad) / 1000;
    const y2 = Math.min(1000, ymax + pad) / 1000;
    const px = Math.floor(x1 * canvas.width);
    const py = Math.floor(y1 * canvas.height);
    const pw = Math.max(16, Math.ceil((x2 - x1) * canvas.width));
    const ph = Math.max(16, Math.ceil((y2 - y1) * canvas.height));
    return {
      x: px,
      y: py,
      width: Math.min(pw, canvas.width - px),
      height: Math.min(ph, canvas.height - py),
    };
  };

  const attachSolutionCrop = async (
    q: QuestionRecord,
    pageNum: number,
    box: [number, number, number, number]
  ): Promise<QuestionRecord | null> => {
    const canvas = await getPageCanvas(pageNum);
    if (!canvas) return null;
    try {
      const existingSolLen = Math.max(
        q.solution_en.length,
        q.solution_hi.length
      );
      const allowedImageChars = Math.max(
        8000,
        MAX_BASE64_CHARS - existingSolLen - 120
      );
      const cropped = cropCanvasToSheetBase64(
        canvas,
        toPixelRect(canvas, box),
        { maxWidth: 420, maxChars: allowedImageChars }
      );
      if (!cropped.dataUrl) return null;

      const imgTag = `<img src="${cropped.dataUrl}" alt="Solution Diagram" />`;
      const nextEn = q.solution_en.trim()
        ? `${q.solution_en.trim()}\n${imgTag}`
        : imgTag;
      const nextHi = q.solution_hi.trim()
        ? `${q.solution_hi.trim()}\n${imgTag}`
        : q.solution_en.trim()
          ? ''
          : imgTag;

      if (
        nextEn.length <= MAX_BASE64_CHARS &&
        nextHi.length <= MAX_BASE64_CHARS
      ) {
        return {
          ...q,
          solution_en: nextEn,
          solution_hi: nextHi,
          solution_page: q.solution_page || pageNum,
          solution_visual_page: pageNum,
          solution_visual_box: box,
        };
      }
    } catch {
      // Skip invalid box gracefully
    }
    return null;
  };

  let croppedSolutionCount = 0;
  let croppedQuestionCount = 0;
  const working: QuestionRecord[] = questions.map((q) => ({ ...q }));

  try {
    // --------------------------------------------------------
    // LAYER 1: Gemini-provided question & solution visual boxes
    // --------------------------------------------------------
    for (let i = 0; i < working.length; i++) {
      let nextQ = working[i];

      if (
        nextQ.has_image &&
        !nextQ.image_url.trim() &&
        nextQ.question_visual_page &&
        nextQ.question_visual_box
      ) {
        const canvas = await getPageCanvas(nextQ.question_visual_page);
        if (canvas) {
          try {
            const cropped = cropCanvasToSheetBase64(
              canvas,
              toPixelRect(canvas, nextQ.question_visual_box),
              { maxWidth: 520, maxChars: MAX_BASE64_CHARS }
            );
            if (cropped.dataUrl && cropped.chars <= MAX_BASE64_CHARS) {
              nextQ = {
                ...nextQ,
                image_url: cropped.dataUrl,
                has_image: true,
              };
              croppedQuestionCount += 1;
            }
          } catch {
            // Skip invalid box gracefully
          }
        }
      }

      if (
        nextQ.solution_visual_page &&
        nextQ.solution_visual_box &&
        !nextQ.solution_en.includes('<img ') &&
        !nextQ.solution_hi.includes('<img ')
      ) {
        const withSolImg = await attachSolutionCrop(
          nextQ,
          nextQ.solution_visual_page,
          nextQ.solution_visual_box
        );
        if (withSolImg) {
          nextQ = withSolImg;
          croppedSolutionCount += 1;
        }
      }

      working[i] = nextQ;
    }

    // --------------------------------------------------------
    // LAYER 2: Native PDF Embedded Raster Image Auto-Extraction
    // Captures embedded diagrams/images inside solutions even if
    // Gemini omitted `solution_visual_box`, while ignoring logos/watermarks.
    // --------------------------------------------------------
    const pageTextIndex = await buildPdfTextIndexFromDoc(doc);
    // Warm the cache so clicking "+ Crop Solution Diagram" is instant too!
    pdfTextIndexCache.set(pdfFile, Promise.resolve(pageTextIndex));

    // Locate every question's solution page & vertical anchor
    const solAnchorsByPage = new Map<
      number,
      Array<{ qIdx: number; yNorm: number }>
    >();

    for (let i = 0; i < working.length; i++) {
      const q = working[i];
      // Skip if this question has no solution text at all (e.g. Comp Main passage)
      if (!q.solution_en.trim() && !q.solution_hi.trim()) continue;
      const loc = locateInTextIndex(pageTextIndex, q, 'solution', i);
      if (!loc) continue;
      if (!working[i].solution_page) {
        working[i].solution_page = loc.page;
      }
      const anchorY = loc.highlightBox
        ? loc.highlightBox[0]
        : Math.round(loc.scrollRatioY * 1000);
      const list = solAnchorsByPage.get(loc.page) ?? [];
      list.push({ qIdx: i, yNorm: anchorY });
      solAnchorsByPage.set(loc.page, list);
    }

    // Also fill missing `question_page` for instant Question Crop jumping
    for (let i = 0; i < working.length; i++) {
      if (!working[i].question_page) {
        const qLoc = locateInTextIndex(pageTextIndex, working[i], 'image_url', i);
        if (qLoc) {
          working[i].question_page = qLoc.page;
        }
      }
    }

    if (solAnchorsByPage.size > 0) {
      // Extract embedded raster image boxes on every page containing solutions
      const pageBoxesMap = new Map<
        number,
        [number, number, number, number][]
      >();
      const signatureCounts = new Map<string, number>();

      const makeWatermarkSig = (b: [number, number, number, number]) =>
        `${Math.round(b[0] / 25)}-${Math.round(b[1] / 25)}-${Math.round(b[2] / 25)}-${Math.round(b[3] / 25)}`;

      for (const pageNum of solAnchorsByPage.keys()) {
        try {
          const page = await doc.getPage(pageNum);
          const boxes = await extractEmbeddedImageBoxesOnPage(page);
          pageBoxesMap.set(pageNum, boxes);
          for (const b of boxes) {
            const sig = makeWatermarkSig(b);
            signatureCounts.set(sig, (signatureCounts.get(sig) ?? 0) + 1);
          }
        } catch {
          // Ignore unreadable page operator lists
        }
      }

      // Match non-watermark embedded diagrams to each question's vertical solution slice
      for (const [pageNum, anchors] of solAnchorsByPage.entries()) {
        const rawBoxes = pageBoxesMap.get(pageNum) ?? [];
        // Exclude identical boxes repeated on 3+ solution pages (e.g., center watermarks/logos)
        const boxes = rawBoxes.filter(
          (b) => (signatureCounts.get(makeWatermarkSig(b)) ?? 0) < 3
        );
        if (boxes.length === 0) continue;

        anchors.sort((a, b) => a.yNorm - b.yNorm);

        for (let a = 0; a < anchors.length; a++) {
          const { qIdx, yNorm } = anchors[a];
          const q = working[qIdx];
          // Skip if solution already has an image or SVG diagram
          if (
            q.solution_en.includes('<img ') ||
            q.solution_hi.includes('<img ') ||
            q.solution_en.includes('<svg') ||
            q.solution_hi.includes('<svg')
          ) {
            continue;
          }

          const sliceTop = Math.max(0, yNorm - 20);
          const sliceBottom =
            a + 1 < anchors.length
              ? Math.max(sliceTop + 30, anchors[a + 1].yNorm - 8)
              : Math.min(1000, yNorm + 460);

          const matchedBox = boxes.find((box) => {
            const centerY = (box[0] + box[2]) / 2;
            return centerY >= sliceTop && centerY <= sliceBottom;
          });

          if (matchedBox) {
            const withSolImg = await attachSolutionCrop(q, pageNum, matchedBox);
            if (withSolImg) {
              working[qIdx] = withSolImg;
              croppedSolutionCount += 1;
            }
          }
        }
      }
    }
  } finally {
    pageCanvasCache.clear();
    void doc.cleanup();
  }

  return {
    questions: working,
    croppedSolutionCount,
    croppedQuestionCount,
  };
}
