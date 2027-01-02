# Data Model: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao (`187-stabilize-paragraph-structure-recovery`)

**Feature**: `187-stabilize-paragraph-structure-recovery` | **Date**: 2027-01-02

## 1. Application Schemas & Persistence

- **0 thay đổi** đối với `src/types.ts`, `src/services/db.ts`, hay lược đồ IndexedDB v5.
- **0 thay đổi** đối với định dạng JSON sao lưu/xuất hoặc trạng thái lưu trữ cục bộ hiện hữu.

## 2. Internal Configuration Extensions (`src/config/constants.ts`)

Các hằng số mới bổ sung vào `REQUEST_EFFICIENCY_CONFIG`:

| Constant | Value | Purpose |
|---|---|---|
| `FLASH_LITE_RAW_PRESPLIT_PARAGRAPHS` | `65` | Ngưỡng số đoạn tiền phân đoạn GĐ1 cho model `flash-lite` |
| `DEFAULT_RAW_PRESPLIT_PARAGRAPHS` | `100` | Ngưỡng số đoạn tiền phân đoạn GĐ1 cho model tiêu chuẩn |
| `FLASH_LITE_POLISH_PRESPLIT_PARAGRAPHS` | `65` | Ngưỡng số đoạn tiền phân đoạn GĐ2 cho model `flash-lite` |
| `DEFAULT_POLISH_PRESPLIT_PARAGRAPHS` | `100` | Ngưỡng số đoạn tiền phân đoạn GĐ2 cho model tiêu chuẩn |
| `MAX_PRESPLIT_PARTS` | `6` | Trần số phần tách trước tối đa cho chương mật độ cao / ngoại cỡ |
| `QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH` | `1` | Số request dự phòng tối thiểu cho GĐ3 QA trước khi cho phép chạy GĐ2 lượt 2+ |

## 3. In-Memory Types & Classification Shapes

- **`PreSplitThresholdResult`** (`src/services/translation/requestBudget.ts`):
  ```ts
  { source: number; raw?: number; maxParagraphs: number }
  ```
- **`PreSplitPartCountInput`** (`src/services/translation/requestBudget.ts`):
  ```ts
  {
    sourceText: string;
    rawText?: string;
    model?: string;
    stage: 'raw' | 'polish';
    maxBudgetAllowed?: number;
  }
  ```
- **Phân loại tiêu đề trong `checkChapterTitleIntegrity`** (`src/services/translation/translationValidation.ts`):
  - `formal_title` (`expectsFormalTitle === true`): tiêu đề có đánh số hoặc nhãn đặc biệt hợp lệ (`Chương N`, `Hồi N`, `Ngoại truyện`, `Mở đầu`, ...). Kiểm tra đầy đủ sự hiện diện, sạch chữ Hán, và khớp số chương.
  - `unnumbered_author_note` (`expectsFormalTitle === false`): tiêu đề lời tác giả/thông báo không đánh số (`求打赏！`, `请假`, ...). Không ép tiền tố `"Chương <số>"`; chỉ kiểm tra dòng mở đầu tồn tại và sạch chữ Hán.

## 4. Invariants & Rollback

- **Invariants**:
  - `computePreSplitPartCount(...)` luôn trả về số nguyên trong `[1, MAX_PRESPLIT_PARTS]` và không vượt `maxBudgetAllowed` (khi cung cấp và `>= 1`).
  - `stripParagraphAnchors(...)` phải xóa 100% token `<<P\d+>>` (kể cả ký tự markdown dính sát) trước khi kiểm định/lưu/xuất.
  - Lỗi `SCHEMA_INVALID` vẫn giữ `TERMINAL, canSplitRetry: false`.
- **Migration & Rollback**: Không cần migration dữ liệu. Hoàn tác thuần túy qua `git revert` các module service/config tương ứng.
