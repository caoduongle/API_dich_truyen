# Research: Khắc phục các lỗ hổng bảo mật mức cao trên thư viện phụ thuộc WebSocket (`ws`)

**Feature**: `186-fix-ws-audit-vulnerabilities` | **Date**: 2027-01-02

## 1. Khảo sát cây phụ thuộc hiện tại (`package-lock.json`, `npm ls` & mã nguồn)

Kết quả kiểm tra trực tiếp bằng `npm ls ws --all`, đối chiếu `package-lock.json` và quét import trong `src/`:

1. **`node_modules/ws@8.23.1`** — Mức độ **high** (khoảng phiên bản bị ảnh hưởng `8.0.0 - 8.23.3`), gồm 4 cảnh báo từ chối dịch vụ (DoS):
   - `GHSA-rx28-c24h-x234`: Memory exhaustion DoS via retained backing buffers
   - `GHSA-w7p6-25gg-jppr`: DoS via uncaught TypeError when parsing WebSocket frames
   - `GHSA-8862-65x6-997w`: DoS via unaborted decompression after payload limit exceeded
   - `GHSA-25qv-j4h4-x525`: DoS via event loop blocking when parsing WebSocket frames
2. **Đường dẫn duy nhất**: `@google/genai@2.8.0` → `node_modules/ws` (runtime dependency).
3. **Ràng buộc gói cha**: `"ws": "^8.18.0"` (`package-lock.json:980`).
4. **Bản sao lồng nhau (nested copies)**: `0` — chỉ tồn tại đúng 1 bản cài đặt ở `node_modules/ws`.
5. **Import trực tiếp trong mã nguồn (`src/**/*.ts`, `src/**/*.tsx`)**: `0` — `ws` hoàn toàn là phụ thuộc gián tiếp (transitive dependency).
6. **Phiên bản vá mục tiêu**: `>= 8.23.4` (nằm trong dải caret `^8.18.0`, không gây phá vỡ tương thích).

## 2. Quyết định cơ chế vá lỗ hổng

- **Decision**: Chạy `npm audit fix` (tuyệt đối KHÔNG dùng `--force`) để cập nhật đồng bộ `node_modules/ws` trong `package-lock.json` và `node_modules/` cục bộ lên phiên bản vá an toàn (`>= 8.23.4`) trong cùng dải caret `^8.18.0`.
- **Fallback (nếu cần)**: Nếu `npm audit fix` bỏ sót `ws` hoặc tạo biến động ngoài phạm vi đối với các gói không liên quan trong `package-lock.json`, hoàn tác phần biến động ngoài ý muốn và chạy `npm update ws`. Chỉ thêm `"ws": ">=8.23.4"` vào mục `"overrides"` trong `package.json` nếu xuất hiện ràng buộc lồng nhau ghim cứng `<= 8.23.3`.
- **Rationale**:
  - Báo cáo `npm audit` xác nhận có bản vá tương thích trực tiếp qua `npm audit fix`.
  - Gói cha duy nhất (`@google/genai@2.8.0`) đã khai báo `"ws": "^8.18.0"`, do đó không cần chỉnh sửa `package.json` hay thêm `overrides` thủ công.
  - Không dùng `npm audit fix --force` vì có thể kéo theo nâng cấp major gây phá vỡ tương thích cho các gói trực tiếp (`@google/genai`, `jsdom`, `vite`, v.v.).
  - Không chỉnh sửa bất kỳ mã nguồn nào trong `src/`, đồng thời giữ nguyên toàn bộ thay đổi working tree có sẵn của Feature 185.
- **Alternatives considered**:
  - *Thêm `"ws"` vào `"overrides"` trong `package.json` ngay từ đầu*: Loại làm phương án chính vì tạo gánh nặng bảo trì không cần thiết khi dải caret `^8.18.0` vốn đã cho phép nâng lên bản vá.
  - *Nâng cấp trực tiếp `@google/genai`*: Loại vì phạm vi ảnh hưởng lớn hơn và không cần thiết để giải quyết phụ thuộc gián tiếp `ws`.
  - *Chạy `npm audit fix --force`*: Loại vì rủi ro nâng cấp phá vỡ tương thích ngoài phạm vi feature.

## 3. Chiến lược xác minh tương thích & CI Parity

- **Decision**: Xác minh tuần tự và khớp với `.github/workflows/ci.yml`:
  1. `npm ls ws --all` — xác nhận toàn bộ bản cài đặt của `ws` đều `>= 8.23.4` và không có bản sao lồng nhau chưa vá.
  2. `npm audit --audit-level=high` — xác nhận exit code `0` (cổng bảo mật CI bắt buộc).
  3. `npm audit` — xác nhận trạng thái tổng thể toàn bộ cây phụ thuộc (không phát sinh lỗ hổng mới).
  4. `git diff --stat package.json package-lock.json` — xác nhận chỉ cập nhật tối thiểu lockfile, không đụng chạm ngoài phạm vi và không ghi đè thay đổi Feature 185 đang có sẵn trong working tree.
  5. `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`), `npm run build` (`tsc && vite build`) — trên Windows chạy tuần tự (không chạy song song `test` và `build`), xác nhận 100% đạt không hồi quy.
- **Rationale**: Bảo đảm tính tái lập khi CI chạy `npm ci` và `npm audit --audit-level=high` trên môi trường sạch `ubuntu-latest` (Node 24).
