# Phase 0 Research: Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán

**Feature**: `185-request-efficient-recovery` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

Mọi kết luận dưới đây đều dựa trên đối chiếu trực tiếp mã nguồn hiện tại của repository (không giả định).

---

## R1 — Đọc phản hồi đa phần (multi-part) và bỏ qua phần suy nghĩ (`thought`)

- **Phát hiện đã xác minh**: Trong `src/services/gemini/geminiClient.ts:333`, hệ thống chỉ đọc phần tử đầu tiên:
  `const text = candidate?.content?.parts?.[0]?.text || '';`
  Với mô hình Gemini 2.5 / 3.x (kể cả biến thể Flash Lite trả về nhiều `parts` hoặc chèn `{ thought: true, text: '...' }` ở `parts[0]`), nội dung JSON thực sự có thể nằm ở `parts[1..]` → bị đọc thành chuỗi rỗng và ném sai `"AI trả về phản hồi rỗng."`.
- **Decision**: Thêm hàm thuần `extractCandidateText(candidate)` trong `src/services/gemini/geminiClient.ts` (hoặc export helper để test trực tiếp): nối toàn bộ các phần tử trong `candidate.content.parts` có `!part.thought && typeof part.text === 'string'`, sau đó làm sạch `<think>...</think>` bằng hàm `stripModelThinkingBlocks` đã có sẵn trong `src/lib/text.ts`.
- **Rationale**: Loại bỏ triệt để báo giả phản hồi rỗng với 0 request phát sinh thêm và tương thích ngược với cả mô hình chỉ có 1 phần text.
- **Alternatives considered**:
  - Ép gửi `thinkingConfig: { thinkingBudget: 0 }` vô điều kiện cho mọi model — bị loại làm phương án chính vì một số model cũ, custom hoặc Gemma có thể trả HTTP 400 với field không được hỗ trợ.

---

## R2 — Phân loại `finishReason` / `blockReason` có kiểu và loại bỏ hệ số nhân xoay 8 khóa

- **Phát hiện đã xác minh**: Trong `src/services/gemini/geminiClient.ts:335-346`, chỉ `finishReason === 'SAFETY' || blockReason === 'SAFETY'` được phân loại thành `CONTENT_BLOCKED`. Mọi nguyên nhân rỗng khác (`MAX_TOKENS`, `RECITATION`, `PROHIBITED_CONTENT`, `BLOCKLIST`, `SPII`, `OTHER`, `STOP` rỗng) đều ném `new Error('AI trả về phản hồi rỗng.')` ngay bên trong vòng lặp `while (attemptsCount < rawKeys.length)` (`geminiClient.ts:195-434`). Khối `catch` bắt lỗi thường đó và xoay lần lượt qua **toàn bộ 8 API key** → 1 nút lỗi tốn 8 request, và khi kết hợp chia đệ quy có thể nổ tới `8 + 16 + 32 + 64 = 120` request cho một chương.
- **Decision**: Phân loại các ứng viên rỗng thành `GeminiRequestError` có kiểu rõ ràng trước khi vào nhánh retry/rotate:
  - `SAFETY | PROHIBITED_CONTENT | BLOCKLIST | SPII | IMAGE_SAFETY` → `code: 'CONTENT_BLOCKED'`, `category: 'CONTENT_BLOCKED'`, `isRetryable: false` (**0 lượt xoay khóa**).
  - `RECITATION` → `code: 'RECITATION_BLOCKED'`, `category: 'CONTENT_BLOCKED'`, `isRetryable: false` (**0 lượt xoay khóa**, và không chia nhỏ trong `classifyTranslationOutcome`).
  - `MAX_TOKENS` → `code: 'OUTPUT_TRUNCATED'`, `category: 'OUTPUT_TRUNCATED'`, `isRetryable: false` (**0 lượt xoay khóa** — gửi lại nguyên prompt quá dài sang khóa khác chắc chắn lại chạm `MAX_TOKENS`; đẩy ngay lên tầng chia phân đoạn).
  - `STOP` rỗng / `OTHER` / `MALFORMED_FUNCTION_CALL` / thiếu `candidate` → cho phép tối đa **`EMPTY_RESPONSE_MAX_KEY_RETRIES = 1`** lượt xoay khóa (tổng cộng tối đa **2 lượt thử** thay vì `rawKeys.length = 8`), sau đó ném `GeminiRequestError('AI trả về phản hồi rỗng.', { code: 'EMPTY_RESPONSE', category: 'EMPTY_RESPONSE', isRetryable: true })`.
- **Rationale**: Cắt ngay hệ số nhân 4×–8× trên mỗi nút thất bại trong khi vẫn giữ 1 lượt thử lại an toàn cho lỗi rỗng thoáng qua ở một khóa đơn lẻ.
- **Alternatives considered**:
  - Cấm hoàn toàn xoay khóa khi gặp `STOP` rỗng — bị loại vì lỗi trống thoáng qua trên 1 khóa có thể thành công ngay ở lượt thử thứ 2 mà không phải chia văn bản.

---

## R3 — Đặt `maxOutputTokens` tường minh và hạ ngưỡng tiền phân đoạn cho Flash Lite

- **Phát hiện đã xác minh**: `buildPayload()` trong `src/services/gemini/geminiRequestBuilder.ts:52-79` không hề đặt `generationConfig.maxOutputTokens`. Đồng thời `rawTranslation.ts` chỉ tiền phân đoạn khi `estimateTokenCount(text) > 2000` (tương đương ~4.000–5.500 token tiếng Việt kèm JSON, thẻ neo `<<Pk>>`, `discoveredEntities`), dễ chạm ngưỡng đầu ra/độ ổn định của Flash Lite.
- **Decision**:
  - Trong `buildPayload()`, đặt tường minh `generationConfig.maxOutputTokens = options.maxOutputTokens ?? Math.min(8192, getModelDefinition(modelName)?.outputTokenLimit ?? 8192)`.
  - Thêm helper thuần `getSafePreSplitTokenThreshold(model, stage)`:
    - Với model chứa `flash-lite` (ví dụ `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`): ngưỡng tiền phân đoạn GĐ1 = `1350` token CN; GĐ2 = `1200` token CN / `1500` token VI.
    - Với các model lớn hơn (giữ nguyên mặc định cũ): GĐ1 = `2000` token CN; GĐ2 = `1500` token CN / `1800` token VI.
  - Các chương ngắn/trung bình vẫn chạy gọn trong 1 lượt dịch thô + 1 lượt chuốt văn = 2 request (đáp ứng SC-002: ≤ 4 request).
- **Rationale**: Giảm mạnh `MAX_TOKENS`, cắt cụt JSON và sót chữ Hán ngay từ lượt gọi đầu tiên thay vì đợi lỗi rồi mới chia đệ quy.
- **Alternatives considered**:
  - Luôn chia đôi mọi chương — bị loại vì làm tăng gấp đôi số request trên cả các chương ngắn vốn dịch 1 lượt đã rất ổn.

---

## R4 — Ngân sách request mỗi chương & khử trùng lặp nội dung bị từ chối

- **Phát hiện đã xác minh**: Toàn bộ pipeline (`chapterTranslationService.ts`, `rawTranslation.ts`, `polishTranslation.ts`, `targetedRepair.ts`) hiện chưa có bộ đếm/trần request chung theo chương. Ngoài ra, một đoạn từng bị `CONTENT_BLOCKED` vẫn có thể bị gửi lại nguyên xi ở các tầng thử lại.
- **Decision**:
  - Tạo module thuần `src/services/translation/requestBudget.ts` cung cấp `ChapterRequestBudget` (mặc định `DEFAULT_CHAPTER_REQUEST_BUDGET = 12`, người dùng chỉnh được trong `[4, 40]` lưu ở `localStorage` qua `src/utils/requestBudgetStorage.ts` với key `chapter_request_budget_v1`).
  - Trừ ngân sách **chỉ khi thực sự chuẩn bị gửi HTTP request** thông qua 2 callback tùy chọn trên `DirectGeminiRequestOptions`: `canAttemptProviderCall?: () => boolean` và `onProviderAttempt?: (info) => void`. Nhờ đó thời gian chờ RPM/TPM/503 tuyệt đối không bị tính là request (FR-012).
  - Lưu tập hash chuẩn hóa của nội dung bị từ chối do `CONTENT_BLOCKED` / `RECITATION_BLOCKED` để không gửi lại y hệt nội dung đó quá 1 lần trong cùng lượt dịch chương (FR-004).
  - Giới hạn độ sâu chia khi gặp `CONTENT_BLOCKED` ở mức **`1`** (tầng 0 → tầng 1 để tách đoạn nhạy cảm khỏi các đoạn sạch anh em — giữ tương thích ngược với test `directTranslationEngine.test.ts:864` và `translationValidation.test.ts:23`, đồng thời chặn đứng cây 1 → 2 → 4 → 8 theo US1/SC-004). Với `RECITATION_BLOCKED`, đặt `canSplitRetry: false`.
  - Khi ngân sách cạn (`CHAPTER_BUDGET_EXHAUSTED`), ngừng mở thêm request/nhánh chia mới, hoàn thiện phần còn thiếu bằng fallback cục bộ (`fallbackSinoVietnameseLine` / `rawText`), lưu kết quả tốt nhất hiện có, gắn `isPartial: true` + `reviewEntry` với lý do chạm ngân sách, và để hàng đợi tự chuyển sang chương tiếp theo.
- **Rationale**: Chặn cứng rủi ro 1 chương khó đốt sạch hạn mức ngày (SC-003), không phải chỉnh `src/types.ts` hay schema IndexedDB (tuân thủ Nguyên tắc IV của Constitution).
- **Alternatives considered**:
  - Lưu trạng thái ngân sách vào bản ghi `Chapter` trong IndexedDB — bị loại để tránh thay đổi schema lõi không cần thiết.

---

## R5 — Vá chữ Hán trùng từ điển (0 request) & sửa phẫu thuật theo lô ở mọi độ sâu

- **Phát hiện đã xác minh**:
  1. Nếu AI sót lại một tên riêng/thuật ngữ vốn đã có trong từ điển dự án, `validateTranslationOutput` vẫn ném `UNTRANSLATED_CHINESE_LEFTOVER` và tốn thêm request gọi lại.
  2. Trong `src/services/translation/rawTranslation.ts`, nhánh `SurgicalRawRecoveryError` đang bị khóa bởi điều kiện `retryDepth === 0 && !isRetry` — nghĩa là mọi chunk sau tiền phân đoạn hoặc chia cứu nguy đều không được sửa phẫu thuật mà phải chia cả khối.
  3. Vòng lặp sửa phẫu thuật hiện gửi **1 request riêng cho từng đoạn lỗi** (`4` đoạn lỗi = `4` request) thay vì gộp chung.
- **Decision**:
  1. Tạo hàm thuần `patchLeftoverGlossaryTerms(text, glossary)` (trong `src/lib/glossaryMatch.ts` hoặc module helper dùng chung) chạy **trước** `validateTranslationOutput`: thay thế mọi thuật ngữ Hán còn sót có mặt trong `glossary` (ưu tiên chuỗi dài nhất, bỏ qua nội dung bên trong `[...]`) bằng bản dịch tiếng Việt tương ứng với **0 request**.
  2. Cho phép `SurgicalRawRecoveryError` hoạt động ở **mọi `retryDepth`** (được bảo vệ bằng cờ `surgicalAttempted` theo từng nhánh để tránh lặp vô hạn) khi số đoạn lỗi nằm trong `1..4` và `<= 40%` tổng số đoạn.
  3. **Gộp toàn bộ `repairIndices`** vào **1 lần gọi** `callRawDirectCore` có gắn thẻ neo (`<<P1>> src[i0]\n\n<<P2>> src[i1]...`), giải mã bằng `parseAnchoredParagraphs` và chỉ ghép lại đúng các vị trí lỗi, bảo toàn 100% nguyên văn các đoạn đã sạch (FR-007, SC-005).
- **Rationale**: Biến kịch bản 2–4 đoạn sót Hán từ tốn 4–15 request xuống còn 0 request (nếu trùng từ điển) hoặc đúng 1 request (nếu cần dịch lại).
- **Alternatives considered**:
  - Dịch lại toàn bộ chunk khi có bất kỳ chữ Hán nào sót lại — bị loại vì lãng phí request và dễ làm hỏng các đoạn tốt.

---

## R6 — Thống kê hiệu quả request theo ngày và tích hợp giao diện trong `QuotaPanel`

- **Phát hiện đã xác minh**: `LocalQuotaTracker` lưu thống kê tổng trong phiên ở `sessionStorage`; `QuotaPanel.tsx` đã truy cập được trong 2 thao tác (`Cấu hình AI` → tab `Hạn mức / Quota`) và đã dùng đúng design system "Mực & Chu Sa".
- **Decision**:
  - Tạo service `src/services/requestEfficiencyTracker.ts` lưu dữ liệu thống kê theo ngày PST (`getDayInLosAngeles()`) vào `localStorage` (`gemini_daily_request_efficiency_v1`), ghi nhận: số chương hoàn tất, tổng request, request trung bình/chương, tổng request phục hồi và phân tách theo `TranslationFailureCause`, số chương chạm ngân sách, số chương dùng fallback Hán-Việt, và top 10 chương tốn nhiều request nhất.
  - Tạo hook mỏng `src/hooks/useRequestEfficiency.ts` (không import component).
  - Tạo component `src/components/quota-panel/RequestEfficiencyCard.tsx` và gắn vào `src/components/QuotaPanel.tsx`, tuân thủ chặt "Mực & Chu Sa" (`Seal`, `Badge`, `Button`, `EmptyState`, `Skeleton`, `cn()`, đủ 3 trạng thái Loading / Empty / Error) kèm ô điều chỉnh ngân sách request tối đa mỗi chương (`4..40`).
- **Rationale**: Tái sử dụng đúng luồng 2 thao tác sẵn có (SC-007), dữ liệu thống kê không bị mất khi reload trình duyệt trong ngày, và tuân thủ chặt ranh giới MVC.
- **Alternatives considered**:
  - Thêm tab cấp cao mới trên thanh điều hướng — bị loại vì làm rối UI và tách rời khỏi nơi người dùng đang theo dõi quota API key.
