import DOMPurify from 'dompurify';
import { isSafeHttpUrl } from '../types/question';

export const MAX_BASE64_CHARS = 45000;
export const MAX_SHEET_CELL_CHARS = 49500;
export const MAX_AI_SVG_CHARS = 15000;

export type VisualKind =
  | 'empty'
  | 'base64_image'
  | 'http_image'
  | 'svg'
  | 'table'
  | 'invalid';

const DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeDataImageUrl(raw: string): boolean {
  if (!raw) return false;
  return DATA_IMAGE_REGEX.test(raw.trim());
}

export function classifyVisualContent(raw: string | undefined): VisualKind {
  const val = (raw ?? '').trim();
  if (!val) return 'empty';
  if (isSafeDataImageUrl(val)) return 'base64_image';
  if (isSafeHttpUrl(val)) return 'http_image';

  const lower = val.toLowerCase();
  if (lower.includes('<svg') && lower.includes('</svg>')) return 'svg';
  if (lower.includes('<table') && lower.includes('</table>')) return 'table';
  if (lower.startsWith('<svg')) return 'svg';
  if (lower.startsWith('<table')) return 'table';

  return 'invalid';
}

export function hasRenderableVisual(raw: string | undefined): boolean {
  const kind = classifyVisualContent(raw);
  return (
    kind === 'base64_image' ||
    kind === 'http_image' ||
    kind === 'svg' ||
    kind === 'table'
  );
}

const ALLOWED_SVG_AND_TABLE_TAGS = [
  // Safe SVG vector elements
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'title',
  'desc',
  // Safe HTML table & formatting elements
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'div',
  'span',
  'p',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'br',
  'sup',
  'sub',
];

const ALLOWED_VISUAL_ATTRS = [
  'viewBox',
  'width',
  'height',
  'xmlns',
  'preserveAspectRatio',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'transform',
  'text-anchor',
  'dominant-baseline',
  'font-size',
  'font-weight',
  'font-family',
  'letter-spacing',
  'dx',
  'dy',
  'id',
  'offset',
  'stop-color',
  'stop-opacity',
  'colspan',
  'rowspan',
  'align',
  'valign',
  'border',
  'cellpadding',
  'cellspacing',
  'scope',
  'class',
  'style',
  'aria-label',
  'role',
];

/**
 * Strictly sanitizes AI-generated or Sheet-loaded SVG/Table markup before rendering.
 * Strips scripts, event handlers, external URLs, foreignObject, iframes, and dangerous CSS.
 */
export function sanitizeVisualMarkup(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  const clean = DOMPurify.sanitize(trimmed, {
    ALLOWED_TAGS: ALLOWED_SVG_AND_TABLE_TAGS,
    ALLOWED_ATTR: ALLOWED_VISUAL_ATTRS,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'foreignObject',
      'style',
      'link',
      'meta',
      'form',
      'input',
      'button',
      'textarea',
      'audio',
      'video',
      'image',
      'use',
      'animate',
      'animateTransform',
      'set',
    ],
    FORBID_ATTR: [
      'href',
      'xlink:href',
      'src',
      'srcdoc',
      'formaction',
      'onerror',
      'onload',
      'onclick',
    ],
  });

  // Extra defense: strip any CSS url(...) or expression(...) inside inline style attributes
  return clean.replace(
    /style\s*=\s*(["'])(.*?)\1/gi,
    (_match, quote: string, css: string) => {
      const safeCss = css
        .replace(/url\s*\([^)]*\)/gi, '')
        .replace(/expression\s*\([^)]*\)/gi, '')
        .replace(/@import/gi, '')
        .replace(/javascript:/gi, '');
      return `style=${quote}${safeCss}${quote}`;
    }
  );
}

export interface VisualSizeInfo {
  kind: VisualKind;
  chars: number;
  formattedChars: string;
  withinSheetLimit: boolean;
  label: string;
}

export function getVisualSizeInfo(raw: string | undefined): VisualSizeInfo {
  const val = (raw ?? '').trim();
  const kind = classifyVisualContent(val);
  const chars = val.length;
  const formattedChars = chars.toLocaleString('en-US');
  const withinSheetLimit = chars <= MAX_SHEET_CELL_CHARS;

  let label = 'No chart attached';
  if (kind === 'base64_image') {
    label = `Code Ready: ${formattedChars} chars`;
  } else if (kind === 'svg') {
    label = `SVG Ready: ${formattedChars} chars`;
  } else if (kind === 'table') {
    label = `HTML Table Ready: ${formattedChars} chars`;
  } else if (kind === 'http_image') {
    label = `Image URL: ${formattedChars} chars`;
  } else if (kind === 'invalid') {
    label = `Unrecognized format (${formattedChars} chars)`;
  }

  return {
    kind,
    chars,
    formattedChars,
    withinSheetLimit,
    label,
  };
}

/**
 * Crops a rectangular region from a source HTMLCanvasElement, scales it down to
 * maxWidth (default 550px) preserving aspect ratio, and encodes to a WebP/JPEG
 * Base64 Data URL strictly under maxChars (default 45,000 chars) for Google Sheets.
 */
export function cropCanvasToSheetBase64(
  sourceCanvas: HTMLCanvasElement,
  cropRect: { x: number; y: number; width: number; height: number },
  options?: { maxWidth?: number; maxChars?: number; initialQuality?: number }
): {
  dataUrl: string;
  chars: number;
  width: number;
  height: number;
  format: 'webp' | 'jpeg';
  quality: number;
} {
  const maxWidth = options?.maxWidth ?? 550;
  const maxChars = options?.maxChars ?? MAX_BASE64_CHARS;
  const startQuality = options?.initialQuality ?? 0.85;

  const sx = Math.max(0, Math.round(cropRect.x));
  const sy = Math.max(0, Math.round(cropRect.y));
  const sw = Math.max(
    1,
    Math.min(Math.round(cropRect.width), sourceCanvas.width - sx)
  );
  const sh = Math.max(
    1,
    Math.min(Math.round(cropRect.height), sourceCanvas.height - sy)
  );

  // Start with target width capped at maxWidth (preserving aspect ratio)
  let scale = sw > maxWidth ? maxWidth / sw : 1;
  let targetW = Math.max(1, Math.round(sw * scale));
  let targetH = Math.max(1, Math.round(sh * scale));

  // Detect WebP encoding support in the current browser
  const probe = document.createElement('canvas');
  probe.width = 2;
  probe.height = 2;
  const supportsWebp = probe
    .toDataURL('image/webp')
    .startsWith('data:image/webp');
  const mime = supportsWebp ? 'image/webp' : 'image/jpeg';
  const format: 'webp' | 'jpeg' = supportsWebp ? 'webp' : 'jpeg';

  const renderAtSize = (w: number, h: number) => {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for cropping.');
    }
    // Paint crisp white background so transparent PDF regions don't turn black in JPEG/WebP
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, w, h);
    return out;
  };

  let outCanvas = renderAtSize(targetW, targetH);
  const allQualitySteps = [0.85, 0.78, 0.7, 0.65, 0.62, 0.54, 0.45, 0.36, 0.28];
  const qualitySteps = [
    startQuality,
    ...allQualitySteps.filter((q) => q < startQuality),
  ];

  let bestUrl = '';
  let bestQuality = startQuality;

  // Pass 1: Step down compression quality until strictly under maxChars
  for (const q of qualitySteps) {
    const url = outCanvas.toDataURL(mime, q);
    bestUrl = url;
    bestQuality = q;
    if (url.length <= maxChars) {
      return {
        dataUrl: url,
        chars: url.length,
        width: targetW,
        height: targetH,
        format,
        quality: q,
      };
    }
  }

  // Pass 2: If still above maxChars (very dense scan), progressively reduce dimensions
  let resizeFactor = 0.85;
  while (bestUrl.length > maxChars && targetW > 180) {
    targetW = Math.max(180, Math.round(targetW * resizeFactor));
    targetH = Math.max(100, Math.round((targetW * sh) / sw));
    outCanvas = renderAtSize(targetW, targetH);
    for (const q of [0.65, 0.5, 0.38, 0.28]) {
      const url = outCanvas.toDataURL(mime, q);
      bestUrl = url;
      bestQuality = q;
      if (url.length <= maxChars) {
        return {
          dataUrl: url,
          chars: url.length,
          width: targetW,
          height: targetH,
          format,
          quality: q,
        };
      }
    }
    resizeFactor = 0.8;
  }

  // Fallback JPEG if WebP was somehow larger
  if (bestUrl.length > maxChars && mime === 'image/webp') {
    const jpegUrl = outCanvas.toDataURL('image/jpeg', 0.35);
    if (jpegUrl.length < bestUrl.length) {
      bestUrl = jpegUrl;
      bestQuality = 0.35;
    }
  }

  return {
    dataUrl: bestUrl,
    chars: bestUrl.length,
    width: targetW,
    height: targetH,
    format: bestUrl.startsWith('data:image/webp') ? 'webp' : 'jpeg',
    quality: bestQuality,
  };
}

/**
 * Loads a user-selected local image file (PNG, JPG, WebP, GIF, or SVG) and compresses
 * it to a Google-Sheets-safe Base64 Data URL (or sanitized SVG) strictly under maxChars.
 */
export async function compressImageFileToSheetBase64(
  file: File,
  options?: { maxWidth?: number; maxChars?: number; initialQuality?: number }
): Promise<{
  dataUrl: string;
  chars: number;
  width: number;
  height: number;
  format: 'webp' | 'jpeg' | 'svg';
}> {
  const maxWidth = options?.maxWidth ?? 640;
  const maxChars = options?.maxChars ?? MAX_BASE64_CHARS;
  const initialQuality = options?.initialQuality ?? 0.85;

  const fileName = file.name.toLowerCase();
  const isSvg =
    file.type === 'image/svg+xml' || fileName.endsWith('.svg');

  if (isSvg) {
    const rawSvg = await file.text();
    const cleaned = sanitizeVisualMarkup(rawSvg);
    if (!cleaned || !cleaned.toLowerCase().includes('<svg')) {
      throw new Error('The selected SVG file did not contain valid SVG markup.');
    }
    if (cleaned.length > maxChars) {
      throw new Error(
        `This SVG file is ${cleaned.length.toLocaleString('en-US')} characters, which exceeds the ${maxChars.toLocaleString('en-US')}-char Google Sheets cell limit. Try uploading a PNG or JPG screenshot instead.`
      );
    }
    return {
      dataUrl: cleaned,
      chars: cleaned.length,
      width: 0,
      height: 0,
      format: 'svg',
    };
  }

  const isRasterImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName);
  if (!isRasterImage) {
    throw new Error(
      'Please select a valid image file (PNG, JPG, WebP, GIF, or SVG).'
    );
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Could not decode the selected image file.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('The selected image has invalid dimensions.');
    }

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = natW;
    srcCanvas.height = natH;
    const ctx = srcCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas to process the uploaded image.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, natW, natH);
    ctx.drawImage(img, 0, 0, natW, natH);

    const compressed = cropCanvasToSheetBase64(
      srcCanvas,
      { x: 0, y: 0, width: natW, height: natH },
      { maxWidth, maxChars, initialQuality }
    );

    return {
      dataUrl: compressed.dataUrl,
      chars: compressed.chars,
      width: compressed.width,
      height: compressed.height,
      format: compressed.format,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// ============================================================
// Rich Solution Helpers (Tables, SVGs, & Base64 Images inside solution_en/hi)
// ============================================================

const SOLUTION_VISUAL_BLOCK_REGEX =
  /(<table\b[\s\S]*?<\/table>|<svg\b[\s\S]*?<\/svg>|<img\b[^>]*\/?>)/gi;

export function hasRichSolutionHtml(text: string | undefined): boolean {
  if (!text) return false;
  return /<(?:table|svg|img)\b/i.test(text);
}

export interface SolutionSegment {
  type: 'text' | 'table' | 'svg' | 'img';
  content: string;
}

/**
 * Splits a solution string into safe plain-text segments and embedded visual blocks
 * (`<table>`, `<svg>`, `<img>`) so prose is always rendered as React text and visual
 * blocks are strictly sanitized before mounting.
 */
export function parseSolutionSegments(raw: string | undefined): SolutionSegment[] {
  const text = raw ?? '';
  if (!text.trim()) return [];

  const segments: SolutionSegment[] = [];
  let lastIndex = 0;
  const regex = new RegExp(SOLUTION_VISUAL_BLOCK_REGEX.source, 'gi');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = text.slice(lastIndex, match.index).trim();
      if (textChunk) {
        segments.push({ type: 'text', content: textChunk });
      }
    }

    const block = match[0].trim();
    const lower = block.toLowerCase();
    if (lower.startsWith('<table')) {
      segments.push({ type: 'table', content: block });
    } else if (lower.startsWith('<svg')) {
      segments.push({ type: 'svg', content: block });
    } else if (lower.startsWith('<img')) {
      segments.push({ type: 'img', content: block });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex).trim();
    if (tail) {
      segments.push({ type: 'text', content: tail });
    }
  }

  return segments;
}

/**
 * Extracts a safe image `src` (only raster Base64 data:image/* or http(s)://)
 * and optional `alt` from an `<img ... />` tag found inside a solution string.
 */
export function extractSafeImgAttrs(
  imgTag: string
): { src: string; alt: string } | null {
  const srcMatch = imgTag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  const rawSrc = (srcMatch?.[1] || srcMatch?.[2] || '').trim();
  if (!rawSrc) return null;

  if (!isSafeDataImageUrl(rawSrc) && !isSafeHttpUrl(rawSrc)) {
    return null;
  }

  const altMatch = imgTag.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const alt = (altMatch?.[1] || altMatch?.[2] || 'Solution diagram').trim();
  return { src: rawSrc, alt };
}

/**
 * Extracts all embedded visual blocks (`<table class="sol-table">`, `<svg>`, `<img>`)
 * from a solution string so a Puzzle arrangement table or diagram can be bulk-applied
 * to the next 4 questions in a set without overwriting each question's own steps.
 */
export function extractSolutionVisualBlocks(raw: string | undefined): string {
  const segments = parseSolutionSegments(raw);
  const visualChunks = segments
    .filter((seg) => seg.type !== 'text')
    .map((seg) => seg.content);
  return visualChunks.join('\n').trim();
}

const PROSE_HTML_TAG_REGEX =
  /<\/?(?:p|b|strong|i|em|u|br|ul|ol|li|sup|sub|div|span|h[1-6]|hr)\b[^>]*>/i;

export function hasFormattingHtmlTags(text: string | undefined): boolean {
  if (!text) return false;
  return PROSE_HTML_TAG_REGEX.test(text);
}

const ALLOWED_PROSE_TAGS = [
  'p',
  'div',
  'span',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'br',
  'ul',
  'ol',
  'li',
  'sup',
  'sub',
  'h3',
  'h4',
  'hr',
];

/**
 * Strictly sanitizes rich formatting HTML found inside solution prose segments
 * (`<p>`, `<b>`, `<br>`, lists, `<sup>`, `<sub>`, etc.) so no raw HTML tags appear
 * while blocking scripts, event handlers, links, iframes, and inline styles.
 */
export function sanitizeRichTextHtml(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  const clean = DOMPurify.sanitize(trimmed, {
    ALLOWED_TAGS: ALLOWED_PROSE_TAGS,
    ALLOWED_ATTR: ['class'],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'style',
      'link',
      'meta',
      'form',
      'input',
      'button',
      'textarea',
      'a',
      'img',
      'svg',
    ],
  });

  // Preserve intentional plain newlines between text lines if author mixed \n with tags
  return clean.replace(/(?<!>)\r?\n(?!<)/g, '<br />');
}

const ALLOWED_SOLUTION_EDITOR_TAGS = Array.from(
  new Set([...ALLOWED_SVG_AND_TABLE_TAGS, ...ALLOWED_PROSE_TAGS, 'img'])
);

const ALLOWED_SOLUTION_EDITOR_ATTRS = Array.from(
  new Set([...ALLOWED_VISUAL_ATTRS, 'src', 'alt'])
);

/**
 * Strictly sanitizes complete WYSIWYG solution HTML (prose + tables + inline SVGs + safe images).
 * Validates every `<img>` `src` against safe raster Base64 data URLs or HTTP(S) URLs,
 * and strips all scripts, event handlers, javascript: URIs, and unsafe CSS expressions.
 */
export function sanitizeSolutionEditorHtml(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  const clean = DOMPurify.sanitize(trimmed, {
    ALLOWED_TAGS: ALLOWED_SOLUTION_EDITOR_TAGS,
    ALLOWED_ATTR: ALLOWED_SOLUTION_EDITOR_ATTRS,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'foreignObject',
      'style',
      'link',
      'meta',
      'form',
      'input',
      'button',
      'textarea',
      'audio',
      'video',
      'use',
      'animate',
      'animateTransform',
      'set',
    ],
    FORBID_ATTR: [
      'href',
      'xlink:href',
      'srcdoc',
      'formaction',
      'onerror',
      'onload',
      'onclick',
    ],
  });

  // Validate every <img src="..."> attribute so only safe raster data:image/* or https?:// remain
  const withSafeImgs = clean.replace(/<img\b[^>]*>/gi, (imgTag) => {
    const safe = extractSafeImgAttrs(imgTag);
    if (!safe) return '';
    const escapedAlt = safe.alt.replace(/"/g, '&quot;');
    return `<img src="${safe.src}" alt="${escapedAlt}" />`;
  });

  // Strip any CSS url(...) or expression(...) inside inline style attributes
  return withSafeImgs
    .replace(
      /style\s*=\s*(["'])(.*?)\1/gi,
      (_match, quote: string, css: string) => {
        const safeCss = css
          .replace(/url\s*\([^)]*\)/gi, '')
          .replace(/expression\s*\([^)]*\)/gi, '')
          .replace(/@import/gi, '')
          .replace(/javascript:/gi, '');
        return safeCss.trim() ? `style=${quote}${safeCss}${quote}` : '';
      }
    )
    .trim();
}

const ABBREV_PROTECT_REGEX =
  /\b(Rs|No|Eq|Dr|Mr|Mrs|Ms|St|vs|etc|approx|avg|min|max|hr|hrs|sec|km|cm|mm|kg|gm|ltr|i\.e|e\.g)\./gi;

/**
 * Formats a prose-only solution segment into crisp line-by-line calculation steps
 * when it arrives collapsed into a single paragraph (e.g. from PDF extraction or Sheets).
 * Preserves existing multi-line HTML (<br>, <li>, multiple <p>) when already formatted.
 */
export function formatProseLineByLine(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  // Check if prose already has explicit multi-line structure
  const hasMultipleLines =
    /<br\s*\/?>/i.test(trimmed) ||
    /<li\b/i.test(trimmed) ||
    (trimmed.match(/<\/p>/gi)?.length ?? 0) >= 2 ||
    (trimmed.match(/\r?\n/g)?.length ?? 0) >= 2;

  let out = trimmed;

  // Always put leading Solution:/Explanation:/हल:/व्याख्या: heading cleanly on its own bold line
  out = out.replace(
    /^((?:<p>\s*)?(?:<(?:b|strong)>\s*)?(?:Solution|Explanation|Common Explanation[^:]*|हल|व्याख्या|सामान्य व्याख्या[^:]*)\s*:?\s*(?:<\/(?:b|strong)>)?)\s+(?!<br)/i,
    (match, heading: string) => {
      const cleanHeading = heading.replace(/^<p>\s*/i, '').trim();
      const hasOpenP = /^<p>/i.test(heading);
      const wrappedHeading = /<(?:b|strong)>/i.test(cleanHeading)
        ? cleanHeading
        : `<b>${cleanHeading}</b>`;
      return `${hasOpenP ? '<p>' : ''}${wrappedHeading}<br />`;
    }
  );

  if (hasMultipleLines) {
    return out;
  }

  // Collapse raw single newlines into spaces before structured splitting
  out = out.replace(/\r?\n/g, ' ');

  // Temporarily protect common abbreviations (Rs., No., i.e., e.g., etc.) from sentence splitting
  const placeholders: string[] = [];
  out = out.replace(ABBREV_PROTECT_REGEX, (m) => {
    const token = `__ABBR_${placeholders.length}__`;
    placeholders.push(m);
    return token;
  });

  // 1. Break Hindi Devanagari Purnaviram (।) into clean separate lines (except at very end)
  out = out.replace(/।\s*(?=\S)(?!<\/p>)/g, '।<br />');

  // 2. Break English calculation sentences ending with "." (ignoring decimals like 12.5)
  //    when followed by a capital letter, Step/Hence/Therefore, or formula
  out = out.replace(
    /(?<!\d)\.(?!\d)\s+(?=(?:[A-Z(]|<(?:b|strong)>))/g,
    '.<br />'
  );
  // Also catch numbers ending a calculation step before a capital letter: "= 1,700. Total visitors..."
  out = out.replace(
    /(\d)\.\s+(?=[A-Z])/g,
    '$1.<br />'
  );

  // 3. Break chained inline arrows (⇒, ∴, =>) onto their own clean steps
  out = out.replace(/\s+(?=(?:⇒|∴|=>)\s*)/g, '<br />');

  // 4. Break explicit Step markers (Step 1:, Step 2:, चरण 1:, etc.) onto new lines
  out = out.replace(
    /\s+(?=(?:<(?:b|strong)>)?(?:Step\s*\d+|चरण\s*\d+)\s*[:.-])/gi,
    '<br />'
  );

  // Restore protected abbreviations
  out = out.replace(/__ABBR_(\d+)__/g, (_m, idx) => placeholders[Number(idx)] ?? '');

  // Clean up any accidental double <br /> right after heading or empty trailing <br />
  out = out
    .replace(/(<br\s*\/?>\s*){3,}/gi, '<br /><br />')
    .replace(/(<br\s*\/?>\s*)+(<\/p>)/gi, '$2')
    .replace(/(<br\s*\/?>\s*)+$/gi, '');

  return out;
}

/**
 * Formats an entire solution string (prose + tables + SVGs + images) so prose segments
 * render cleanly line-by-line while keeping tables, SVGs, and images completely untouched.
 */
export function formatSolutionLineByLine(raw: string | undefined): string {
  const segments = parseSolutionSegments(raw);
  if (segments.length === 0) return '';

  return segments
    .map((seg) => {
      if (seg.type !== 'text') return seg.content;
      return formatProseLineByLine(seg.content);
    })
    .join('\n');
}

/**
 * Prepares a stored solution string (plain text OR rich HTML) for direct WYSIWYG visual editing.
 * Automatically formats collapsed single-paragraph calculations into neat line-by-line steps.
 */
export function prepareSolutionForEditor(raw: string | undefined): string {
  const val = (raw ?? '').trim();
  if (!val) return '';

  const formatted = formatSolutionLineByLine(val);
  const hasAnyTag = hasRichSolutionHtml(formatted) || hasFormattingHtmlTags(formatted);
  if (!hasAnyTag) {
    const escaped = formatted
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return escaped.replace(/\r?\n/g, '<br />');
  }

  return sanitizeSolutionEditorHtml(formatted).replace(/(?<!>)\r?\n(?!<)/g, '<br />');
}



