# Research: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao (`187-stabilize-paragraph-structure-recovery`)

**Feature**: `187-stabilize-paragraph-structure-recovery` | **Date**: 2027-01-02

## 1. Bằng chứng từ dữ liệu thực tế *Nhà Sách Nửa Đêm* (`DAT_AUTO_Nhà_Sách_Nửa_Đêm_20270102_backup.json` & nhật ký 10 chương)

| Sự cố quan sát | Bằng chứng thực tế | Vị trí mã nguồn gốc |
|---|---|---|
| `7/10` chương vỡ cấu trúc đoạn 1-1 → chia đệ quy cấp `1→2→3` → chạm trần `12/12` | `第一章 不要烧我！` (~246 đoạn ngắn), `第三章` (139 đoạn, 98/139 sót chữ Hán), `第八章` (137 đoạn, 72/137 sót chữ Hán) | `src/config/constants.ts`, `src/services/translation/requestBudget.ts`, `src/services/translation/rawTranslation.ts` |
| Rò rỉ thẻ neo nội bộ vào bản dịch đã lưu | `第一章 不要烧我！` đoạn 88: `"...nhịp tim chứ! *<<P89>> Chu Trạch điên cuồng..."` | `src/services/translation/paragraphAnchor.ts` (`LINE_START_ANCHOR_RE`, `stripParagraphAnchors`) |
| Chương mục lục ngoại cỡ chết ngay lần gọi đầu | `深夜书屋` (~249 KB, ~600 tiêu đề chương) lỗi `"Không thể phân tích dữ liệu JSON trả về từ AI trong ngữ cảnh [rawTranslation]."` mà không chia cứu nguy | `src/services/translation/translationValidation.ts`, `src/services/gemini/geminiRequestBuilder.ts` |
| `4` chương bị cắt cụt GĐ2 & Lượt 2 làm đói GĐ3 QA | `第二章`, `第四章`, `第五章`, `第七章` bị cắt cụt ở GĐ2; `第四章` lượt 2 tiêu sạch `12/12` để đổi `6.7%` rồi bỏ qua QA | `src/services/translation/polishTranslation.ts`, `src/services/chapterTranslationService.ts` |
| Báo lỗi giả `"Thiếu tiêu đề chương tiếng Việt"` trên lời tác giả | `求打赏！` hoàn tất GĐ1 + 2 lượt GĐ2 + GĐ3 QA nhưng kẹt ở `"Cần người xem"` vì không có tiền tố `"Chương <số>"` | `src/services/translation/translationValidation.ts` (`checkChapterTitleIntegrity`) |

## 2. Quyết định kỹ thuật (Decision / Rationale / Alternatives Considered)

### 2.1. Tiền phân đoạn theo cả mật độ đoạn văn lẫn độ dài token & chia nhiều hơn 2 phần
- **Decision**: Bổ sung ngưỡng số đoạn trong `REQUEST_EFFICIENCY_CONFIG`:
  - `FLASH_LITE_RAW_PRESPLIT_PARAGRAPHS: 65`
  - `DEFAULT_RAW_PRESPLIT_PARAGRAPHS: 100`
  - `FLASH_LITE_POLISH_PRESPLIT_PARAGRAPHS: 65`
  - `DEFAULT_POLISH_PRESPLIT_PARAGRAPHS: 100`
  - `MAX_PRESPLIT_PARTS: 6`
  Thêm hàm thuần `computePreSplitPartCount` trong `src/services/translation/requestBudget.ts` để tính số phần dựa trên `Math.max(ratioByTokens, ratioByParagraphs)`, chặn trong `[1, MAX_PRESPLIT_PARTS]` và giới hạn theo ngân sách còn lại của chương (`requestBudget`).
- **Rationale**: Chương truyện thông thường 20–65 đoạn vẫn chỉ tốn 1 lượt gọi (không tăng chi phí request), trong khi chương 139 đoạn tách thành 3 phần (~46 đoạn/phần) và chương 246 đoạn tách thành 4 phần (~61 đoạn/phần), giữ mỗi lượt trong vùng mô hình nhẹ bám neo 1-1 ổn định và chừa ngân sách cho GĐ2 + GĐ3 QA.
- **Alternatives considered**:
  - *Chỉ hạ ngưỡng token*: Loại vì các dòng cảm thán 1–3 chữ rất ít token nhưng vẫn có 200+ thẻ neo khiến AI lệch ranh giới.
  - *Chia cứng 2 phần*: Loại vì chương 246 đoạn chia đôi vẫn còn 123 đoạn/phần và chương mục lục 600 dòng vẫn vượt ngưỡng.

### 2.2. Giải mã thẻ neo có trang trí Markdown & thẻ nội dòng đơn điệu tăng dần, kèm làm sạch cuối cùng
- **Decision**: Mở rộng `parseAnchoredParagraphs` (`src/services/translation/paragraphAnchor.ts`) để khớp:
  1. Thẻ ở đầu dòng có bọc ký tự trang trí Markdown (`*<<P89>>`, `**<<P89>>**`, `- <<P89>>`, `• <<P89>>`).
  2. Thẻ nội dòng nằm ngay sau dấu kết câu (`[.!?;:…"”'»」』)]`) **chỉ khi** chỉ số tăng đơn điệu nghiêm ngặt (`parsedNum > lastMatchedOneBasedIndex && parsedNum <= expectedCount`).
  Đồng thời mở rộng `stripParagraphAnchors` gỡ cả ký tự trang trí dính sát thẻ (`*`/`**`/`_`), và gọi như bất biến cuối cùng trên đường lưu kết quả của `rawTranslation.ts` và `polishTranslation.ts`.
- **Rationale**: Xử lý đúng lỗi `*<<P89>>` thực tế mà vẫn bảo toàn tuyệt đối test tương thích ngược trong `paragraphAnchor.test.ts` (chuỗi game/hệ thống `<<P3>> ... nhập mã <<P2>> vào bảng điều khiển <<P99>>.`).
- **Alternatives considered**:
  - *Khớp mọi `<<Pk>>` bất kể vị trí*: Loại vì làm gãy văn bản truyện hệ thống/game có token `<<P2>>` giữa câu.
  - *Chỉ xóa chuỗi bằng regex mà không tách đoạn*: Loại vì gộp nhầm nội dung đoạn 89 vào đoạn 88.

### 2.3. Co giãn ngưỡng sửa phẫu thuật cục bộ & dung sai sai lệch nhỏ theo quy mô đoạn
- **Decision**:
  - GĐ1 `missing_anchor` surgical cap: `Math.min(8, Math.max(3, Math.floor(expectedCount * 0.08)))`.
  - GĐ1 `leftover_han` surgical cap: `Math.min(8, Math.max(4, Math.floor(expectedCount * 0.12)))`.
  - GĐ1 `canTolerateMinorVariance`: tối đa `Math.min(8, Math.floor(srcCount * 0.08))` khi đã thỏa đủ `hasTitlePreserved`, `minHealthyLength`, và `countChineseCharacters(finalRawTranslation) === 0`.
  - GĐ2 hoàn tác tất định thiếu neo (`0` API call): `Math.min(12, Math.max(3, Math.floor(expectedCount * 0.12)))` kèm giới hạn tỷ lệ `<= 0.25`.
- **Rationale**: Chương 200 đoạn nếu gộp nhẹ 4–5 dòng cảm thán 1 chữ không nên bị hủy toàn bộ nhánh sạch để chia đệ quy tốn 10+ request.
- **Alternatives considered**:
  - *Bỏ hẳn `validateStrictStructureParity`*: Loại vì làm mất đảm bảo cấu trúc 1-1 vốn là yêu cầu cốt lõi của ứng dụng.

### 2.4. Phục hồi lỗi `PARSE_FAILED` JSON & cấp `maxOutputTokens` hợp lý cho model Gemini 2.5+/3.x+ chưa đăng ký
- **Decision**:
  - Trong `classifyTranslationOutcome` (`src/services/translation/translationValidation.ts`): phân loại `'Không thể phân tích dữ liệu JSON trả về từ AI'` / `'JSON_PARSE_FAILED'` là `RETRYABLE`, `canSplitRetry: true`, `failureCause: 'malformed_format'`. Giữ nguyên `'không thỏa mãn cấu trúc yêu cầu'` / `'SCHEMA_INVALID'` là `TERMINAL`, `canSplitRetry: false` (bảo toàn 100% `structuredFallback.test.ts`).
  - Trong `resolveMaxOutputTokens` (`src/services/gemini/geminiRequestBuilder.ts`): nhận diện model Gemini `2.5+` / `3.x+` chưa có trong `AVAILABLE_MODELS` (như `gemini-3.5-flash-lite`) sau `normalizeModelName` bằng mẫu `/^gemini-(?:2\.5|[3-9](?:\.\d+)?)-/i` và cấp `REQUEST_EFFICIENCY_CONFIG.THINKING_MODEL_MAX_OUTPUT_TOKENS` (`16384`).
- **Rationale**: Tránh cắt ngang JSON ở mức `8192` token trên model mới có reasoning/output dài và bảo đảm mọi lỗi cắt JSON đều được chia nhỏ cứu nguy an toàn trong ngân sách thay vì làm chết chương ngay lần đầu.
- **Alternatives considered**:
  - *Gộp chung `SCHEMA_INVALID` vào `canSplitRetry: true`*: Loại vì vi phạm contract bảo vệ schema của `structuredFallback.test.ts`.
  - *Hardcode riêng `gemini-3.5-flash-lite` vào `AVAILABLE_MODELS`*: Loại vì sẽ lại hụt ngay khi xuất hiện model `3.6`/`4.0` mới.

### 2.5. Dừng sớm GĐ2 lượt 2+ để bảo toàn ngân sách cho GĐ3 QA
- **Decision**: Thêm hằng `QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH: 1` trong `REQUEST_EFFICIENCY_CONFIG`. Trong `src/services/chapterTranslationService.ts`, trước mỗi lượt chuốt bổ sung `j >= 2` (khi lượt 1 đã hoàn tất sạch), ước tính số phần `estimatedParts` bằng `computePreSplitPartCount`; nếu `remainingRequests < estimatedParts + QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH`, ghi log dừng sớm, giữ nguyên bản sạch lượt 1, **không** đánh dấu `lastPolishIsPartial = true` hay `budgetSkippedStage = true`, và chuyển sang GĐ3 QA.
- **Rationale**: Ngăn kịch bản `第四章` nơi lượt 2 tiêu sạch ngân sách còn lại chỉ để cải thiện `6.7%` rồi làm đói GĐ3 QA.
- **Alternatives considered**:
  - *Tắt hẳn lượt chuốt thứ 2*: Loại vì các chương bình thường vẫn có lợi từ lượt 2 khi ngân sách dồi dào.

### 2.6. Phân biệt tiêu đề chương chính thức và chương lời tác giả/ngoại lệ không đánh số
- **Decision**: Trong `checkChapterTitleIntegrity` (`src/services/translation/translationValidation.ts`), đổi `expectsTitle` thành `expectsFormalTitle = Boolean(sourceTitle) || (Boolean(cleanMeta) && !isPlaceholderChapterTitle(cleanMeta) && isChapterTitleLine(cleanMeta))`.
  - Với chương chính thức/đánh số (`expectsFormalTitle === true`): giữ nguyên 100% quy tắc (phải có tiêu đề tiếng Việt, không chữ Hán, khớp số chương).
  - Với chương lời tác giả/ngoại lệ không đánh số (`求打赏！`, `请假`, `上架感言`): không ép tiền tố `"Chương <số>"`, chỉ kiểm tra dòng mở đầu không rỗng và không còn sót chữ Hán.
- **Rationale**: Giải quyết triệt để vòng lặp kẹt `"Cần người xem"` trên `求打赏！` mà không làm yếu bất kỳ kiểm tra tiêu đề nào của chương đánh số.
- **Alternatives considered**:
  - *Lập danh sách từ khóa cố định tiếng Trung*: Loại vì dễ bỏ sót tiêu đề lời tác giả sáng tạo như `莫慌，还有一章`, `爆不动了喵`.
