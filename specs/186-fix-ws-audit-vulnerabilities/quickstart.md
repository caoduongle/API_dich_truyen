# Quickstart & Validation Guide: Khắc phục các lỗ hổng bảo mật `ws`

**Feature**: `186-fix-ws-audit-vulnerabilities` | **Date**: 2027-01-02

## 1. Prerequisites

- Node.js tương thích dự án (CI dùng Node 24) và kết nối mạng tới npm registry để cập nhật gói và chạy `npm audit`.
- Tham chiếu bảng mục tiêu phiên bản trong [data-model.md](./data-model.md) và phân tích kỹ thuật trong [research.md](./research.md).

## 2. Validation Commands (CI Parity)

Sau khi cập nhật `package-lock.json`, thực thi lần lượt (trên Windows chạy tuần tự, không chạy song song `npm test` và `npm run build`):

```bash
# 1. Xác nhận mọi bản cài đặt của ws đều nằm ở phiên bản đã vá (0 bản lồng cũ)
npm ls ws --all

# 2. Xác nhận vượt qua cổng bảo mật CI (0 lỗ hổng high/critical)
npm audit --audit-level=high

# 3. Xác nhận trạng thái lỗ hổng toàn bộ cây phụ thuộc
npm audit

# 4. Xác nhận thay đổi tối thiểu trên lockfile, không đụng chạm ngoài phạm vi
git diff --stat package.json package-lock.json

# 5. Chạy đầy đủ quality gates bắt buộc
npm run lint
npm test
npm run build
```

## 3. Expected Outcomes

- `npm ls ws --all`: Mọi bản sao `ws` đạt `>= 8.23.4` (dưới `@google/genai@2.8.0`). (Đáp ứng **SC-002**)
- `npm audit --audit-level=high`: Exit code `0`, `0` lỗ hổng `high`/`critical`. (Đáp ứng **SC-001**)
- `npm audit`: Không còn cảnh báo nào của `ws` và không phát sinh lỗ hổng mức `high`/`critical` mới. (Đáp ứng **SC-001**, **SC-002**)
- `git diff --stat package.json package-lock.json`: Chỉ thay đổi tối thiểu ở `package-lock.json` (giữ nguyên `package.json` trừ khi cần fallback `overrides`); không sửa mã nguồn nghiệp vụ trong `src/`, `src/types.ts` hay `src/services/db.ts`, và không hoàn tác thay đổi có sẵn của Feature 185.
- `npm run lint`, `npm test`, `npm run build`: Đều exit code `0`, 100% kiểm thử pass mà không xóa, bỏ qua hay làm yếu assertion nào. (Đáp ứng **SC-003**)
- Cài đặt sạch bằng `npm ci` trên môi trường độc lập tái lập chính xác cây phụ thuộc đã vá và vượt qua `npm audit --audit-level=high`. (Đáp ứng **SC-004**)
