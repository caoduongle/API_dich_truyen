import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCw, Trash2, Gauge } from 'lucide-react';
import { cn } from '../../lib/cn';
import { REQUEST_EFFICIENCY_CONFIG } from '../../config/constants';
import type { DailyRequestEfficiencySnapshot, RecoveryFailureCause } from '../../types/quota';
import { useRequestEfficiency } from '../../hooks/useRequestEfficiency';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Seal } from '../ui/Seal';
import { SkeletonBlock } from '../common/Skeleton';

const RECOVERY_CAUSE_LABELS: Record<RecoveryFailureCause, string> = {
  output_truncated: 'Cắt ngang (quá dài)',
  content_blocked: 'Từ chối nội dung / trích dẫn',
  transient_service: 'Lỗi tạm thời (429/503/mạng)',
  malformed_format: 'Sai định dạng JSON',
  leftover_han: 'Sót chữ Hán',
  paragraph_mismatch: 'Lệch cấu trúc đoạn',
  chunk_overwrite: 'Ghi đè / lặp khối',
  empty_unknown: 'Phản hồi rỗng không rõ',
};

export interface RequestEfficiencyCardProps {
  className?: string;
  snapshotOverride?: DailyRequestEfficiencySnapshot;
  loadingOverride?: boolean;
  errorOverride?: string | null;
  budgetLimitOverride?: number;
  onBudgetChangeOverride?: (value: number) => void;
  onRetryOverride?: () => void;
  onResetOverride?: () => void;
}

export function RequestEfficiencyCard({
  className,
  snapshotOverride,
  loadingOverride,
  errorOverride,
  budgetLimitOverride,
  onBudgetChangeOverride,
  onRetryOverride,
  onResetOverride,
}: RequestEfficiencyCardProps) {
  const hook = useRequestEfficiency();

  const snapshot = snapshotOverride ?? hook.snapshot;
  const loading = loadingOverride ?? hook.loading;
  const error = errorOverride !== undefined ? errorOverride : hook.error;
  const budgetLimit = budgetLimitOverride ?? hook.budgetLimit;
  const handleBudgetChange = onBudgetChangeOverride ?? hook.setBudgetLimit;
  const handleRefresh = onRetryOverride ?? hook.refresh;
  const handleReset = onResetOverride ?? hook.resetToday;

  const [draftBudget, setDraftBudget] = useState<string>(String(budgetLimit));
  useEffect(() => {
    setDraftBudget(String(budgetLimit));
  }, [budgetLimit]);

  const commitDraftBudget = (raw: string) => {
    const trimmed = raw.trim();
    const numeric = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(numeric)) {
      setDraftBudget(String(budgetLimit));
      return;
    }
    const clamped = Math.min(
      REQUEST_EFFICIENCY_CONFIG.MAX_CHAPTER_REQUEST_BUDGET,
      Math.max(REQUEST_EFFICIENCY_CONFIG.MIN_CHAPTER_REQUEST_BUDGET, Math.floor(numeric))
    );
    handleBudgetChange(clamped);
    setDraftBudget(String(clamped));
  };

  const activeRecoveryEntries = (
    Object.entries(snapshot.recoveryByCause) as Array<[RecoveryFailureCause, number]>
  )
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <section
      className={cn(
        'bg-ink/70 border border-parchment-2 rounded-[2px] p-3.5 space-y-3',
        className
      )}
      aria-label="Hiệu quả sử dụng request theo ngày"
    >
      {/* Header & Budget control */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Seal character="效" tone="ink" size="sm" />
            <h4 className="text-xs font-bold text-text-main uppercase tracking-wider">
              Hiệu quả Request hôm nay
            </h4>
            <Badge tone="neutral">{snapshot.day}</Badge>
          </div>
          <p className="text-[11px] text-text-muted">
            Thống kê chi tiêu HTTP request thực tế và phân rã phục hồi lỗi (thời gian chờ RPM không trừ ngân sách).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1.5 text-[11px] text-text-muted bg-parchment-2/15 border border-parchment-2/60 rounded-[2px] px-2 py-1">
            <Gauge className="w-3.5 h-3.5 text-polish shrink-0" />
            <span>Trần / chương:</span>
            <input
              type="number"
              min={REQUEST_EFFICIENCY_CONFIG.MIN_CHAPTER_REQUEST_BUDGET}
              max={REQUEST_EFFICIENCY_CONFIG.MAX_CHAPTER_REQUEST_BUDGET}
              value={draftBudget}
              onChange={(e) => {
                const raw = e.target.value;
                setDraftBudget(raw);
                if (raw.trim() !== '') {
                  const parsed = Number(raw);
                  if (
                    Number.isInteger(parsed) &&
                    parsed >= REQUEST_EFFICIENCY_CONFIG.MIN_CHAPTER_REQUEST_BUDGET &&
                    parsed <= REQUEST_EFFICIENCY_CONFIG.MAX_CHAPTER_REQUEST_BUDGET
                  ) {
                    handleBudgetChange(parsed);
                  }
                }
              }}
              onBlur={() => commitDraftBudget(draftBudget)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitDraftBudget(draftBudget);
                  e.currentTarget.blur();
                }
              }}
              aria-label="Ngân sách request tối đa mỗi chương"
              className="w-12 bg-ink border border-parchment-2 rounded-[2px] px-1.5 py-0.5 text-right font-mono text-xs text-text-main focus:outline-none focus:border-polish"
            />
          </label>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={loading}
            icon={<RotateCw className={cn('w-3.5 h-3.5', loading && 'animate-spin text-polish')} />}
          >
            Làm mới
          </Button>

          {snapshot.chaptersCompleted > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReset}
              icon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Đặt lại
            </Button>
          )}
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="efficiency-loading">
          <SkeletonBlock className="h-14 w-full" />
          <SkeletonBlock className="h-14 w-full" />
          <SkeletonBlock className="h-14 w-full" />
          <SkeletonBlock className="h-14 w-full" />
        </div>
      )}

      {/* Error state */}
      {!loading && error && (
        <div
          className="bg-amber-950/30 border border-amber-800/60 rounded-[2px] p-3 text-xs text-amber-300 flex items-center justify-between gap-2 flex-wrap"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="outline" size="sm" onClick={handleRefresh}>
            Thử lại
          </Button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && snapshot.chaptersCompleted === 0 && (
        <EmptyState
          icon={<Seal character="效" tone="ink" size="sm" />}
          title="Chưa có dữ liệu dịch hôm nay"
          description="Hãy dịch một vài chương để hệ thống tự động thống kê số request trung bình và phân loại nguyên nhân phục hồi."
          action={
            <Button variant="outline" size="sm" onClick={handleRefresh}>
              Kiểm tra lại
            </Button>
          }
        />
      )}

      {/* Populated state */}
      {!loading && !error && snapshot.chaptersCompleted > 0 && (
        <div className="space-y-3">
          {/* 4 summary tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="bg-parchment-2/20 border border-parchment-2 rounded-[2px] p-2">
              <div className="text-[10px] text-text-muted uppercase font-bold tracking-wider">
                Chương hoàn tất
              </div>
              <div className="text-sm font-mono font-bold text-text-main mt-0.5">
                {snapshot.chaptersCompleted}
              </div>
              <div className="text-[9px] text-text-muted mt-0.5">
                {snapshot.budgetExhaustedChapters} chạm trần · {snapshot.sinoFallbackChapters} dự phòng
              </div>
            </div>

            <div className="bg-parchment-2/20 border border-parchment-2 rounded-[2px] p-2">
              <div className="text-[10px] text-text-muted uppercase font-bold tracking-wider">
                Tổng request
              </div>
              <div className="text-sm font-mono font-bold text-text-main mt-0.5">
                {snapshot.totalRequests}
              </div>
              <div className="text-[9px] text-text-muted mt-0.5">HTTP thực gửi</div>
            </div>

            <div className="bg-parchment-2/20 border border-parchment-2 rounded-[2px] p-2">
              <div className="text-[10px] text-text-muted uppercase font-bold tracking-wider">
                TB / chương
              </div>
              <div className="text-sm font-mono font-bold text-polish mt-0.5">
                {snapshot.avgRequestsPerChapter.toFixed(2)}
              </div>
              <div className="text-[9px] text-text-muted mt-0.5">mục tiêu &le; 4.00</div>
            </div>

            <div className="bg-parchment-2/20 border border-parchment-2 rounded-[2px] p-2">
              <div className="text-[10px] text-text-muted uppercase font-bold tracking-wider">
                Request phục hồi
              </div>
              <div
                className={cn(
                  'text-sm font-mono font-bold mt-0.5',
                  snapshot.totalRecoveryRequests > 0 ? 'text-amber-300' : 'text-text-main'
                )}
              >
                {snapshot.totalRecoveryRequests}
              </div>
              <div className="text-[9px] text-text-muted mt-0.5">
                {snapshot.totalRequests > 0
                  ? `${Math.round((snapshot.totalRecoveryRequests / snapshot.totalRequests) * 100)}% tổng request`
                  : '0%'}
              </div>
            </div>
          </div>

          {/* Recovery breakdown */}
          <div className="bg-parchment-2/10 border border-parchment-2/60 rounded-[2px] p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
              Phân loại request phục hồi theo nguyên nhân
            </div>
            {activeRecoveryEntries.length === 0 ? (
              <p className="text-[11px] text-text-muted">
                Chưa phát sinh request phục hồi nào trong ngày hôm nay.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {activeRecoveryEntries.map(([cause, count]) => (
                  <Badge key={cause} tone="warning">
                    <span>{RECOVERY_CAUSE_LABELS[cause]}</span>
                    <span className="font-mono font-bold ml-1">{count}</span>
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {/* Top chapters */}
          {snapshot.topChapters.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Chương tốn nhiều request nhất (Top {snapshot.topChapters.length})
              </div>
              <div className="divide-y divide-parchment-2/40 border border-parchment-2/60 rounded-[2px] bg-ink/40">
                {snapshot.topChapters.map((chap) => (
                  <div
                    key={`${chap.chapterId}-${chap.timestamp}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      <span className="truncate text-text-main">{chap.chapterTitle}</span>
                      {chap.budgetExhausted && (
                        <Badge tone="warning">Chạm trần</Badge>
                      )}
                      {chap.usedSinoFallback && (
                        <Badge tone="neutral">Dự phòng</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {chap.dominantCause && (
                        <span className="text-[10px] text-text-muted hidden sm:inline">
                          {RECOVERY_CAUSE_LABELS[chap.dominantCause]}
                        </span>
                      )}
                      <span className="font-mono font-bold text-text-main">
                        {chap.requestsUsed} req
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default RequestEfficiencyCard;
