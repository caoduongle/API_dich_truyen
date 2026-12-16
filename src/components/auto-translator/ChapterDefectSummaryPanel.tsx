import { AlertTriangle, CheckCircle2, ClipboardList, ExternalLink, RefreshCw, Sparkles, Square } from 'lucide-react';
import { ChapterReviewEntry } from '../../types';
import { OpenInTranslatorOptions } from '../../types/audit';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { SkeletonBlock } from '../common/Skeleton';

export interface ChapterDefectSummaryPanelProps {
  severeEntries: ChapterReviewEntry[];
  localEntries: ChapterReviewEntry[];
  isProcessing: boolean;
  isAutoReviewing?: boolean;
  reviewProgress?: { current: number; total: number; currentChapterTitle: string } | null;
  isLoading?: boolean;
  error?: string | null;
  onRetrySevere: () => void;
  onAutoReviewAndRepair?: () => void;
  onStopAutoReview?: () => void;
  onOpenReviewModal: () => void;
  onOpenInTranslator?: (chapterId: string, options?: OpenInTranslatorOptions) => void;
  onRetryLoad?: () => void;
  className?: string;
}

export function ChapterDefectSummaryPanel({
  severeEntries,
  localEntries,
  isProcessing,
  isAutoReviewing = false,
  reviewProgress = null,
  isLoading = false,
  error = null,
  onRetrySevere,
  onAutoReviewAndRepair,
  onStopAutoReview,
  onOpenReviewModal,
  onOpenInTranslator,
  onRetryLoad,
  className,
}: ChapterDefectSummaryPanelProps) {
  if (isLoading) {
    return (
      <div className={cn('bg-parchment border border-parchment-2 p-4 rounded-md space-y-2.5 shadow-xs', className)}>
        <SkeletonBlock className="h-4 w-44" />
        <SkeletonBlock className="h-14 w-full" />
        <SkeletonBlock className="h-9 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className={cn('bg-amber-950/25 border border-amber-800/50 p-4 rounded-md space-y-2.5 shadow-xs', className)}>
        <div className="flex items-center gap-2 text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider">Lỗi khi rà soát chương</span>
        </div>
        <p className="text-xs text-text-main leading-relaxed">{error}</p>
        <div className="flex items-center gap-2">
          {onRetryLoad && (
            <Button type="button" variant="secondary" size="sm" onClick={onRetryLoad}>
              Thử lại
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={onOpenReviewModal}>
            Xem danh sách chi tiết
          </Button>
        </div>
      </div>
    );
  }

  if (severeEntries.length === 0 && localEntries.length === 0) {
    return (
      <EmptyState
        icon={<CheckCircle2 className="w-5 h-5 text-success" />}
        title="Không có chương nào cần rà soát"
        description="Tất cả chương đã kiểm tra đều đạt cấu trúc đoạn và chuẩn kiểm duyệt."
        action={
          <Button type="button" variant="outline" size="sm" onClick={onOpenReviewModal}>
            <ClipboardList className="w-3.5 h-3.5" />
            Mở danh sách rà soát
          </Button>
        }
        className={cn('py-6 px-4', className)}
      />
    );
  }

  const pendingAutoCount = localEntries.filter((e) => e.status === 'pending_auto_repair').length;
  const humanReviewCount = localEntries.filter((e) => e.status === 'needs_human_review').length;

  return (
    <div className={cn('space-y-3', className)}>
      {/* Nhóm 1: Lỗi nghiêm trọng – cần dịch lại toàn chương */}
      {severeEntries.length > 0 && (
        <div className="bg-polish/10 border border-polish/40 p-4 rounded-md space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 relative shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-polish opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-polish" />
              </span>
              <span className="text-xs font-bold text-polish uppercase tracking-wider">
                Lỗi nghiêm trọng – cần dịch lại ({severeEntries.length})
              </span>
            </div>
            <Badge tone="danger">{severeEntries.length} chương</Badge>
          </div>

          <div className="max-h-32 overflow-y-auto bg-ink p-2.5 rounded-[2px] border border-parchment-2 space-y-1.5 custom-scrollbar">
            {severeEntries.map((entry) => (
              <div
                key={entry.chapterId}
                className="flex items-center justify-between gap-2 text-[11px] border-b border-parchment-2/50 last:border-b-0 pb-1 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-text-main truncate">{entry.chapterTitle}</div>
                  <div className="text-[10px] text-text-muted truncate">{entry.defectSummary}</div>
                </div>
                {onOpenInTranslator && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInTranslator(entry.chapterId, {
                        ...(entry.firstTargetSnippet ? { snippet: entry.firstTargetSnippet } : {}),
                        ...(entry.affectedParagraphIndices.length > 0
                          ? { paragraphIndex: entry.affectedParagraphIndices[0] }
                          : {}),
                      })
                    }
                    className="text-[10px] text-polish hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Mở chương
                  </button>
                )}
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={onRetrySevere}
            disabled={isProcessing || isAutoReviewing}
            className="w-full"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Dịch lại các chương nghiêm trọng
          </Button>
        </div>
      )}

      {/* Nhóm 2: Cần rà soát / sửa đoạn (không dịch lại toàn chương) */}
      {localEntries.length > 0 && (
        <div className="bg-amber-950/20 border border-amber-700/40 p-4 rounded-md space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                Cần rà soát / sửa đoạn ({localEntries.length})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {pendingAutoCount > 0 && <Badge tone="warning">{pendingAutoCount} chờ sửa đoạn</Badge>}
              {humanReviewCount > 0 && <Badge tone="neutral">{humanReviewCount} cần người xem</Badge>}
            </div>
          </div>

          <div className="max-h-40 overflow-y-auto bg-ink p-2.5 rounded-[2px] border border-parchment-2 space-y-2 custom-scrollbar">
            {localEntries.map((entry) => {
              const paraLabel =
                entry.affectedParagraphIndices.length > 0
                  ? `Đoạn ${entry.affectedParagraphIndices.slice(0, 4).map((idx) => idx + 1).join(', ')}${
                      entry.affectedParagraphIndices.length > 4 ? '...' : ''
                    }`
                  : null;
              return (
                <div
                  key={entry.chapterId}
                  className="flex items-start justify-between gap-2 text-[11px] border-b border-parchment-2/50 last:border-b-0 pb-1.5 last:pb-0"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-text-main truncate">{entry.chapterTitle}</span>
                      <Badge tone={entry.status === 'needs_human_review' ? 'warning' : 'neutral'}>
                        {entry.status === 'needs_human_review' ? 'Cần người xem' : 'Chờ sửa đoạn'}
                      </Badge>
                    </div>
                    <div className="text-[10px] text-text-muted">
                      {entry.defectSummary}
                      {paraLabel ? ` • ${paraLabel}` : ''}
                    </div>
                  </div>
                  {onOpenInTranslator && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInTranslator(entry.chapterId, {
                          ...(entry.firstTargetSnippet ? { snippet: entry.firstTargetSnippet } : {}),
                          paragraphIndex: entry.affectedParagraphIndices[0] ?? 0,
                        })
                      }
                      className="text-[10px] text-amber-300 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer mt-0.5"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Mở tại đoạn lỗi
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {isAutoReviewing && reviewProgress && (
            <div className="text-[11px] text-amber-300 bg-ink/80 border border-amber-800/40 px-2.5 py-1.5 rounded-[2px]">
              Đang rà soát [{reviewProgress.current}/{reviewProgress.total}]: {reviewProgress.currentChapterTitle}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {isAutoReviewing ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={onStopAutoReview}
                className="w-full"
              >
                <Square className="w-3.5 h-3.5" />
                Dừng rà soát
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onAutoReviewAndRepair}
                disabled={isProcessing || !onAutoReviewAndRepair}
                className="w-full"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Tự động rà soát &amp; sửa
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenReviewModal}
              className="w-full"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Xem danh sách chi tiết
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
