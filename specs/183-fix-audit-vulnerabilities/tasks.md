---

description: "Task list for 183-fix-audit-vulnerabilities implementation"
---

# Tasks: Khắc phục các lỗ hổng bảo mật phụ thuộc (`parse5`, `protobufjs`, `semver`)

**Input**: Design documents from `/specs/183-fix-audit-vulnerabilities/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `quickstart.md`

**Tests**: Không cần viết thêm test unit mới vì không sửa mã nguồn trong `src/`; kiểm chứng trực tiếp bằng bộ cổng chất lượng và CI parity (`npm ls`, `npm ci --dry-run`, `npm audit --audit-level=high`, `npm audit`, `npm run lint`, `npm test`, `npm run build`).

**Organization**: Các task được nhóm theo User Story đúng thứ tự ưu tiên (`US1` P1 → `US2` P1 → `US3` P2) và tích hợp đầy đủ 5 khuyến nghị rà soát kỹ thuật (duyệt `npm audit fix --dry-run` trước khi sửa, lưu ý `hasInstallScript` của `protobufjs`, kiểm tra `npm ci --dry-run`, nhánh fallback chuẩn npm 11, và bảo vệ working tree hiện hữu).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể chạy song song (độc lập, không tranh chấp file)
- **[Story]**: Nhãn User Story tương ứng (`[US1]`, `[US2]`, `[US3]`)
- Mọi task đều ghi rõ đường dẫn file cụ thể (`package.json`, `package-lock.json`, `.github/workflows/ci.yml`, `specs/183-fix-audit-vulnerabilities/*`)

## Path Conventions

- Root dependency manifests & CI: `package.json`, `package-lock.json`, `.github/workflows/ci.yml`
- Feature docs: `specs/183-fix-audit-vulnerabilities/`

---

## Phase 1: Setup (Baseline & Pre-Flight Dry-Run)

**Purpose**: Xác nhận trạng thái trước khi sửa và duyệt trước danh sách gói sẽ thay đổi để kiểm soát rủi ro script cài đặt (`protobufjs` có `hasInstallScript: true`) và phụ thuộc con.

- [X] T001 Xác nhận baseline trong `package-lock.json` (`parse5@8.0.1`, `protobufjs@7.6.5`, `semver@6.3.1`), chạy `npm ls parse5 protobufjs semver --all` và chạy `npm audit fix --dry-run` để kiểm tra trước các phiên bản mục tiêu thực tế từ registry, phụ thuộc con liên quan (`entities`, `@protobufjs/*`, `long`) và bảo đảm không có nâng cấp major phá vỡ tương thích trước khi sửa `package-lock.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Không cần tạo hạ tầng mã nguồn mới cho bản vá lockfile; sau khi duyệt kết quả `npm audit fix --dry-run` ở `T001`, sẵn sàng triển khai ngay User Story 1.

**Checkpoint**: Baseline và pre-flight dry-run đã được xác nhận — bắt đầu Phase 3.

---

## Phase 3: User Story 1 - Khắc phục lỗ hổng bảo mật mức cao để vượt qua cổng kiểm tra an toàn (Priority: P1) 🎯 MVP

**Goal**: Đưa mọi bản sao của `parse5` ra khỏi khoảng lỗi `7.0.0 - 8.1.0` (`GHSA-wp8c-jm64-5g84`) trong `package-lock.json` để cổng CI `npm audit --audit-level=high` đạt 0 lỗ hổng mức `high`/`critical`.

**Independent Test**: Chạy `npm ls parse5 --all` (0 bản sao thuộc `7.0.0 - 8.1.0`) và `npm audit --audit-level=high` (exit code `0`, 0 lỗ hổng mức cao/nghiêm trọng).

### Implementation & Verification for User Story 1

- [X] T002 [US1] Chạy `npm audit fix` (tuyệt đối KHÔNG dùng `--force`) để cập nhật `package-lock.json` và đồng bộ `node_modules/` đưa `node_modules/parse5` lên bản vá ngoài khoảng `7.0.0 - 8.1.0` (nếu npm 11 không tự nâng được `parse5`, dùng fallback chuẩn npm 11: bổ sung mục `overrides` tối thiểu vào `package.json` trong khi giữ nguyên `browserslist` & `qs`, rồi chạy `npm install --package-lock-only` và `npm ci`)
- [X] T003 [US1] Rà soát `git diff package.json package-lock.json` để xác nhận `node_modules/parse5` đã ở phiên bản `> 8.1.0`, chỉ có các cập nhật tương thích (cho phép cập nhật patch/minor của phụ thuộc con trực tiếp nếu bản vá yêu cầu), giữ nguyên `overrides` hiện hữu (`browserslist`, `qs`) và không có nâng cấp major ngoài phạm vi
- [X] T004 [US1] Chạy `npm ls parse5 --all` và `npm audit --audit-level=high` đối chiếu `package-lock.json` để xác nhận 0 bản sao `parse5` bị lỗi (kể cả lồng nhau) và 0 lỗ hổng `high`/`critical` (exit code `0`)

**Checkpoint**: User Story 1 (MVP) hoàn tất — cổng bảo mật `npm audit --audit-level=high` đã thông suốt.

---

## Phase 4: User Story 2 - Bảo toàn ổn định toàn bộ cổng chất lượng và khả năng tái lập cài đặt sạch (Priority: P1)

**Goal**: Xác nhận đồng bộ `package.json` ↔ `package-lock.json` cho cài đặt sạch `npm ci` và chạy đủ bộ quality gates theo `.github/workflows/ci.yml` với 0 hồi quy.

**Independent Test**: `npm ci --dry-run`, `npm run lint`, `npm test`, và `npm run build` đều thoát mã `0` với 100% test pass.

### Verification for User Story 2

- [X] T005 [US2] Chạy `npm ci --dry-run` đối chiếu `package.json` và `package-lock.json` theo đúng bước cài đặt sạch trong `.github/workflows/ci.yml` để xác nhận tệp khóa phụ thuộc hoàn toàn đồng bộ và tái lập được trên CI
- [X] T006 [P] [US2] Chạy `npm run lint` (`tsc --noEmit`) theo `.github/workflows/ci.yml` và xác nhận thoát mã `0`
- [X] T007 [P] [US2] Chạy toàn bộ `npm test` (`vitest run`) xác nhận 100% bộ kiểm thử pass (bao gồm toàn bộ test `jsdom`/`parse5` và các suite dùng `@google/genai`/`protobufjs`) với 0 test bị xóa, bỏ qua hay làm yếu
- [X] T008 [US2] Chạy `npm run build` (`tsc && vite build`) xác nhận bản dựng sản phẩm hoàn tất không lỗi (bao gồm biên dịch `@vitejs/plugin-react`/`@babel/core`/`semver` và đóng gói `@google/genai`/`protobufjs`)

**Checkpoint**: User Stories 1 và 2 hoàn tất — cài đặt sạch CI và toàn bộ cổng chất lượng đạt 100%.

---

## Phase 5: User Story 3 - Xử lý đồng bộ các lỗ hổng bảo mật mức trung bình còn lại trong cùng báo cáo (Priority: P2)

**Goal**: Xác nhận cả 2 lỗ hổng mức trung bình đi kèm (`protobufjs <= 7.6.5`: `GHSA-vr58-973w-rrxh`, `GHSA-85hq-9rm8-3w8q`; `semver 6.0.0 - 6.3.1`: `GHSA-rfgr-cjwv-66j6`) đều được vá sạch trong `package-lock.json` đưa toàn bộ `npm audit` về 0 lỗ hổng mà không phá vỡ tương thích.

**Independent Test**: `npm ls protobufjs semver --all` chỉ hiển thị phiên bản đã vá (`protobufjs > 7.6.5`, `semver > 6.3.1`, 0 bản lồng cũ) và `npm audit` (toàn bộ mức độ) báo `found 0 vulnerabilities`.

### Verification & Fallback for User Story 3

- [X] T009 [US3] Chạy `npm ls protobufjs semver --all` và đối chiếu `package-lock.json` để xác nhận mọi bản sao của `protobufjs` (`> 7.6.5`) và `semver` (`> 6.3.1`) đều đã ra ngoài vùng ảnh hưởng với 0 bản lồng cũ (nếu một trong hai gói vẫn bị ghim dưới npm 11, áp dụng fallback `overrides` tối thiểu trong `package.json`, đồng bộ lại `package-lock.json` và chạy lại `T005`–`T008`)
- [X] T010 [US3] Chạy `npm audit` (không giới hạn ngưỡng) trên `package-lock.json` xác nhận `found 0 vulnerabilities` trên mọi mức độ (`critical`, `high`, `moderate`, `low`)

**Checkpoint**: Toàn bộ 3 User Stories (`US1`, `US2`, `US3`) đều hoàn tất và đạt chuẩn kiểm chứng độc lập.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Rà soát phạm vi diff cuối cùng, bảo vệ working tree hiện hữu (Feature 181/182) và đối chiếu tài liệu kiểm chứng.

- [X] T011 Rà soát `git status --short` và `git diff --stat` xác nhận không phát sinh chỉnh sửa ngoài phạm vi trên `src/`, `src/types.ts`, `src/services/db.ts` và không hoàn tác thay đổi có sẵn của Feature 181/182, đồng thời đối chiếu kết quả thực tế với `specs/183-fix-audit-vulnerabilities/quickstart.md` và đánh dấu hoàn thành các mục trong `specs/183-fix-audit-vulnerabilities/tasks.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Bắt đầu ngay (`T001`).
- **Phase 2 (Foundational)**: Không cần mã nguồn mới — mở khóa ngay sau `T001`.
- **Phase 3 (US1 - P1 🎯 MVP)**: Phụ thuộc `T001` (`T002` → `T003` → `T004`).
- **Phase 4 (US2 - P1)**: Phụ thuộc Phase 3 (`T004`) để kiểm chứng trên lockfile đã vá (`T005`, `T006` [P], `T007` [P], `T008`).
- **Phase 5 (US3 - P2)**: Phụ thuộc Phase 3 (`T002` đã chạy `npm audit fix` cho cả 3 gói) và nên xác nhận sau/cùng Phase 4 (`T009` → `T010`; nếu phải dùng fallback sửa thêm `package.json`/`package-lock.json` ở `T009` thì bắt buộc chạy lại `T005`–`T008`).
- **Phase 6 (Polish)**: Phụ thuộc Phase 4 và Phase 5 (`T011`).

### Parallel Opportunities

- Trong Phase 4 (`US2`): `T006` (`npm run lint`) và `T007` (`npm test`) độc lập và có thể chạy song song ngay sau khi lockfile đã cập nhật.

---

## Parallel Example: User Story 2

```text
# Chạy song song sau khi T004 xác nhận lockfile sạch lỗi high:
T006 [P] [US2] npm run lint (tsc --noEmit)
T007 [P] [US2] npm test (vitest run)
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2)

1. `T001`: Kiểm tra baseline và duyệt `npm audit fix --dry-run`.
2. `T002`–`T004`: Cập nhật `package-lock.json` bằng `npm audit fix` (không `--force`), rà soát diff và xác nhận `npm audit --audit-level=high` pass.
3. `T005`–`T008`: Xác minh `npm ci --dry-run`, `npm run lint`, `npm test`, và `npm run build` đều pass 100%.

### Incremental Delivery

4. `T009`–`T010`: Xác nhận 2 lỗ hổng mức trung bình (`protobufjs`, `semver`) đều đã sạch trên toàn bộ `npm audit`.
5. `T011`: Rà soát `git status` / `git diff --stat` bảo vệ toàn vẹn working tree và cập nhật trạng thái hoàn tất.

---

## Notes

- Tuyệt đối KHÔNG chạy `npm audit fix --force`.
- Không chỉnh sửa `src/`, `src/types.ts`, `src/services/db.ts`, và không revert các thay đổi Feature 181/182 đang có sẵn trong working tree.
- Lưu ý môi trường Windows sandbox: `npm run lint` chạy được trong sandbox; các lệnh mạng/Vitest/Vite (`npm audit`, `npm audit fix`, `npm test`, `npm run build`) cần chạy ngoài sandbox khi sandbox chặn mạng hoặc báo `EPERM: realpath`.
