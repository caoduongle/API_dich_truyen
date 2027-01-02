# Contracts: Request-Efficient Recovery & Daily Efficiency Tracking

**Feature**: `185-request-efficient-recovery` | **Date**: 2027-01-02 | **Data Model**: [data-model.md](../data-model.md)

---

## 1. Gemini Client & Request Builder (`src/services/gemini/`)

### `extractCandidateText(candidate: any): string`
- **Behavior**: Duyệt `candidate?.content?.parts`, bỏ qua các phần tử có `part?.thought === true` hoặc không phải chuỗi `part?.text`, ghép toàn bộ text còn lại theo đúng thứ tự và làm sạch thẻ `<think>...</think>` qua `stripModelThinkingBlocks`.
- **Contract**: Phản hồi có `parts: [{ thought: true, text: 'plan' }, { text: '{"rawTranslation":"..."}' }]` phải trả về đúng chuỗi JSON ở `parts[1]`, không bị coi là rỗng.

### `classifyEmptyCandidate(candidate: any, promptFeedback: any): GeminiRequestError`
- **Mapping**:
  - `SAFETY | PROHIBITED_CONTENT | BLOCKLIST | SPII | IMAGE_SAFETY` (từ `finishReason` hoặc `promptFeedback.blockReason`) → `GeminiRequestError(..., { code: 'CONTENT_BLOCKED', category: 'CONTENT_BLOCKED', status: 200, isRetryable: false })`
  - `RECITATION` → `GeminiRequestError(..., { code: 'RECITATION_BLOCKED', category: 'CONTENT_BLOCKED', status: 200, isRetryable: false })`
  - `MAX_TOKENS` → `GeminiRequestError(..., { code: 'OUTPUT_TRUNCATED', category: 'OUTPUT_TRUNCATED', status: 200, isRetryable: false })`
  - Còn lại (`STOP` rỗng, `OTHER`, `MALFORMED_FUNCTION_CALL`, thiếu `candidate`) → `GeminiRequestError('AI trả về phản hồi rỗng.', { code: 'EMPTY_RESPONSE', category: 'EMPTY_RESPONSE', status: 200, isRetryable: true })`

### Key-Rotation Policy (`geminiClient.ts`)
- `CONTENT_BLOCKED`, `RECITATION_BLOCKED`, `OUTPUT_TRUNCATED`: **0 lượt xoay khóa** — ném thẳng ra khỏi `executeLogicalGeminiCallAttempt`.
- `EMPTY_RESPONSE`: tối đa **`EMPTY_RESPONSE_MAX_KEY_RETRIES = 1`** lượt xoay khóa (tổng cộng tối đa **2 HTTP attempts**, bất kể `apiKeys.length`).
- `429`, `503`, `500`, `NETWORK_FAILURE`: giữ nguyên chính sách xoay khóa & cooldown hiện tại.

### `DirectGeminiRequestOptions` (bổ sung optional tương thích ngược)
```ts
maxOutputTokens?: number;
canAttemptProviderCall?: () => boolean;
onProviderAttempt?: (info: { keyIndex: number; model: string; attemptNumber: number }) => void;
```
- Trước mỗi lệnh gọi `executeGeminiFetch` (và tương đương ở `openaiClient.ts`): nếu `canAttemptProviderCall?.() === false`, không gửi HTTP request và ném `GeminiRequestError(..., { code: 'CHAPTER_BUDGET_EXHAUSTED', category: 'BUDGET_EXHAUSTED', isRetryable: false })`.
- Ngay khi thực sự gọi HTTP, invoke `onProviderAttempt?.(...)` đúng 1 lần cho mỗi attempt. Thời gian chờ RPM/cooldown không bao giờ gọi `onProviderAttempt`.

### `buildPayload()` (`geminiRequestBuilder.ts`)
- Thiết lập tường minh `payload.generationConfig.maxOutputTokens`:
  - Ưu tiên `options.maxOutputTokens` nếu hợp lệ (`> 0`).
  - Mặc định `Math.min(8192, getModelDefinition(modelName)?.outputTokenLimit ?? 8192)`.

---

## 2. Chapter Request Budget (`src/services/translation/requestBudget.ts`)

```ts
export const DEFAULT_CHAPTER_REQUEST_BUDGET = 12;
export const MIN_CHAPTER_REQUEST_BUDGET = 4;
export const MAX_CHAPTER_REQUEST_BUDGET = 40;

export function createChapterRequestBudget(maxRequests?: number): ChapterRequestBudget;
export function isChapterBudgetExhaustedError(err: unknown): boolean;
```

Phương thức của `ChapterRequestBudget`:
- `canSpend(count = 1): boolean`
- `recordProviderAttempt(stage: 'raw' | 'polish' | 'qa' | 'repair', recoveryCause?: TranslationFailureCause): void`
- `hasRejectedContent(text: string): boolean` (so sánh hash chuẩn hóa nội dung)
- `markContentRejected(text: string): void`
- `getSnapshot(): ChapterRequestBudgetSnapshot`

### Storage Helper (`src/utils/requestBudgetStorage.ts`)
- `getStoredChapterRequestBudget(): number` (fallback `DEFAULT_CHAPTER_REQUEST_BUDGET = 12`, clamp `[4, 40]`)
- `saveStoredChapterRequestBudget(value: number): number` (lưu `localStorage` key `chapter_request_budget_v1`, trả về giá trị sau khi clamp)

---

## 3. Error Classification (`src/services/translation/translationValidation.ts`)

Mở rộng additive field `failureCause?: TranslationFailureCause` trên kết quả `classifyTranslationOutcome(err)` (không phá vỡ field cũ):
- `CHAPTER_BUDGET_EXHAUSTED` → `{ type: 'TERMINAL', isRetryable: false, canSplitRetry: false, isContentBlocked: false, failureCause: 'empty_unknown' }`
- `RECITATION_BLOCKED` → `{ type: 'TERMINAL', isRetryable: false, canSplitRetry: false, isContentBlocked: true, failureCause: 'content_blocked' }`
- `CONTENT_BLOCKED` → `{ type: 'TERMINAL', isRetryable: false, canSplitRetry: true, isContentBlocked: true, failureCause: 'content_blocked' }` (giữ tương thích ngược test cũ; độ sâu split bị chặn tại `1` ở caller)
- `OUTPUT_TRUNCATED` → `{ type: 'RETRYABLE', isRetryable: true, canSplitRetry: true, isContentBlocked: false, failureCause: 'output_truncated' }`
- `EMPTY_RESPONSE` / `"phản hồi rỗng"` → `{ type: 'RETRYABLE', isRetryable: true, canSplitRetry: true, isContentBlocked: false, failureCause: 'empty_unknown' }`
- `UNTRANSLATED_CHINESE_LEFTOVER` → `failureCause: 'leftover_han'`
- `PARAGRAPH_STRUCTURE_DIVERGENCE` → `failureCause: 'paragraph_mismatch'`
- `CHUNK_OVERWRITE_DETECTED` → `failureCause: 'chunk_overwrite'`
- `SCHEMA_INVALID` → `failureCause: 'malformed_format'`
- `RATE_LIMIT_RPM` / `SERVICE_OVERLOAD` / `NETWORK_FAILURE` → `failureCause: 'transient_service'`

---

## 4. Glossary Han Patch, Pre-Split & Batched Surgical Recovery

### `patchLeftoverGlossaryTerms(text: string, glossary: GlossaryItem[]): { patchedText: string; patchedCount: number }`
- **Pure, 0 API call**: Thay trực tiếp mọi chuỗi `item.chinese` còn sót trong `text` (sắp xếp theo độ dài giảm dần, bỏ qua phần nằm trong `[...]`) bằng `item.vietnamese`. Không làm biến đổi các đoạn đã sạch chữ Hán.

### `getSafePreSplitTokenThreshold(model: string | undefined, stage: 'raw' | 'polish'): { source: number; raw?: number }`
- Model có ID chứa `flash-lite` (không phân biệt hoa thường):
  - `stage === 'raw'`: `{ source: 1350 }`
  - `stage === 'polish'`: `{ source: 1200, raw: 1500 }`
- Model khác:
  - `stage === 'raw'`: `{ source: 2000 }`
  - `stage === 'polish'`: `{ source: 1500, raw: 1800 }`

### Multi-Depth Batched Surgical Recovery (`rawTranslation.ts`)
- Chạy `patchLeftoverGlossaryTerms` trước `validateTranslationOutput`.
- Cho phép `SurgicalRawRecoveryError` ở mọi `retryDepth` khi `!surgicalAttempted`, `1 <= repairIndices.length <= 4`, và `repairIndices.length / sourceParagraphs.length <= 0.4`.
- Gom toàn bộ `repairIndices` thành **1 lần gọi duy nhất** `callRawDirectCore` với thẻ neo `<<P1>> ... <<Pk>>`, giải mã bằng `parseAnchoredParagraphs` và ghép lại đúng các ô lỗi; giữ nguyên 100% các đoạn sạch.
- Giới hạn chia `CONTENT_BLOCKED` tối đa ở độ sâu `1` (`depth >= 1` → fallback cục bộ ngay cho nhánh bị từ chối); kiểm tra `budget.hasRejectedContent(text)` trước khi gửi để không gửi lại nội dung y hệt đã bị chặn (FR-004).

---

## 5. Daily Request Efficiency Tracker (`src/services/requestEfficiencyTracker.ts`)

- `recordChapterUsage(record: ChapterRequestUsageRecord, now?: number): DailyRequestEfficiencySnapshot`
- `getDailySnapshot(now?: number): DailyRequestEfficiencySnapshot`
- `resetToday(now?: number): DailyRequestEfficiencySnapshot`
- `subscribe(listener: () => void): () => void`
- Tự động reset khi `snapshot.day !== getDayInLosAngeles(now)`.
- `topChapters` tối đa `10` phần tử, sắp xếp giảm dần theo `requestsUsed` (ưu tiên `timestamp` mới hơn khi bằng nhau).

---

## 6. UI Contract (`src/components/quota-panel/RequestEfficiencyCard.tsx`)

Gắn trong `src/components/QuotaPanel.tsx` (2 thao tác: `Cấu hình AI` → `Hạn mức / Quota`):
- **States bắt buộc**:
  - Loading: hiển thị `Skeleton`.
  - Empty (`chaptersCompleted === 0`): hiển thị `EmptyState` với hướng dẫn và hành động (ví dụ: làm mới hoặc mở tab cấu hình).
  - Error: hiển thị thông báo cụ thể (tông `amber-950/amber-300`) kèm nút thử lại.
- **Controls & Display**:
  - Input chỉnh `Ngân sách request tối đa / chương` (`min=4`, `max=40`, default `12`) lưu trực tiếp qua `saveStoredChapterRequestBudget`.
  - 4 chỉ số tóm tắt: Chương đã dịch hôm nay, Tổng request, Trung bình request/chương, Request phục hồi.
  - Phân loại request phục hồi theo `TranslationFailureCause` (chỉ hiện rõ nhãn tiếng Việt dễ hiểu).
  - Danh sách top chương tốn nhiều request nhất (hiển thị badge chạm ngân sách / fallback nếu có).
- Tuân thủ design system "Mực & Chu Sa" (`rounded-[2px]`, `Seal`, `Badge`, `Button`, `EmptyState`, `Skeleton`, `cn()`, không thêm màu rose/red/emoji).
