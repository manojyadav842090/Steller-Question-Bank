import React, { useMemo } from 'react';
import {
  classifyVisualContent,
  sanitizeVisualMarkup,
} from '../utils/visualHelpers';

interface QuestionVisualRendererProps {
  value: string | undefined;
  alt?: string;
  variant?: 'card' | 'search' | 'print';
  className?: string;
}

/**
 * Storage-free Chart / Diagram / Table Renderer.
 * Automatically inspects `image_url`:
 *  - `data:image/*` or `http(s)://*` -> renders crisp <img> on white paper backing
 *  - `<svg ...>` or `<table ...>`    -> strictly sanitizes via DOMPurify & renders sharp HD SVG/HTML
 */
export const QuestionVisualRenderer: React.FC<QuestionVisualRendererProps> = ({
  value,
  alt = 'Question chart or diagram',
  variant = 'search',
  className = '',
}) => {
  const trimmed = (value ?? '').trim();
  const kind = useMemo(() => classifyVisualContent(trimmed), [trimmed]);
  const sanitizedMarkup = useMemo(() => {
    if (kind === 'svg' || kind === 'table') {
      return sanitizeVisualMarkup(trimmed);
    }
    return '';
  }, [kind, trimmed]);

  if (kind === 'empty' || kind === 'invalid') {
    return null;
  }

  const frameClasses =
    variant === 'print'
      ? 'bg-white border border-slate-200 rounded-lg p-2.5 my-2.5 overflow-x-auto'
      : variant === 'card'
        ? 'bg-white border border-slate-200 dark:border-slate-700 rounded-xl p-3 overflow-x-auto'
        : 'bg-white border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 overflow-x-auto';

  if (kind === 'base64_image' || kind === 'http_image') {
    const maxH =
      variant === 'print'
        ? 'max-h-60'
        : variant === 'card'
          ? 'max-h-56'
          : 'max-h-72';

    return (
      <div className={`${frameClasses} flex justify-center ${className}`}>
        <img
          src={trimmed}
          alt={alt}
          referrerPolicy="no-referrer"
          className={`${maxH} max-w-full w-auto h-auto object-contain rounded`}
        />
      </div>
    );
  }

  if (kind === 'svg' && sanitizedMarkup) {
    return (
      <div
        className={`${frameClasses} text-slate-900 [&_svg]:max-w-full [&_svg]:h-auto [&_svg]:mx-auto [&_svg]:block ${className}`}
        aria-label={alt}
        dangerouslySetInnerHTML={{ __html: sanitizedMarkup }}
      />
    );
  }

  if (kind === 'table' && sanitizedMarkup) {
    return (
      <div
        className={`${frameClasses} visual-table-container text-slate-900 ${className}`}
        aria-label={alt}
        dangerouslySetInnerHTML={{ __html: sanitizedMarkup }}
      />
    );
  }

  return null;
};
