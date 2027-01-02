# Feature Specification: Khắc phục các lỗ hổng bảo mật mức cao trên thư viện phụ thuộc WebSocket (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`)

**Feature Branch**: `186-fix-ws-audit-vulnerabilities`

**Created**: 2027-01-02

**Status**: Draft

**Input**: User description: "ws 8.0.0 - 8.23.3 (Severity: high) — GHSA-rx28-c24h-x234 (Memory exhaustion DoS via retained backing buffers), GHSA-w7p6-25gg-jppr (DoS via uncaught TypeError when parsing WebSocket frames), GHSA-8862-65x6-997w (DoS via unaborted decompression after payload limit exceeded), GHSA-25qv-j4h4-x525 (DoS via event loop blocking when parsing WebSocket frames) — 1 high severity vulnerability, exit code 1"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Khắc phục triệt để 4 lỗ hổng từ chối dịch vụ mức cao trên thư viện WebSocket phụ thuộc để thông qua cổng kiểm tra bảo mật (Priority: P1)

Khi nhà phát triển hoặc hệ thống tích hợp liên tục chạy bước kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên, quá trình kiểm tra phải hoàn tất thành công với 0 lỗ hổng mức cao hoặc nghiêm trọng, loại bỏ hoàn toàn cả 4 cảnh báo từ chối dịch vụ mức cao (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) đang ảnh hưởng đến thư viện phụ thuộc WebSocket (`ws` trong khoảng phiên bản `8.0.0 - 8.23.3`).

**Why this priority**: Lỗ hổng bảo mật mức cao này đang làm bước kiểm tra an toàn phụ thuộc trong quy trình tích hợp liên tục thất bại với mã thoát khác 0, chặn hoàn toàn việc hợp nhất và kiểm định chất lượng dự án.

**Independent Test**: Chạy kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên trên cây phụ thuộc đã cập nhật và kiểm tra mọi phiên bản đã giải quyết của gói `ws`, xác nhận 0 lỗ hổng mức cao/nghiêm trọng và toàn bộ bản sao nằm ngoài khoảng `8.0.0 - 8.23.3`.

**Acceptance Scenarios**:

1. **Given** dự án đang bị cảnh báo 1 gói lỗ hổng mức cao gồm 4 mã từ chối dịch vụ (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) trên `ws` khoảng `8.0.0 - 8.23.3`, **When** kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên được thực thi sau khi cập nhật, **Then** kết quả trả về 0 lỗ hổng mức cao hoặc nghiêm trọng và hoàn tất thành công.
2. **Given** tệp khóa phụ thuộc đã được cập nhật, **When** rà soát toàn bộ các bản cài đặt của gói `ws` trong cây phụ thuộc đã khóa (bao gồm cả phụ thuộc lồng nhau nếu có), **Then** 100% các bản sao đều nằm ở phiên bản đã vá an toàn ngoài khoảng bị ảnh hưởng (`8.0.0 - 8.23.3`).

---

### User Story 2 - Bảo toàn ổn định toàn bộ cổng chất lượng và khả năng cài đặt tái lập sạch (Priority: P1)

Khi nhà phát triển hoặc hệ thống kiểm định cài đặt sạch từ tệp khóa phụ thuộc, thực hiện kiểm tra kiểu dữ liệu, chạy bộ kiểm thử tự động và dựng bản sản phẩm sau khi vá bảo mật, mọi tính năng và quy trình kiểm định hiện có đều hoạt động bình thường với 0 lỗi hồi quy và phạm vi thay đổi giới hạn đúng trong quản lý phụ thuộc bảo mật.

**Why this priority**: Việc vá bảo mật phụ thuộc không được làm gãy tương thích, không làm hỏng quy trình dựng hoặc bộ kiểm thử tự động, đồng thời phải tái lập nhất quán trên mọi môi trường độc lập.

**Independent Test**: Cài đặt đồng bộ từ tệp khóa phụ thuộc đã cập nhật, chạy đầy đủ kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm, đồng thời rà soát danh sách tệp thay đổi để xác nhận không chạm vào mã nguồn nghiệp vụ hay lược đồ dữ liệu.

**Acceptance Scenarios**:

1. **Given** cây phụ thuộc đã được cập nhật để vá các lỗ hổng trên `ws`, **When** chạy kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm, **Then** tất cả đều vượt qua 100% với 0 lỗi và 0 kiểm thử bị xóa, bỏ qua hoặc làm yếu.
2. **Given** thay đổi chỉ nhằm khắc phục cảnh báo bảo mật trên phụ thuộc `ws`, **When** rà soát phạm vi thay đổi, **Then** không có gói phụ thuộc mới không cần thiết được thêm vào, và không có mã nguồn nghiệp vụ, giao diện người dùng hay cấu trúc lưu trữ bị chỉnh sửa ngoài phạm vi.

---

### Edge Cases

- **Nhiều bản sao lồng nhau trong cây phụ thuộc**: Nếu có nhiều gói trung gian cùng phụ thuộc vào `ws` ở các nhánh khác nhau, toàn bộ các bản sao đã giải quyết (kể cả phụ thuộc lồng nhau) đều phải nằm ở phiên bản đã vá an toàn ngoài khoảng `8.0.0 - 8.23.3`.
- **Cài đặt sạch trên môi trường CI độc lập**: Khi cài đặt lại hoàn toàn từ tệp khóa phụ thuộc trên môi trường sạch, các phiên bản đã vá phải được tái lập chính xác và không làm phát sinh lại cảnh báo bảo mật.
- **Nguy cơ nâng cấp phá vỡ tương thích**: Việc vá phụ thuộc gián tiếp `ws` không được kéo theo nâng cấp phá vỡ tương thích (major upgrade) đối với các thư viện trực tiếp, công cụ dựng hoặc công cụ kiểm thử hiện hành.
- **Phát sinh lỗ hổng mới sau khi cập nhật**: Bản cập nhật không được đưa vào bất kỳ lỗ hổng bảo mật mức cao hoặc nghiêm trọng mới nào trong cây phụ thuộc.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI loại bỏ hoàn toàn cả 4 cảnh báo bảo mật từ chối dịch vụ mức cao (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) trên gói `ws` (khoảng phiên bản bị ảnh hưởng `8.0.0 - 8.23.3`) khỏi toàn bộ cây phụ thuộc đã khóa bằng cách đưa mọi bản sao đã giải quyết về phiên bản đã vá an toàn.
- **FR-002**: Cổng kiểm tra bảo mật phụ thuộc ở ngưỡng mức cao trở lên PHẢI hoàn tất thành công với 0 lỗ hổng mức cao hoặc nghiêm trọng, và không phát sinh lỗ hổng mức cao/nghiêm trọng mới.
- **FR-003**: Tệp khóa phụ thuộc PHẢI được cập nhật nhất quán và đồng bộ để quá trình cài đặt sạch trên máy cục bộ và môi trường tích hợp liên tục tái lập chính xác cùng cây phụ thuộc đã vá.
- **FR-004**: Việc cập nhật PHẢI duy trì tương thích ngược với toàn bộ các gói phụ thuộc trực tiếp, không kéo theo nâng cấp phá vỡ tương thích ngoài phạm vi.
- **FR-005**: Toàn bộ các cổng chất lượng dự án (kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm) PHẢI vượt qua 100% sau khi cập nhật mà không xóa, bỏ qua hay làm yếu bất kỳ kiểm thử nào.
- **FR-006**: Phạm vi thay đổi PHẢI giới hạn chặt trong quản lý phụ thuộc bảo mật; không thêm gói mới không cần thiết, không sửa mã nguồn nghiệp vụ, giao diện người dùng hay lược đồ dữ liệu lưu trữ.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 lỗ hổng bảo mật mức cao (`high`) và nghiêm trọng (`critical`) được ghi nhận khi chạy kiểm tra bảo mật phụ thuộc.
- **SC-002**: 100% các bản sao của gói `ws` trong cây phụ thuộc đã khóa nằm ở phiên bản đã vá an toàn ngoài khoảng `8.0.0 - 8.23.3`, loại bỏ hoàn toàn cả 4 mã cảnh báo `GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`.
- **SC-003**: 100% các cổng chất lượng dự án (kiểm tra kiểu dữ liệu, bộ kiểm thử tự động và dựng bản sản phẩm) hoàn tất thành công với 0 lỗi hồi quy.
- **SC-004**: Cài đặt sạch từ tệp khóa phụ thuộc trên môi trường độc lập tái lập chính xác trạng thái đã vá và vượt qua kiểm tra bảo mật ngay lần chạy đầu tiên.

## Assumptions

- Gói `ws` là phụ thuộc gián tiếp (transitive dependency) trong cây phụ thuộc hiện có, không được khai báo trực tiếp hay gọi trực tiếp trong mã nguồn nghiệp vụ ứng dụng phía trình duyệt.
- Bản vá an toàn cho `ws` đã khả dụng trong cùng nhánh phiên bản chính (`8.x`) nên có thể cập nhật không gây phá vỡ tương thích.
- Không có thay đổi nào tới giao diện người dùng, lược đồ lưu trữ client-side hay hành vi dịch thuật nghiệp vụ.
- Không có yêu cầu mơ hồ nào cần hỏi làm rõ thêm.
