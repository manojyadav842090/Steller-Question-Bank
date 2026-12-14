import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Crop,
  Loader2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { QuestionRecord } from '../types/question';
import {
  MAX_BASE64_CHARS,
  cropCanvasToSheetBase64,
} from '../utils/visualHelpers';
import { configurePdfWorker } from '../utils/pdfWorker';

configurePdfWorker(false);

export type CropTargetField = 'image_url' | 'solution';

export interface PdfFocusTarget {
  page: number;
  scrollRatioY?: number;
  highlightBox?: [number, number, number, number];
  label?: string;
  requestId: number;
}

interface PdfCanvasCropperProps {
  pdfFile: File;
  draftQuestions: QuestionRecord[];
  activeCropTargetIndex: number | null;
  activeCropField: CropTargetField;
  focusTarget?: PdfFocusTarget | null;
  onChangeCropTargetIndex: (index: number | null) => void;
  onChangeCropField: (field: CropTargetField) => void;
  onAttachCroppedImage: (
    targetIndex: number,
    base64DataUrl: string,
    meta: { chars: number; width: number; height: number; format: 'webp' | 'jpeg' }
  ) => void;
  onAttachSolutionDiagram?: (
    targetIndex: number,
    base64DataUrl: string,
    meta: { chars: number; width: number; height: number; format: 'webp' | 'jpeg' }
  ) => void;
  onApplyToNextFour?: (sourceIndex: number, visualCode: string) => void;
  onApplySolutionToNextFour?: (sourceIndex: number) => void;
  onConvertCropToSvg?: (targetIndex: number, croppedBase64: string) => Promise<void>;
  isConvertingSvg?: boolean;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LastCropInfo {
  dataUrl: string;
  chars: number;
  width: number;
  height: number;
  format: 'webp' | 'jpeg';
  quality: number;
  attachedToIndex: number | null;
  field: CropTargetField;
}

export const PdfCanvasCropper: React.FC<PdfCanvasCropperProps> = ({
  pdfFile,
  draftQuestions,
  activeCropTargetIndex,
  activeCropField,
  focusTarget = null,
  onChangeCropTargetIndex,
  onChangeCropField,
  onAttachCroppedImage,
  onAttachSolutionDiagram,
  onApplyToNextFour,
  onApplySolutionToNextFour,
  onConvertCropToSvg,
  isConvertingSvg = false,
  onNotify,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1.0);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(true);
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [cropModeEnabled, setCropModeEnabled] = useState<boolean>(false);

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(
    null
  );
  const [selectionRect, setSelectionRect] = useState<NormalizedRect | null>(
    null
  );
  const [lastCrop, setLastCrop] = useState<LastCropInfo | null>(null);
  const [activeFocusGuide, setActiveFocusGuide] = useState<{
    page: number;
    box?: [number, number, number, number];
    label?: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const scrollStageRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const pendingScrollRef = useRef<{
    page: number;
    scrollRatioY: number;
    highlightBox?: [number, number, number, number];
    label?: string;
  } | null>(null);

  const applyPendingScrollForPage = useCallback((renderedPage: number) => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.page !== renderedPage) return;
    pendingScrollRef.current = null;

    setActiveFocusGuide({
      page: renderedPage,
      box: pending.highlightBox,
      label: pending.label,
    });

    window.requestAnimationFrame(() => {
      const stage = scrollStageRef.current;
      const overlay = overlayRef.current;
      if (!stage || !overlay) return;
      const canvasHeight = overlay.offsetHeight || canvasRef.current?.offsetHeight || 0;
      if (canvasHeight <= 0) return;
      const desiredTop = Math.max(
        0,
        Math.round(pending.scrollRatioY * canvasHeight) - 28
      );
      stage.scrollTo({
        top: desiredTop,
        behavior: 'smooth',
      });
    });
  }, []);

  // Automatically enter crop mode whenever the user clicks "Crop from PDF" on a question card
  useEffect(() => {
    if (activeCropTargetIndex !== null) {
      setCropModeEnabled(true);
    }
  }, [activeCropTargetIndex]);

  // Automatically jump straight to the exact solution/question page & vertical position
  useEffect(() => {
    if (!focusTarget || !pdfDoc || numPages <= 0) return;
    const clampedPage = Math.max(1, Math.min(numPages, Math.floor(focusTarget.page)));
    const ratioY = Math.max(0, Math.min(0.95, focusTarget.scrollRatioY ?? 0.08));

    pendingScrollRef.current = {
      page: clampedPage,
      scrollRatioY: ratioY,
      highlightBox: focusTarget.highlightBox,
      label: focusTarget.label,
    };

    if (currentPage !== clampedPage) {
      setCurrentPage(clampedPage);
    } else if (!isRenderingPage) {
      applyPendingScrollForPage(clampedPage);
    }
  }, [
    focusTarget,
    pdfDoc,
    numPages,
    currentPage,
    isRenderingPage,
    applyPendingScrollForPage,
  ]);

  // Load PDF document via pdfjs-dist whenever pdfFile changes (with automatic CDN worker fallback)
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setIsLoadingDoc(true);
    setRenderError(null);
    setSelectionRect(null);
    setLastCrop(null);
    setCurrentPage(1);

    const openWithBytes = async (
      bytes: Uint8Array,
      useCdnFallback: boolean
    ): Promise<pdfjsLib.PDFDocumentProxy> => {
      configurePdfWorker(useCdnFallback);
      const task = pdfjsLib.getDocument({ data: bytes.slice() });
      loadingTask = task;
      return task.promise;
    };

    const load = async () => {
      try {
        const arrayBuffer = await pdfFile.arrayBuffer();
        if (cancelled) return;
        const pdfBytes = new Uint8Array(arrayBuffer);

        let doc: pdfjsLib.PDFDocumentProxy;
        try {
          doc = await openWithBytes(pdfBytes, false);
        } catch (primaryErr: unknown) {
          if (cancelled) return;
          if (loadingTask) {
            void loadingTask.destroy();
            loadingTask = null;
          }
          // Retry once with version-matched unpkg CDN worker if bundled worker path failed in production
          try {
            doc = await openWithBytes(pdfBytes, true);
          } catch (fallbackErr: unknown) {
            const primaryMsg =
              primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
            const fallbackMsg =
              fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
            throw new Error(
              fallbackMsg && fallbackMsg !== primaryMsg
                ? `PDF worker/load error: ${fallbackMsg} (bundled worker error: ${primaryMsg})`
                : `PDF worker/load error: ${primaryMsg}`
            );
          }
        }

        if (cancelled) {
          if (loadingTask) {
            void loadingTask.destroy();
          }
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
      } catch (err: unknown) {
        if (!cancelled) {
          const exactMsg =
            err instanceof Error
              ? err.message
              : `PDF worker/load error: ${String(err)}`;
          setRenderError(exactMsg);
          onNotify('error', exactMsg);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDoc(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [pdfFile, onNotify]);

  // Render active page onto the HTML5 <canvas> at crisp resolution
  useEffect(() => {
    if (!pdfDoc || isLoadingDoc || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      setIsRenderingPage(true);
      setSelectionRect(null);
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled) return;

        // Render at high internal resolution (min 1.75x) so cropped diagrams stay sharp
        const internalScale = Math.max(1.75, zoom * 1.6);
        const viewport = page.getViewport({ scale: internalScale });
        const displayViewport = page.getViewport({ scale: zoom });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(displayViewport.width)}px`;
        canvas.style.height = `${Math.floor(displayViewport.height)}px`;

        const renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (!cancelled) {
          applyPendingScrollForPage(currentPage);
        }
      } catch (err: unknown) {
        // Ignore expected render cancellation when quickly switching pages/zoom
        const name = err instanceof Error ? err.name : '';
        if (!cancelled && name !== 'RenderingCancelledException') {
          setRenderError(
            err instanceof Error ? err.message : 'Failed to render PDF page.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsRenderingPage(false);
        }
      }
    };

    renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }
    };
  }, [pdfDoc, currentPage, zoom, isLoadingDoc, applyPendingScrollForPage]);

  const effectiveTargetIndex =
    activeCropTargetIndex !== null &&
    activeCropTargetIndex >= 0 &&
    activeCropTargetIndex < draftQuestions.length
      ? activeCropTargetIndex
      : draftQuestions.length > 0
        ? 0
        : null;

  const getRelativePoint = useCallback((clientX: number, clientY: number) => {
    const el = overlayRef.current;
    if (!el) return null;
    const bounds = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(bounds.width, clientX - bounds.left));
    const y = Math.max(0, Math.min(bounds.height, clientY - bounds.top));
    return { x, y, width: bounds.width, height: bounds.height };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropModeEnabled || isRenderingPage) return;
    if (e.button !== 0) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveFocusGuide(null);
    setIsDragging(true);
    setDragStart({ x: pt.x, y: pt.y });
    setSelectionRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStart) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    const x = Math.min(dragStart.x, pt.x);
    const y = Math.min(dragStart.y, pt.y);
    const width = Math.abs(pt.x - dragStart.x);
    const height = Math.abs(pt.y - dragStart.y);
    setSelectionRect({ x, y, width, height });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStart) return;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }

    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!canvas || !overlay || !selectionRect) return;

    if (selectionRect.width < 12 || selectionRect.height < 12) {
      setSelectionRect(null);
      return;
    }

    const bounds = overlay.getBoundingClientRect();
    const scaleX = canvas.width / bounds.width;
    const scaleY = canvas.height / bounds.height;

    const targetQ =
      effectiveTargetIndex !== null ? draftQuestions[effectiveTargetIndex] : null;

    try {
      const isSolutionCrop = activeCropField === 'solution';
      let maxCharsBudget = MAX_BASE64_CHARS;

      if (isSolutionCrop && targetQ) {
        const existingMaxLen = Math.max(
          targetQ.solution_en.length,
          targetQ.solution_hi.length
        );
        // Reserve ~70 chars for <img src="..." alt="Solution Diagram" /> wrapper + newline
        maxCharsBudget = MAX_BASE64_CHARS - existingMaxLen - 70;
        if (maxCharsBudget < 2500) {
          onNotify(
            'error',
            'Existing solution text/diagrams are already near the 45,000-char Google Sheets cell limit. Trim the solution before cropping another diagram.'
          );
          setSelectionRect(null);
          return;
        }
      }

      const result = cropCanvasToSheetBase64(
        canvas,
        {
          x: selectionRect.x * scaleX,
          y: selectionRect.y * scaleY,
          width: selectionRect.width * scaleX,
          height: selectionRect.height * scaleY,
        },
        isSolutionCrop
          ? { maxWidth: 400, initialQuality: 0.65, maxChars: maxCharsBudget }
          : { maxWidth: 550, initialQuality: 0.85, maxChars: MAX_BASE64_CHARS }
      );

      setLastCrop({
        ...result,
        attachedToIndex: effectiveTargetIndex,
        field: activeCropField,
      });

      if (effectiveTargetIndex !== null) {
        if (isSolutionCrop && onAttachSolutionDiagram) {
          onAttachSolutionDiagram(effectiveTargetIndex, result.dataUrl, {
            chars: result.chars,
            width: result.width,
            height: result.height,
            format: result.format,
          });
        } else {
          onAttachCroppedImage(effectiveTargetIndex, result.dataUrl, {
            chars: result.chars,
            width: result.width,
            height: result.height,
            format: result.format,
          });
        }
      } else {
        onNotify(
          'info',
          `Cropped (${result.chars.toLocaleString()} chars). Add or extract a question first to attach it.`
        );
      }
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Failed to crop selected region.'
      );
    }
  };

  const targetQuestion =
    effectiveTargetIndex !== null ? draftQuestions[effectiveTargetIndex] : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-100 dark:bg-slate-950">
      {/* Interactive Canvas Control Strip */}
      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Page & Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1 || isLoadingDoc}
            aria-label="Previous PDF page"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono font-medium text-slate-700 dark:text-slate-200 px-1.5 tabular-nums whitespace-nowrap">
            {numPages > 0 ? `${currentPage} / ${numPages}` : '—'}
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
            disabled={currentPage >= numPages || isLoadingDoc}
            aria-label="Next PDF page"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <span
            className="text-slate-300 dark:text-slate-700 mx-0.5"
            aria-hidden="true"
          >
            |
          </span>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            disabled={zoom <= 0.65}
            aria-label="Zoom out"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 w-10 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            disabled={zoom >= 2.2}
            aria-label="Zoom in"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Drag-to-Crop Toggle */}
        <button
          type="button"
          onClick={() => {
            setCropModeEnabled((prev) => {
              const next = !prev;
              if (!next) {
                onChangeCropTargetIndex(null);
                setSelectionRect(null);
              }
              return next;
            });
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
            cropModeEnabled
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300'
          }`}
        >
          <Crop className="w-3.5 h-3.5" />
          {cropModeEnabled ? 'Crop Mode Active' : 'Crop Chart / Figure'}
        </button>
      </div>

      {/* Active Crop Target Banner */}
      {cropModeEnabled && (
        <div
          className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
            activeCropField === 'solution'
              ? 'bg-violet-50 dark:bg-violet-950/60 border-violet-200 dark:border-violet-800/80'
              : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/80'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex items-center p-0.5 rounded-md bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => onChangeCropField('image_url')}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                  activeCropField === 'image_url'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Question Chart (550px)
              </button>
              <button
                type="button"
                onClick={() => onChangeCropField('solution')}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                  activeCropField === 'solution'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Solution Diagram (400px)
              </button>
            </div>

            {draftQuestions.length > 0 ? (
              <select
                value={effectiveTargetIndex ?? 0}
                onChange={(e) => onChangeCropTargetIndex(Number(e.target.value))}
                aria-label="Select question to attach cropped visual"
                className="px-2 py-1 text-xs font-mono font-semibold rounded-md border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-900 dark:text-indigo-200 focus:outline-none"
              >
                {draftQuestions.map((q, idx) => (
                  <option key={`${q.question_id}-${idx}`} value={idx}>
                    #{String(idx + 1).padStart(2, '0')} · {q.question_id || 'Untitled'}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-indigo-700 dark:text-indigo-300">
                Extract or add a question first
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setCropModeEnabled(false);
              onChangeCropTargetIndex(null);
              setSelectionRect(null);
            }}
            className="text-indigo-700 dark:text-indigo-300 hover:text-indigo-950 dark:hover:text-white p-0.5 rounded"
            aria-label="Exit crop mode"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable HTML5 Canvas Stage */}
      <div
        ref={scrollStageRef}
        className="flex-1 overflow-auto p-3 flex justify-center items-start relative"
      >
        {isLoadingDoc && (
          <div className="py-16 flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
            <span className="text-xs font-medium">
              Rendering interactive PDF canvas...
            </span>
          </div>
        )}

        {!isLoadingDoc && renderError && (
          <div className="p-6 text-center max-w-sm">
            <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
              {renderError}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              You can still click &ldquo;Auto-Break PDF with AI&rdquo; above to extract questions.
            </p>
          </div>
        )}

        {!isLoadingDoc && !renderError && (
          <div
            ref={overlayRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`relative inline-block shadow-md bg-white select-none touch-none ${
              cropModeEnabled ? 'cursor-crosshair' : 'cursor-default'
            }`}
          >
            <canvas ref={canvasRef} className="block bg-white" />

            {isRenderingPage && (
              <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
              </div>
            )}

            {/* Auto-Focused Solution / Question Target Guide Box */}
            {!selectionRect &&
              activeFocusGuide &&
              activeFocusGuide.page === currentPage &&
              activeFocusGuide.box && (
                <div
                  style={{
                    top: `${activeFocusGuide.box[0] / 10}%`,
                    left: `${activeFocusGuide.box[1] / 10}%`,
                    height: `${Math.max(4, (activeFocusGuide.box[2] - activeFocusGuide.box[0]) / 10)}%`,
                    width: `${Math.max(8, (activeFocusGuide.box[3] - activeFocusGuide.box[1]) / 10)}%`,
                  }}
                  className={`absolute border-2 border-dashed rounded-md pointer-events-none transition-opacity ${
                    activeCropField === 'solution'
                      ? 'border-violet-600 bg-violet-500/10'
                      : 'border-indigo-600 bg-indigo-500/10'
                  }`}
                >
                  <span
                    className={`absolute -top-6 left-0 px-2 py-0.5 rounded text-[10px] font-semibold text-white whitespace-nowrap shadow-xs ${
                      activeCropField === 'solution'
                        ? 'bg-violet-600'
                        : 'bg-indigo-600'
                    }`}
                  >
                    {activeFocusGuide.label || 'Located Area'} · Drag to crop
                  </span>
                </div>
              )}

            {/* Live Selection Rectangle */}
            {selectionRect && selectionRect.width > 2 && selectionRect.height > 2 && (
              <div
                style={{
                  left: `${selectionRect.x}px`,
                  top: `${selectionRect.y}px`,
                  width: `${selectionRect.width}px`,
                  height: `${selectionRect.height}px`,
                }}
                className="absolute border-2 border-indigo-600 bg-indigo-500/15 pointer-events-none"
              >
                <span className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-indigo-600 text-white font-mono text-[10px] font-semibold whitespace-nowrap">
                  {Math.round(selectionRect.width)} × {Math.round(selectionRect.height)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Cropped Base64 Ready Bar */}
      {lastCrop && (
        <div className="px-3 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={lastCrop.dataUrl}
                alt="Cropped chart preview"
                className="w-12 h-10 object-contain rounded border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 font-mono font-semibold tabular-nums ${
                      lastCrop.chars <= MAX_BASE64_CHARS
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {lastCrop.field === 'solution' ? 'Solution Diagram' : 'Code Ready'}:{' '}
                    {lastCrop.chars.toLocaleString('en-US')} chars
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {lastCrop.width}×{lastCrop.height}px · {lastCrop.format.toUpperCase()}
                  </span>
                </div>
                {targetQuestion && lastCrop.attachedToIndex !== null && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {lastCrop.field === 'solution'
                      ? 'Appended to solution_en & solution_hi of '
                      : 'Attached to '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {targetQuestion.question_id || `#${lastCrop.attachedToIndex + 1}`}
                    </span>
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLastCrop(null);
                setSelectionRect(null);
              }}
              aria-label="Dismiss crop preview"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {lastCrop.attachedToIndex !== null && (
            <div className="flex flex-wrap items-center gap-2">
              {lastCrop.field === 'solution' ? (
                onApplySolutionToNextFour &&
                lastCrop.attachedToIndex < draftQuestions.length - 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplySolutionToNextFour(lastCrop.attachedToIndex!)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60 border border-violet-200 dark:border-violet-800 rounded-lg hover:bg-violet-100 dark:hover:bg-violet-900/60 whitespace-nowrap"
                  >
                    <CopyPlus className="w-3 h-3" />
                    Apply Solution Table to Next 4 Questions
                  </button>
                )
              ) : (
                <>
                  {onApplyToNextFour &&
                    lastCrop.attachedToIndex < draftQuestions.length - 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onApplyToNextFour(
                            lastCrop.attachedToIndex!,
                            lastCrop.dataUrl
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 whitespace-nowrap"
                      >
                        <CopyPlus className="w-3 h-3" />
                        Apply Chart to Next 4 Questions
                      </button>
                    )}
                  {onConvertCropToSvg && (
                    <button
                      type="button"
                      disabled={isConvertingSvg}
                      onClick={() =>
                        onConvertCropToSvg(
                          lastCrop.attachedToIndex!,
                          lastCrop.dataUrl
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isConvertingSvg ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      )}
                      Convert Crop → AI SVG / Table
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
