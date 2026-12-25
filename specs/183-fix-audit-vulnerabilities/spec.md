# Feature Specification: Khắc phục các lỗ hổng bảo mật phụ thuộc trong báo cáo kiểm tra an toàn (`GHSA-wp8c-jm64-5g84`, `GHSA-vr58-973w-rrxh`, `GHSA-85hq-9rm8-3w8q`, `GHSA-rfgr-cjwv-66j6`)

**Feature Branch**: `183-fix-audit-vulnerabilities`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "bị lỗi Run npm audit --audit-level=high ... parse5 7.0.0 - 8.1.0 (high, GHSA-wp8c-jm64-5g84), protobufjs <=7.6.5 (moderate, GHSA-vr58-973w-rrxh & GHSA-85hq-9rm8-3w8q), semver 6.0.0 - 6.3.1 (moderate, GHSA-rfgr-cjwv-66j6) — 3 vulnerabilities (2 moderate, 1 high), exit code 1"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Khắc phục lỗ hổng bảo mật mức cao để vượt qua cổng kiểm tra an toàn (Priority: P1)

Khi nhà phát triển hoặc hệ thống tích hợp liên tục (CI) chạy bước kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên, quá trình kiểm tra phải hoàn tất thành công với 0 lỗ hổng mức cao hoặc nghiêm trọng, bảo đảm quy trình kiểm định không bị chặn bởi cảnh báo từ chối dịch vụ mức cao `GHSA-wp8c-jm64-5g84` trên thư viện phân tích cú pháp HTML phụ thuộc (`parse5` trong khoảng phiên bản `7.0.0 - 8.1.0`).

**Why this priority**: Lỗ hổng bảo mật mức cao đang làm bước kiểm tra an toàn phụ thuộc trong quy trình tích hợp liên tục thất bại với mã thoát khác 0, chặn hoàn toàn việc hợp nhất và kiểm định chất lượng dự án.

**Independent Test**: Chạy kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên trên cây phụ thuộc đã cập nhật và xác nhận kết quả báo 0 lỗ hổng mức cao hoặc nghiêm trọng và thoát thành công.

**Acceptance Scenarios**:

1. **Given** dự án đang bị cảnh báo lỗ hổng mức cao `GHSA-wp8c-jm64-5g84` trên gói phân tích cú pháp HTML phụ thuộc (khoảng phiên bản `7.0.0 - 8.1.0`), **When** kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên được thực thi sau khi cập nhật, **Then** kết quả trả về 0 lỗ hổng mức cao hoặc nghiêm trọng và hoàn tất thành công.
2. **Given** tệp khóa phụ thuộc đã được cập nhật, **When** kiểm tra toàn bộ các bản cài đặt của gói bị ảnh hưởng trong cây phụ thuộc, **Then** mọi bản sao (kể cả phụ thuộc lồng nhau) đều nằm ở phiên bản đã vá an toàn ngoài khoảng bị ảnh hưởng (`7.0.0 - 8.1.0`).

---

### User Story 2 - Bảo toàn ổn định toàn bộ cổng chất lượng và khả năng tái lập cài đặt sạch (Priority: P1)

Khi nhà phát triển hoặc hệ thống kiểm định cài đặt sạch từ tệp khóa phụ thuộc, kiểm tra kiểu dữ liệu, chạy bộ kiểm thử tự động và dựng bản sản phẩm sau khi vá bảo mật, mọi tính năng và quy trình kiểm định hiện có đều hoạt động bình thường với 0 lỗi hồi quy.

**Why this priority**: Cập nhật phụ thuộc bảo mật không được làm gãy tương thích, không làm hỏng môi trường kiểm thử hay quy trình dựng sản phẩm, và phải tái lập nhất quán trên mọi môi trường độc lập.

**Independent Test**: Thực hiện cài đặt đồng bộ theo tệp khóa phụ thuộc rồi chạy đầy đủ kiểm tra kiểu, bộ kiểm thử tự động và dựng bản sản phẩm, xác nhận 100% đạt mà không bỏ qua hay làm yếu bất kỳ kiểm thử nào.

**Acceptance Scenarios**:

1. **Given** cây phụ thuộc đã được cập nhật để vá lỗ hổng bảo mật, **When** chạy kiểm tra kiểu, bộ kiểm thử tự động và dựng bản sản phẩm, **Then** tất cả đều vượt qua hoàn toàn với 0 lỗi và 0 kiểm thử bị xóa hoặc bỏ qua.
2. **Given** thay đổi chỉ nhằm khắc phục các lỗ hổng bảo mật phụ thuộc trong báo cáo, **When** rà soát phạm vi thay đổi, **Then** không có gói phụ thuộc mới không cần thiết được thêm vào, không có mã nguồn nghiệp vụ hay cấu trúc lưu trữ bị thay đổi ngoài phạm vi.

---

### User Story 3 - Xử lý đồng bộ các lỗ hổng bảo mật mức trung bình còn lại trong cùng báo cáo (Priority: P2)

Cùng trong đợt cập nhật phụ thuộc này, các lỗ hổng bảo mật mức trung bình đã có bản vá tương thích trong cùng báo cáo — bao gồm `GHSA-vr58-973w-rrxh` và `GHSA-85hq-9rm8-3w8q` trên thư viện tuần tự hóa phụ thuộc (`protobufjs <=7.6.5`), cùng `GHSA-rfgr-cjwv-66j6` trên thư viện so sánh phiên bản phụ thuộc (`semver 6.0.0 - 6.3.1`) — cũng được xử lý triệt để để đưa toàn bộ báo cáo kiểm tra bảo mật về 0 lỗ hổng.

**Why this priority**: Dù cổng kiểm tra CI hiện chặn ở ngưỡng mức cao, cả hai nhóm lỗ hổng mức trung bình đều đã có bản vá tương thích sẵn sàng; xử lý đồng bộ trong cùng đợt giúp giảm nợ bảo mật và tránh rủi ro nâng mức nghiêm trọng về sau.

**Independent Test**: Chạy kiểm tra bảo mật phụ thuộc toàn bộ (không giới hạn ngưỡng) sau khi cập nhật và xác nhận 0 lỗ hổng ở mọi mức độ (`critical`, `high`, `moderate`, `low`).

**Acceptance Scenarios**:

1. **Given** báo cáo bảo mật ban đầu ghi nhận thêm 2 lỗ hổng mức trung bình trên `protobufjs <=7.6.5` và `semver 6.0.0 - 6.3.1`, **When** cập nhật cây phụ thuộc theo bản vá tương thích và chạy kiểm tra bảo mật toàn bộ, **Then** cả 3 mục cảnh báo (1 mức cao, 2 mức trung bình) đều được loại bỏ hoàn toàn với 0 lỗ hổng còn lại.
2. **Given** việc vá các lỗ hổng mức trung bình đã hoàn tất, **When** chạy lại toàn bộ cổng chất lượng dự án, **Then** không phát sinh xung đột phiên bản hay lỗi hồi quy ở bất kỳ thành phần nào.

---

### Edge Cases

- **Nhiều gói trung gian cùng kéo về nhiều phiên bản lồng nhau (nested dependencies)**: Nếu nhiều gói trung gian cùng phụ thuộc vào `parse5`, `protobufjs` hoặc `semver` ở các dải phiên bản khác nhau, toàn bộ các bản sao đã giải quyết trong cây phụ thuộc đều phải nằm ở phiên bản đã vá an toàn, không để sót bản cũ bị lồng bên trong.
- **Cài đặt sạch trên môi trường CI độc lập**: Khi cài đặt lại hoàn toàn từ tệp khóa phụ thuộc trên môi trường sạch, các phiên bản đã vá phải được tái lập chính xác mà không sinh lại cảnh báo bảo mật.
- **Nguy cơ nâng cấp phá vỡ tương thích (breaking change)**: Việc vá các phụ thuộc gián tiếp không được kéo theo nâng cấp phá vỡ tương thích đối với công cụ dựng, công cụ kiểm thử hoặc các thư viện trực tiếp hiện hành.
- **Xung đột giữa mục tiêu vá lỗ hổng trung bình và ổn định tương thích**: Nếu một bản vá mức trung bình đòi hỏi thay đổi phá vỡ tương thích ngoài phạm vi, ưu tiên tuyệt đối vẫn là giải quyết dứt điểm lỗ hổng mức cao (`GHSA-wp8c-jm64-5g84`) và giữ 100% ổn định bộ kiểm thử/bản dựng, đồng thời ghi nhận rõ giới hạn nếu còn tồn đọng.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI loại bỏ hoàn toàn lỗ hổng bảo mật mức cao `GHSA-wp8c-jm64-5g84` (`parse5` khoảng `7.0.0 - 8.1.0`) khỏi toàn bộ cây phụ thuộc đã khóa bằng cách đưa mọi bản sao của gói này về phiên bản đã vá an toàn.
- **FR-002**: Bước kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên PHẢI hoàn tất thành công với 0 lỗ hổng mức cao hoặc nghiêm trọng.
- **FR-003**: Hệ thống PHẢI đồng thời khắc phục các lỗ hổng bảo mật mức trung bình đã có bản vá tương thích trong báo cáo (`GHSA-vr58-973w-rrxh`, `GHSA-85hq-9rm8-3w8q` trên `protobufjs <=7.6.5` và `GHSA-rfgr-cjwv-66j6` trên `semver 6.0.0 - 6.3.1`) miễn không gây phá vỡ tương thích.
- **FR-004**: Tệp khóa phụ thuộc PHẢI được cập nhật nhất quán và đồng bộ để cài đặt sạch trên máy cục bộ và môi trường tích hợp liên tục cho cùng cây phụ thuộc đã vá.
- **FR-005**: Toàn bộ các cổng chất lượng hiện có (kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm) PHẢI tiếp tục vượt qua 100% mà không xóa, bỏ qua hoặc làm yếu bất kỳ kiểm thử nào.
- **FR-006**: Thay đổi PHẢI giới hạn chặt trong phạm vi quản lý phụ thuộc bảo mật; không thêm thư viện mới không cần thiết, không sửa mã nguồn nghiệp vụ, giao diện người dùng hay cấu trúc dữ liệu lưu trữ.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 lỗ hổng bảo mật mức cao (`high`) và nghiêm trọng (`critical`) được phát hiện khi chạy kiểm tra bảo mật phụ thuộc.
- **SC-002**: 0 lỗ hổng bảo mật còn tồn đọng đối với cả 3 gói được báo cáo (`parse5`, `protobufjs`, `semver`) khi kiểm tra bảo mật phụ thuộc toàn bộ mà không phát sinh nâng cấp phá vỡ tương thích.
- **SC-003**: 100% các bước kiểm tra chất lượng dự án (kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm) hoàn tất thành công với 0 lỗi hồi quy sau khi cập nhật.
- **SC-004**: Quá trình cài đặt sạch trên môi trường độc lập tái lập chính xác cây phụ thuộc đã vá và vượt qua bước kiểm tra bảo mật ngay lần chạy đầu tiên.

## Assumptions

- Cả ba gói `parse5`, `protobufjs` và `semver` đều là phụ thuộc gián tiếp (transitive dependencies) trong cây phụ thuộc hiện có, không được khai báo hay gọi trực tiếp trong mã nguồn nghiệp vụ của ứng dụng.
- Báo cáo kiểm tra bảo mật cho biết cả 3 lỗ hổng đều đã có bản vá sẵn trong phạm vi cập nhật không phá vỡ tương thích.
- Ưu tiên cập nhật tối thiểu trong cây phụ thuộc và giữ đồng bộ tệp khóa phụ thuộc, tránh thay đổi phiên bản chính (major) ngoài phạm vi khi không cần thiết.
- Không có yêu cầu nghiệp vụ mơ hồ cần hỏi làm rõ thêm.
