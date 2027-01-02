# Module Contracts: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao (`187-stabilize-paragraph-structure-recovery`)

**Feature**: `187-stabilize-paragraph-structure-recovery` | **Date**: 2027-01-02

## 1. `src/services/translation/requestBudget.ts`
- **`getSafePreSplitTokenThreshold(model, stage)`**
  - **Output**: `{ source: number; raw?: number; maxParagraphs: number }` (tương thích ngược với các caller đọc `.source` và `.raw`).
- **`computePreSplitPartCount(input)`**
  - **Input**: `{ sourceText: string; rawText?: string; model?: string; stage: 'raw' | 'polish'; maxBudgetAllowed?: number }`
  - **Output**: `number` (số nguyên trong `[1, MAX_PRESPLIT_PARTS]`).
  - **Rules**: Tính `Math.max(ratioByTokens, ratioByParagraphs)`; nếu `ratio > 1` lấy `Math.ceil(ratio)`; chặn trên bởi `MAX_PRESPLIT_PARTS` và `maxBudgetAllowed` (nếu có).

## 2. `src/services/translation/paragraphAnchor.ts`
- **`parseAnchoredParagraphs(aiOutput, expectedCount)`**
  - **Behavior**:
    - Khớp thẻ ở đầu dòng kể cả bọc ký tự trang trí (`*<<P89>>`, `**<<P89>>**`, `- <<P89>>`, `• <<P89>>`).
    - Khớp thẻ nội dòng nằm sau dấu kết câu (`[.!?;:…"”'»」』)]`) **chỉ khi** `parsedNum > lastMatchedOneBasedIndex && parsedNum <= expectedCount`.
  - **Compatibility invariant**: Giữ nguyên hành vi bỏ qua token hệ thống/game giữa câu không đơn điệu (`<<P3>> ... nhập mã <<P2>> vào bảng điều khiển <<P99>>.`).
- **`stripParagraphAnchors(text)`**
  - **Behavior**: Gỡ sạch 100% thẻ `<<P\d+>>` cùng dấu định dạng markdown dính sát (`*`, `**`, `_`) mà không phá vỡ cấu trúc xuống dòng.

## 3. `src/services/translation/rawTranslation.ts`
- **Pre-split**: Dùng `computePreSplitPartCount` thay vì chia đôi cứng `2` khi `retryDepth === 0 && !isPreSplit`.
- **Surgical recovery**:
  - `missing_anchor` cap: `Math.min(8, Math.max(3, Math.floor(expectedCount * 0.08)))`.
  - `leftover_han` cap: `Math.min(8, Math.max(4, Math.floor(expectedCount * 0.12)))`.
- **Minor variance tolerance (`canTolerateMinorVariance`)**: `Math.min(8, Math.floor(srcCount * 0.08))` khi đã thỏa `hasTitlePreserved`, `minHealthyLength`, và `countChineseCharacters(finalRawTranslation) === 0`.
- **Final sanitization**: Đảm bảo `stripParagraphAnchors` chạy trước khi trả `rawTranslation` trên mọi nhánh thành công và fallback.

## 4. `src/services/translation/polishTranslation.ts`
- **Pre-split**: Dùng `computePreSplitPartCount` (`stage: 'polish'`) để chia thành nhiều phần song ngữ khi vượt ngưỡng token hoặc mật độ đoạn.
- **Deterministic zero-API-call missing-anchor snap-back**: Cap `Math.min(12, Math.max(3, Math.floor(expectedCount * 0.12)))` với guard tỷ lệ `<= 0.25`.
- **Final sanitization**: Đảm bảo `stripParagraphAnchors` chạy trước khi trả `polishedTranslation`.

## 5. `src/services/translation/translationValidation.ts`
- **`classifyTranslationOutcome(err)`**
  - Chuỗi `'Không thể phân tích dữ liệu JSON trả về từ AI'` / `'JSON_PARSE_FAILED'` → `{ type: 'RETRYABLE', isRetryable: true, canSplitRetry: true, failureCause: 'malformed_format' }`.
  - Chuỗi `'không thỏa mãn cấu trúc yêu cầu'` / `'SCHEMA_INVALID'` → giữ nguyên `{ type: 'TERMINAL', isRetryable: false, canSplitRetry: false, failureCause: 'malformed_format' }`.
- **`checkChapterTitleIntegrity({ sourceText, translatedText, chapterTitle })`**
  - `expectsFormalTitle = Boolean(sourceTitle) || (Boolean(cleanMeta) && !isPlaceholderChapterTitle(cleanMeta) && isChapterTitleLine(cleanMeta))`.
  - Chương chính thức (`expectsFormalTitle === true`): giữ nguyên 100% ràng buộc hiện hành.
  - Chương không đánh số (`expectsFormalTitle === false`): chỉ kiểm tra dòng mở đầu tồn tại và sạch chữ Hán (`0` ký tự Hán); không ép tiền tố `"Chương <số>"`.

## 6. `src/services/gemini/geminiRequestBuilder.ts`
- **`resolveMaxOutputTokens(model, override)`**
  - Giữ nguyên ưu tiên `override` và cấu hình cứng trong `AVAILABLE_MODELS`.
  - Với model chưa đăng ký khớp `/^gemini-(?:2\.5|[3-9](?:\.\d+)?)-/i` (sau `normalizeModelName`): trả về `REQUEST_EFFICIENCY_CONFIG.THINKING_MODEL_MAX_OUTPUT_TOKENS` (`16384`).

## 7. `src/services/chapterTranslationService.ts`
- **Secondary polish budget guard**: Trước lượt GĐ2 `j >= 2` (khi lượt 1 đã hoàn tất sạch), tính `estimatedParts = computePreSplitPartCount(...)`. Nếu `chapterBudget.getSnapshot().remainingRequests < estimatedParts + QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH`:
  - Ghi log tiếng Việt nêu rõ lý do dừng sớm lượt `j` để dành ngân sách cho GĐ3 QA.
  - Giữ nguyên bản sạch lượt `j - 1` (`lastPolishIsPartial` và `budgetSkippedStage` KHÔNG bật vì lý do này).
  - Chuyển thẳng sang bước kiểm duyệt chất lượng GĐ3.
