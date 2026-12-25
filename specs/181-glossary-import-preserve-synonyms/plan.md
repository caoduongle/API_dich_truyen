# Implementation Plan: Khắc phục nhập từ điển làm mất thuật ngữ đồng nghĩa, thống kê gây hiểu lầm và hiển thị nút xác nhận

**Branch**: `181-glossary-import-preserve-synonyms` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/181-glossary-import-preserve-synonyms/spec.md`

## Summary

Khắc phục đồng bộ 3 lỗi gốc rễ trong luồng nhập từ điển:
1. **Bảo toàn thuật ngữ đồng nghĩa khác chữ Hán (`400 → 396`)**: chuyển toàn bộ logic khử trùng và phát hiện xung đột nhập liệu sang định danh duy nhất theo khóa chữ Hán chuẩn hóa (`canonicalizeHan(text.trim()).replace(/\s+/g, '')`), loại bỏ việc coi 2 cụm chữ Hán khác nhau cùng nghĩa tiếng Việt là trùng lặp tại `src/services/glossaryIO.ts` và `src/hooks/useProjects.ts`; đồng thời phân hoạch chính xác `system_chinese` vs `file_duplicate` và lưu nguyên tử cho chế độ `append` + `overwrite` tại `src/hooks/useGlossaryState.ts`.
2. **Thống kê xem trước theo ngữ cảnh chế độ nhập**: cập nhật `ImportGuidelinesModal.tsx` để hiển thị số liệu động khớp giữa 3 thẻ thống kê trên cùng, mô tả thẻ chế độ và hộp cảnh báo (kèm lý do khi có dòng trùng nội bộ tệp/dòng bỏ qua), và vô hiệu hóa nút xác nhận khi 0 mục có thể áp dụng.
3. **Nút xác nhận nổi bật & độ tương phản đa giao diện**: nâng cấp `Button variant="danger"` trong `src/components/ui/Button.tsx` thành nút hành động phá hủy có nền nhấn mạnh (`bg-danger text-white`), chuyển `Badge tone="warning"` và các hộp cảnh báo/số liệu trong `ImportGuidelinesModal.tsx` sang hệ token ngữ nghĩa (`warning`, `danger`, `text-main`, `text-muted`) đã cân chỉnh sẵn cho cả 3 giao diện Dark, Light, và Sepia trong `src/index.css`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, React `^19.0.1`

**Primary Dependencies**: Vite `^6.4.6`, Tailwind CSS `^4.1.14` (`@tailwindcss/vite`), `opencc-js` `^1.3.1`, `lucide-react` `^0.546.0`, `clsx` `^2.1.1`, `tailwind-merge` `^3.6.0` (không thêm dependency mới)

**Storage**: IndexedDB (client-side single source of truth — **không thay đổi** schema hay migration)

**Testing**: Vitest `^4.1.12` + `jsdom` `29.1.1`

**Target Platform**: Pure Client-Side SPA (trình duyệt desktop/mobile, 3 theme `dark`, `light`, `sepia`)

**Project Type**: Web application (Single Page Application)

**Performance Goals**: Tính toán phân tích xung đột và xem trước nhập tệp `<50ms` cho từ điển `400–5.000` mục nhờ tra cứu `Map`/`Set` $O(N + M)$

**Constraints**: Không thay đổi `src/types.ts` hay IndexedDB schema; không thay đổi định dạng tệp xuất/nhập; giữ nguyên hàng chờ kiểm duyệt (`pendingGlossary`, `reviewQueue`) khi `replace_all`; tương thích ngược `ImportConflictItem['conflictKind']`

**Scale/Scope**: 6 tệp mã nguồn (`src/services/glossaryIO.ts`, `src/hooks/useGlossaryState.ts`, `src/hooks/useProjects.ts`, `src/components/glossary-manager/ImportGuidelinesModal.tsx`, `src/components/ui/Button.tsx`, `src/components/ui/Badge.tsx`) và 4 tệp test (3 cập nhật + 1 tệp test nhỏ tập trung cho `useProjects` glossary batch add)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Nguyên tắc | Đánh giá trước Phase 0 | Đánh giá sau Phase 1 |
|---|---|---|
| **I. Strict Quality Gates & Verification** | PASS — Đã xác định bộ test mục tiêu + `npm run lint`, `npm test`, `npm run build` | PASS — [quickstart.md](./quickstart.md) liệt kê đầy đủ lệnh kiểm tra tự động và thủ công; không xóa hay skip test |
| **II. Dependency Minimization & Reuse** | PASS — Không cài package mới, tái sử dụng `canonicalizeHan`, `Button`, `Badge`, token `src/index.css` | PASS — 0 dependency mới; tái sử dụng toàn bộ primitive sẵn có |
| **III. MVC Domain Boundary Preservation** | PASS — Logic khử trùng ở `services/glossaryIO.ts`, điều phối ở `hooks/`, hiển thị ở `components/` | PASS — Không import ngược tầng; `fileDuplicateCount` được tính tại service/hook thay vì UI |
| **IV. Immutable Core Schemas & Storage Stability** | PASS — Không sửa `src/types.ts` hay schema IndexedDB | PASS — Chỉ thêm 1 trường tùy chọn in-memory `fileDuplicateCount?: number` trên `GlossaryImportPreview` và giữ nguyên union `conflictKind` |
| **V. Atomic Commits & Documentation Sync** | PASS — Phạm vi gọn trong 1 lỗi gốc rễ nhập từ điển + hiển thị modal | PASS — Mọi thay đổi bám sát 3 User Stories; không mở rộng sang chuẩn hóa pinyin hay module khác |

## Project Structure

### Documentation (this feature)

```text
specs/181-glossary-import-preserve-synonyms/
├── spec.md                                # Feature specification (/speckit-specify)
├── checklists/
│   └── requirements.md                    # Specification quality checklist (16/16 pass)
├── plan.md                                # This file (/speckit-plan)
├── research.md                            # Phase 0 design decisions
├── data-model.md                          # Phase 1 entities, invariants & state flow
├── quickstart.md                          # Phase 1 validation guide
└── contracts/
    └── glossary-import-contract.md        # Phase 1 service, hook & UI contracts
```

### Source Code (repository root)

```text
src/
├── components/
│   ├── __tests__/
│   │   └── GlossaryManagerUI.test.tsx          # Test thống kê ngữ cảnh, vô hiệu hóa 0 mục, style nút danger
│   ├── glossary-manager/
│   │   └── ImportGuidelinesModal.tsx           # Thẻ thống kê động, giải thích lệch số, token tương phản đa theme
│   └── ui/
│       ├── Badge.tsx                           # Tone warning dùng token semantic đa theme
│       └── Button.tsx                          # Variant danger nền nhấn mạnh bg-danger text-white
├── hooks/
│   ├── __tests__/
│   │   ├── useGlossaryIO.test.ts               # Test replace_all giữ 4 cặp, append+overwrite nguyên tử
│   │   └── useProjectsGlossary.test.ts         # Test mới cho handleAddGlossaryItems/Item chỉ khử trùng chữ Hán
│   ├── useGlossaryState.ts                     # Gắn fileDuplicateCount, lưu nguyên tử append+overwrite
│   └── useProjects.ts                          # Bỏ chặn trùng nghĩa Việt, tối ưu Set O(N) theo canonical Han
└── services/
    ├── __tests__/
    │   └── glossaryIO.test.ts                  # Cập nhật test bỏ system_vietnamese, thêm test 4 cặp & phân hoạch
    └── glossaryIO.ts                           # Khử trùng thuần chữ Hán chuẩn hóa + seenFileCh + fileDuplicateCount
```

**Structure Decision**: Áp dụng trực tiếp cấu trúc Pure Client-Side SPA theo ranh giới MVC sẵn có của repository (`src/services/` → `src/hooks/` → `src/components/`). Không tạo layer, service hay abstraction mới ngoài phạm vi feature.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình. Không bổ sung abstraction hay dependency ngoài nhu cầu thực tế.
