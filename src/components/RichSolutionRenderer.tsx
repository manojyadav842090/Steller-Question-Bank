import React, { useMemo } from 'react';
import {
  extractSafeImgAttrs,
  formatProseLineByLine,
  hasFormattingHtmlTags,
  parseSolutionSegments,
  sanitizeRichTextHtml,
  sanitizeVisualMarkup,
} from '../utils/visualHelpers';

interface RichSolutionRendererProps {
  content: string | undefined;
  lang?: 'en' | 'hi';
  variant?: 'card' | 'search' | 'print';
  emptyFallback?: string;
  className?: string;
}

/**
 * Safely renders bilingual `solution_en` / `solution_hi` content containing:
 *  - Step-by-step plain text OR clean formatting HTML (`<p>`, `<b>`, `<br>`, lists) sanitized via DOMPurify
 *  - Bordered HTML tables (`<table class="sol-table">...</table>`) sanitized via DOMPurify
 *  - Inline vector diagrams (`<svg>...</svg>`) sanitized via DOMPurify
 *  - Compressed Base64/HTTP solution images (`<img src="data:image/webp;base64,..." />`)
 */
export const RichSolutionRenderer: React.FC<RichSolutionRendererProps> = ({
  content,
  lang = 'en',
  variant = 'search',
  emptyFallback,
  className = '',
}) => {
  const segments = useMemo(() => parseSolutionSegments(content), [content]);

  if (segments.length === 0) {
    if (!emptyFallback) return null;
    return (
      <p
        className={`${
          variant === 'print' ? 'text-xs' : 'text-sm'
        } text-slate-500 dark:text-slate-400 italic ${
          lang === 'hi' ? 'font-hindi' : ''
        } ${className}`}
      >
        {emptyFallback}
      </p>
    );
  }

  const textClass =
    variant === 'print'
      ? `rich-solution-content text-xs leading-relaxed text-slate-800 ${
          lang === 'hi' ? 'font-hindi' : ''
        }`
      : variant === 'card'
        ? `rich-solution-content text-xs leading-relaxed text-slate-800 dark:text-slate-200 ${
            lang === 'hi' ? 'font-hindi' : ''
          }`
        : `rich-solution-content text-sm leading-relaxed text-slate-800 dark:text-slate-200 ${
            lang === 'hi' ? 'font-hindi' : ''
          }`;

  const visualBoxClass =
    variant === 'print'
      ? 'bg-white border border-slate-200 rounded-md p-2 overflow-x-auto'
      : 'bg-white border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 overflow-x-auto';

  return (
    <div className={`space-y-2.5 ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          const formatted = formatProseLineByLine(seg.content);
          if (hasFormattingHtmlTags(formatted)) {
            const safeHtml = sanitizeRichTextHtml(formatted);
            if (!safeHtml) return null;
            return (
              <div
                key={`html-${idx}`}
                className={textClass}
                dangerouslySetInnerHTML={{ __html: safeHtml }}
              />
            );
          }

          return (
            <p key={`txt-${idx}`} className={`${textClass} whitespace-pre-line`}>
              {formatted}
            </p>
          );
        }

        if (seg.type === 'img') {
          const attrs = extractSafeImgAttrs(seg.content);
          if (!attrs) return null;
          return (
            <div
              key={`img-${idx}`}
              className={`${visualBoxClass} flex justify-center`}
            >
              <img
                src={attrs.src}
                alt={attrs.alt}
                referrerPolicy="no-referrer"
                className={`${
                  variant === 'print' ? 'max-h-52' : 'max-h-64'
                } max-w-full w-auto h-auto object-contain rounded`}
              />
            </div>
          );
        }

        const sanitized = sanitizeVisualMarkup(seg.content);
        if (!sanitized) return null;

        if (seg.type === 'svg') {
          return (
            <div
              key={`svg-${idx}`}
              className={`${visualBoxClass} text-slate-900 [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:mx-auto [&_svg]:block`}
              dangerouslySetInnerHTML={{ __html: sanitized }}
            />
          );
        }

        return (
          <div
            key={`tbl-${idx}`}
            className={`${visualBoxClass} sol-table-wrapper visual-table-container text-slate-900 ${
              lang === 'hi' ? 'font-hindi' : ''
            }`}
            dangerouslySetInnerHTML={{ __html: sanitized }}
          />
        );
      })}
    </div>
  );
};
