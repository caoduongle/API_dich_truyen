# Research: Nguyên nhân gốc & thiết kế phòng chống ghi đè phân đoạn khi chia đệ quy

**Feature**: `184-fix-recursive-split-overwrite` | **Date**: 2026-12-29

## 1. Phân tích nguyên nhân gốc trong mã nguồn hiện tại

Quét toàn bộ các đường chia nhỏ và hợp nhất văn bản (`src/lib/concurrency.ts`, `src/lib/text.ts`, `src/services/translation/bilingualSplit.ts`, `paragraphAnchor.ts`, `rawTranslation.ts`, `polishTranslation.ts`, `translationValidation.ts`, `useWorkspaceState.ts`) cho thấy lỗi ghép ra dạng `C, B, C` (từ `A, B, C`) và mất/đè phân đoạn phát sinh từ tổ hợp các lỗ hổng sau:

1. **Không có bất kỳ chốt kiểm tra ghi đè / lặp khối chéo nào tại điểm hợp nhất phân đoạn (`rawWithContentSplitDirect`, `polishWithContentSplitDirect`)**:
   - Cả nhánh pre-split lẫn nhánh rescue-split đều chỉ gọi `translatedChunks.join('\n\n')` mà không đối chiếu xem hai phân đoạn đầu ra có bị trùng lặp nguyên khối khi nguyên tác tương ứng hoàn toàn khác nhau hay không.
   - Đáng chú ý: với cây chia nhị phân lệch tầng (ví dụ tầng 1 tách thành `Left = [A, B]` và `Right = [C]`), nếu `Left` trả về `[C, B]` còn `Right` trả về `[C]`, độ tương đồng toàn chuỗi `"C\n\nB"` vs `"C"` chỉ ~`0.66`, nên một phép so sánh toàn chunk đơn giản sẽ bỏ lọt; bắt buộc phải kiểm tra **cả cấp chunk lẫn cấp khối đoạn văn (paragraph-block) xuyên giữa các phân đoạn đã ghép**.
2. **Bỏ qua kết quả `verifySourceCoverage` & lỗi ánh xạ biên khi tách**:
   - `rawTranslation.ts:477`, `rawTranslation.ts:683`, `polishTranslation.ts:380` gọi `verifySourceCoverage(...)` nhưng không đọc `report.isComplete` — lỗi rơi/lặp nguồn không bao giờ bị chặn.
   - `sliceRawSourceChunks` (`rawTranslation.ts:88–103`) khi `splitTextAdaptively` rơi xuống `splitLongParagraph` (tách 1 đoạn dài thành 2 nửa) gán toàn bộ `rawParas[0]` chưa tách cho nhánh 0 và `undefined` cho nhánh 1.
   - `SurgicalRawRecoveryError` (`rawTranslation.ts:585`) dùng `...(matchingRawPara ? { rawSourceText: matchingRawPara } : {})` khiến `paramsWithWaitTracking.rawSourceText` (toàn bộ chương!) bị rò vào lệnh dịch 1 đoạn đơn khi `matchingRawPara` là `undefined`.
   - `splitBilingualAdaptively` (`bilingualSplit.ts:107–202`) trong chế độ `maxTokensPerChunk` hoặc khi `rawParas.length < sourceParas.length` có thể tạo chunk với `rawText: ""` hoặc làm hụt phạm vi cho chunk cuối.
   - `splitLongParagraph` (`text.ts:950–1005`) chỉ hỗ trợ cố định 2 và 3 phần và chưa gọi `adjustSplitPointOutsideProtected` trên nhánh `>= 3` phần.
3. **Khoảng trống ngữ cảnh nối tiếp & neo đoạn `<<Pk>>`**:
   - Pre-split ở `rawTranslation.ts:499` truyền `previousSourceTail` cho nhánh `i > 0` nhưng không có `previousTranslationTail` → `stripDuplicatedContinuityOverlap` bên trong `callRawDirectCore` không bao giờ chạy; nếu AI dịch lại đoạn ngữ cảnh liền trước vào đầu nhánh `i`, bản ghép cuối bị lặp khối ngay tại ranh giới.
   - `parseAnchoredParagraphs` trả về `duplicateIndices`, nhưng cả `rawTranslation.ts` lẫn `polishTranslation.ts` đều không kiểm tra `duplicateIndices` và không kiểm tra hai thẻ neo khác nhau (`<<P1>>` vs `<<P3>>`) trả về cùng một nội dung `C`.
   - `polishTranslation.ts:207` tắt `validateStrictStructureParity` trên mọi nhánh đệ quy (`isRetry: true`).
4. **Rò kết quả trễ trên bàn dịch đơn chương (`useWorkspaceState.ts`)**:
   - `handleTranslateRaw` và `handlePolishTranslation` không truyền `AbortSignal` và không kiểm tra `requestSeq` khi đổi chương (`currentChapterId` đổi) hoặc bấm dịch lại, nên nhánh đệ quy kết thúc trễ của chương trước có thể ghi đè state của chương đang mở.

## 2. Quyết định thiết kế

### Decision 1: Tập trung kiểm tra toàn vẹn vào `src/services/translation/chunkMergeIntegrity.ts`
- **Decision**: Tạo một module thuần deterministic (0 API calls) phục vụ chung cho `rawTranslation.ts`, `polishTranslation.ts` và `translationValidation.ts`.
- **Rationale**:
  - Tiếng Trung không có khoảng trắng giữa các từ nên `calculateTextSimilarity` (tách theo `\s+`) không đo đúng độ tương đồng nguyên tác tiếng Trung. Module mới sẽ dùng **CJK character-bigram Dice similarity** cho nguồn tiếng Trung và **word-bigram Dice similarity** (tái dùng `calculateTextSimilarity`) cho bản dịch tiếng Việt.
  - Kiểm tra đồng thời 2 tầng: (a) toàn chunk `outputChunks[i]` vs `outputChunks[j]` và (b) các đoạn văn dài đủ ngưỡng (`>= 40` ký tự chuẩn hóa và `>= 8` từ tiếng Việt) giữa `outputChunks[i]` và `outputChunks[j]` đối chiếu với cửa sổ nguồn tương ứng.
  - Chỉ kết luận ghi đè/lặp khối bất thường khi `outputSimilarity >= 0.85` **VÀ** `sourceSimilarity < 0.55` (ngăn 100% báo lỗi giả với lời thoại ngắn lặp tự nhiên hoặc điệp khúc có sẵn trong nguyên tác).
  - Xếp hạng `suspectIndices` ưu tiên vị trí có dấu hiệu lệch nguồn (sai số đoạn, lệch tỷ lệ độ dài Trung→Việt bất thường, mất tiêu đề ở vị trí 0, hoặc thiếu thuật ngữ nguồn) để chỉ dịch/chuốt lại đúng nhánh hỏng.
- **Alternatives considered**:
  - *Dùng AI QA để phát hiện lặp đoạn sau khi xong cả chương*: Loại làm cơ chế chính vì tốn thêm API call, không chạy khi tắt AI QA, và không chặn được lỗi ngay lúc ghép đệ quy.
  - *Chỉ so sánh exact string equality giữa các chunk*: Loại vì AI có thể lặp nội dung `C` vào vị trí `A` với khác biệt nhỏ về dấu câu/từ nối (similarity 0.88–0.98) hoặc chỉ lặp 1 khối con bên trong cây nhị phân `[[C, B], C]`.

### Decision 2: Phục hồi cục bộ 1 lượt khi phát hiện ghi đè tại điểm hợp nhất
- **Decision**:
  - Ở `rawWithContentSplitDirect`: sau khi hợp nhất các nhánh theo đúng chỉ mục `0..N-1`, trước tiên khử chồng lấn ranh giới liền kề (`stripDuplicatedContinuityOverlap` dùng `translatedChunks[i - 1]` cho `translatedChunks[i]`), sau đó chạy `detectCrossChunkOverwrite`. Nếu phát hiện nhánh nghi ngờ `k`, chỉ gọi dịch lại tối đa 1 lần riêng nhánh `k` trong trạng thái cô lập hoàn toàn (`continuity: undefined`, bản sao params mới, `isRetry: true`). Nếu sau 1 lần phục hồi vẫn trùng lặp bất thường → ném lỗi `CHUNK_OVERWRITE_DETECTED` (không âm thầm lưu bản `C, B, C`).
  - Ở `polishWithContentSplitDirect`: chạy `detectCrossChunkOverwrite` sau hợp nhất; nếu phát hiện nhánh nghi ngờ `k`, chuốt lại 1 lần nhánh `k` với `continuity: undefined`; nếu vẫn trùng lặp bất thường → hoàn tác an toàn riêng nhánh `k` về `chunks[k].rawText` (đánh dấu `isPartial: true`) thay vì lưu đè `C, B, C`.
- **Rationale**: Tối thiểu hóa số lời gọi AI bổ sung (chỉ sửa đúng nhánh bị đè, giữ nguyên các nhánh anh em sạch) đồng thời đảm bảo tuyệt đối không âm thầm lưu bản hỏng.

### Decision 3: Cô lập nhánh & chống ghi đè kết quả trễ ở cả tầng concurrency lẫn Workspace Hook
- **Decision**:
  - `mapWithConcurrencyLimit` snapshot mảng `items` trước khi chạy và kiểm chứng mọi slot `0..len-1` đều được ghi đúng bởi worker mang chỉ mục tương ứng.
  - Mọi lời gọi đệ quy trong `rawTranslation.ts` và `polishTranslation.ts` truyền object params mới tách biệt (`rawSourceText` luôn gán tường minh, không để rò từ spread cha).
  - `useWorkspaceState.ts` gắn `AbortController` + `workspaceTranslationSeqRef` cho `handleTranslateRaw` và `handlePolishTranslation`, tự động abort khi đổi `currentChapterId` / `activeProject.id` / unmount hoặc khi bắt đầu yêu cầu mới.
- **Rationale**: Khép kín cả 3 bề mặt có thể gây ghi đè: trong một lượt gọi AI (anchor), giữa các nhánh đệ quy (split/merge/concurrency), và giữa các yêu cầu bất đồng bộ trên UI (chuyển chương/hủy).
