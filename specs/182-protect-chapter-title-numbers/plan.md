# Implementation Plan: Bảo vệ số thứ tự tiêu đề chương khỏi bị biến đổi sai thành số khác

**Branch**: `182-protect-chapter-title-numbers` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/182-protect-chapter-title-numbers/spec.md`

## Summary

Giải quyết triệt để lỗi các chương có hàng đơn vị là `7` (27, 37, 47, ..., 127) bị biến thành **"Chương mười bảy"** (và tổng quát cho mọi số chương / mọi mục từ điển thuần chữ số Hán) bằng kiến trúc bảo vệ 3 lớp dùng chung từ module lá `src/lib/chapterTitle.ts`:
1. **Bảo vệ từ điển kép (`src/lib/glossaryMatch.ts` + `src/hooks/useGlossaryApply.ts`)**: loại trừ tiền tố số thứ tự chương (`第...章/节/回/卷`, `Chương ...`) và chặn khớp con bên trong cụm số Hán liền kề lớn hơn đối với mọi mục thuần chữ số Hán (`isPureChineseNumeral`); hợp nhất `useGlossaryApply` sang `substituteGlossaryTermsSafely(..., { annotationStyle: 'plain' })`.
2. **Nhận diện đa hệ chữ số & khôi phục số chương trong pipeline (`src/lib/chapterTitle.ts`, `rawTranslation.ts`, `polishTranslation.ts`, `chapterTranslationService.ts`, `useWorkspaceState.ts`, `translationValidation.ts`, `targetedRepair.ts`)**: hỗ trợ số Ả Rập, Hán (giản/phồn/hoa), tiếng Việt, Hán-Việt và La Mã; phát hiện lỗi lệch số tất định (`mistranslation`) và tự sửa 0 API call mà vẫn bảo toàn phụ đề và `(Thượng)`/`(Trung)`/`(Hạ)`.
3. **Tự chữa khi xuất bản (`resolveExportChapterTitle` trong `src/lib/chapterTitle.ts`)**: các chương cũ đã lưu sai kiểu `"Chương mười bảy: ..."` tự động xuất đúng số chương nguyên tác (`"Chương 27: ..."`, `"Chương 37: ..."`, 0 chữ Hán).

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, React `^19.0.1`

**Primary Dependencies**: Vite `^6.4.6`, `opencc-js` `^1.3.1` (0 dependency mới)

**Storage**: IndexedDB (không thay đổi schema hay migration)

**Testing**: Vitest `^4.1.12` + `jsdom` `29.1.1`

**Target Platform**: Pure Client-Side SPA (trình duyệt desktop/mobile)

**Project Type**: Web application (Single Page Application)

**Performance Goals**: Phụ trội tính toán `<5ms` mỗi chương (thuần duyệt chuỗi & offset UTF-16 một lượt)

**Constraints**: Không thay đổi `src/types.ts` hay IndexedDB schema; không import chéo gây vòng phụ thuộc tròn giữa `chapterTitle.ts`, `text.ts` và `glossaryMatch.ts`; không biến đổi tiêu đề đặc biệt không đánh số hoặc phụ đề chứa tên riêng hợp lệ

**Scale/Scope**: 9 tệp production (tối giản, đúng ranh giới MVC) và 7 tệp test hiện có

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Nguyên tắc | Đánh giá trước Phase 0 | Đánh giá sau Phase 1 |
|---|---|---|
| **I. Strict Quality Gates & Verification** | PASS — Đã chốt đầy đủ test mục tiêu + `npm run lint`, `npm test`, `npm run build` | PASS — [quickstart.md](./quickstart.md) bao phủ mọi luồng & edge case |
| **II. Dependency Minimization & Reuse** | PASS — Tái sử dụng `chapterTitle.ts`, `substituteGlossaryTermsSafely`, không thêm package | PASS — 0 dependency mới; hợp nhất regex trùng ở `useGlossaryApply.ts` |
| **III. MVC Domain Boundary Preservation** | PASS — Logic thuần ở `src/lib/`, pipeline ở `src/services/`, điều phối ở `src/hooks/` | PASS — Không import ngược tầng; `chapterTitle.ts` giữ vai trò module lá |
| **IV. Immutable Core Schemas & Storage Stability** | PASS — Không sửa `src/types.ts` hay schema IndexedDB | PASS — Chỉ bổ sung helper in-memory và giá trị tùy chọn `'plain'` cho `annotationStyle` |
| **V. Atomic Commits & Documentation Sync** | PASS — Bám sát nguyên nhân gốc Feature 182, không chạm Feature 181 hay module ngoài | PASS — Tách bạch phạm vi rõ ràng, không mở rộng tính năng |

## Project Structure

### Documentation (this feature)

```text
specs/182-protect-chapter-title-numbers/
├── spec.md                                        # Feature specification (/speckit-specify)
├── checklists/
│   └── requirements.md                            # Quality checklist (16/16 pass)
├── plan.md                                        # This file (/speckit-plan)
├── research.md                                    # Phase 0 architectural decisions
├── data-model.md                                  # Phase 1 in-memory types & invariants
├── quickstart.md                                  # Phase 1 validation guide
└── contracts/
    └── chapter-title-number-protection.md         # Phase 1 function & pipeline contracts
```

### Source Code (repository root)

```text
src/
├── hooks/
│   ├── __tests__/
│   │   └── useGlossaryApply.test.ts                          # Test batch apply bảo vệ số chương & ranh giới số
│   ├── useGlossaryApply.ts                                   # Hợp nhất sang substituteGlossaryTermsSafely (plain)
│   └── useWorkspaceState.ts                                  # Gọi ensureChapterNumberMatchesSource khi dịch/chuốt thủ công
├── lib/
│   ├── __tests__/
│   │   ├── chapterTitle.test.ts                              # Test parse đa hệ số, prefix span, reconcile, export
│   │   └── glossaryMatch.test.ts                             # Test prefix exclusion & numeral boundary guard
│   ├── chapterTitle.ts                                       # SSoT: parse số Việt/La Mã/Hán, reconcile, export guard
│   └── glossaryMatch.ts                                      # Dual protection + annotationStyle: 'plain'
├── services/
│   ├── chapterTranslationService.ts                          # Gọi ensureChapterNumberMatchesSource sau Phase 1/2
│   └── translation/
│       ├── __tests__/
│       │   ├── chapterTranslationTitlePreservation.test.ts   # Test luồng dịch bảo toàn số chương khi có từ điển 十七
│       │   ├── targetedRepair.test.ts                        # Test tự sửa lệch số tiêu đề 0 API call
│       │   └── translationValidation.test.ts                 # Test phát hiện lệch số & 0 báo lỗi giả trên số chương
│       ├── polishTranslation.ts                              # Gọi ensureChapterNumberMatchesSource sau ensureChapterTitlePreserved
│       ├── rawTranslation.ts                                 # Gọi ensureChapterNumberMatchesSource sau separateChapterTitleAndBody
│       ├── targetedRepair.ts                                 # Sửa tất định lỗi lệch số tiêu đề (0 API call)
│       └── translationValidation.ts                          # Mở rộng checkChapterTitleIntegrity kiểm tra lệch số
└── utils/
    └── __tests__/
        └── exportFormatter.test.ts                           # Test xuất TXT/Web/Audio chữa số chương cũ bị sai
```

**Structure Decision**: Bám sát ranh giới Pure Client-Side SPA MVC sẵn có (`src/lib/` → `src/services/` → `src/hooks/`). Không tạo file production mới hay dependency mới.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình. Không bổ sung abstraction thừa ngoài nhu cầu thực tế.
