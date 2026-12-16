# Phase 1 Data Model: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Feature**: `179-chapter-title-preservation-export`
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/spec.md)
**Research**: [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/research.md)

---

## Nguyên tắc bảo toàn Schema & Storage

Theo **Constitution Principle IV (Immutable Core Schemas & Storage Stability)**:
- **Không thay đổi** các interface cốt lõi trong `src/types.ts` (`Chapter`, `ChapterMetadata`, `ChapterQaIssue`, `StoryProject`, `ChapterReviewEntry`).
- **Không thay đổi** schema IndexedDB trong `src/services/db.ts` và không cần migration dữ liệu cũ.
- Các kiểu dữ liệu bổ sung chỉ là kiểu mở rộng không phá vỡ tương thích ngược (additive optional fields hoặc runtime DTO/report) ở tầng `src/lib/`, `src/utils/` và `src/services/translation/`.

---

## Domain & Runtime Entities

### 1. `TitleResolutionSource` & `ResolvedExportTitle`

Biểu diễn kết quả phân giải tiêu đề tiếng Việt sạch (0% chữ Hán) khi chuẩn bị xuất bản TXT hoặc đăng web.

- **`TitleResolutionSource`**: `'translated_body' | 'chapter_metadata' | 'fallback_numbered'`
  - `'translated_body'`: lấy từ dòng tiêu đề đầu bản dịch (`polishedTranslation || rawTranslation`).
  - `'chapter_metadata'`: bản dịch không có dòng tiêu đề tiếng Việt hợp lệ, nhưng siêu dữ liệu `chapterTitle` đã là tiếng Việt sạch (0 chữ Hán).
  - `'fallback_numbered'`: cả bản dịch và siêu dữ liệu đều không cho tiêu đề tiếng Việt sạch, hệ thống tạo tiêu đề dự phòng sạch (ví dụ `Chương 2` từ `第二章 罪与罚`, hoặc `Lời mở đầu` từ `楔子`, hoặc `Chương <index>`).

- **`ResolvedExportTitle`**:
  - `formattedTitle: string` — Tiêu đề tiếng Việt cuối cùng, bắt buộc thỏa `countChineseCharacters(formattedTitle) === 0`.
  - `titleSource: TitleResolutionSource`
  - `usedFallbackTitle: boolean` — `true` khi `titleSource === 'fallback_numbered'`.
  - `extractedLineIndex: number | null` — Chỉ số dòng trong `rawLines` đã được trích xuất (để loại bỏ đúng dòng tiêu đề khỏi `cleanBody`, không xóa câu văn thân).

### 2. Mở rộng `WebExportResult` (Additive trên `src/utils/exportFormatter.ts`)

Giữ nguyên toàn bộ trường cũ (`formattedTitle`, `cleanBody`, `fullOutput`) và bổ sung các trường tùy chọn:
- `titleSource?: TitleResolutionSource`
- `usedFallbackTitle?: boolean`

### 3. `FallbackChapterNotice` & `ExportFileBuildReport`

Dùng bởi `buildExportFileContentWithReport` và `useExportFiles` để thông báo minh bạch khi có chương phải dùng tiêu đề dự phòng:

- **`FallbackChapterNotice`**:
  - `index: number` — Số thứ tự chương trong dự án (1-based).
  - `originalTitle: string` — Tên chương lưu trong dự án trước chuẩn hóa.
  - `fallbackTitle: string` — Tiêu đề tiếng Việt dự phòng đã dùng trong tệp xuất (vd: `Chương 2`).

- **`ExportFileBuildReport`**:
  - `content: string` — Chuỗi nội dung tệp `.txt` hoàn chỉnh (đúng chuẩn `web` hoặc `audio`).
  - `fallbackChapters: FallbackChapterNotice[]` — Danh sách chương trong tệp đã phát sinh tiêu đề dự phòng (rỗng nếu 100% chương đã có tiêu đề tiếng Việt sạch).

### 4. `SourceTitleInjectionResult`

Biểu diễn kết quả chuẩn bị ngữ cảnh nguồn trước khi dịch (`ensureSourceTextIncludesChapterTitle`):
- `effectiveSourceText: string` — Văn bản nguồn chắc chắn chứa dòng tiêu đề ở đầu nếu chương nguồn có tên chương cần dịch và thân chưa có.
- `injectedTitle: boolean` — `true` nếu đã chèn tạm thời tên chương vào đầu ngữ cảnh dịch.
- `sourceTitle: string | null` — Tên chương nguồn được xác định (nếu có).

### 5. `TitleDefectKind` & Biểu diễn trong `DirectQaCritiqueIssue`

Không thêm giá trị mới vào `QaIssueType` của `src/types.ts`. Hai dạng lỗi tiêu đề cục bộ ánh xạ trực tiếp lên cấu trúc `DirectQaCritiqueIssue` hiện có:

- **`missing_title`** (thiếu tiêu đề ở chương đã dịch khi nguồn có tiêu đề/tên chương hợp lệ):
  - `type: 'omission'`
  - `severity: 'critical'`
  - `paragraphIndex: 0`
  - `source: 'deterministic'`
  - `targetText`: đoạn đầu hiện tại của bản dịch (hoặc chuỗi rút gọn hiển thị bối cảnh đầu chương)
  - `description`: bắt đầu bằng tiền tố `[Tiêu đề chương] Thiếu tiêu đề chương tiếng Việt...`

- **`han_in_title`** (dòng đầu là tiêu đề nhưng còn chữ Hán):
  - `type: 'raw_leak'`
  - `severity: 'critical'`
  - `paragraphIndex: 0`
  - `source: 'deterministic'`
  - `targetText`: chính dòng tiêu đề đầu tiên còn chữ Hán
  - `description`: bắt đầu bằng tiền tố `[Tiêu đề chương] Tiêu đề chương còn sót ký tự chữ Hán...`

---

## State Transitions (Vòng đời Tiêu đề Chương)

```text
[Imported Chapter]
  ├─ sourceText có tiêu đề ở dòng 0 ──┐
  └─ sourceText thiếu tiêu đề,      ├─▶ [Translation Context Prep]
     chapter.title giữ tên Hán ─────┘     (ensureSourceTextIncludesChapterTitle)
                                                │
                                                ▼
                                     [Phase 1 Raw -> Phase 2 Polish]
                                       - separateChapterTitleAndBody
                                       - ensureChapterTitlePreserved
                                                │
                       ┌────────────────────────┴────────────────────────┐
                       ▼                                                 ▼
        [Clean Vietnamese Title at line 0]                [Legacy / Defective Title]
          (0 Han, separated by \n\n)                        (missing_title | han_in_title)
                       │                                                 │
                       │                                                 ▼
                       │                                   [QA + Review Queue ('local')]
                       │                                     └─ Title-Only Targeted Repair
                       │                                        (chỉ sửa/chèn dòng 0, giữ 100% thân)
                       │                                                 │
                       └────────────────────────┬────────────────────────┘
                                                ▼
                                     [Export TXT / Web Publish]
                                       1. Từ bản dịch (translated_body)
                                       2. Từ tên chương Việt sạch (chapter_metadata)
                                       3. Từ dự phòng 0-Hán (fallback_numbered + notice)
```

---

## Validation Rules & Invariants

1. **Bất biến xuất TXT / Web Publish (`FR-005`)**: `countChineseCharacters(result.formattedTitle) === 0` với mọi đầu vào (kể cả khi `translatedText` rỗng và `chapterTitle` hoàn toàn là chữ Hán).
2. **Bảo vệ nhận nhầm tiêu đề (`FR-007`)**: Dòng mở đầu quá dài (ngưỡng hợp lý > 160 ký tự) hoặc nằm trong ngoặc thoại trực tiếp hoặc là câu văn thông thường không được nhận nhầm là dòng tiêu đề để cắt khỏi `cleanBody`.
3. **Bảo vệ toàn vẹn thân bài khi sửa tiêu đề (`FR-010`)**: Khi `repairChapterCriticalIssuesDirect` thực hiện pha sửa riêng tiêu đề, mọi đoạn thân (ngoài tiêu đề) không có issue cục bộ khác phải giữ nguyên 100% từng ký tự; `missing_title` tuyệt đối không được đưa vào luồng viết lại đè đoạn văn số 0.
4. **Không nhân đôi tiêu đề (`FR-002`, `FR-007`)**: `cleanBody` không chứa dòng tiêu đề đã được trích lên `formattedTitle`; bản dịch sau `ensureChapterTitlePreserved` và `separateChapterTitleAndBody` không bao giờ lặp 2 dòng tiêu đề liên tiếp.
