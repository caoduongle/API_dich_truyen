# Research: Khắc phục các lỗ hổng bảo mật phụ thuộc (`parse5`, `protobufjs`, `semver`)

**Feature**: `183-fix-audit-vulnerabilities` | **Date**: 2026-12-26

## 1. Khảo sát cây phụ thuộc hiện tại (`package-lock.json` & `npm ls`)

Kết quả chạy `npm ls parse5 protobufjs semver --all` và đối chiếu `package-lock.json`:

1. **`parse5@8.0.1`** — Mức độ **high** (`GHSA-wp8c-jm64-5g84`: denial of service through incorrect low-surrogate pairing; khoảng ảnh hưởng `7.0.0 - 8.1.0`):
   - Đường dẫn duy nhất: `jsdom@29.1.1` → `node_modules/parse5` (`dev: true`).
   - Ràng buộc gói cha: `"parse5": "^8.0.1"` (`package-lock.json:2681`).
   - Không có bản sao lồng nhau (nested copy).
   - Phiên bản vá mục tiêu: `>= 8.1.1` (nằm trong dải `^8.0.1`).

2. **`protobufjs@7.6.5`** — Mức độ **moderate** (`GHSA-vr58-973w-rrxh`: Unbounded recursion in `Any.fromObject` conversion; `GHSA-85hq-9rm8-3w8q`: Malformed protobuf input decoded across field and message boundaries; khoảng ảnh hưởng `<= 7.6.5`):
   - Đường dẫn duy nhất: `@google/genai@2.8.0` → `node_modules/protobufjs` (runtime dependency).
   - Ràng buộc gói cha: `"protobufjs": "^7.5.4"` (`package-lock.json:979`).
   - Không có bản sao lồng nhau.
   - Phiên bản vá mục tiêu: `>= 7.6.6` (nằm trong dải `^7.5.4`).

3. **`semver@6.3.1`** — Mức độ **moderate** (`GHSA-rfgr-cjwv-66j6`: Regular Expression Denial of Service in range parsing; khoảng ảnh hưởng `6.0.0 - 6.3.1`):
   - Đường dẫn duy nhất: `@vitejs/plugin-react@5.2.0` → `@babel/core@7.29.7` (và `@babel/helper-compilation-targets@7.29.7`, deduped) → `node_modules/semver`.
   - Ràng buộc gói cha: `"semver": "^6.3.1"` (`package-lock.json:132`, `package-lock.json:168`).
   - Không có bản sao lồng nhau.
   - Phiên bản vá mục tiêu: `>= 6.3.2` (nằm trong dải `^6.3.1`).

## 2. Quyết định cơ chế vá lỗ hổng

- **Decision**: Thực thi `npm audit fix` (không dùng `--force`) để cập nhật đồng bộ cả 3 phụ thuộc gián tiếp trong `package-lock.json` và `node_modules/` lên các phiên bản vá an toàn thuộc đúng dải caret đã khai báo. Sau đó rà soát `git diff package.json` và `git diff package-lock.json` để xác nhận không có thay đổi ngoài phạm vi hay nâng cấp major ngoài ý muốn.
- **Rationale**:
  - Báo cáo `npm audit` xác nhận cả 3 lỗ hổng đều có bản vá tương thích qua `npm audit fix`.
  - Cả 3 gói cha đều dùng dải caret (`^8.0.1`, `^7.5.4`, `^6.3.1`) nên không cần chỉnh `package.json` hay thêm `overrides` dư thừa.
  - Không sử dụng `npm audit fix --force` vì `--force` có thể kéo theo nâng cấp major gây breaking change cho `jsdom`, `@google/genai`, hoặc `@vitejs/plugin-react` / `@babel/core`.
  - Nếu `npm audit fix` bỏ sót một gói hoặc tạo churn ngoài phạm vi trong lockfile, phương án dự phòng là chạy `npm update parse5 protobufjs semver` trực tiếp trên bản `package-lock.json` sạch; chỉ cân nhắc thêm mục `overrides` trong `package.json` nếu một gói trung gian nào đó ghim cứng phiên bản cũ khiến giải quyết tự động không đẩy lên được bản vá.
- **Alternatives considered**:
  - *Thêm cả 3 gói vào `"overrides"` trong `package.json` ngay từ đầu*: Loại làm phương án chính vì tạo gánh nặng bảo trì thủ công khi các gói cha vốn đã cho phép bản vá trong dải caret hiện tại.
  - *Nâng cấp trực tiếp `jsdom`, `@google/genai` hoặc `@vitejs/plugin-react`*: Loại vì phạm vi rủi ro lớn hơn và không cần thiết để giải quyết 3 phụ thuộc gián tiếp này.
  - *Chỉ vá riêng `parse5` (bỏ qua 2 lỗi moderate)*: Loại vì `protobufjs` là runtime dependency trong cây `@google/genai` và cả `protobufjs` lẫn `semver` đều có bản vá non-breaking sẵn sàng; xử lý đồng bộ trong cùng đợt giúp báo cáo `npm audit` sạch 0 lỗ hổng.

## 3. Chiến lược xác minh tương thích & CI Parity

- **Decision**: Đối chiếu đầy đủ với `.github/workflows/ci.yml`:
  1. `npm ls parse5 protobufjs semver --all` — xác nhận không còn phiên bản nằm trong vùng lỗi và không có bản sao lồng nhau chưa vá.
  2. `npm audit --audit-level=high` — xác nhận exit code `0` (cổng CI bắt buộc).
  3. `npm audit` — xác nhận `found 0 vulnerabilities` trên toàn bộ các mức độ (`critical`, `high`, `moderate`, `low`).
  4. `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`), `npm run build` (`tsc && vite build`) — xác nhận 100% vượt qua không hồi quy (lưu ý `parse5` phục vụ môi trường test `jsdom`, `semver` phục vụ Babel/Vite plugin trong `vite build`, và `protobufjs` nằm trong cây `@google/genai` — cả 3 đều được kiểm chứng trực tiếp qua `test` và `build`).
- **Rationale**: Bảo đảm sự cố không tái diễn khi CI chạy `npm ci` và `npm audit --audit-level=high` trên môi trường sạch `ubuntu-latest` (Node 24).
