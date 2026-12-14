import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Loader2,
  RotateCcw,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { StellarLogo } from './StellarBrand';

export interface QcIssuePoint {
  id: string;
  questionIndex: number;
  questionId: string;
  severity: 'error' | 'warning';
  category: string;
  message: string;
}

interface DraggableQcPopupProps {
  isOpen: boolean;
  issues: QcIssuePoint[];
  dismissedIds: string[];
  totalQuestionsAudited: number;
  fixingQuestionIndex: number | null;
  isFixingAll: boolean;
  onFixPoint: (point: QcIssuePoint) => void;
  onFixAll: (visibleIssues: QcIssuePoint[]) => void;
  onDismissPoint: (issueId: string) => void;
  onRestoreDismissed: () => void;
  onJumpToQuestion: (questionIndex: number) => void;
  onClose: () => void;
}

export const DraggableQcPopup: React.FC<DraggableQcPopupProps> = ({
  isOpen,
  issues,
  dismissedIds,
  totalQuestionsAudited,
  fixingQuestionIndex,
  isFixingAll,
  onFixPoint,
  onFixAll,
  onDismissPoint,
  onRestoreDismissed,
  onJumpToQuestion,
  onClose,
}) => {
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      return {
        x: Math.max(16, window.innerWidth - 450),
        y: Math.max(84, window.innerHeight - 520),
      };
    }
    return { x: 24, y: 96 };
  });
  const [isMinimized, setIsMinimized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const popupRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Keep popup clamped inside viewport on window resize
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => {
        const width = popupRef.current?.offsetWidth ?? 430;
        const height = popupRef.current?.offsetHeight ?? 260;
        return {
          x: Math.max(
            8,
            Math.min(
              prev.x,
              window.innerWidth - Math.min(width, window.innerWidth - 16) - 8
            )
          ),
          y: Math.max(
            68,
            Math.min(prev.y, window.innerHeight - Math.min(height, 140) - 8)
          ),
        };
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!isOpen) return null;

  const dismissedSet = new Set(dismissedIds);
  const visibleIssues = issues.filter((item) => !dismissedSet.has(item.id));
  const errorCount = visibleIssues.filter((i) => i.severity === 'error').length;
  const warningCount = visibleIssues.filter(
    (i) => i.severity === 'warning'
  ).length;
  const uniqueFlaggedIdCount = new Set(
    visibleIssues.map((i) => i.questionIndex)
  ).size;

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragOffsetRef.current = {
      dx: e.clientX - position.x,
      dy: e.clientY - position.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const width = popupRef.current?.offsetWidth ?? 430;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(68, window.innerHeight - 72);
    const nextX = Math.max(
      8,
      Math.min(maxX, e.clientX - dragOffsetRef.current.dx)
    );
    const nextY = Math.max(
      68,
      Math.min(maxY, e.clientY - dragOffsetRef.current.dy)
    );
    setPosition({ x: nextX, y: nextY });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
  };

  const anyBusy = isFixingAll || fixingQuestionIndex !== null;

  return (
    <div
      ref={popupRef}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      role="dialog"
      aria-label="Quality Control Audit Popup"
      className="no-print fixed z-40 w-[min(440px,calc(100vw-24px))] bg-white dark:bg-[#181b21] border border-stone-300/90 dark:border-[#323946] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
    >
      {/* Draggable Header Bar */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        className={`px-4 py-3 bg-[#1e3a5f] dark:bg-[#13161b] text-white border-b border-stone-800/30 dark:border-[#282d36] flex items-center justify-between gap-2 select-none touch-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-white/70 shrink-0" />
          <div className="w-7 h-7 rounded-full bg-white p-0.5 shrink-0 flex items-center justify-center shadow-2xs">
            <StellarLogo
              variant="badge"
              theme="light"
              className="w-6 h-6 rounded-full"
            />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold tracking-tight truncate">
              Stellar QC Audit Report
            </h3>
            <p className="text-[10px] text-white/75 truncate">
              Drag to move · Click Fix on any ID to auto-repair
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white/15 tabular-nums">
            {visibleIssues.length}
          </span>
          <button
            type="button"
            onClick={() => setIsMinimized((prev) => !prev)}
            aria-label={isMinimized ? 'Expand QC popup' : 'Minimize QC popup'}
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/15"
          >
            {isMinimized ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QC popup"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/15"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!isMinimized && (
        <>
          {/* Summary Bar + Fix All */}
          <div className="px-4 py-2 bg-[#faf9f6] dark:bg-[#13161b] border-b border-stone-200/80 dark:border-[#242932] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2.5 tabular-nums">
              <span className="text-stone-600 dark:text-zinc-400">
                Audited {totalQuestionsAudited} Qs
              </span>
              {errorCount > 0 && (
                <span className="font-semibold text-rose-700 dark:text-rose-400">
                  {errorCount} Error{errorCount === 1 ? '' : 's'}
                </span>
              )}
              {warningCount > 0 && (
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  {warningCount} Warning{warningCount === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {visibleIssues.length > 0 && (
                <button
                  type="button"
                  onClick={() => onFixAll(visibleIssues)}
                  disabled={anyBusy}
                  title={`Auto-fix all ${uniqueFlaggedIdCount} flagged question ID(s)`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] hover:bg-[#162c49] dark:hover:bg-[#315eb8] disabled:opacity-50 transition-colors"
                >
                  {isFixingAll ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Fixing All...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3" />
                      Fix All ({uniqueFlaggedIdCount})
                    </>
                  )}
                </button>
              )}

              {dismissedIds.length > 0 && (
                <button
                  type="button"
                  onClick={onRestoreDismissed}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1e3a5f] dark:text-[#7da5f2] hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restore ({dismissedIds.length})
                </button>
              )}
            </div>
          </div>

          {/* Points List */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-stone-100 dark:divide-[#242932]">
            {visibleIssues.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                  {issues.length === 0
                    ? 'All QC Checks Passed!'
                    : 'All QC Points Reviewed & Cleared'}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                  {issues.length === 0
                    ? `No errors or warnings found across ${totalQuestionsAudited} extracted question${totalQuestionsAudited === 1 ? '' : 's'}.`
                    : 'You can now approve the questions and run Final Upload to the Bank.'}
                </p>
              </div>
            ) : (
              visibleIssues.map((point) => {
                const isThisFixing = fixingQuestionIndex === point.questionIndex;
                return (
                  <div
                    key={point.id}
                    className="px-4 py-3 flex items-start gap-2.5 hover:bg-[#faf9f6] dark:hover:bg-[#1d212a] transition-colors"
                  >
                    {point.severity === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onJumpToQuestion(point.questionIndex)}
                          title="Jump to this question card"
                          className="font-mono text-[11px] font-bold text-[#1e3a5f] dark:text-[#7da5f2] hover:underline"
                        >
                          {point.questionId || `Q#${point.questionIndex + 1}`}
                        </button>
                        <span className="text-stone-300 dark:text-zinc-700">·</span>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide ${
                            point.severity === 'error'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {point.category}
                        </span>
                      </div>
                      <p className="text-xs text-stone-700 dark:text-zinc-300 mt-0.5 leading-snug">
                        {point.message}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 mt-0.5">
                      {/* One-click Fix button for this Question ID */}
                      <button
                        type="button"
                        onClick={() => onFixPoint(point)}
                        disabled={anyBusy}
                        title={`Auto-fix ${point.category} for ${point.questionId}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#1e3a5f] dark:text-[#93b7fa] bg-[#eef3f9] dark:bg-[#222c3c] border border-[#1e3a5f]/20 dark:border-[#3b6fd4]/40 hover:bg-[#1e3a5f] hover:text-white dark:hover:bg-[#3b6fd4] dark:hover:text-white disabled:opacity-45 transition-colors whitespace-nowrap"
                      >
                        {isThisFixing ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Fixing</span>
                          </>
                        ) : (
                          <>
                            <Wrench className="w-3 h-3" />
                            <span>Fix</span>
                          </>
                        )}
                      </button>

                      {/* Individual Cross Button to dismiss reviewed/acceptable point */}
                      <button
                        type="button"
                        onClick={() => onDismissPoint(point.id)}
                        disabled={isThisFixing}
                        title="Dismiss / mark this QC point as OK"
                        aria-label={`Dismiss QC point for ${point.questionId}`}
                        className="p-1 rounded-md text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
