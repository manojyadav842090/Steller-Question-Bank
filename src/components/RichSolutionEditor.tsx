import React, { useEffect, useRef } from 'react';
import {
  AlignLeft,
  Bold,
  Italic,
  List,
  RemoveFormatting,
  Underline,
} from 'lucide-react';
import {
  formatSolutionLineByLine,
  prepareSolutionForEditor,
  sanitizeSolutionEditorHtml,
} from '../utils/visualHelpers';

interface RichSolutionEditorProps {
  value: string;
  onChange: (nextHtml: string) => void;
  lang: 'en' | 'hi';
  placeholder: string;
  borderClassName?: string;
}

/**
 * Direct Visual (WYSIWYG) Solution Editor.
 * Renders formatted prose, bold labels, line breaks, HTML tables, inline SVGs,
 * and cropped solution diagrams cleanly like the final PDF, while allowing the user
 * to click and edit text or table cells directly — automatically syncing clean sanitized
 * HTML back to `solution_en` / `solution_hi`.
 */
export const RichSolutionEditor: React.FC<RichSolutionEditorProps> = ({
  value,
  onChange,
  lang,
  placeholder,
  borderClassName = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-within:border-indigo-600 focus-within:ring-2 focus-within:ring-indigo-100 dark:focus-within:ring-indigo-900/40',
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedValueRef = useRef<string | null>(null);
  const isComposingRef = useRef<boolean>(false);

  // Sync external changes (initial load, Auto-Translate, Diagram Crop, or Raw Code edits)
  // without disturbing the user's cursor during direct typing.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (lastEmittedValueRef.current === value) return;

    const prepared = prepareSolutionForEditor(value);
    if (el.innerHTML !== prepared) {
      el.innerHTML = prepared;
    }
    lastEmittedValueRef.current = value;
  }, [value]);

  const emitCleanedHtml = () => {
    const el = editorRef.current;
    if (!el) return;

    const rawHtml = el.innerHTML;
    // Treat empty placeholder break tags (<br>, <p><br></p>) as empty string
    const textOnly = (el.textContent ?? '').trim();
    const hasVisualTag = /<(?:table|svg|img)\b/i.test(rawHtml);

    if (!textOnly && !hasVisualTag) {
      lastEmittedValueRef.current = '';
      if (value !== '') {
        onChange('');
      }
      return;
    }

    const sanitized = sanitizeSolutionEditorHtml(rawHtml);
    lastEmittedValueRef.current = sanitized;
    if (sanitized !== value) {
      onChange(sanitized);
    }
  };

  const applyFormat = (command: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(command, false);
    } catch {
      // Fallback safely if command unsupported
    }
    emitCleanedHtml();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const htmlData = e.clipboardData.getData('text/html');
    const plainData = e.clipboardData.getData('text/plain');

    e.preventDefault();
    if (htmlData && /<(?:table|b|strong|i|em|u|br|p|ul|ol|li)\b/i.test(htmlData)) {
      const cleanPaste = sanitizeSolutionEditorHtml(htmlData);
      try {
        document.execCommand('insertHTML', false, cleanPaste);
      } catch {
        // Fallback to plain text if insertHTML fails
        document.execCommand('insertText', false, plainData);
      }
    } else if (plainData) {
      try {
        document.execCommand('insertText', false, plainData);
      } catch {
        // Ignore
      }
    }
    emitCleanedHtml();
  };

  return (
    <div
      className={`rounded-xl border overflow-hidden transition-colors ${borderClassName}`}
    >
      {/* Compact Formatting Toolbar */}
      <div className="px-2.5 py-1.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex items-center justify-between gap-2">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('bold');
            }}
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('italic');
            }}
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('underline');
            }}
            title="Underline (Ctrl+U)"
            aria-label="Underline"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('insertUnorderedList');
            }}
            title="Bullet List"
            aria-label="Bullet List"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('removeFormat');
            }}
            title="Clear inline formatting"
            aria-label="Clear formatting"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <RemoveFormatting className="w-3.5 h-3.5" />
          </button>
          <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              const el = editorRef.current;
              if (!el) return;
              const formatted = sanitizeSolutionEditorHtml(
                formatSolutionLineByLine(el.innerHTML)
              );
              el.innerHTML = formatted;
              lastEmittedValueRef.current = formatted;
              onChange(formatted);
            }}
            title="Split calculations into neat line-by-line steps"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <AlignLeft className="w-3 h-3" />
            <span>Line-by-Line</span>
          </button>
        </div>

        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 select-none hidden sm:inline">
          Click directly to edit
        </span>
      </div>

      {/* Directly Editable Clean Rendered Solution Canvas */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        spellCheck={lang === 'en'}
        data-placeholder={placeholder}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          emitCleanedHtml();
        }}
        onInput={() => {
          if (!isComposingRef.current) {
            emitCleanedHtml();
          }
        }}
        onBlur={() => {
          emitCleanedHtml();
        }}
        onPaste={handlePaste}
        className={`rich-solution-editable px-3.5 py-3 min-h-[120px] max-h-[380px] overflow-y-auto text-[13px] leading-relaxed focus:outline-none ${
          lang === 'hi' ? 'font-hindi' : ''
        }`}
      />
    </div>
  );
};
