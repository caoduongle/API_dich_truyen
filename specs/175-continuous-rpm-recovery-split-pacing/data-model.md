# Data Model: Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy

**Feature**: `175-continuous-rpm-recovery-split-pacing`  
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/spec.md)  
**Note**: Không thay đổi `src/types.ts` và schema IndexedDB (`src/services/db.ts`, `DB_VERSION = 5`). Toàn bộ cấu hình và trạng thái điều phối chỉ tồn tại trong bộ nhớ phiên chạy và hằng số runtime.

---

## 1. Runtime Entities & Configuration Structures

### 1.1 `RATE_LIMIT_RECOVERY_CONFIG` (`src/config/constants.ts`)

| Field | Value | Description |
|-------|-------|-------------|
| `MAX_AUTO_WAIT_COOLDOWN_MS` | `120_000` | Trần tối đa cho 1 lượt tự động chờ hồi phục RPM |
| `MAX_COOLDOWN_WAITS_PER_CHAPTER` | `12` | Số lượt chờ RPM mặc định cho một lượt gọi AI logic trước khi dừng an toàn |
| `MAX_TOTAL_RPM_WAIT_MS_PER_CALL` | `300_000` | Tổng thời gian chờ RPM tối đa cho một lượt gọi AI logic (`5 phút`) |
| `RETRY_DELAY_SAFETY_BUFFER_MS` | `1_500` | Khoảng đệm an toàn cộng thêm sau `retryDelay` |
| `WAKEUP_STAGGER_MS` | `250` | Khoảng giãn cách tối thiểu giữa các lượt tỉnh dậy sau cooldown RPM |
| `DEFAULT_RESCUE_SPLIT_CONCURRENCY` | `1` | Ngân sách luồng mặc định khi chia đoạn thích ứng cứu nguy |

### 1.2 `ChapterSiblingCancellationScope` (`rawTranslation.ts` & `polishTranslation.ts`)

| Field / Signal | Type | Description |
|----------------|------|-------------|
| `parentSignal` | `AbortSignal \| undefined` | Tín hiệu hủy từ `useTranslationProcess` / người dùng |
| `chapterController` | `AbortController` | Bộ điều khiển cục bộ gắn 1-1 với `parentSignal`, truyền chung cho mọi phân đoạn con |
| `escalationGuard` | `boolean` | Chặn tuyệt đối rơi vào chia đoạn / phiên âm dự phòng nếu `chapterController.signal.aborted` hoặc gặp lỗi hạ tầng không thể chia |

### 1.3 `WaitLogCoalescerState` (`src/services/chapterTranslationService.ts`)

| Field | Type | Description |
|-------|------|-------------|
| `lastEmittedAt` | `number` | Timestamp (ms) của dòng log chờ gần nhất cùng khóa |
| `lastKind` | `GeminiWaitStatusInfo['kind']` | Loại sự kiện chờ (`proactive_pacing` \| `rate_limit_cooldown` \| `service_overload`) |
| `lastKeyIndex` | `number \| undefined` | Khóa đích dự kiến mở lại |
| `lastWaitSec` | `number` | Số giây đã in gần nhất để gộp các thông điệp trùng trong cửa sổ `3_000ms` |

---

## 2. State Transitions

### 2.1 Cooldown Recovery Decision Tree (`geminiClient.ts` & `openaiClient.ts`)

| Condition | Category | Behavior |
|-----------|----------|----------|
| Pool has recoverable RPM cooldown (`<= 120s`), `passiveCooldownWaits < maxCooldownWaits`, `totalRpmWaitMs + waitMs <= maxTotalRpmWaitMs` | `RATE_LIMIT_RPM` | Chờ qua `waitWithAbort(waitMs, signal)`, lấy slot qua `acquireRpmWakeupSlot(signal)`, tiếp tục thử lại |
| `totalRpmWaitMs + waitMs > maxTotalRpmWaitMs` hoặc `passiveCooldownWaits >= maxCooldownWaits` | `RATE_LIMIT_RPM` (exceeded budget) | Ném `GeminiRequestError` (`code: 'ALL_KEYS_EXHAUSTED'`, `category: 'RATE_LIMIT_RPM'`) -> dừng an toàn với thông điệp nghẽn RPM kéo dài |
| Daily quota exceeded / wait > `120s` / zero recoverable keys | `QUOTA_EXHAUSTED_RPD` | Dừng ngay lập tức không chờ -> hủy nhánh anh em -> backup `.json` + thông báo cạn quota ngày |
| `signal?.aborted` trước hoặc trong `waitWithAbort` / `acquireRpmWakeupSlot` | `AbortError` | Hủy ngay trong `< 1s`, truyền ngược ra ngoài, không kích hoạt chia đoạn hay phiên âm dự phòng |

### 2.2 Adaptive Split Concurrency (`rawTranslation.ts` & `polishTranslation.ts`)

| Recursive Depth | Legacy Concurrency | Feature 175 Behavior |
|-----------------|--------------------|----------------------|
| `depth === 0` -> `1` | `params.concurrencyLimit \|\| 2` | Mặc định `1` (hoặc cấp `1` chỉ dùng explicit `concurrencyLimit` nếu caller truyền; mọi tầng `depth >= 1` luôn tuần tự `1`) |
| Sibling branch fatal failure | Nhánh còn lại tiếp tục chạy đến lúc xong hoặc lỗi riêng | `chapterController.abort(err)` hủy tức thì toàn bộ nhánh anh em còn lại |
