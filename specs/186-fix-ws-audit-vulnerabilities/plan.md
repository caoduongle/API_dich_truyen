# Implementation Plan: Khắc phục các lỗ hổng bảo mật mức cao trên thư viện phụ thuộc WebSocket (`ws`)

**Branch**: `186-fix-ws-audit-vulnerabilities` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/186-fix-ws-audit-vulnerabilities/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Cổng bảo mật CI (`npm audit --audit-level=high` trong `.github/workflows/ci.yml`) thất bại với mã thoát `1` do 1 gói phụ thuộc mức **high** là `ws` (`8.0.0 - 8.23.3`), bao gồm 4 cảnh báo DoS: `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, và `GHSA-25qv-j4h4-x525`.

Khảo sát trực tiếp cây phụ thuộc bằng `npm ls ws --all` và `package-lock.json` xác nhận chỉ có duy nhất **1** bản cài đặt `node_modules/ws@8.23.1` (`0` bản lồng nhau, `0` import trực tiếp trong `src/`), thuộc gói cha `@google/genai@2.8.0` với dải caret tương thích `"ws": "^8.18.0"` (`package-lock.json:980`).

Hướng giải quyết:
1. Chạy `npm audit fix` (tuyệt đối KHÔNG dùng `--force`) để nâng `node_modules/ws` trong `package-lock.json` và `node_modules/` cục bộ lên phiên bản đã vá (`>= 8.23.4`) thuộc dải `^8.18.0` mà không cần sửa `package.json`; nếu `npm audit fix` bỏ sót hoặc tạo biến động ngoài phạm vi, dùng fallback `npm update ws` (chỉ thêm `"overrides"` trong `package.json` nếu thực sự có ràng buộc khóa cứng `<= 8.23.3`).
2. Kiểm tra `git diff --stat package.json package-lock.json` để xác nhận thay đổi tối thiểu và không ảnh hưởng các thay đổi working tree đang có của Feature 185 hay bất kỳ file nào trong `src/`.
3. Xác minh parity đầy đủ với `.github/workflows/ci.yml` theo thứ tự tuần tự: `npm ls ws --all`, `npm audit --audit-level=high`, `npm audit`, `npm run lint`, `npm test`, và `npm run build`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, Node.js 24 (theo `.github/workflows/ci.yml`), React 19  
**Primary Dependencies**:
- `@google/genai@^2.4.0` (đang khóa `2.8.0`, kéo `ws: ^8.18.0`, đang khóa `8.23.1`)
- Không thêm dependency mới  
**Storage**: IndexedDB phía client (không liên quan và không thay đổi)  
**Testing**: Vitest `^4.1.12` + jsdom `29.1.1` (`npm test` → `vitest run`)  
**Target Platform**: Pure Client-Side SPA (trình duyệt web) + CI Linux (`ubuntu-latest`)  
**Project Type**: Web application (SPA frontend)  
**Performance Goals**: Không ảnh hưởng hiệu năng runtime trình duyệt hoặc tốc độ chạy test/build  
**Constraints**: Không chỉnh sửa mã nguồn trong `src/`, `src/types.ts`, hoặc `src/services/db.ts`; bảo toàn nguyên vẹn thay đổi chưa commit của Feature 185 trong working tree; không dùng `npm audit fix --force`; giữ `package-lock.json` đồng bộ hoàn toàn cho `npm ci`; trên Windows chạy `npm test` và `npm run build` tuần tự  
**Scale/Scope**: 1 gói phụ thuộc gián tiếp (`node_modules/ws`) trong `package-lock.json`; `0` file mã nguồn trong `src/` bị chỉnh sửa  

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Kiểm tra theo `.specify/memory/constitution.md` (v2.0.0):

- **I. Strict Quality Gates & Verification (NON-NEGOTIABLE)**: PASS (theo kế hoạch) — `npm audit --audit-level=high`, `npm audit`, `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`), và `npm run build` (`tsc && vite build`) sẽ được chạy đầy đủ tuần tự sau khi cập nhật lockfile; không xóa, bỏ qua hay làm yếu bất kỳ kiểm thử nào.
- **II. Dependency Minimization & Existing Library Reuse**: PASS — Không thêm bất kỳ gói NPM mới nào; chỉ nâng phụ thuộc gián tiếp hiện hữu `ws` lên bản vá tương thích.
- **III. Strict Concern Separation & MVC Domain Boundary Preservation**: PASS — Không chỉnh sửa bất kỳ file nào thuộc View (`src/components/`), Controller (`src/hooks/`), hay Model/Service (`src/services/`, `src/lib/`).
- **IV. Immutable Core Schemas & Storage Stability**: PASS — Không chỉnh sửa `src/types.ts`, `src/services/db.ts`, hay bất kỳ nhãn giao diện tiếng Việt nào.
- **V. Atomic Commits & Documentation Synchronization**: PASS — Thay đổi kỹ thuật khu trú chặt vào `package-lock.json` (chỉ chạm `package.json` nếu cần fallback `overrides`) cùng bộ tài liệu `specs/186-fix-ws-audit-vulnerabilities/`.

**Re-check sau Phase 1 design**: PASS — Thiết kế đáp ứng đầy đủ cả 5 nguyên tắc của Constitution.

## Project Structure

### Documentation (this feature)

```text
specs/186-fix-ws-audit-vulnerabilities/
├── spec.md              # Đặc tả yêu cầu (/speckit-specify)
├── checklists/
│   └── requirements.md  # Checklist chất lượng đặc tả (16/16 đạt)
├── plan.md              # Kế hoạch triển khai (/speckit-plan)
├── research.md          # Phân tích cây phụ thuộc & chiến lược vá lỗi (Phase 0)
├── data-model.md        # Bảng trạng thái bản ghi khóa phụ thuộc & rollback (Phase 1)
├── quickstart.md        # Kịch bản xác minh CI parity & quality gates (Phase 1)
└── tasks.md             # Danh sách tác vụ triển khai (/speckit-tasks - chưa tạo ở bước này)
```

### Source Code & Dependency Manifests (repository root)

```text
package.json             # Tham chiếu (giữ nguyên mặc định; @google/genai đã khai báo "ws": "^8.18.0")
package-lock.json        # Cập nhật phiên bản đã vá cho node_modules/ws (>= 8.23.4)
.github/workflows/ci.yml # Tham chiếu parity cổng CI (npm ci -> npm audit --audit-level=high -> secret scan -> lint -> build -> test)
```

**Structure Decision**: Không thay đổi cấu trúc mã nguồn trong `src/`. Phạm vi chỉnh sửa chỉ nằm ở tệp khóa phụ thuộc `package-lock.json` (và đồng bộ `node_modules/` cục bộ). Bỏ qua thư mục `contracts/` vì tác vụ này không thay đổi API, giao diện người dùng hay contract module nào.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình.
