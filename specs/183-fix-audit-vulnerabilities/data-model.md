# Data Model: Khắc phục các lỗ hổng bảo mật phụ thuộc (`parse5`, `protobufjs`, `semver`)

**Feature**: `183-fix-audit-vulnerabilities` | **Date**: 2026-12-26

## 1. Application Data & Schemas

- Không có bất kỳ thay đổi nào đối với các kiểu dữ liệu cốt lõi trong `src/types.ts` hoặc schema IndexedDB trong `src/services/db.ts`.

## 2. Dependency Lock Entries (`package-lock.json`)

Các bản ghi khóa phụ thuộc gián tiếp dự kiến cập nhật trong `package-lock.json`:

| Package path | Parent dependency & semver range | Phiên bản trước sửa (bị ảnh hưởng) | Advisory & mức độ | Trạng thái mục tiêu |
|---|---|---|---|---|
| `node_modules/parse5` | `jsdom@29.1.1` (`^8.0.1`) | `8.0.1` (`7.0.0 - 8.1.0`) | `GHSA-wp8c-jm64-5g84` (`high`) | `>= 8.1.1` (thuộc `^8.0.1`), 0 bản lồng cũ |
| `node_modules/protobufjs` | `@google/genai@2.8.0` (`^7.5.4`) | `7.6.5` (`<= 7.6.5`) | `GHSA-vr58-973w-rrxh`, `GHSA-85hq-9rm8-3w8q` (`moderate`) | `>= 7.6.6` (thuộc `^7.5.4`), 0 bản lồng cũ |
| `node_modules/semver` | `@babel/core@7.29.7` & `@babel/helper-compilation-targets@7.29.7` (`^6.3.1`) | `6.3.1` (`6.0.0 - 6.3.1`) | `GHSA-rfgr-cjwv-66j6` (`moderate`) | `>= 6.3.2` (thuộc `^6.3.1`), 0 bản lồng cũ |

## 3. Validation Rules & Invariants

- Mọi bản sao của `parse5`, `protobufjs`, `semver` trả về bởi `npm ls parse5 protobufjs semver --all` đều phải nằm ngoài khoảng phiên bản bị ảnh hưởng.
- `package-lock.json` phải giữ nguyên `lockfileVersion` hợp lệ và đồng bộ tuyệt đối với `package.json` để `npm ci` trên CI chạy sạch mà không lỗi không khớp lockfile.

## 4. Migration & Rollback Impact

- **Migration**: Không cần migration dữ liệu ứng dụng. Môi trường CI và máy khác chỉ cần chạy `npm ci` để nhận đúng cây phụ thuộc đã vá.
- **Rollback**: Khôi phục `package-lock.json` (và `package.json` nếu có sửa) về trạng thái trước thay đổi và chạy lại `npm ci`.
