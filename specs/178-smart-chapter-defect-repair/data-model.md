# Mô hình Dữ liệu (Data Model): Phân loại Lỗi Chương, Sửa Cục bộ & Danh sách Cần Rà Soát

**Feature**: `178-smart-chapter-defect-repair` | **Date**: 2026-12-16 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/spec.md)

## 1. Thực thể mới (trong `src/types.ts` và `src/services/translation/types.ts`)

### 1.1 `ChapterDefectSeverity`
Phân loại mức độ hư hỏng ở cấp độ chương:
- `'severe'`: Lỗi nghiêm trọng ở cấp chương, bắt buộc dịch lại toàn bộ chương.
- `'local'`: Lỗi cục bộ ở cấp đoạn, giữ nguyên các đoạn đạt chuẩn và sửa đúng các đoạn bị lỗi.
- `'clean'`: Không có lỗi nghiêm trọng hay tồn đọng cần rà soát.

### 1.2 `ChapterReviewStatus`
Trạng thái xử lý của một mục trong danh sách "Cần rà soát":
- `'pending_auto_repair'`: Chương lỗi cục bộ đang chờ được hệ thống tự động rà soát & sửa.
- `'needs_human_review'`: Chương lỗi cục bộ đã chạm giới hạn vòng sửa hoặc không có tiến triển, giữ lại để người dùng tự kiểm tra.
- `'severe_retranslate'`: Chương lỗi nghiêm trọng cần người dùng (hoặc hàng đợi dịch lại) dịch lại toàn bộ chương.

### 1.3 `DefectTypeCount`
Thống kê số lượng từng loại lỗi trong một chương:

| Trường | Kiểu | Mô tả |
|---|---|---|
| `type` | `QaIssueType \| 'partial_fallback' \| 'empty_output' \| 'execution_error'` | Mã loại lỗi chuẩn hóa |
| `count` | `number` | Số lượng lỗi thuộc loại này (nguyên dương `>= 1`) |
| `label` | `string` | Nhãn tiếng Việt ngắn gọn (ví dụ: `"thiếu đoạn"`, `"thừa đoạn"`, `"sót chữ Hán"`, `"thuật ngữ"`) |

### 1.4 `ChapterReviewEntry` (Chương cần rà soát)
Mỗi phần tử đại diện cho đúng 1 chương trong `StoryProject.reviewQueue`:

| Trường | Kiểu | Bắt buộc | Mô tả & Quy tắc kiểm tra |
|---|---|---|---|
| `chapterId` | `string` | Có | ID chương tương ứng trong `StoryProject.chapters` (duy nhất trong `reviewQueue`) |
| `chapterTitle` | `string` | Có | Tên hiển thị của chương tại thời điểm phát hiện |
| `severity` | `'severe' \| 'local'` | Có | Phân loại mức độ lỗi (không lưu `'clean'` trong danh sách) |
| `status` | `ChapterReviewStatus` | Có | `'severe'` luôn đi với `'severe_retranslate'`; `'local'` đi với `'pending_auto_repair'` hoặc `'needs_human_review'` |
| `defectSummary` | `string` | Có | Chuỗi tóm tắt dễ đọc (ví dụ: `"1 thiếu đoạn, 2 sót chữ Hán"`) |
| `defectCounts` | `DefectTypeCount[]` | Có | Mảng thống kê từng loại lỗi kèm số lượng |
| `affectedParagraphIndices` | `number[]` | Có | Danh sách chỉ số đoạn lỗi (0-based, sắp xếp tăng dần, không trùng lặp) |
| `firstTargetSnippet` | `string` | Không | Đoạn trích văn bản mục tiêu hỗ trợ nhảy nhanh tới vị trí lỗi trong Bàn Dịch |
| `unresolvedCriticalCount` | `number` | Có | Tổng số vấn đề nghiêm trọng chưa sửa (`>= 0`) |
| `detectedAt` | `string` | Có | Dấu thời gian ISO-8601 khi phát hiện lần đầu |
| `updatedAt` | `string` | Có | Dấu thời gian ISO-8601 cập nhật gần nhất |
| `contentFingerprint` | `string` | Có | Dấu vân tay FNV-1a của `sourceText + '\0' + effectiveTranslation` để phát hiện sửa tay |
| `autoRepairAttempts` | `number` | Có | Tổng số lượt tự động rà soát & sửa đã thực thi (`>= 0`) |
| `lastFailureReason` | `string` | Không | Lý do tồn đọng khi chuyển sang `'needs_human_review'` hoặc khi gặp lỗi gọi dịch |

### 1.5 `ChapterDefectClassification` (Kết quả đánh giá của `classifyChapterDefect`)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `severity` | `ChapterDefectSeverity` | `'severe' \| 'local' \| 'clean'` |
| `severeReasons` | `string[]` | Lý do kích hoạt mức `'severe'` (rỗng nếu không phải `'severe'`) |
| `localIssues` | `DirectQaCritiqueIssue[]` | Danh sách các lỗi cấp đoạn còn hiệu lực (chưa sửa) |
| `affectedParagraphIndices` | `number[]` | Chỉ số các đoạn bị ảnh hưởng (0-based, duy nhất, tăng dần) |
| `defectCounts` | `DefectTypeCount[]` | Bảng đếm theo từng loại lỗi |
| `defectSummary` | `string` | Chuỗi tóm tắt tiếng Việt |
| `sourceParagraphCount` | `number` | Tổng số đoạn của văn bản gốc |
| `translatedParagraphCount` | `number` | Tổng số đoạn của bản dịch khả dụng |
| `affectedRatio` | `number` | Tỷ lệ đoạn bị ảnh hưởng trong `[0, 1]` |

### 1.6 `AutoReviewRoundResult` & `ChapterAutoReviewOutcome`

- **`AutoReviewRoundResult`** (kết quả 1 vòng rà soát & sửa):
  - `round: number` (1-based)
  - `repairedParagraphIndices: number[]`
  - `rejectedParagraphIndices: number[]`
  - `recoveredOmissionCount: number`
  - `removedAdditionCount: number`
  - `remainingCriticalCount: number`
  - `progressed: boolean` (`true` khi số lỗi giảm hoặc có ít nhất 1 đoạn được sửa/khôi phục/gỡ thành công)
  - `rejectionReasons?: Record<number, string>`
- **`ChapterAutoReviewOutcome`** (kết quả tổng hợp cho 1 chương qua tối đa `maxRounds` vòng):
  - `chapterId: string`
  - `finalStatus: 'resolved' | 'needs_human_review' | 'severe_retranslate' | 'aborted' | 'quota_exhausted'`
  - `roundsExecuted: number`
  - `totalRepairedSegments: number`
  - `remainingCriticalCount: number`
  - `reason?: string`
  - `updatedChapter?: Chapter`
  - `updatedReviewEntry?: ChapterReviewEntry | null` (`null` khi đã `'resolved'`)
  - `lastKeyIndex: number`

## 2. Mở rộng Bổ sung (Additive) lên Thực thể Hiện có

Không thay đổi `DB_VERSION` trong `src/services/db.ts` và không sửa đổi phá vỡ schema hiện có:

1. **`StoryProject` (`src/types.ts`)**:
   - Bổ sung `reviewQueue?: ChapterReviewEntry[];`
   - Bảo toàn `translationQueueState.failedIds` chỉ chứa ID các chương phân loại `'severe'`.
2. **`BundleProjectData` (`src/types/googleDriveSync.ts` & `src/services/google-drive/driveBundleSync.ts`)**:
   - Bổ sung `reviewQueue?: ChapterReviewEntry[];` để sao lưu/khôi phục nguyên vẹn qua Google Drive Bundle.
3. **`OpenInTranslatorOptions` và `HighlightIntent` (`src/types/audit.ts`)**:
   - Đổi `HighlightIntent.snippet?: string` thành optional và bổ sung `paragraphIndex?: number;` trên cả `OpenInTranslatorOptions` lẫn `HighlightIntent` để Bàn Dịch định vị được cả khi không có `snippet` (ví dụ trường hợp thiếu đoạn hoặc đoạn trích không khớp chuỗi).
4. **`SingleChapterResult` (`src/services/chapterTranslationService.ts`)**:
   - Bổ sung `defectSeverity?: ChapterDefectSeverity;` và `reviewEntry?: ChapterReviewEntry | null;`.
5. **`TargetedParagraphRepairResult` (`src/services/translation/targetedRepair.ts`)**:
   - Bổ sung `removedAdditionCount?: number;` khi loại bỏ thành công đoạn thừa.

## 3. Quy tắc Kiểm tra Hợp lệ & Tương thích Ngược

- **Ngưỡng phân loại `severe` (`FR-002`)**:
  - `executionError` hoặc không có bản dịch dùng được → `severe`.
  - Bản dịch cuối rỗng hoặc `sourceParagraphCount > 0 && translatedParagraphCount / sourceParagraphCount < 0.1` → `severe`.
  - `affectedRatio >= 0.5` (do sót chữ Hán, thiếu đoạn/thiếu dịch, hoặc phiên âm dự phòng trên `>= 50%` số đoạn) → `severe`.
  - Luôn ưu tiên `'severe'` nếu đồng thời thỏa mãn cả điều kiện `'severe'` và `'local'`.
- **Tính duy nhất, bảo vệ dữ liệu & dọn sạch**:
  - Mỗi `chapterId` xuất hiện tối đa 1 lần trong `StoryProject.reviewQueue`.
  - Chương có `status === 'not_started'` (chưa từng dịch hoặc vừa bị reset) không được phân loại lỗi vào `reviewQueue`.
  - Khi chương chuyển sang `'clean'`, bị xóa (`handleDeleteChapterHistory`) hoặc bị reset (`handleResetChapters`), mục tương ứng phải bị loại bỏ khỏi cả `reviewQueue` lẫn `translationQueueState.failedIds`.
  - Khi nạp dự án (`useProjects`), hợp nhất Drive Bundle (`driveBundleSync`) hoặc nhập sao lưu JSON (`ProjectList`), dữ liệu đầu vào phải qua `sanitizeReviewQueue` để xác thực kiểu, enum hợp lệ, giới hạn chuỗi và loại bỏ các `chapterId` mồ côi không tồn tại trong `StoryProject.chapters`.
- **Tái tạo từ dự án cũ (`FR-015`)**:
  - Khi `project.reviewQueue === undefined`, thực hiện khởi tạo nhanh đồng bộ từ `translationQueueState?.failedIds` và hydrate bất đồng bộ 1 lần từ `CHAPTERS_STORE` thông qua `getChaptersByProjectFromDB(projectId)` để đọc `qaIssues` trên bản ghi `Chapter` đầy đủ (vì `ChapterMetadata` không giữ `qaIssues`), sau đó lưu `reviewQueue` (kể cả `[]`) xuống dự án.

## 4. Sơ đồ Chuyển Trạng thái (State Transitions)

```mermaid
stateDiagram-v2
    [*] --> Clean: "Khởi tạo / Không có lỗi"
    Clean --> SevereRetranslate: "Lỗi cấp chương (<10% hoặc >=50% lỗi hoặc thất bại)"
    Clean --> PendingAutoRepair: "Phát hiện lỗi cục bộ (<50% đoạn lỗi)"

    SevereRetranslate --> Clean: "Dịch lại toàn chương sạch lỗi"
    SevereRetranslate --> PendingAutoRepair: "Dịch lại đạt khung, còn lỗi cục bộ"
    SevereRetranslate --> SevereRetranslate: "Dịch lại vẫn lỗi nghiêm trọng"

    PendingAutoRepair --> Clean: "Sửa cục bộ / sửa tay sạch lỗi"
    PendingAutoRepair --> NeedsHumanReview: "Chạm maxRounds hoặc vòng sửa không tiến triển"
    PendingAutoRepair --> SevereRetranslate: "Kiểm tra lại phát hiện hỏng nặng"

    NeedsHumanReview --> PendingAutoRepair: "Người dùng sửa tay/gốc nhưng vẫn còn lỗi cục bộ"
    NeedsHumanReview --> Clean: "Người dùng sửa tay sạch lỗi"
```
