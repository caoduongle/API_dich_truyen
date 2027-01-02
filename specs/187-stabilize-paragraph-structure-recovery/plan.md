# Implementation Plan: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao, phục hồi lỗi định dạng đầu ra, tối ưu phân bổ lượt chuốt văn và chuẩn hóa kiểm tra tiêu đề ngoại lệ

**Branch**: `187-stabilize-paragraph-structure-recovery` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/187-stabilize-paragraph-structure-recovery/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Phân tích nhật ký thực tế 10 chương *Nhà Sách Nửa Đêm* (`DAT_AUTO_Nhà_Sách_Nửa_Đêm_20270102_backup.json`) chỉ ra 5 điểm gãy chính trong pipeline dịch thuật khi chạy mô hình nhẹ tốc độ cao (`gemini-3.5-flash-lite`): tiền phân đoạn chỉ nhìn token (bỏ qua mật độ 130–250 dòng ngắn), `parseAnchoredParagraphs` bỏ sót thẻ bọc Markdown/nội dòng (`*<<P89>>`), lỗi parse JSON bị đánh `TERMINAL` khiến chương mục lục ngoại cỡ chết ngay lần đầu (kèm `resolveMaxOutputTokens` rơi về `8192` token cho model chưa đăng ký), lượt GĐ2 thứ 2 tiêu cạn ngân sách của GĐ3 QA, và `checkChapterTitleIntegrity` báo lỗi giả `"Thiếu tiêu đề chương tiếng Việt"` trên chương lời tác giả không đánh số (`求打赏！`).

Kế hoạch thực hiện 6 chỉnh sửa khu trú ở tầng service/config (chi tiết trong [research.md](./research.md) và [contracts/paragraph-structure-recovery.md](./contracts/paragraph-structure-recovery.md)):
1. Tiền phân đoạn theo mật độ đoạn (`65` đoạn `flash-lite`, `100` mặc định, tối đa `6` phần) qua `computePreSplitPartCount` ở cả GĐ1 & GĐ2.
2. Mở rộng `parseAnchoredParagraphs` (nhận thẻ bọc Markdown đầu dòng + thẻ nội dòng sau dấu kết câu tăng đơn điệu nghiêm ngặt) và làm sạch cuối bằng `stripParagraphAnchors`.
3. Co giãn ngưỡng sửa phẫu thuật cục bộ (`missing_anchor`, `leftover_han`), `canTolerateMinorVariance` (GĐ1) và hoàn tác tất định `0` API call (GĐ2) theo quy mô đoạn.
4. Xếp lỗi parse JSON cắt ngang vào nhóm `canSplitRetry: true` (`failureCause: 'malformed_format'`, giữ nguyên `SCHEMA_INVALID` là `TERMINAL`) và cấp `16384` `maxOutputTokens` cho Gemini `2.5+`/`3.x+` chưa đăng ký.
5. Thêm guard bảo lưu ngân sách GĐ3 QA trước lượt GĐ2 `j >= 2` trong `chapterTranslationService.ts`.
6. Tách biệt kiểm tra tiêu đề chương chính thức/đánh số và lời tác giả không đánh số trong `checkChapterTitleIntegrity`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, React 19, Vite `6.4.6`  
**Primary Dependencies**: Không thêm dependency mới (tái sử dụng toàn bộ tầng `src/services/translation/`, `src/services/gemini/`, `src/config/constants.ts`)  
**Storage**: IndexedDB v5 (không thay đổi schema hay dữ liệu lưu trữ)  
**Testing**: Vitest `^4.1.12` + jsdom `29.1.1` (`npm test` → `vitest run`)  
**Target Platform**: Pure Client-Side SPA (trình duyệt web)  
**Project Type**: Web application (SPA frontend)  
**Performance Goals**: Không tăng chi phí request cho chương thông thường (`20–65` đoạn); giảm chia đệ quy sâu GĐ1 trên chương mật độ đoạn cao (`130–250` đoạn) xuống `< 15%`  
**Constraints**: Không sửa `src/types.ts`, `src/services/db.ts`, `package.json`, `package-lock.json`, hay UI copy; bảo toàn 100% test hiện có (đặc biệt `paragraphAnchor.test.ts` game token & `structuredFallback.test.ts` `SCHEMA_INVALID`); trên Windows chạy `npm test` và `npm run build` tuần tự  
**Scale/Scope**: `7` module production tầng config/service + `5` tệp kiểm thử đơn vị/hồi quy hiện hữu  

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Kiểm tra theo `.specify/memory/constitution.md` (v2.0.0):

- **I. Strict Quality Gates & Verification (NON-NEGOTIABLE)**: PASS (theo kế hoạch) — chạy đầy đủ `npm run lint`, `npm test`, và `npm run build` cùng các bài test hồi quy mới; không xóa, bỏ qua hay làm yếu assertion nào.
- **II. Dependency Minimization & Existing Library Reuse**: PASS — `0` thư viện NPM mới; tái sử dụng `splitTextAdaptively`, `splitBilingualAdaptively`, `estimateTokenCount`, `isChapterTitleLine`, `paragraphAnchor`.
- **III. Strict Concern Separation & MVC Domain Boundary Preservation**: PASS — chỉ sửa tầng Model/Service (`src/config/`, `src/services/gemini/`, `src/services/translation/`, `src/services/chapterTranslationService.ts`); không chạm View hay Controller.
- **IV. Immutable Core Schemas & Storage Stability**: PASS — `src/types.ts`, `src/services/db.ts`, IndexedDB v5 và nhãn UI tiếng Việt giữ nguyên hoàn toàn.
- **V. Atomic Commits & Documentation Synchronization**: PASS — toàn bộ chỉnh sửa nằm gọn trong Feature `187-stabilize-paragraph-structure-recovery` kèm đầy đủ tài liệu `specs/187-stabilize-paragraph-structure-recovery/`.

**Re-check sau Phase 1 design**: PASS — Thiết kế đáp ứng đầy đủ cả 5 nguyên tắc.

## Project Structure

### Documentation (this feature)

```text
specs/187-stabilize-paragraph-structure-recovery/
├── spec.md                                   # Đặc tả yêu cầu (/speckit-specify)
├── checklists/
│   └── requirements.md                       # Checklist chất lượng đặc tả (16/16 đạt)
├── plan.md                                   # Kế hoạch triển khai (/speckit-plan)
├── research.md                               # Phân tích bằng chứng & quyết định kỹ thuật (Phase 0)
├── data-model.md                             # Hằng số nội bộ & kiểu phân loại bộ nhớ (Phase 1)
├── contracts/
│   └── paragraph-structure-recovery.md       # Hợp đồng module & bất biến tương thích (Phase 1)
├── quickstart.md                             # Kịch bản kiểm chứng mục tiêu & CI parity (Phase 1)
└── tasks.md                                  # Danh sách tác vụ triển khai (/speckit-tasks - chưa tạo)
```

### Source Code (affected files only)

```text
src/
├── config/
│   └── constants.ts                                      # Thêm ngưỡng đoạn, MAX_PRESPLIT_PARTS, QA_BUDGET_RESERVE
└── services/
    ├── chapterTranslationService.ts                      # Guard dừng sớm GĐ2 lượt 2+ bảo lưu ngân sách GĐ3 QA
    ├── gemini/
    │   ├── geminiRequestBuilder.ts                       # resolveMaxOutputTokens cho Gemini 2.5+/3.x+ chưa đăng ký
    │   └── __tests__/
    │       └── geminiRequestBuilder.test.ts              # Test regression output tokens
    └── translation/
        ├── requestBudget.ts                              # computePreSplitPartCount + maxParagraphs
        ├── paragraphAnchor.ts                            # Thẻ bọc Markdown, nội dòng tăng dần, strip sạch cuối
        ├── rawTranslation.ts                             # Tiền phân đoạn đa phần, co giãn surgical & minor variance
        ├── polishTranslation.ts                          # Tiền phân đoạn đa phần & snap-back thiếu neo co giãn
        ├── translationValidation.ts                      # PARSE_FAILED recoverable & phân biệt tiêu đề ngoại lệ
        └── __tests__/
            ├── paragraphAnchor.test.ts                   # Test *<<P89>>, **<<P90>>**, nội dòng & game token cũ
            ├── requestBudget.test.ts                     # Test đa phần theo mật độ đoạn & guard GĐ2 lượt 2+
            ├── translationValidation.test.ts             # Test PARSE_FAILED vs SCHEMA_INVALID & 求打赏！
            └── structuredFallback.test.ts                # Kiểm chứng bảo toàn tương thích SCHEMA_INVALID
```

**Structure Decision**: Mọi thay đổi đều đặt đúng trong cấu trúc Model/Service hiện có; không tạo file production mới ngoài các module hiện hữu.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình.
