# Phase 0 Research: Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy

**Feature**: `175-continuous-rpm-recovery-split-pacing`  
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/spec.md)  
**Date**: 2026-11-29

---

## D1 — Continuous Transient RPM Recovery Policy (`FR-001`, `FR-002`, `FR-003`)

- **Decision**:  
  - Mở rộng `RATE_LIMIT_RECOVERY_CONFIG` trong `src/config/constants.ts`:
    - Giữ `MAX_AUTO_WAIT_COOLDOWN_MS = 120_000` (trần một lần chờ ngắn hạn `120s`, không chờ nếu lỗi yêu cầu chờ nhiều giờ).
    - Nâng mặc định `MAX_COOLDOWN_WAITS_PER_CHAPTER` từ `2` lên `12` (áp dụng làm ngưỡng fallback mặc định khi caller không truyền tường minh `options.maxCooldownWaits`).
    - Bổ sung `MAX_TOTAL_RPM_WAIT_MS_PER_CALL = 300_000` (5 phút tổng ngân sách chờ RPM cho một cuộc gọi AI logic) và trường optional `maxTotalRpmWaitMs?: number` trên `DirectGeminiRequestOptions`.
  - Trong `src/services/gemini/geminiClient.ts` (và đường xoay vòng key từ xa của `src/services/openai/openaiClient.ts` khi dùng chung scheduler):
    - Chỉ tự động chờ khi `pool.hasRecoverableCooldown && pool.minCooldownRemainingMs > 0` (`category === 'RATE_LIMIT_RPM'`), dừng ngay không chờ nếu `QUOTA_EXHAUSTED_RPD` / `AUTH_FAILURE`.
    - Kiểm tra cả `passiveCooldownWaits < maxCooldownWaits` (giữ nguyên cho caller/unit test cũ truyền tường minh `maxCooldownWaits: 2`) **và** `totalRpmWaitMs + pool.minCooldownRemainingMs <= maxTotalRpmWaitMs`.

- **Rationale**:  
  - Nhật ký thực tế cho thấy tiến trình bị ngắt ở chương 5 (`waitMs` còn `2s`), chương 7 (`7s`), chương 10 (`4s`), chương 12 (`1s`) đúng tại điểm `passiveCooldownWaits === 2` vì `MAX_COOLDOWN_WAITS_PER_CHAPTER = 2` quá thấp đối với chương có chia đoạn cứu nguy hoặc nhiều key cùng Project.
  - Bảo toàn tham số `options.maxCooldownWaits` giúp toàn bộ unit test hiện có (đặc biệt test kiểm tra trần `maxCooldownWaits: 2`) giữ nguyên 100% hành vi tương thích ngược.

- **Alternatives Considered**:  
  1. *Cho chờ RPM vô hạn không trần (`while (true)`)*: Rủi ro treo tiến trình vĩnh viễn nếu máy chủ trả 429 mơ hồ liên tục mà không có thẻ `QUOTA_EXHAUSTED_RPD`. Chặn trần tổng `300_000ms` kết hợp `12` lượt vừa đủ bền bỉ vừa có điểm dừng an toàn.

---

## D2 — Rescue Concurrency Serialization & Staggered Wakeup (`FR-004`, `FR-005`)

- **Decision**:  
  - Đặt hằng `DEFAULT_RESCUE_SPLIT_CONCURRENCY = 1` và `WAKEUP_STAGGER_MS = 250` trong `RATE_LIMIT_RECOVERY_CONFIG`.
  - Trong `src/services/translation/rawTranslation.ts` (`rawWithContentSplitDirect`) và `src/services/translation/polishTranslation.ts` (`polishWithContentSplitDirect`):
    - Đổi mặc định `params.concurrencyLimit ?? RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY` (`1`) thay vì `|| 2` khi chia nhỏ phân đoạn ở mọi tầng `retryDepth >= 0`.
    - Bất cứ nhánh nào được caller truyền tường minh `concurrencyLimit > 1` vẫn không nhân đôi qua tầng con vì khi gọi đệ quy sang `retryDepth + 1` tiếp tục kế thừa ngân sách tuần tự (`concurrencyLimit: 1`) sau cấp chia đầu tiên, triệt tiêu bùng nổ `2 -> 4 -> 8`.
  - Bổ sung bộ cấp lượt đánh thức lệch nhịp `acquireRpmWakeupSlot(signal?: AbortSignal)` trong `src/services/gemini/geminiKeyScheduler.ts`:
    - Bảo đảm nếu nhiều yêu cầu đang ngủ chờ cooldown cùng tỉnh dậy một thời điểm (ví dụ 2 chương song song ở batch concurrency > 1), chúng được cấp quyền tuần tự cách nhau tối thiểu `WAKEUP_STAGGER_MS` (`250ms`), kiểm tra `signal?.aborted` ngay khi nhận lượt.

- **Rationale**:  
  - Nhật ký thực tế ở chương 7, 10, 11, 12, 14 ghi nhận nhiều cặp log trùng nhau trong cùng tích tắc (`Tự chờ 27s...` x2, `Tự chờ 30s...` x5, `Phiên âm dự phòng` x3) do nhánh chia 2 cấp 1 -> chia 2 cấp 2 chạy song song đồng loạt đâm vào cùng 1 key vừa hết cooldown. Tuần tự hóa nhánh cứu nguy + giãn cách wakeup loại bỏ hoàn toàn thundering herd mà vẫn tận dụng key kế tiếp ngay khi hoàn tất chunk trước.

- **Alternatives Considered**:  
  1. *Giữ `concurrencyLimit = 2` kèm mutex phức tạp trên từng HTTP attempt*: Vẫn gây 2–4 context chờ đồng thời cho một chương đang gặp khó và dễ lệch nhịp `startKeyIndex` giữa các nhánh.

---

## D3 — Linked Sibling Cancellation Scope (`FR-006`, `FR-007`, `FR-010`)

- **Decision**:  
  - Trong `rawWithContentSplitDirect` (`rawTranslation.ts`) và `polishWithContentSplitDirect` (`polishTranslation.ts`):
    - Tạo `chapterAbortController = new AbortController()` gắn chặt với `params.signal` của caller (nếu `params.signal` abort thì abort ngay `chapterAbortController`; dọn listener ở `finally`).
    - Truyền `signal: chapterAbortController.signal` xuống mọi cuộc gọi `mapWithConcurrencyLimit` và đệ quy con; ngay khi **bất kỳ nhánh nào** ném lỗi dừng không thể chia nhỏ / `ALL_KEYS_EXHAUSTED` / `QUOTA_EXHAUSTED_RPD` / `AUTH_FAILURE` / `AbortError`, gọi `chapterAbortController.abort(err)` tức thì trước khi rethrow để toàn bộ nhánh anh em đang chờ cooldown (`waitWithAbort`) hoặc sắp chạy (`mapWithConcurrencyLimit`) dừng ngay trong `< 1s`.
    - Trước khi rơi vào `fallbackSinoVietnameseLine` hoặc `terminal` fallback, kiểm tra `if (chapterAbortController.signal.aborted || params.signal?.aborted || isNonSplittableInfrastructureError(error))` để không chạy phiên âm dự phòng mồ côi.
  - Trong `src/hooks/useTranslationProcess.ts`:
    - Ngay khi phát hiện `allKeysExhausted` (hoặc dừng batch vì lỗi không skip / abort), gọi abort ngay toàn bộ `batchControllers` còn lại trong batch trước khi ghi thông báo dừng và xuất `.json` backup.

- **Rationale**:  
  - Triệt tiêu triệt để hiện tượng nhánh anh em chạy trễ sau khi hàng đợi đã báo `Dừng tiến trình...` và `TẢI XUỐNG FILE .JSON BACKUP THÀNH CÔNG!` như thấy ở chương 7 và chương 15 trong log người dùng cung cấp.

- **Alternatives Considered**:  
  1. *Chỉ hủy tại `handleStopTranslation`*: Không hủy được các nhánh anh em khi một nhánh con chạm `ALL_KEYS_EXHAUSTED` tự động dừng batch.

---

## D4 — Error Category Preservation & Accurate Halt Diagnostics (`FR-008`, `FR-009`)

- **Decision**:  
  - Trong `src/services/chapterTranslationService.ts`:
    - Khi bắt `err` ở GĐ1/GĐ2 và ném lại lỗi chuẩn hóa, bảo toàn thêm `category: err?.category` (`'RATE_LIMIT_RPM' | 'QUOTA_EXHAUSTED_RPD' | ...`) và `isTransientRpmExhaustion` (khi `category === 'RATE_LIMIT_RPM'`).
  - Trong `src/hooks/useTranslationProcess.ts`:
    - Phân biệt rõ 2 nhánh khi `code === 'ALL_KEYS_EXHAUSTED'`:
      - `category === 'QUOTA_EXHAUSTED_RPD'` (hoặc chuỗi `RESOURCE_EXHAUSTED` / `Daily` / `hạn mức ngày`): giữ thông điệp `"⚠️ TẤT CẢ API KEY ĐÃ CẠN KIỆT HẠN MỨC QUOTA! Tiến trình dừng an toàn để tránh lỗi dây chuyền."` + auto backup `.json`.
      - `category === 'RATE_LIMIT_RPM'` vượt trần chờ an toàn: dừng an toàn + backup `.json`, nhưng ghi rõ thông điệp `"⏸️ ĐÃ TẠM DỪNG DO NGHẼN TỐC ĐỘ (RPM) KÉO DÀI QUÁ NGƯỠNG CHỜ AN TOÀN..."` thay vì khẳng định sai rằng mọi key đã cạn hạn mức ngày.

- **Rationale**:  
  - Sửa đúng sự nhập nhằng trong UI log hiện tại: người dùng vẫn còn hàng trăm RPD trên key nhưng hệ thống in `TẤT CẢ API KEY ĐÃ CẠN KIỆT HẠN MỨC QUOTA!` dù ngay phía trên ghi `chờ hồi phục sau ~2s`.

- **Alternatives Considered**:  
  1. *Đổi toàn bộ chuỗi log cũ*: Có thể phá vỡ assertion ở các test Feature 173 nếu kiểm tra câu thông báo RPD cũ. Giữ nguyên thông điệp cũ cho `QUOTA_EXHAUSTED_RPD` và chỉ dùng thông điệp mới khi nguyên nhân thực sự là `RATE_LIMIT_RPM` vượt trần chờ.

---

## D5 — Per-Chapter Wait-Log Coalescer (`FR-008`, `SC-004`)

- **Decision**:  
  - Trong `src/services/chapterTranslationService.ts`: bổ sung state gom trùng ngắn theo `(kind, nextKeyIndex)` trong `createWaitLogger` với cửa sổ `3_000ms` (bỏ qua ghi dòng log trùng hệt `kind` + `nextKeyIndex` + `waitSec` hoặc chênh `< 2s` trong cùng `3_000ms`).

- **Rationale**:  
  - Giảm >= 75% nhiễu nhật ký khi nhiều chunk/tầng hoặc retry liên tiếp phát sự kiện `onWaitStatus` gần như cùng lúc, không cần thay đổi kiểu `GeminiWaitStatusInfo`.
