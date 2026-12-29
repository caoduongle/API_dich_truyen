# Contract: Recursive Split Isolation & Chunk Merge Integrity

**Feature**: `184-fix-recursive-split-overwrite` | **Date**: 2026-12-29

## 1. Module `src/services/translation/chunkMergeIntegrity.ts`

### `assertSourceSplitCoverage(originalText: string, chunks: string[], stageLabel?: string): void`
- **Behavior**: Gọi `verifySourceCoverage(originalText, chunks)` và xác nhận `chunks.length > 0`, mọi chunk không rỗng và `report.isComplete === true`.
- **Failure**: Ném `Error('CHUNK_SPLIT_COVERAGE_ERROR: ...')` nếu phát hiện mất hoặc lặp ký tự nguồn khi phân tách.

### `calculateChineseBigramSimilarity(a: string, b: string): number`
- **Behavior**: Chuẩn hóa văn bản nguồn (loại bỏ khoảng trắng & dấu câu), tính hệ số Dice trên ký tự bigram (hoặc khớp trực tiếp nếu chuỗi chỉ có 1 ký tự), trả về giá trị trong `[0, 1]`.

### `detectCrossChunkOverwrite(params: { sourceChunks: string[]; outputChunks: string[]; glossary?: GlossaryItem[] }): ChunkOverwriteDetectionResult`
- **Input**: Mảng `sourceChunks` và `outputChunks` cùng độ dài (`>= 2`).
- **Behavior**:
  1. Kiểm tra toàn chunk cho mọi cặp `(i, j)` (`i < j`) khi cả hai `outputChunks` đạt ngưỡng tối thiểu (`>= 40` ký tự chuẩn hóa & `>= 8` từ) và cả hai đoạn nguồn đạt tối thiểu `MIN_SOURCE_CHARS = 12` ký tự chuẩn hóa.
  2. Kiểm tra chéo mức đoạn văn (paragraph-block) giữa các đoạn đủ ngưỡng của `outputChunks[i]` và `outputChunks[j]` đối chiếu với các đoạn nguồn tương ứng (`>= MIN_SOURCE_CHARS`) — bắt được cả trường hợp cây nhị phân lệch tầng như `Left = [C, B]`, `Right = [C]`.
  3. Chỉ kết luận bất thường khi `outputSimilarity >= 0.92`, `sourceSimilarity < 0.55`, và hai đoạn đầu ra không mang chuỗi số khác nhau (`hasDistinctNumericTokens`).
  4. Xếp hạng `primarySuspectIndex` dựa trên đối chiếu độ khớp với nguồn (số đoạn 1-1, tỷ lệ độ dài Trung→Việt hợp lệ `[1.3, 6.0]`, bảo toàn tiêu đề ở chunk 0, glossary alignment qua `scoreParagraphAlignment`).
- **Guarantee**: Thuần deterministic, 0 API call, không làm đột biến mảng đầu vào.

### `detectCrossBlockDuplicationInMergedText(sourceText: string, translatedText: string, glossary?: GlossaryItem[]): MergedBlockDuplicationAnomaly[]`
- **Behavior**: Khi số đoạn nguồn và đích cho phép gióng 1-1 (hoặc gần 1-1 cùng offset tiêu đề), phát hiện mọi cặp đoạn văn dài đủ ngưỡng (`>= 40` ký tự & `>= 8` từ) có đầu ra trùng lặp `>= 0.92`, không khác biệt chuỗi số, và đoạn nguồn tương ứng đủ dài (`>= 12` ký tự chuẩn hóa) nhưng khác biệt (`< 0.55`).
- **Use sites**:
  - `callRawDirectCore`: phát hiện `<<P1>> C / <<P2>> B / <<P3>> C` ngay trong một lượt gọi có neo → kích hoạt `SurgicalRawRecoveryError` (ở depth 0) hoặc ném `CHUNK_OVERWRITE_DETECTED`.
  - `callPolishDirectCore`: lọc bỏ các cặp đã lặp sẵn từ `rawTranslation` (`rawDupPairs`), chỉ xử lý cặp lặp mới phát sinh khi chuốt văn → hoàn tác cục bộ đúng đoạn nghi ngờ về bản thô `rawAnchorEncoding.sourceParagraphs[idx]` hoặc ném `CHUNK_OVERWRITE_DETECTED`.
  - `runDeterministicTranslationChecks` (`includeStructureParity: true`, kể cả khi `isPartialFallback: true`): phát ra issue `type: 'repetition'`, `severity: 'critical'`, `source: 'deterministic'` gắn `paragraphIndex` của đoạn bị ghi đè.

## 2. Error Classification Contract (`translationValidation.ts`)

- Mã lỗi `CHUNK_OVERWRITE_DETECTED` được nhận diện trong `classifyTranslationOutcome`:
  - `type: 'RETRYABLE'`
  - `isRetryable: true`
  - `canSplitRetry: true`
  - `isContentBlocked: false`

## 3. Concurrency & Splitter Contracts

- **`mapWithConcurrencyLimit(items, limit, worker)`** (`src/lib/concurrency.ts`):
  - Snapshot `items` trước khi chạy.
  - Bảo toàn tuyệt đối ánh xạ `result[i] === await worker(snapshot[i], i)` với mọi `limit >= 1` và mọi thứ tự hoàn thành thời gian.
- **`splitBilingualAdaptively`** (`src/services/translation/bilingualSplit.ts`):
  - Không bao giờ sinh chunk rỗng (`sourceText === ''` hoặc `rawText === ''`) khi cả `sourceText` và `rawText` đầu vào đều không rỗng.
  - Các khoảng `sourceParagraphRange` và `rawParagraphRange` tăng đơn điệu, liên tiếp và phủ 100% mảng đoạn gốc.
- **`splitLongParagraph`** (`src/lib/text.ts`):
  - Hỗ trợ `targetParts >= 2`, bảo vệ ngoặc `[...]` qua `adjustSplitPointOutsideProtected`, phủ 100% văn bản gốc.
- **`useWorkspaceState.ts`**:
  - `handleTranslateRaw` và `handlePolishTranslation` truyền `AbortSignal` xuống engine, hủy yêu cầu cũ khi gọi lại hoặc đổi chương/dự án, và bỏ qua mọi kết quả có `seq !== currentSeq || signal.aborted`.
