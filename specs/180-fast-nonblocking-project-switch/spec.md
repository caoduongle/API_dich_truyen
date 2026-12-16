# Feature Specification: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Feature Branch**: `180-fast-nonblocking-project-switch`  
**Created**: 2026-12-16  
**Status**: Draft  
**Input**: User description: "sau khi cải tiến xong thì bị lỗi; khi tôi đổi truyện thì nó bị đơ; phải load rất lâu"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Chuyển đổi bộ truyện tức thì và không đơ giao diện (Priority: P1)

Là người dịch đang quản lý nhiều bộ truyện có quy mô lớn (hàng trăm chương và hàng nghìn mục từ điển), tôi muốn khi bấm chuyển từ bộ truyện này sang bộ truyện khác, bộ truyện mới mở ra gần như tức thì và giao diện vẫn phản hồi mượt mà, không bị đứng hay treo trang.

**Why this priority**: Đây là lỗi trực tiếp làm gián đoạn trải nghiệm cốt lõi của ứng dụng ngay sau bản cải tiến gần nhất; người dùng không thể chuyển sang truyện khác để làm việc nếu mỗi lần đổi truyện phải chờ tải rất lâu hoặc bị đơ màn hình.

**Independent Test**: Có thể kiểm chứng độc lập bằng cách chuẩn bị sẵn một thư viện gồm nhiều bộ truyện cỡ lớn (cả truyện đã dịch dở và truyện chưa dịch với hàng trăm chương và hàng nghìn mục từ điển), thực hiện thao tác chuyển đổi qua lại giữa chúng và đo thời gian chuyển đổi cũng như khả năng tương tác liên tục trên giao diện.

**Acceptance Scenarios**:

1. **Given** người dùng đang mở một bộ truyện và chọn chuyển sang một bộ truyện lớn đã có hàng trăm chương đã dịch cùng hàng nghìn mục từ điển (ví dụ 494 chương, 2.535 từ điển), **When** người dùng bấm chọn bộ truyện mới, **Then** bộ truyện mới được hiển thị làm bộ đang làm việc gần như ngay lập tức và người dùng có thể cuộn trang, chọn chương hoặc chuyển khu vực làm việc mà không bị treo giao diện.
2. **Given** người dùng chuyển sang một bộ truyện có rất nhiều chương chưa dịch và bảng từ điển lớn (ví dụ 674 chương, 4.186 từ điển), **When** hệ thống nạp bộ truyện đó, **Then** người dùng không phải chờ toàn bộ dữ liệu chương chưa dịch bị quét đối chiếu nặng trước khi tương tác được với bộ truyện.
3. **Given** bộ truyện mới vừa được chọn, **When** người dùng ngay lập tức thực hiện thao tác như đổi chương, gõ văn bản, mở từ điển hoặc chuyển khu vực chức năng, **Then** mọi thao tác đều nhận phản hồi trực tiếp, không có hiện tượng khựng kéo dài hoặc mất phản hồi giao diện.

---

### User Story 2 - Khởi tạo danh sách rà soát cho truyện cũ nhẹ nhàng ở nền, không lặp lại (Priority: P1)

Là người dùng mở lại các bộ truyện đã tạo trước bản cập nhật rà soát mới, tôi muốn hệ thống dựng danh sách chương cần rà soát một cách nhẹ nhàng ở nền từ dữ liệu hiện có mà không làm đơ máy và không lặp lại việc quét toàn bộ bộ truyện mỗi lần tôi quay lại bộ truyện đó.

**Why this priority**: Nguyên nhân gây đơ xuất phát từ việc hệ thống tự động quét lại toàn bộ chương và từ điển của các bộ truyện cũ ngay tại thời điểm chuyển truyện. Giải quyết phần khởi tạo nền này xử lý đúng gốc rễ mà vẫn giữ đầy đủ thông tin chương cần rà soát cho người dùng.

**Independent Test**: Có thể kiểm chứng độc lập với một bộ truyện cũ chưa có trạng thái khởi tạo danh sách rà soát (gồm chương chưa dịch, chương có cảnh báo lỗi sẵn và chương đã đạt chuẩn), mở bộ truyện lần đầu rồi rời sang truyện khác và quay lại để kiểm tra dữ liệu rà soát cũng như việc không quét lặp lại.

**Acceptance Scenarios**:

1. **Given** người dùng lần đầu mở một bộ truyện cũ chưa từng được khởi tạo danh sách rà soát theo chuẩn mới, **When** quá trình chuẩn bị danh sách rà soát chạy, **Then** công việc được xử lý từng phần nhẹ nhàng ở nền để giao diện chính luôn mượt mà thay vì khóa màn hình.
2. **Given** bộ truyện cũ đã có sẵn ghi nhận về các chương thiếu đoạn, thừa đoạn, sót chữ Hán hoặc bản dịch trống từ các lần dịch/kiểm tra trước, **When** hệ thống khởi tạo danh sách rà soát lúc chuyển truyện, **Then** hệ thống ưu tiên tận dụng ngay các ghi nhận nhẹ có sẵn và kiểm tra cơ bản trên các chương đã dịch, không chạy lại việc soi toàn bộ bảng từ điển trên mọi chương trong lúc chuyển truyện.
3. **Given** quá trình chuẩn bị danh sách rà soát nền của bộ truyện A đang chạy dở thì người dùng chuyển sang bộ truyện B, **When** bộ truyện B được kích hoạt, **Then** tiến trình chuẩn bị còn dang dở của bộ truyện A dừng lại an toàn ngay lập tức, và khi người dùng quay lại bộ truyện A sau đó thì quá trình mới được hoàn tất sạch sẽ.
4. **Given** một bộ truyện đã hoàn tất việc khởi tạo danh sách rà soát (kể cả khi bộ truyện đó hiện có 0 chương cần rà soát), **When** người dùng chuyển đi và quay lại bộ truyện đó ở các lần sau, **Then** hệ thống ghi nhớ rằng bộ truyện đã khởi tạo xong và không chạy lại lượt quét khởi tạo từ đầu nữa.

---

### User Story 3 - Chuyển nhanh liên tiếp giữa nhiều truyện và nhiều phân vùng làm việc vẫn mượt mà (Priority: P2)

Là người dùng thường xuyên chuyển đổi qua lại giữa 3–4 bộ truyện trong cùng một phiên làm việc sau khi đã mở nhiều khu vực khác nhau (Dịch thuật, Dịch tự động, Từ điển, Lịch sử), tôi muốn thao tác chuyển truyện luôn nhất quán, nhẹ và không bị dồn việc từ những khu vực tôi không đang xem.

**Why this priority**: Sau khi dùng ứng dụng một lúc, nhiều phân vùng màn hình cùng giữ dữ liệu của bộ truyện cũ. Nếu tất cả đồng loạt tính toán lại nặng nề mỗi lần đổi truyện hoặc để dữ liệu từ bộ truyện cũ ghi đè nhầm sang bộ mới, trải nghiệm vẫn sẽ chậm và dễ sai lệch.

**Independent Test**: Có thể kiểm chứng độc lập bằng cách mở lần lượt các phân vùng chính (Từ điển, Lịch sử, Dịch tự động, Danh sách truyện), sau đó bấm đổi liên tiếp 3–4 bộ truyện khác nhau trong vài giây và kiểm tra thời gian phản hồi cũng như tính đúng đắn của dữ liệu đang hiển thị.

**Acceptance Scenarios**:

1. **Given** người dùng đã mở qua nhiều phân vùng làm việc trong phiên hiện tại, **When** người dùng bấm chuyển nhanh liên tiếp qua 3 đến 4 bộ truyện khác nhau trong vòng vài giây, **Then** giao diện luôn bắt kịp bộ truyện được chọn sau cùng mà không bị dồn ứ thao tác hay treo màn hình.
2. **Given** kết quả tải hoặc chuẩn bị nền từ một bộ truyện được chọn trước đó hoàn tất trễ hơn thao tác chuyển sang bộ truyện mới, **When** kết quả trễ đó trả về, **Then** hệ thống bỏ qua kết quả lỗi thời đó và không bao giờ ghi đè lên danh sách rà soát, danh sách chương hoặc nội dung đang hiển thị của bộ truyện hiện tại.
3. **Given** người dùng đang đứng ở màn hình Danh sách truyện hoặc màn hình Dịch thuật để chuyển truyện, **When** bộ truyện mới được chọn, **Then** hệ thống ưu tiên hoàn thành hiển thị phần việc người dùng đang nhìn thấy trước, không làm treo giao diện chỉ để cập nhật tức thì các danh sách lớn ở những phân vùng đang ẩn.

---

### Edge Cases

- **Chuyển nhanh liên tiếp qua 3–4 bộ truyện lớn**: Khi người dùng bấm đổi từ Truyện 1 → Truyện 2 → Truyện 3 → Truyện 4 trong vài giây, mọi tác vụ nền của các truyện trước đó phải hủy gọn, không có dữ liệu trễ nào ghi đè sang Truyện 4.
- **Bộ truyện hoàn toàn chưa dịch nhưng có hàng nghìn từ điển (ví dụ 674 chương, 4.186 mục từ điển)**: Việc chuyển sang bộ truyện này không được thực hiện đối chiếu từ điển cho các chương chưa có bản dịch, đảm bảo thời gian chuyển tức thì.
- **Bộ truyện cũ đã dịch một phần (ví dụ 494 chương, 2.535 mục từ điển) mở lần đầu sau nâng cấp**: Danh sách các chương cần rà soát vẫn được dựng đầy đủ ở nền mà không khóa giao diện trong suốt thời gian xử lý.
- **Bộ truyện nhỏ hoặc đã khởi tạo xong từ trước (ví dụ 122 chương hoặc 139 chương)**: Khi mở lại ở lần thứ hai trở đi, thời gian chuyển truyện gần như bằng không vì không lặp lại quét khởi tạo.
- **Rời bộ truyện khi quá trình khởi tạo nền chưa xong**: Bộ truyện đó chưa được đánh dấu là đã hoàn tất khởi tạo nếu bị hủy giữa chừng, nên khi người dùng quay lại lần sau hệ thống vẫn tiếp tục khởi tạo cho đến khi xong hoàn toàn và tránh mất mục rà soát.
- **Chuyển truyện sau khi đã mở các phân vùng nặng như Từ điển (hàng nghìn dòng) và Lịch sử (hàng trăm chương)**: Chuyển truyện từ màn hình Quản lý truyện hoặc bất kỳ phân vùng nào khác không gây giật khựng kéo dài trên vùng đang thao tác.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI chuyển đổi bộ truyện đang làm việc và trả lại quyền tương tác giao diện gần như tức thì sau khi người dùng chọn một bộ truyện mới, bất kể bộ truyện mới có hàng trăm chương và hàng nghìn mục từ điển.
- **FR-002**: Khi mở một bộ truyện cũ chưa có trạng thái khởi tạo danh sách rà soát mới, hệ thống PHẢI thực hiện việc chuẩn bị danh sách cần rà soát ở nền theo từng phần nhỏ, nhường nhịp xử lý cho tương tác của người dùng để giao diện không bị đơ hoặc đứng hình.
- **FR-003**: Trong quá trình khởi tạo danh sách rà soát lúc chuyển truyện, hệ thống KHÔNG ĐƯỢC quét đối chiếu toàn bộ bảng từ điển lên từng chương; thay vào đó, hệ thống chỉ sử dụng lại các cảnh báo lỗi đã có sẵn trên chương và thực hiện các kiểm tra cấu trúc nhẹ trên những chương thực sự đã có bản dịch.
- **FR-004**: Việc đối chiếu chuyên sâu theo toàn bộ bảng từ điển PHẢI được giữ cho các luồng dịch thuật hoặc rà soát chủ động trên từng chương/đợt dịch cụ thể, không chạy đồng loạt trên toàn bộ truyện khi người dùng mới chỉ chuyển bộ truyện.
- **FR-005**: Khi bộ truyện không có chương nào đã dịch (tiến độ dịch bằng 0), việc chuẩn bị danh sách rà soát khi chuyển truyện PHẢI bỏ qua việc quét nội dung chương và hoàn tất gần như ngay lập tức.
- **FR-006**: Hệ thống PHẢI phân tách rõ trạng thái "chưa từng khởi tạo danh sách rà soát" với trạng thái "đã khởi tạo xong nhưng hiện không có chương lỗi nào", nhằm ngăn chặn việc quét lại toàn bộ bộ truyện ở các lần chuyển truyện tiếp theo.
- **FR-007**: Khi người dùng chuyển sang bộ truyện khác trong lúc tác vụ tải chương hoặc khởi tạo danh sách rà soát nền của bộ truyện trước vẫn đang chạy, hệ thống PHẢI hủy tác vụ cũ ngay lập tức và KHÔNG ĐƯỢC đánh dấu hoàn tất khởi tạo cho bộ truyện bị hủy giữa chừng.
- **FR-008**: Hệ thống PHẢI đảm bảo kết quả tải dữ liệu hoặc cập nhật nền phát sinh trễ từ một bộ truyện trước đó không bao giờ ghi đè lên trạng thái đang hiển thị hoặc dữ liệu lưu trữ của bộ truyện mới mà người dùng đã chuyển tới.
- **FR-009**: Khi đổi bộ truyện trong phiên làm việc đã mở qua nhiều phân vùng chức năng, hệ thống PHẢI ưu tiên phản hồi mượt mà cho phân vùng đang hiển thị trước mắt người dùng, tránh dồn việc dựng lại toàn bộ dữ liệu của các phân vùng đang ẩn làm khựng thao tác chuyển truyện.
- **FR-010**: Toàn bộ danh sách chương cần rà soát hiện có (các chương thiếu đoạn, thừa đoạn, sót chữ Hán, bản dịch trống hoặc ghi nhận đã có sẵn) và dữ liệu chương, bảng từ điển hiện hành PHẢI được bảo toàn nguyên vẹn qua các lần chuyển đổi bộ truyện.

### Key Entities *(include if feature involves data)*

- **Bộ truyện**: Đơn vị dự án dịch thuật gồm thông tin chung, bảng từ điển thuật ngữ, tập hợp các chương (chưa dịch và đã dịch) và danh sách chương cần rà soát.
- **Trạng thái khởi tạo rà soát nền**: Dấu hiệu phân biệt giữa bộ truyện chưa từng hoàn tất bước dựng danh sách rà soát sau nâng cấp với bộ truyện đã hoàn tất (dù hiện có ít, nhiều hay không có chương nào cần rà soát).
- **Danh sách chương cần rà soát**: Tập hợp các chương đang có vấn đề chất lượng hoặc cảnh báo còn tồn đọng kèm lý do tương ứng để người dùng theo dõi và xử lý tập trung.
- **Phiên chuyển đổi bộ truyện**: Ngữ cảnh hoạt động gắn với lần chọn bộ truyện mới nhất của người dùng, dùng để đảm bảo các tác vụ nền thuộc lượt chọn cũ bị hủy và không cập nhật nhầm sang bộ truyện hiện tại.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Thời gian từ lúc người dùng bấm chọn chuyển sang một bộ truyện lớn (tối thiểu 500 chương và 4.000 mục từ điển) đến lúc giao diện bộ truyện mới phản hồi tương tác (cuộn trang, chọn chương, chuyển khu vực làm việc) nhỏ hơn 300 mili-giây trong mọi tình huống thông thường.
- **SC-002**: Ứng dụng không xuất hiện tình trạng đơ giao diện hoặc treo màn hình trên 100% các thao tác chuyển đổi giữa các bộ truyện mẫu có quy mô 100 đến 700 chương và 300 đến 4.500 mục từ điển.
- **SC-003**: Khi người dùng bấm chuyển đổi liên tiếp giữa 4 bộ truyện khác nhau trong vòng 3 giây, bộ truyện được chọn sau cùng hiển thị đúng dữ liệu của chính nó và không có bất kỳ dữ liệu nào từ 3 bộ truyện trước ghi đè nhầm (tỷ lệ chính xác 100%).
- **SC-004**: Số lần quét khởi tạo danh sách rà soát cho cùng một bộ truyện khi chuyển đi rồi quay lại nhiều lần là tối đa 1 lần sau khi đã hoàn tất (0 lần quét lặp lại từ lần mở tiếp theo trở đi).
- **SC-005**: 100% các chương đã được ghi nhận cần rà soát từ trước hoặc có lỗi cấu trúc rõ ràng (bản dịch trống, thiếu/thừa đoạn, sót chữ Hán) trên truyện cũ vẫn được bảo toàn đầy đủ sau khi chuyển đổi truyện và hoàn tất khởi tạo nền.

## Assumptions

- Phần lớn người dùng quản lý đồng thời nhiều bộ truyện lưu cục bộ trên cùng một thiết bị, với quy mô thực tế có thể lên tới khoảng 1.000 chương và 5.000 mục từ điển mỗi bộ truyện.
- Việc đối chiếu sâu toàn bộ bảng từ điển lên nội dung văn bản đã được thực hiện trong các phiên dịch tự động, dịch từng chương hoặc thao tác rà soát/sửa lỗi chủ động, nên người dùng không cần hệ thống chạy lại bước đối chiếu từ điển toàn cục này ngay lúc mới bấm đổi truyện.
- Dữ liệu bộ truyện cũ đã lưu trên thiết bị được giữ nguyên cấu trúc thân thiện và tự động chuyển tiếp sang trạng thái mới khi khởi tạo nền hoàn tất mà không yêu cầu người dùng phải xuất hoặc nhập lại bộ truyện.
