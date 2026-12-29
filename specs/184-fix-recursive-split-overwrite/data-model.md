# Data Model: Bảo toàn phân đoạn & kiểm tra toàn vẹn hợp nhất đệ quy

**Feature**: `184-fix-recursive-split-overwrite` | **Date**: 2026-12-29

## 1. Application Data & Persistent Schemas

- Không có bất kỳ thay đổi nào đối với `src/types.ts`, `src/services/db.ts`, hay schema IndexedDB hiện hành.

## 2. In-Memory Runtime Structures (`src/services/translation/chunkMergeIntegrity.ts`)

### `ChunkOverwriteAnomaly`
Mô tả một cặp phân đoạn/khối bị ghi đè hoặc trùng lặp nguyên khối bất thường khi nguyên tác khác nhau:

| Field | Type | Description |
|---|---|---|
| `firstChunkIndex` | `number` | Chỉ mục phân đoạn thứ nhất (`0 <= firstChunkIndex < secondChunkIndex`) |
| `secondChunkIndex` | `number` | Chỉ mục phân đoạn thứ hai |
| `scope` | `'whole_chunk' \| 'paragraph_block'` | Trùng toàn bộ phân đoạn hay trùng một khối đoạn văn dài xuyên phân đoạn (ví dụ `[[C, B], C]`) |
| `outputSimilarity` | `number` | Độ tương đồng đầu ra tiếng Việt (`0..1`, ngưỡng phát hiện `>= 0.85`) |
| `sourceSimilarity` | `number` | Độ tương đồng nguyên tác tiếng Trung tương ứng (`0..1`, ngưỡng phân biệt `< 0.55`) |
| `primarySuspectIndex` | `number` | Chỉ mục phân đoạn nhiều khả năng bị ghi đè sai (ưu tiên nhánh lệch số đoạn/tỷ lệ độ dài/tiêu đề so với nguyên tác) |
| `suspectIndices` | `number[]` | Danh sách chỉ mục nghi ngờ theo thứ tự ưu tiên phục hồi |
| `matchedExcerpt` | `string` | Đoạn trích ngắn phục vụ log/QA (tối đa 160 ký tự) |

### `ChunkOverwriteDetectionResult`

| Field | Type | Description |
|---|---|---|
| `hasOverwrite` | `boolean` | `true` khi phát hiện ít nhất 1 bất thường ghi đè/trùng lặp nguyên khối |
| `anomalies` | `ChunkOverwriteAnomaly[]` | Danh sách các cặp bất thường phát hiện được |
| `suspectChunkIndices` | `number[]` | Tập chỉ mục phân đoạn cần xử lý phục hồi cục bộ (đã loại trùng, sắp xếp tăng dần) |

### `MergedBlockDuplicationAnomaly`
Dùng khi kiểm tra trên văn bản phẳng đã ghép (sau `parseAnchoredParagraphs` hoặc trong `runDeterministicTranslationChecks`):

| Field | Type | Description |
|---|---|---|
| `firstParagraphIndex` | `number` | Chỉ mục đoạn thứ nhất (`0-based`) |
| `secondParagraphIndex` | `number` | Chỉ mục đoạn thứ hai (`> firstParagraphIndex`) |
| `outputSimilarity` | `number` | Độ tương đồng 2 đoạn đầu ra (`>= 0.85`) |
| `sourceSimilarity` | `number` | Độ tương đồng 2 đoạn nguồn tương ứng (`< 0.55`) |
| `primarySuspectParagraphIndex` | `number` | Đoạn nghi ngờ bị ghi đè sai |

## 3. Invariants & Validation Rules

1. **Strict Partition Coverage**: Sau mọi thao tác `splitTextAdaptively` hoặc `splitBilingualAdaptively`, `verifySourceCoverage(originalText, sourceChunks).isComplete` PHẢI bằng `true` và mọi chunk đều không rỗng (`chunk.trim().length > 0`).
2. **Strict Index-Preserving Concurrency**: `mapWithConcurrencyLimit(items, limit, worker)` PHẢI trả về mảng có đúng độ dài `items.length`, trong đó `result[i]` chỉ đến từ `worker(snapshot[i], i)`, bất biến trước mọi thứ tự hoàn thành bất đồng bộ.
3. **Zero False-Positive Thresholds**:
   - Không kiểm tra trùng lặp trên khối/đoạn có độ dài chuẩn hóa `< 40` ký tự hoặc `< 8` từ tiếng Việt.
   - Không báo lỗi nếu nguyên tác tương ứng có độ tương đồng CJK bigram `>= 0.55`.
   - Không kiểm tra trên dòng tiêu đề hoặc dòng phân cách cảnh (`***`, `---`).
4. **Monotonic Workspace Guard**: Trong `useWorkspaceState.ts`, mọi phản hồi hoàn thành khi `seq !== workspaceTranslationSeqRef.current` hoặc `signal.aborted === true` PHẢI bị bỏ qua hoàn toàn.
