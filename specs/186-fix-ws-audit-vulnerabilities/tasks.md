---

description: "Task list for 186-fix-ws-audit-vulnerabilities implementation"
---

# Tasks: Khắc phục các lỗ hổng bảo mật mức cao trên thư viện phụ thuộc WebSocket (`ws`)

**Input**: Design documents from `/specs/186-fix-ws-audit-vulnerabilities/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `quickstart.md`

**Tests**: Không cần viết thêm unit test mới vì không sửa mã nguồn trong `src/`; kiểm chứng trực tiếp bằng đầy đủ các cổng chất lượng và CI parity (`npm ls ws --all`, `npm ci --dry-run`, `npm audit --audit-level=high`, `npm audit`, `npm run lint`, `npm test`, `npm run build`).

**Organization**: Các task được nhóm theo User Story đúng thứ tự ưu tiên (`US1` P1 → `US2` P1) và tích hợp đầy đủ 4 khuyến nghị rà soát trước triển khai:
1. Bổ sung kiểm chứng `npm ci --dry-run` (parity với `.github/workflows/ci.yml` cho `FR-003`/`SC-004`).
2. Soát diff đầy đủ (`git diff package.json package-lock.json`) để phát hiện churn ngoài phạm vi, xác minh registry/hash `sha512-` và `engines.node` cho Node 24.
3. Ghi nhận rõ ranh giới working tree với các thay đổi Feature 185 chưa commit (không gộp commit).
4. Ghi nhận ngữ cảnh kiến trúc SPA phía trình duyệt khi đánh giá rủi ro runtime của `ws`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể chạy song song (độc lập, không tranh chấp file hay tài nguyên)
- **[Story]**: Nhãn User Story tương ứng (`[US1]`, `[US2]`)
- Mọi task đều ghi rõ đường dẫn file cụ thể (`package.json`, `package-lock.json`, `.github/workflows/ci.yml`, `specs/186-fix-ws-audit-vulnerabilities/*`)

## Path Conventions

- Root dependency manifests & CI: `package.json`, `package-lock.json`, `.github/workflows/ci.yml`
- Feature docs: `specs/186-fix-ws-audit-vulnerabilities/`

---

## Phase 1: Setup (Baseline & Pre-Flight Dry-Run)

**Purpose**: Xác nhận baseline trước khi sửa và duyệt trước danh sách thay đổi từ registry để ngăn nâng cấp major ngoài phạm vi hoặc churn lockfile không mong muốn.

- [X] T001 Xác nhận baseline trong `package-lock.json` (`node_modules/ws@8.23.1` dưới `@google/genai@2.8.0` với dải `"ws": "^8.18.0"`), chạy `npm ls ws --all` và chạy `npm audit fix --dry-run` để xem trước phiên bản vá mục tiêu (`>= 8.23.4`) và bảo đảm không có nâng cấp major phá vỡ tương thích trước khi sửa `package-lock.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Không cần tạo hạ tầng mã nguồn mới cho bản vá phụ thuộc gián tiếp trong lockfile; ngay sau khi duyệt `T001`, triển khai trực tiếp User Story 1.

**Checkpoint**: Baseline và pre-flight dry-run đã được xác nhận — bắt đầu Phase 3.

---

## Phase 3: User Story 1 - Khắc phục triệt để 4 lỗ hổng từ chối dịch vụ mức cao trên thư viện WebSocket phụ thuộc để thông qua cổng kiểm tra bảo mật (Priority: P1) 🎯 MVP

**Goal**: Đưa 100% các bản sao của `ws` ra khỏi khoảng phiên bản bị ảnh hưởng `8.0.0 - 8.23.3` trong `package-lock.json` để loại bỏ cả 4 cảnh báo DoS mức cao (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) và vượt qua cổng `npm audit --audit-level=high`.

**Independent Test**: `npm ls ws --all` chỉ trả về phiên bản `>= 8.23.4` (`0` bản lồng nhau chưa vá) và `npm audit --audit-level=high` thoát mã `0` với `0` lỗ hổng `high`/`critical`.

### Implementation & Verification for User Story 1

- [X] T002 [US1] Chạy `npm audit fix` (tuyệt đối KHÔNG dùng `--force`) để cập nhật `package-lock.json` và đồng bộ `node_modules/ws` lên phiên bản vá `>= 8.23.4` (nếu `npm audit fix` bỏ sót `ws` hoặc gây churn ngoài phạm vi, hoàn tác churn và chạy `npm update ws`; chỉ thêm `"ws": ">=8.23.4"` vào mục `"overrides"` trong `package.json` — giữ nguyên `browserslist` & `qs` — rồi chạy `npm install --package-lock-only` và `npm ci` nếu xuất hiện ràng buộc khóa cứng `<= 8.23.3`)
- [X] T003 [US1] Soát **toàn bộ hunk diff** bằng `git diff package.json package-lock.json` để xác nhận `package.json` không có chỉnh sửa ngoài ý muốn, chỉ khối `node_modules/ws` thay đổi trong `package-lock.json` (0 gói không liên quan bị churn), URL `resolved` trỏ đúng `https://registry.npmjs.org/ws/-/ws-8.x.x.tgz`, có hash `integrity` chuẩn `sha512-`, và `engines.node` tương thích Node 24
- [X] T004 [US1] Chạy `npm ls ws --all`, `npm audit --audit-level=high`, và `npm audit` đối chiếu `package-lock.json` để xác nhận 100% bản sao `ws` đạt `>= 8.23.4` (0 bản lồng cũ), exit code `0` với `0` lỗ hổng `high`/`critical`, không phát sinh cảnh báo mức cao/nghiêm trọng mới, và cả 4 mã `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525` đã được loại bỏ hoàn toàn

**Checkpoint**: User Story 1 (MVP) hoàn tất — cổng bảo mật `npm audit --audit-level=high` đã thông suốt.

---

## Phase 4: User Story 2 - Bảo toàn ổn định toàn bộ cổng chất lượng và khả năng cài đặt tái lập sạch (Priority: P1)

**Goal**: Chứng minh đồng bộ `package.json` ↔ `package-lock.json` cho cài đặt sạch `npm ci` theo `.github/workflows/ci.yml` (`FR-003`, `SC-004`) và xác nhận toàn bộ cổng chất lượng dự án đạt 100% với 0 hồi quy (`FR-005`, `SC-003`).

**Independent Test**: `npm ci --dry-run`, `npm run lint`, `npm test`, và `npm run build` đều thoát mã `0` mà không xóa, bỏ qua hay làm yếu bất kỳ kiểm thử nào.

### Verification for User Story 2

- [X] T005 [US2] Chạy `npm ci --dry-run` đối chiếu `package.json` và `package-lock.json` theo đúng bước cài đặt sạch trong `.github/workflows/ci.yml` để xác nhận tệp khóa phụ thuộc hoàn toàn đồng bộ và tái lập được trên môi trường CI sạch (`FR-003`, `SC-004`)
- [X] T006 [US2] Chạy `npm run lint` (`tsc --noEmit`) theo `.github/workflows/ci.yml` và xác nhận thoát mã `0`
- [X] T007 [US2] Chạy `npm test` (`vitest run`) theo `.github/workflows/ci.yml` và xác nhận 100% test pass với `0` kiểm thử bị xóa, bỏ qua hay làm yếu
- [X] T008 [US2] Chạy `npm run build` (`tsc && vite build`, chạy tuần tự sau `T007` trên Windows) theo `.github/workflows/ci.yml` và xác nhận thoát mã `0`

**Checkpoint**: User Stories 1 và 2 hoàn tất — cài đặt sạch CI và toàn bộ cổng chất lượng đạt 100%.

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Rà soát ranh giới phạm vi cuối cùng, tách biệt thay đổi Feature 186 với Feature 185 trong working tree và cập nhật hồ sơ kiểm chứng.

- [X] T009 Rà soát `git status --short` và `git diff --stat` để xác nhận không sửa bất kỳ file nào trong `src/`, `src/types.ts`, hay `src/services/db.ts` và bảo toàn nguyên vẹn thay đổi chưa commit của Feature 185; đối chiếu kết quả thực tế với `specs/186-fix-ws-audit-vulnerabilities/quickstart.md` (ghi rõ kết quả `lint`/`test`/`build` chạy trên nền working tree có sẵn của Feature 185 và lưu ý ngữ cảnh runtime trình duyệt của `ws`), đồng thời đánh dấu hoàn thành `[X]` các mục trong `specs/186-fix-ws-audit-vulnerabilities/tasks.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Bắt đầu ngay (`T001`).
- **Phase 2 (Foundational)**: Không cần mã nguồn mới — mở khóa ngay sau `T001`.
- **Phase 3 (US1 - P1 🎯 MVP)**: Phụ thuộc `T001` (`T002` → `T003` → `T004`).
- **Phase 4 (US2 - P1)**: Phụ thuộc Phase 3 (`T004`) để kiểm chứng trên lockfile đã vá (`T005` → `T006` → `T007` → `T008`).
- **Phase 5 (Polish)**: Phụ thuộc Phase 4 (`T009`).

### User Story Dependencies

- **User Story 1 (P1)**: Độc lập sau `T001`; trực tiếp giải quyết lỗi CI `npm audit --audit-level=high`.
- **User Story 2 (P1)**: Kiểm chứng tái lập cài đặt sạch và toàn bộ cổng chất lượng trên kết quả đã vá từ `US1`.

### Parallel Opportunities

- Không đánh dấu `[P]` cho `T006`–`T008` vì trên Windows cần chạy `npm test` (`vitest run`) và `npm run build` (`vite build`) tuần tự để tránh xung đột tài nguyên/file lock giữa Vitest và Vite. Toàn bộ chuỗi 9 tác vụ thực thi nhanh và tuyến tính an toàn.

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2)

1. `T001`: Kiểm tra baseline và duyệt `npm audit fix --dry-run`.
2. `T002`–`T004`: Cập nhật `package-lock.json` bằng `npm audit fix` (không `--force`), soát toàn bộ hunk diff (`resolved`/`integrity`/`engines.node`), và xác nhận `npm audit --audit-level=high` + `npm audit` sạch cảnh báo `ws`.
3. `T005`–`T008`: Xác minh tuần tự `npm ci --dry-run`, `npm run lint`, `npm test`, và `npm run build`.
4. `T009`: Rà soát `git status` / `git diff --stat`, ghi nhận tách biệt với Feature 185, và hoàn tất checklist trong `tasks.md`.

---

## Notes

- Tuyệt đối KHÔNG chạy `npm audit fix --force`.
- Không chỉnh sửa `src/`, `src/types.ts`, `src/services/db.ts`, và không revert các thay đổi Feature 185 đang có sẵn trong working tree; khi commit, tách riêng thay đổi của Feature 186 (`package-lock.json` + `specs/186-fix-ws-audit-vulnerabilities/`, và `package.json` chỉ nếu dùng fallback `overrides`) khỏi Feature 185.
- Lưu ý kiến trúc: ứng dụng là pure client-side SPA (runtime trình duyệt dùng WebSocket native, không dùng gói `ws` của Node), nhưng `npm audit --audit-level=high` kiểm tra toàn bộ lockfile nên bản vá `ws >= 8.23.4` vẫn bắt buộc để vượt cổng CI.
- Lưu ý môi trường Windows sandbox: `npm run lint` chạy được trong sandbox; các lệnh mạng/Vitest/Vite (`npm audit`, `npm audit fix`, `npm ci --dry-run`, `npm test`, `npm run build`) chạy ngoài sandbox khi sandbox chặn mạng hoặc báo lỗi thực thi.
