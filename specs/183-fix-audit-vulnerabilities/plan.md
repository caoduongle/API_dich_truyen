# Implementation Plan: Khắc phục các lỗ hổng bảo mật phụ thuộc (`parse5`, `protobufjs`, `semver`)

**Branch**: `183-fix-audit-vulnerabilities` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/183-fix-audit-vulnerabilities/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Cổng bảo mật CI (`npm audit --audit-level=high` trong `.github/workflows/ci.yml`) đang thất bại với mã thoát `1` do lỗ hổng mức cao `GHSA-wp8c-jm64-5g84` trên `parse5` (`7.0.0 - 8.1.0`), đi kèm 2 lỗ hổng mức trung bình đã có bản vá tương thích trên `protobufjs` (`<=7.6.5`: `GHSA-vr58-973w-rrxh`, `GHSA-85hq-9rm8-3w8q`) và `semver` (`6.0.0 - 6.3.1`: `GHSA-rfgr-cjwv-66j6`).

Khảo sát trực tiếp cây phụ thuộc bằng `npm ls parse5 protobufjs semver --all` và `package-lock.json` xác nhận mỗi gói chỉ có đúng **1** bản cài đặt ở tầng gốc `node_modules/` và tất cả gói cha đều khai báo dải caret tương thích cho phép nâng lên bản vá mà không cần sửa `package.json` hay gây breaking change:
- `node_modules/parse5@8.0.1` ← `jsdom@29.1.1` (`"parse5": "^8.0.1"`) → vá lên `>= 8.1.1`
- `node_modules/protobufjs@7.6.5` ← `@google/genai@2.8.0` (`"protobufjs": "^7.5.4"`) → vá lên `>= 7.6.6`
- `node_modules/semver@6.3.1` ← `@vitejs/plugin-react@5.2.0` → `@babel/core@7.29.7` & `@babel/helper-compilation-targets@7.29.7` (`"semver": "^6.3.1"`) → vá lên `>= 6.3.2`

Hướng giải quyết:
1. Chạy `npm audit fix` (tuyệt đối KHÔNG dùng `--force`) để cập nhật đồng bộ `package-lock.json` và `node_modules/` cho cả 3 phụ thuộc gián tiếp lên phiên bản đã vá trong cùng dải semver hiện hành; nếu một gói chưa được cập nhật tự động, dùng fallback `npm update parse5 protobufjs semver`.
2. Kiểm tra `git diff package.json` và `git diff package-lock.json` để xác nhận phạm vi cập nhật tối thiểu (không thêm dependency mới, không nâng cấp major phá vỡ tương thích, không đụng vào bất kỳ file nào trong `src/`).
3. Xác minh parity hoàn toàn với `.github/workflows/ci.yml`: `npm ls parse5 protobufjs semver --all`, `npm audit --audit-level=high`, `npm audit` (toàn bộ mức độ), `npm run lint`, `npm test`, và `npm run build`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, Node.js 24 (theo `.github/workflows/ci.yml`), React 19  
**Primary Dependencies**:
- `jsdom@29.1.1` (devDependency, kéo `parse5: ^8.0.1`, đang khóa `8.0.1`)
- `@google/genai@^2.4.0` (đang khóa `2.8.0`, kéo `protobufjs: ^7.5.4`, đang khóa `7.6.5`)
- `@vitejs/plugin-react@^5.0.4` (đang khóa `5.2.0` → `@babel/core@7.29.7` & `@babel/helper-compilation-targets@7.29.7`, kéo `semver: ^6.3.1`, đang khóa `6.3.1`)
- Không thêm dependency mới  
**Storage**: IndexedDB phía client (không liên quan và không thay đổi)  
**Testing**: Vitest `^4.1.12` + jsdom `29.1.1` (`npm test` → `vitest run`)  
**Target Platform**: Pure Client-Side SPA (trình duyệt web) + CI Linux (`ubuntu-latest`)  
**Project Type**: Web application (SPA frontend)  
**Performance Goals**: Không ảnh hưởng hiệu năng runtime trình duyệt hoặc tốc độ chạy test/build  
**Constraints**: Không chỉnh sửa mã nguồn trong `src/`, không chỉnh sửa `src/types.ts` hoặc `src/services/db.ts`, không hoàn tác thay đổi có sẵn của người dùng trong working tree, không dùng `npm audit fix --force`, giữ `package-lock.json` đồng bộ hoàn toàn cho `npm ci`  
**Scale/Scope**: 3 gói phụ thuộc gián tiếp (`node_modules/parse5`, `node_modules/protobufjs`, `node_modules/semver`) trong `package-lock.json`; `0` file mã nguồn trong `src/` bị chỉnh sửa  

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Kiểm tra theo `.specify/memory/constitution.md` (v2.0.0):

- **I. Strict Quality Gates & Verification (NON-NEGOTIABLE)**: PASS (theo kế hoạch) — `npm audit --audit-level=high`, `npm audit`, `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`) và `npm run build` (`tsc && vite build`) sẽ được chạy đầy đủ sau khi cập nhật lockfile; không xóa, bỏ qua hay làm yếu test nào.
- **II. Dependency Minimization & Existing Library Reuse**: PASS — Không thêm bất kỳ gói NPM mới nào; chỉ cập nhật 3 phụ thuộc gián tiếp hiện hữu sang bản vá tương thích.
- **III. Strict Concern Separation & MVC Domain Boundary Preservation**: PASS — Không chỉnh sửa bất kỳ file nào thuộc View (`src/components/`), Controller (`src/hooks/`) hay Model/Service (`src/services/`, `src/lib/`).
- **IV. Immutable Core Schemas & Storage Stability**: PASS — Không chỉnh sửa `src/types.ts`, `src/services/db.ts` hay bất kỳ nhãn giao diện tiếng Việt nào.
- **V. Atomic Commits & Documentation Synchronization**: PASS — Thay đổi kỹ thuật khu trú chặt vào `package-lock.json` (chỉ thêm `overrides` trong `package.json` nếu thực sự có ràng buộc khóa cứng ngoài dự kiến) cùng bộ tài liệu `specs/183-fix-audit-vulnerabilities/`.

**Re-check sau Phase 1 design**: PASS — Thiết kế bảo đảm 100% tuân thủ cả 5 nguyên tắc của Constitution.

## Project Structure

### Documentation (this feature)

```text
specs/183-fix-audit-vulnerabilities/
├── plan.md              # Kế hoạch triển khai (/speckit-plan)
├── research.md          # Phân tích cây phụ thuộc & chiến lược vá lỗi (Phase 0)
├── data-model.md        # Bảng trạng thái các bản ghi khóa phụ thuộc & rollback (Phase 1)
├── quickstart.md        # Kịch bản xác minh CI parity & quality gates (Phase 1)
└── tasks.md             # Danh sách tác vụ triển khai (/speckit-tasks - chưa tạo ở bước này)
```

### Source Code & Dependency Manifests (repository root)

```text
package.json             # Tham chiếu (giữ nguyên mặc định; các gói cha đã khai báo dải caret tương thích)
package-lock.json        # Cập nhật phiên bản đã vá cho node_modules/parse5, node_modules/protobufjs, node_modules/semver
.github/workflows/ci.yml # Tham chiếu parity cổng CI (npm ci -> npm audit --audit-level=high -> secret scan -> lint -> build -> test)
```

**Structure Decision**: Không thay đổi cấu trúc mã nguồn trong `src/`. Phạm vi chỉnh sửa chỉ nằm ở tệp khóa phụ thuộc `package-lock.json` (và đồng bộ `node_modules/` cục bộ). Bỏ qua thư mục `contracts/` vì tác vụ này không thay đổi API, giao diện người dùng hay contract module nào.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình.
