# Data Model: Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán

**Feature**: `185-request-efficient-recovery` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

> **Bảo vệ schema lõi**: Không thay đổi `src/types.ts` và không thay đổi schema IndexedDB. Toàn bộ kiểu mới nằm cục bộ trong `src/services/gemini/types.ts`, `src/services/translation/types.ts` (hoặc `requestBudget.ts`) và `src/types/quota.ts`; dữ liệu cấu hình ngân sách và thống kê theo ngày được lưu ở `localStorage`.

---

## 1. Entities & Type Definitions

### `TranslationFailureCause`
Phân nhóm nguyên nhân khiến một phản hồi không dùng được, quyết định chính sách retry/split/fallback:

```ts
export type TranslationFailureCause =
  | 'output_truncated'    // MAX_TOKENS hoặc bị cắt cụt JSON/độ dài
  | 'content_blocked'     // SAFETY, PROHIBITED_CONTENT, BLOCKLIST, SPII, RECITATION
  | 'transient_service'   // 429 RPM, 503/500 overload, timeout/network
  | 'malformed_format'    // PARSE_FAILED / SCHEMA_INVALID
  | 'leftover_han'        // UNTRANSLATED_CHINESE_LEFTOVER
  | 'paragraph_mismatch'  // PARAGRAPH_STRUCTURE_DIVERGENCE
  | 'chunk_overwrite'     // CHUNK_OVERWRITE_DETECTED
  | 'empty_unknown';      // STOP rỗng, OTHER hoặc thiếu candidate
```

### `ChapterRequestBudgetConfig`
Lưu ở `localStorage` với key `chapter_request_budget_v1`:

| Field | Type | Validation / Default |
| --- | --- | --- |
| `maxRequestsPerChapter` | `number` | Số nguyên, mặc định `12`, giới hạn `[4, 40]` |

### `ChapterRequestBudgetSnapshot`
Ảnh chụp trạng thái ngân sách thời gian thực trong phạm vi một lượt dịch chương:

| Field | Type | Description |
| --- | --- | --- |
| `maxRequests` | `number` | Trần request tối đa của chương |
| `usedRequests` | `number` | Tổng số HTTP request thực sự đã gửi đi (không tính thời gian chờ RPM/503) |
| `remainingRequests` | `number` | `Math.max(0, maxRequests - usedRequests)` |
| `isExhausted` | `boolean` | `usedRequests >= maxRequests` |
| `exhaustedReason` | `string?` | Lý do chạm trần (nếu có) |
| `recoveryByCause` | `Record<TranslationFailureCause, number>` | Số request phục hồi đã tiêu theo từng nguyên nhân |
| `rejectedContentCount` | `number` | Số đoạn nội dung duy nhất bị từ chối do content/recitation |
| `stageBreakdown` | `{ raw: number; polish: number; qa: number; repair: number }` | Phân bổ request theo từng giai đoạn |

### `ChapterRequestUsageRecord`
Bản ghi hiệu quả sử dụng request của một chương sau khi kết thúc:

| Field | Type | Description |
| --- | --- | --- |
| `chapterId` | `string` | Định danh chương |
| `chapterTitle` | `string` | Tiêu đề chương hiển thị |
| `timestamp` | `number` | Epoch ms thời điểm ghi nhận |
| `requestsUsed` | `number` | Tổng request HTTP thực tế đã gửi cho chương |
| `recoveryRequests` | `number` | Tổng request phục hồi (vượt quá luồng chính) |
| `recoveryByCause` | `Partial<Record<TranslationFailureCause, number>>` | Phân rã request phục hồi theo nguyên nhân |
| `budgetExhausted` | `boolean` | `true` nếu chương bị dừng do chạm ngân sách |
| `usedSinoFallback` | `boolean` | `true` nếu chương phải dùng phiên âm Hán-Việt cứu nguy |
| `dominantCause` | `TranslationFailureCause?` | Nguyên nhân tốn nhiều request phục hồi nhất |

### `DailyRequestEfficiencySnapshot`
Lưu ở `localStorage` với key `gemini_daily_request_efficiency_v1` (tự động reset khi `day !== getDayInLosAngeles()`):

| Field | Type | Validation / Rule |
| --- | --- | --- |
| `day` | `string` | Định dạng `YYYY-MM-DD` theo múi giờ `America/Los_Angeles` |
| `chaptersCompleted` | `number` | `>= 0` |
| `totalRequests` | `number` | `>= 0` |
| `avgRequestsPerChapter` | `number` | `chaptersCompleted > 0 ? round(totalRequests / chaptersCompleted, 2) : 0` |
| `totalRecoveryRequests` | `number` | Tổng request phục hồi toàn ngày |
| `recoveryByCause` | `Record<TranslationFailureCause, number>` | Tổng hợp request phục hồi theo nguyên nhân |
| `budgetExhaustedChapters` | `number` | Số chương chạm ngân sách trong ngày |
| `sinoFallbackChapters` | `number` | Số chương phải fallback Hán-Việt trong ngày |
| `topChapters` | `ChapterRequestUsageRecord[]` | Tối đa `10` chương tốn nhiều request nhất, sắp xếp giảm dần theo `requestsUsed` |
| `updatedAt` | `number` | Epoch ms lần cập nhật cuối |

---

## 2. State Transitions

### Vòng đời `ChapterRequestBudget`

```mermaid
stateDiagram-v2
    [*] --> Active : createChapterRequestBudget(maxRequests)
    Active --> Active : recordProviderAttempt() [used < max - 2]
    Active --> BudgetWarning : recordProviderAttempt() [remaining <= 2]
    BudgetWarning --> BudgetWarning : recordProviderAttempt() [remaining > 0]
    Active --> Exhausted : used >= max (hoặc max nhỏ)
    BudgetWarning --> Exhausted : used >= max
    Exhausted --> LocalFallbackSaved : Ngừng gọi HTTP, fallback cục bộ
    LocalFallbackSaved --> ReviewQueued : Lưu bản tốt nhất + ghi reviewEntry (budget reason)
    ReviewQueued --> [*]
```

### Bảng định tuyến `TranslationFailureCause` → Hành động phục hồi

| `TranslationFailureCause` | Xoay khóa trong `geminiClient` | Được phép chia nhỏ (`canSplitRetry`) | Hành động ưu tiên |
| --- | --- | --- | --- |
| `output_truncated` (`MAX_TOKENS`) | 0 lượt | Có (tới trần ngân sách/độ sâu) | Chia đôi văn bản ngay ở tầng gọi |
| `content_blocked` (`SAFETY` / `PROHIBITED_CONTENT` / `BLOCKLIST` / `SPII`) | 0 lượt | Tối đa độ sâu 1 (chặn cascade sâu) | Chặn gửi lại hash y hệt; cô lập đoạn nhạy cảm 1 lần rồi fallback cục bộ |
| `content_blocked` (`RECITATION_BLOCKED`) | 0 lượt | Không (`false`) | Chuyển ngay sang fallback cục bộ + đánh dấu rà soát |
| `transient_service` (`429` / `503` / network) | Giữ cơ chế xoay khóa & cooldown hiện có | Không (`false`) | Chờ hồi phục / đổi khóa, không tính thời gian chờ vào ngân sách |
| `empty_unknown` (empty `STOP` / `OTHER`) | Tối đa 1 lượt (`<= 2` attempts) | Có (nếu còn ngân sách) | Thử lại tối đa 1 khóa khác; nếu vẫn rỗng mới chia hoặc fallback |
| `malformed_format` (`SCHEMA_INVALID` / `PARSE_FAILED`) | 0 lượt | Không (`false`) | Cứu text thô hợp lệ nếu có; không chia vô ích |
| `leftover_han` | 0 lượt | Chỉ khi > 4 đoạn hoặc > 40% | Vá từ điển 0 request → sửa phẫu thuật theo lô 1 request ở mọi độ sâu |
| `paragraph_mismatch` | 0 lượt | Có (khi thiếu/lệch lớn) | Sửa phẫu thuật theo lô các neo thiếu trước khi chia |
| `chunk_overwrite` | 0 lượt | Có (chỉ riêng slot lỗi) | Tái dùng cơ chế Feature 184 (reconcile & verify) |
