# Data Model: Khắc phục các lỗ hổng bảo mật mức cao trên thư viện phụ thuộc WebSocket (`ws`)

**Feature**: `186-fix-ws-audit-vulnerabilities` | **Date**: 2027-01-02

## 1. Application Data & Schemas

- Không có bất kỳ thay đổi nào đối với các kiểu dữ liệu cốt lõi trong `src/types.ts` hoặc lược đồ IndexedDB trong `src/services/db.ts`.

## 2. Dependency Lock Entry (`package-lock.json`)

Bản ghi khóa phụ thuộc gián tiếp dự kiến cập nhật trong `package-lock.json`:

| Package path | Parent dependency & semver range | Phiên bản trước sửa (bị ảnh hưởng) | Advisory & mức độ | Trạng thái mục tiêu |
|---|---|---|---|---|
| `node_modules/ws` | `@google/genai@2.8.0` (`^8.18.0`) | `8.23.1` (`8.0.0 - 8.23.3`) | `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525` (`high`) | `>= 8.23.4` (thuộc `^8.18.0`), `0` bản sao lồng nhau chưa vá |

## 3. Validation Rules & Invariants

- Mọi bản sao của `ws` trả về bởi `npm ls ws --all` đều phải ở phiên bản `>= 8.23.4` (ngoài khoảng `8.0.0 - 8.23.3`).
- `package-lock.json` phải giữ `lockfileVersion` hợp lệ và đồng bộ tuyệt đối với `package.json` để `npm ci` trên CI chạy sạch mà không báo lệch lockfile.
- Không phát sinh lỗ hổng bảo mật mức `high` hoặc `critical` mới sau khi cập nhật.

## 4. Migration & Rollback Impact

- **Migration**: Không cần migration dữ liệu ứng dụng. Môi trường CI và các máy phát triển khác chỉ cần chạy `npm ci` để nhận đúng cây phụ thuộc đã vá.
- **Rollback**: Khôi phục `package-lock.json` (và `package.json` nếu có chỉnh sửa fallback `overrides`) về trạng thái trước thay đổi và chạy lại `npm ci`.
