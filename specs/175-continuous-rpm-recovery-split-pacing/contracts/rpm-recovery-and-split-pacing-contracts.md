# Interface Contracts: Feature 175 Continuous RPM Recovery & Split Pacing

**Feature**: `175-continuous-rpm-recovery-split-pacing`  
**Date**: 2026-11-29

---

## 1. Constants & Request Options Contracts

### 1.1 `RATE_LIMIT_RECOVERY_CONFIG` (`src/config/constants.ts`)

```ts
export const RATE_LIMIT_RECOVERY_CONFIG = {
  MAX_AUTO_WAIT_COOLDOWN_MS: 120_000,
  MAX_COOLDOWN_WAITS_PER_CHAPTER: 12,
  MAX_TOTAL_RPM_WAIT_MS_PER_CALL: 300_000,
  RETRY_DELAY_SAFETY_BUFFER_MS: 1_500,
  WAKEUP_STAGGER_MS: 250,
  DEFAULT_RESCUE_SPLIT_CONCURRENCY: 1,
} as const;
```

### 1.2 `DirectGeminiRequestOptions` (`src/services/gemini/types.ts`)

```ts
export interface DirectGeminiRequestOptions {
  // ... các trường hiện có giữ nguyên 100% ...
  maxCooldownWaits?: number;
  maxTotalRpmWaitMs?: number;
}
```

---

## 2. Scheduler & Client Orchestrator Contracts

### 2.1 `acquireRpmWakeupSlot` (`src/services/gemini/geminiKeyScheduler.ts`)

```ts
export function acquireRpmWakeupSlot(
  signal?: AbortSignal,
  staggerMs?: number
): Promise<void>;
export function resetRpmWakeupGateForTests(): void;
```

- Chuỗi hàng đợi Promise FIFO nhẹ ở cấp tiến trình trình duyệt bảo đảm các yêu cầu đang chờ cooldown không phóng ra cùng 1 mili-giây khi thức dậy (`nextSlotAt = Math.max(now, lastSlotAt + staggerMs)`).
- Nếu `signal?.aborted` xảy ra trong khi chờ slot, từ chối ngay với `AbortError` (`< 1s`) và không làm tắc slot của các yêu cầu khác.

### 2.2 `executeLogicalGeminiCallWithRecovery` (`src/services/gemini/geminiClient.ts`) & `callOpenAICompatible` (`src/services/openai/openaiClient.ts`)

- Giữ nguyên tôn trọng `options.maxCooldownWaits` nếu caller truyền tường minh (mặc định fallback `RATE_LIMIT_RECOVERY_CONFIG.MAX_COOLDOWN_WAITS_PER_CHAPTER = 12`).
- Theo dõi `totalRpmWaitMs` cộng dồn qua các lần chờ `rate_limit_cooldown`; nếu `totalRpmWaitMs + waitMs > (options.maxTotalRpmWaitMs ?? RATE_LIMIT_RECOVERY_CONFIG.MAX_TOTAL_RPM_WAIT_MS_PER_CALL)` thì dừng chờ và ném lại `err` (`category: 'RATE_LIMIT_RPM'`).
- Gọi `await waitWithAbort(waitMs, options.signal)` rồi `await acquireRpmWakeupSlot(options.signal)` trước khi thử lại vòng lặp.

---

## 3. Translation Rescue Split & Sibling Cancellation Contracts

### 3.1 `rawWithContentSplitDirect` (`src/services/translation/rawTranslation.ts`) & `polishWithContentSplitDirect` (`src/services/translation/polishTranslation.ts`)

- Mỗi lượt chia ở tầng bất kỳ tạo `chapterAbortController` liên kết hai chiều (an toàn cleanup `removeEventListener` trong `finally`) với `params.signal`.
- Ngân sách song song cho phân đoạn con:
  - Ở `retryDepth > 0` / `depth > 0`: luôn ép `concurrencyLimit = 1` để chặn bùng phát `2 -> 4 -> 8`.
  - Ở tầng đầu tiên: dùng `params.concurrencyLimit ?? RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY` (`1`).
- Nếu bất kỳ nhánh con nào lỗi với `isNonSplittableInfrastructureError(err)` hoặc `AbortError`: gọi `chapterAbortController.abort(err)` ngay lập tức để cắt đứt mọi nhánh anh em đang chờ RPM/overload hoặc chuẩn bị gọi API.
- `isAbortOrCancelled` phải được kiểm tra trước khi rơi vào `fallbackSinoVietnameseLine` hoặc terminal fallback so với nguyên tác (`0` log/fallback mồ côi sau hủy).

### 3.2 Error Category & Log Coalescing (`src/services/chapterTranslationService.ts`)

- Khi ném lại lỗi tại GĐ1 (`rawData` catch) và GĐ2 (`polishData` catch): giữ nguyên `category: err?.category` bên cạnh `code` và `isOverload`.
- `createWaitLogger(stageLabel)`: bỏ qua log trùng trong cửa sổ `3_000ms` nếu cùng `(kind, nextKeyIndex)` và `Math.abs(waitSec - lastWaitSec) <= 2`.

### 3.3 Batch Loop Halt & Diagnostic Clarity (`src/hooks/useTranslationProcess.ts`)

- Khi `batchResults` có lỗi `allKeysExhausted` (hoặc không `skipFailedChapters`):
  - Abort ngay toàn bộ `batchControllers` còn lại của batch trước khi kích hoạt dừng và `triggerExportDownload()`.
  - Kiểm tra `(err as any)?.category === 'RATE_LIMIT_RPM'` (kèm kiểm tra không mang thông điệp cạn hạn mức ngày):
    - Nếu là nghẽn RPM vượt trần chờ an toàn: log cảnh báo dừng tạm do nghẽn tốc độ RPM kéo dài (`⏸️ ...`), vẫn xuất backup `.json` an toàn.
    - Nếu là `QUOTA_EXHAUSTED_RPD` / hết hạn mức ngày thực thụ: giữ nguyên thông báo `"⚠️ TẤT CẢ API KEY ĐÃ CẠN KIỆT HẠN MỨC QUOTA! Tiến trình dừng an toàn để tránh lỗi dây chuyền."` + `triggerExportDownload()`.
