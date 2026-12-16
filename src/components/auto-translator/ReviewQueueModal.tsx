import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, ExternalLink, RefreshCw, Sparkles, Square, Wrench } from 'lucide-react';
import { ChapterReviewEntry } from '../../types';
import { OpenInTranslatorOptions } from '../../types/audit';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { SkeletonBlock } from '../common/Skeleton';

export type ReviewQueueFilter = 'all' | 'pending_auto_repair' | 'needs_human_review' | 'severe';

export interface ReviewQueueModalProps {
  open: boolean;
  onClose: () => void;
  entries: ChapterReviewEntry[];
  isLoading?: boolean;
  error?: string | null;
  isProcessing?: boolean;
  isAutoReviewing?: boolean;
  reviewProgress?: { current: number; total: number; currentChapterTitle: string } | null;
  onAutoReviewAndRepair: (targetChapterIds?: string[]) => void;
  onStopAutoReview?: () => void;
  onRetrySevere: () => void;
  onRevalidateEntry?: (chapterId: string) => void;
  onOpenInTranslator?: (chapterId: string, options?: OpenInTranslatorOptions) => void;
}

export function ReviewQueueModal({
  open,
  onClose,
  entries,
  isLoading = false,
  error = null,
  isProcessing = false,
  isAutoReviewing = false,
  reviewProgress = null,
  onAutoReviewAndRepair,
  onStopAutoReview,
  onRetrySevere,
  onRevalidateEntry,
  onOpenInTranslator,
}: ReviewQueueModalProps) {
  const [filter, setFilter] = useState<ReviewQueueFilter>('all');

  const counts = useMemo(() => {
    const pending = entries.filter((e) => e.severity === 'local' && e.status === 'pending_auto_repair').length;
    const human = entries.filter((e) => e.severity === 'local' && e.status === 'needs_human_review').length;
    const severe = entries.filter((e) => e.severity === 'severe').length;
    return { all: entries.length, pending, human, severe };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (filter === 'all') return entries;
    if (filter === 'severe') return entries.filter((e) => e.severity === 'severe');
    return entries.filter((e) => e.severity === 'local' && e.status === filter);
  }, [entries, filter]);

  const localCount = counts.pending + counts.human;

  const filterTabs: Array<{ id: ReviewQueueFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'pending_auto_repair', label: 'Cần sửa đoạn', count: counts.pending },
    { id: 'needs_human_review', label: 'Cần người xem', count: counts.human },
    { id: 'severe', label: 'Lỗi nghiêm trọng', count: counts.severe },
  ];

  const footer = (
    <div className="flex items-center justify-between w-full gap-2 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap">
        {localCount > 0 &&
          (isAutoReviewing ? (
            <Button type="button" variant="danger" size="sm" onClick={onStopAutoReview}>
              <Square className="w-3.5 h-3.5" />
              Dừng rà soát
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isProcessing}
              onClick={() => onAutoReviewAndRepair()}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Tự động rà soát &amp; sửa tất cả
            </Button>
          ))}
        {counts.severe > 0 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isProcessing || isAutoReviewing}
            onClick={() => {
              onClose();
              onRetrySevere();
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Dịch lại chương nghiêm trọng ({counts.severe})
          </Button>
        )}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onClose}>
        Đóng
      </Button>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="4xl"
      icon={<ClipboardList className="w-4 h-4" />}
      title="Danh sách chương cần rà soát"
      description="Theo dõi bền vững các chương còn tồn đọng theo mức độ lỗi và vị trí đoạn."
      footer={footer}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-1.5 flex-wrap border-b border-parchment-2 pb-3">
          {filterTabs.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={filter === tab.id ? 'primary' : 'outline'}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label} ({tab.count})
            </Button>
          ))}
        </div>

        {isAutoReviewing && reviewProgress && (
          <div className="bg-ink border border-amber-800/50 rounded-[3px] px-3 py-2 text-xs text-amber-300">
            Đang tự động rà soát &amp; sửa [{reviewProgress.current}/{reviewProgress.total}]:{' '}
            <span className="font-bold text-text-main">{reviewProgress.currentChapterTitle}</span>
          </div>
        )}

        {error && (
          <div className="bg-amber-950/30 border border-amber-800/50 rounded-[3px] p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isProcessing || isAutoReviewing}
              onClick={() => onAutoReviewAndRepair()}
            >
              Thử lại
            </Button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2.5">
            <SkeletonBlock className="h-20 w-full" />
            <SkeletonBlock className="h-20 w-full" />
            <SkeletonBlock className="h-20 w-full" />
          </div>
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="w-5 h-5 text-success" />}
            title={
              entries.length === 0
                ? 'Danh sách cần rà soát đang trống'
                : 'Không có chương nào khớp bộ lọc hiện tại'
            }
            description={
              entries.length === 0
                ? 'Khi các chương được sửa sạch lỗi, mục tương ứng sẽ tự động được gỡ khỏi danh sách này.'
                : 'Bạn có thể chuyển sang tab "Tất cả" để xem toàn bộ danh sách.'
            }
            action={
              entries.length > 0 ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setFilter('all')}>
                  Xem tất cả
                </Button>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Đóng
                </Button>
              )
            }
          />
        ) : (
          <div className="space-y-2.5">
            {filteredEntries.map((entry) => {
              const paraText =
                entry.affectedParagraphIndices.length > 0
                  ? `Đoạn ${entry.affectedParagraphIndices.map((idx) => idx + 1).join(', ')}`
                  : 'Toàn chương / chưa định vị đoạn';

              const statusBadge =
                entry.severity === 'severe' ? (
                  <Badge tone="danger">Nghiêm trọng</Badge>
                ) : entry.status === 'needs_human_review' ? (
                  <Badge tone="warning">Cần người xem</Badge>
                ) : (
                  <Badge tone="neutral">Chờ sửa đoạn</Badge>
                );

              return (
                <div
                  key={entry.chapterId}
                  className="bg-ink border border-parchment-2 rounded-[3px] p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-text-main truncate">
                        {entry.chapterTitle}
                      </span>
                      {statusBadge}
                      {entry.autoRepairAttempts > 0 && (
                        <Badge tone="neutral">Đã thử sửa {entry.autoRepairAttempts} lượt</Badge>
                      )}
                    </div>

                    <div className="text-xs text-text-muted flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{entry.defectSummary}</span>
                      <span>•</span>
                      <span className="font-mono text-[11px] text-amber-300">{paraText}</span>
                      <span>•</span>
                      <span>Phát hiện: {new Date(entry.detectedAt).toLocaleString('vi-VN')}</span>
                    </div>

                    {entry.lastFailureReason && (
                      <div className="text-[11px] text-amber-300/90 bg-amber-950/20 border border-amber-800/30 rounded-[2px] px-2 py-1 mt-1">
                        Lý do tồn đọng: {entry.lastFailureReason}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {onOpenInTranslator && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onClose();
                          onOpenInTranslator(entry.chapterId, {
                            ...(entry.firstTargetSnippet ? { snippet: entry.firstTargetSnippet } : {}),
                            paragraphIndex: entry.affectedParagraphIndices[0] ?? 0,
                          });
                        }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Mở tại đoạn lỗi
                      </Button>
                    )}

                    {entry.severity === 'local' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isProcessing || isAutoReviewing}
                        onClick={() => onAutoReviewAndRepair([entry.chapterId])}
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Sửa chương này
                      </Button>
                    )}

                    {onRevalidateEntry && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isProcessing || isAutoReviewing}
                        onClick={() => onRevalidateEntry(entry.chapterId)}
                        title="Kiểm tra lại nhanh từ dữ liệu hiện tại"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
