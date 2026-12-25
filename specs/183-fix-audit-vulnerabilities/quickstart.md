# Quickstart & Validation Guide: Khắc phục lỗ hổng `parse5`, `protobufjs`, `semver`

**Feature**: `183-fix-audit-vulnerabilities` | **Date**: 2026-12-26

## 1. Prerequisites

- Node.js tương thích dự án (CI dùng Node 24) và kết nối mạng tới npm registry để cập nhật gói và chạy `npm audit`.
- Tham chiếu bảng mục tiêu phiên bản trong [data-model.md](./data-model.md) và lý do kỹ thuật trong [research.md](./research.md).

## 2. Validation Commands (CI Parity)

Sau khi áp dụng cập nhật trong `package-lock.json`, chạy lần lượt các kiểm tra sau:

```bash
# 1. Xác nhận mọi bản cài đặt của 3 gói đều nằm ở phiên bản đã vá (0 bản lồng cũ)
npm ls parse5 protobufjs semver --all

# 2. Xác nhận vượt qua cổng bảo mật CI (0 lỗ hổng high/critical)
npm audit --audit-level=high

# 3. Xác nhận 0 lỗ hổng còn lại ở mọi mức độ (kể cả 2 moderate đã vá)
npm audit

# 4. Xác nhận không có thay đổi ngoài phạm vi trên package.json / src/
git diff --stat package.json package-lock.json

# 5. Chạy đầy đủ quality gates bắt buộc
npm run lint
npm test
npm run build
```

## 3. Expected Outcomes

- `npm ls parse5 protobufjs semver --all`:
  - `parse5`: `>= 8.1.1` (dưới `jsdom@29.1.1`)
  - `protobufjs`: `>= 7.6.6` (dưới `@google/genai@2.8.0`)
  - `semver`: `>= 6.3.2` (dưới `@babel/core@7.29.7` và `@babel/helper-compilation-targets@7.29.7`)
- `npm audit --audit-level=high`: Exit code `0`, `0` lỗ hổng `high`/`critical`.
- `npm audit`: Exit code `0`, `found 0 vulnerabilities`.
- `npm run lint`, `npm test`, `npm run build`: Đều exit code `0`, 100% test pass (bao gồm toàn bộ test dùng `jsdom`/`parse5` và bản dựng dùng `@vitejs/plugin-react`/`@babel/core`/`semver`).
- `git diff`: Chỉ thay đổi `package-lock.json` (và tài liệu `specs/183-fix-audit-vulnerabilities/`); không chạm vào `src/`, `src/types.ts`, hay `src/services/db.ts`.
