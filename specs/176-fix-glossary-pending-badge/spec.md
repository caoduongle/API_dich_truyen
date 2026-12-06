# Feature Specification: Sửa huy hiệu "chờ" của Từ điển hiển thị số mục chờ duyệt không thấy được

**Feature Branch**: `176-fix-glossary-pending-badge`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "từ điển bị 29 chờ mà có thấy cái gì đâu mà chờ"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Hiển thị đầy đủ mọi mục chờ duyệt khớp với số đếm trên huy hiệu (Priority: P1)

Khi người dịch nhìn thấy huy hiệu thông báo số lượng mục đang chờ trên tab Từ điển (ví dụ: `29 chờ`), khi mở tab Từ điển, người dịch nhìn thấy đầy đủ toàn bộ các mục đang chờ xử lý trong khu vực rà soát — bao gồm cả các mục AI nghi ngờ nhận diện sai lẫn các mục bị chặn do trùng lặp (trùng chữ Trung, trùng nghĩa Việt, hoặc trùng cả hai). Mỗi mục hiển thị rõ lý do phải chờ và giá trị đang tồn tại trong từ điển chính (nếu có) để người dịch đối chiếu và quyết định.

**Why this priority**: Đây là nguyên nhân cốt lõi gây mất niềm tin và bế tắc cho người dùng: hệ thống báo có 29 mục cần xử lý nhưng giao diện không hiển thị mục nào, khiến người dùng không thể duyệt hoặc dọn dẹp hàng chờ.

**Independent Test**: Mở một dự án có cả mục nghi AI nhận diện sai và mục trùng lặp trong hàng chờ, xác nhận số trên huy hiệu bằng đúng tổng số mục hiển thị trong khu vực rà soát, và khi hàng chờ rỗng thì cả huy hiệu lẫn khu vực rà soát đều ẩn.

**Acceptance Scenarios**:

1. **Given** dự án đang mở có 29 mục trong hàng chờ (gồm mục trùng lặp và/hoặc mục nghi AI nhận diện sai), **When** người dịch mở tab Từ điển, **Then** khu vực rà soát hiển thị đúng 29 mục tương ứng với huy hiệu `29 chờ`, mỗi mục nêu rõ lý do chờ và giá trị trùng trong từ điển chính (nếu có).
2. **Given** dự án đang mở có 0 mục trong hàng chờ, **When** người dịch xem thanh tab và nội dung tab Từ điển, **Then** huy hiệu số lượng chờ không hiển thị và khu vực rà soát cũng không hiển thị.

---

### User Story 2 - Xử lý từng mục hoặc bỏ qua tất cả được lưu bền vững và cập nhật huy hiệu ngay (Priority: P1)

Khi người dịch bấm "Xác nhận từ" hoặc "Loại bỏ" trên một mục chờ, hoặc bấm "Bỏ qua tất cả" (sau khi xác nhận hộp thoại cảnh báo), thay đổi được áp dụng ngay lập tức cho số đếm trên huy hiệu và được lưu vào dữ liệu dự án. Khi người dịch chuyển sang tab khác hoặc tải lại trang, các mục đã xử lý hoặc đã bỏ qua không xuất hiện lại.

**Why this priority**: Hiện tại thao tác "Bỏ qua tất cả" chỉ làm trống danh sách tạm trên màn hình mà không xóa khỏi dữ liệu dự án đã lưu, khiến huy hiệu chờ vẫn giữ nguyên con số cũ và toàn bộ mục quay trở lại sau khi mở lại tab.

**Independent Test**: Thực hiện xác nhận một mục, loại bỏ một mục, rồi bấm "Bỏ qua tất cả" và xác nhận; tải lại trang và kiểm tra huy hiệu lẫn danh sách rà soát đều phản ánh đúng trạng thái sau cùng.

**Acceptance Scenarios**:

1. **Given** hàng chờ có N mục, **When** người dịch bấm "Xác nhận từ" hoặc "Loại bỏ" trên 1 mục, **Then** mục đó biến mất khỏi khu vực rà soát, số trên huy hiệu giảm ngay xuống N - 1, và sau khi tải lại trang mục đó vẫn không quay lại hàng chờ.
2. **Given** hàng chờ có N mục, **When** người dịch bấm "Bỏ qua tất cả" và xác nhận đồng ý, **Then** toàn bộ N mục bị xóa khỏi dữ liệu hàng chờ đã lưu, khu vực rà soát biến mất, huy hiệu chờ biến mất, và sau khi tải lại trang huy hiệu vẫn không xuất hiện.
3. **Given** người dịch bấm "Bỏ qua tất cả" nhưng chọn "Hủy" ở hộp thoại xác nhận, **When** hộp thoại đóng lại, **Then** toàn bộ N mục và huy hiệu `N chờ` vẫn được giữ nguyên.
4. **Given** khu vực rà soát có mục chờ với lý do trùng chữ Trung mà người dùng chưa sửa chữ Trung, **When** người dịch bấm "Xác nhận từ", **Then** hệ thống chặn thao tác, hiển thị thông báo từ đã tồn tại trong từ điển chính, giữ mục lại trong khu vực rà soát và không thay đổi số trên huy hiệu; **When** người dịch sửa chữ Trung sang từ chưa có trong từ điển rồi bấm "Xác nhận từ", **Then** mục được thêm vào từ điển chính, biến mất khỏi khu vực rà soát và số trên huy hiệu giảm đi 1.

---

### User Story 3 - Đi thẳng tới khu vực rà soát từ huy hiệu (Priority: P2)

Khi người dịch thấy huy hiệu `N chờ` trên tab Từ điển và muốn xử lý ngay, người dịch có thể bấm vào huy hiệu (hoặc mở tab Từ điển từ trạng thái có mục chờ) để được đưa thẳng tới khu vực rà soát mà không phải tự cuộn trang tìm kiếm giữa giao diện quản lý từ điển.

**Why this priority**: Giúp rút ngắn thao tác tìm kiếm khi từ điển có nhiều bộ lọc, thẻ thống kê hoặc bảng dữ liệu dài, nhưng không chặn khả năng sử dụng nếu khu vực rà soát đã hiển thị ở đầu tab.

**Independent Test**: Bấm vào huy hiệu `N chờ` khi đang ở tab khác hoặc đang ở phần dưới của tab Từ điển và kiểm tra khung nhìn được đưa tới khu vực rà soát.

**Acceptance Scenarios**:

1. **Given** người dịch đang ở một tab khác (ví dụ Dịch Thuật) và tab Từ điển có huy hiệu `29 chờ`, **When** người dịch bấm vào huy hiệu hoặc chuyển sang tab Từ điển bằng huy hiệu đó, **Then** ứng dụng chuyển sang tab Từ điển và cuộn/đặt trọng tâm hiển thị ngay tại khu vực rà soát mục chờ.

---

### Edge Cases

- **Dữ liệu dự án cũ thiếu cờ đánh giá**: Các mục chờ được tạo từ phiên bản trước có thể thiếu trường cờ kiểm tra tay; hệ thống vẫn phải hiển thị chúng trong khu vực rà soát với nhãn lý do phù hợp thay vì bỏ qua.
- **Mục chờ có mã định danh trùng lặp**: Nếu dữ liệu hàng chờ chẳng may chứa hai mục trùng mã định danh, số đếm và danh sách hiển thị phải nhất quán, không làm kẹt thao tác xóa hoặc đếm sai lệch giữa huy hiệu và danh sách.
- **Mục chờ mới phát sinh trong lúc đang mở tab Từ điển**: Khi quá trình quét thuật ngữ hoặc dịch tự động chạy nền đẩy thêm mục mới vào hàng chờ trong lúc người dịch đang ở tab Từ điển, danh sách rà soát và huy hiệu phải cập nhật đồng bộ mà không cần tải lại trang.
- **Số lượng mục chờ lớn**: Khi hàng chờ có hàng trăm mục, thao tác "Bỏ qua tất cả" vẫn phải xóa dứt điểm toàn bộ và hiển thị danh sách không bị treo giao diện.
- **Mục chờ có chữ Trung rỗng hoặc dữ liệu không đầy đủ**: Nếu có mục thiếu phiên âm, thiếu ghi chú hoặc chữ Trung rỗng, mục vẫn hiển thị được trong khu vực rà soát để người dịch tự sửa hoặc loại bỏ.
- **Đồng bộ dự án giữa nhiều thiết bị**: Khi hàng chờ được cập nhật (xác nhận, loại bỏ, hoặc bỏ qua tất cả), trạng thái mới được lưu vào dữ liệu dự án để đồng bộ nhất quán.
- **Chuyển sang dự án khác khi đang có mục rà soát/chỉnh sửa dở**: Khi đổi dự án đang mở, danh sách rà soát và trạng thái chỉnh sửa tạm của dự án cũ phải được xóa sạch để không rò rỉ hoặc ghi nhầm sang dự án mới.
- **Mục chờ cùng mã được cập nhật từ nguồn khác (đồng bộ hoặc quét lại)**: Mục mà người dùng chưa chỉnh sửa phải tự động cập nhật nội dung mới theo dữ liệu dự án; mục mà người dùng đang sửa dở trong ô nhập phải giữ nguyên bản người dùng đang chỉnh.
- **Loại bỏ / bỏ qua tất cả trong lúc quét hoặc dịch nền đang chạy**: Tiến trình nền nếu ghi đè bằng trạng thái cũ của dự án có thể làm mục đã loại bỏ xuất hiện trở lại — **chưa xử lý trong phạm vi feature 176**.
- **Trùng nội dung (cùng chữ Trung nhưng khác mã định danh)**: Các mục từ nhiều lần quét có cùng chữ Trung nhưng khác mã định danh vẫn được đếm và hiển thị thành các mục riêng — nằm ngoài phạm vi gộp tự động của feature này.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Số lượng hiển thị trên huy hiệu chờ của tab Từ điển PHẢI luôn bằng đúng số lượng **mục chờ đã lưu** hiển thị trong khu vực rà soát của dự án đang mở.
- **FR-002**: Khu vực rà soát PHẢI hiển thị toàn bộ các mục trong hàng chờ duyệt của dự án, không phân biệt nguyên nhân bị đưa vào hàng chờ (bao gồm mục nghi AI nhận diện sai, trùng chữ Trung, trùng nghĩa Việt, và trùng cả hai).
- **FR-003**: Mỗi mục trong khu vực rà soát PHẢI hiển thị rõ lý do phải chờ bằng nhãn tiếng Việt dễ hiểu, kèm theo giá trị đang tồn tại trong từ điển chính khi mục đó có thông tin đối chiếu trùng lặp.
- **FR-004**: Thao tác "Bỏ qua tất cả" sau khi được người dùng xác nhận PHẢI xóa toàn bộ mục chờ khỏi dữ liệu đã lưu của dự án, thay vì chỉ ẩn danh sách tạm thời trên màn hình.
- **FR-005**: Thao tác "Xác nhận từ" và "Loại bỏ" trên từng mục PHẢI cập nhật ngay lập tức cả danh sách hiển thị lẫn số đếm trên huy hiệu và lưu trạng thái mới vào dự án.
- **FR-006**: Khi có mục chờ mới được thêm vào dự án trong lúc người dịch đang xem tab Từ điển (từ tiến trình quét hoặc dịch nền), khu vực rà soát và huy hiệu PHẢI tự động cập nhật theo dữ liệu mới nhất.
- **FR-007**: Hệ thống PHẢI giữ nguyên đầy đủ hành vi hỗ trợ hiện có đối với các mục nghi AI nhận diện sai (cảnh báo nghi ngờ, gợi ý cụm từ tương tự từ văn bản gốc và xem toàn văn chương gốc).
- **FR-008**: Thay đổi PHẢI tương thích ngược với dữ liệu hàng chờ của các dự án đã lưu trước đó mà không làm mất dữ liệu hay thay đổi cấu trúc lưu trữ hiện tại.
- **FR-009**: Người dùng PHẢI có cách đi thẳng tới khu vực rà soát từ huy hiệu chờ trên thanh tab để xử lý ngay không cần tự cuộn tìm.
- **FR-010**: Khi người dùng bấm "Xác nhận từ", nếu chữ Trung (sau khi chỉnh sửa, nếu có) tương đương Hán tự (giản thể/phồn thể) với một mục đã tồn tại trong từ điển chính, hệ thống PHẢI chặn thao tác xác nhận, giữ nguyên mục đó trong khu vực rà soát (không xóa khỏi hàng chờ) và hiển thị thông báo nêu rõ từ bị trùng, hướng dẫn người dùng sửa chữ Trung hoặc bấm "Loại bỏ". Quy tắc này áp dụng cho cả mục chờ đã lưu và mục xung đột nhập tệp.
- **FR-011**: Khi xác nhận thành công một mục chờ, thuật ngữ được thêm vào từ điển chính PHẢI bảo toàn các thông tin đi kèm của mục chờ (trạng thái ghim, hồ sơ nhân vật và tham chiếu chương nguồn nếu có).

### Key Entities *(include if feature involves data)*

- **Mục chờ duyệt**: Đại diện cho một thuật ngữ chưa được nạp trực tiếp vào từ điển chính; gồm chữ Trung, phiên âm, nghĩa Việt, phân loại, ghi chú ngữ cảnh, lý do bị chặn/chờ duyệt, giá trị trùng hiện có (nếu có), thời điểm tạo, tham chiếu chương nguồn và cờ đánh dấu cần kiểm tra tay.
- **Từ điển chính của dự án**: Tập hợp các thuật ngữ đã được chấp nhận sử dụng cho dự án; là nguồn đối chiếu để xác định giá trị trùng và là đích đến khi người dịch bấm "Xác nhận từ".

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Trong 100% trường hợp dự án có ít nhất 1 mục chờ đã lưu (kể cả khi chỉ có mục trùng lặp), số hiển thị trên huy hiệu tab Từ điển khớp tuyệt đối với số **mục chờ đã lưu** hiển thị trong khu vực rà soát (sai lệch = 0).
- **SC-002**: Sau khi người dùng thực hiện "Bỏ qua tất cả" và xác nhận, huy hiệu chờ biến mất (0 mục) và giữ nguyên trạng thái 0 mục sau khi chuyển tab hoặc tải lại ứng dụng trong 100% lần kiểm thử.
- **SC-003**: Người dùng có thể nhìn thấy và bắt đầu xử lý các mục chờ trong vòng tối đa 1 thao tác bấm kể từ khi thấy huy hiệu `N chờ`.
- **SC-004**: Không có mục chờ nào bị "mất tích" hoặc tồn tại âm thầm: tổng số mục đã xác nhận + số mục đã loại bỏ + số mục còn lại luôn bằng đúng tổng số mục ban đầu.

## Assumptions

- Cả mục nghi AI nhận diện sai và mục trùng lặp đều được hiển thị chung trong khu vực rà soát hiện có (không cần tách thành hai khu vực hoặc hai tab riêng biệt), phân biệt bằng nhãn cảnh báo/lý do ở đầu mỗi thẻ mục.
- Thao tác "Bỏ qua tất cả" có nghĩa là loại bỏ vĩnh viễn toàn bộ các mục hiện có trong hàng chờ của dự án sau khi người dùng đã xác nhận hộp thoại cảnh báo hiện có.
- Giữ nguyên toàn bộ nhãn tiếng Việt và thông báo hiện có trong ứng dụng, chỉ bổ sung nhãn tiếng Việt rõ ràng cho các lý do trùng lặp nếu chưa được dịch/hiển thị đầy đủ.
- Không yêu cầu thay đổi cơ chế tạo hoặc phát hiện mục chờ khi quét/dịch; phạm vi tính năng tập trung vào việc hiển thị, điều hướng và xử lý/lưu trữ hàng chờ nhất quán với huy hiệu đếm.
- Mục xung đột phát sinh khi nhập tệp cẩm nang với chiến lược rà soát chỉ tồn tại tạm trong phiên làm việc, hiển thị trong khu vực rà soát nhưng không lưu vào hàng chờ dự án và không tính vào huy hiệu đếm.
- Quy tắc chặn xác nhận trùng chỉ kiểm tra tương đương Hán tự trên chữ Trung (giản thể/phồn thể), không chặn theo trùng nghĩa tiếng Việt (vì nhiều từ Trung khác nhau có thể dùng cùng một nghĩa Việt).
- Rủi ro ghi đè hàng chờ từ tiến trình nền dùng snapshot cũ và việc gộp các mục chờ trùng nội dung khác mã định danh nằm ngoài phạm vi feature 176 (có thể xử lý ở feature riêng).
