# Feature Specification: Khắc phục lỗi ghi đè và lặp phân đoạn khi chia nhỏ đệ quy

**Feature Branch**: `184-fix-recursive-split-overwrite`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "bị lỗi; nhiều khi bị ghi đè khi đang chia đệ quy ; ví dụ chia thành A B C nhưng khi ghép lại thành C B C"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Bảo toàn đúng nội dung và đúng thứ tự từng phân đoạn khi chia nhỏ và ghép lại (Priority: P1)

Khi một chương truyện dài hoặc một chương gặp sự cố cần được chia nhỏ thành nhiều phần liên tiếp (ví dụ `A`, `B`, `C`) và xử lý độc lập — kể cả khi một phần tiếp tục được chia nhỏ đệ quy thành các phần con (`A1`, `A2`, `B`, `C1`, `C2`) — hệ thống phải bảo đảm kết quả của từng phần chỉ tương ứng với đúng phần nguyên tác của nó và được ghép lại theo đúng thứ tự gốc (`A`, `B`, `C`), tuyệt đối không bị ghi đè chéo hay lặp nội dung (như biến thành `C`, `B`, `C` làm mất toàn bộ phần `A`).

**Why this priority**: Ghi đè phân đoạn làm mất hẳn một phần nội dung gốc của chương và lặp lại một phần khác, gây hỏng bản dịch nghiêm trọng mà người dùng khó phát hiện ngay khi dịch hàng loạt.

**Independent Test**: Thực hiện dịch và biên tập lại một chương dài gồm các phần nội dung hoàn toàn phân biệt (`A`, `B`, `C`) trong điều kiện chia nhiều phần, chia đệ quy nhiều cấp và các phần hoàn thành lệch thứ tự thời gian (ví dụ `C` xong trước `A` và `B`); xác nhận bản ghép cuối cùng luôn chứa đầy đủ nội dung `A`, tiếp theo là `B`, rồi đến `C`, không mất phần nào và không lặp khối nào.

**Acceptance Scenarios**:

1. **Given** một chương được chia thành các phân đoạn liên tiếp `A`, `B`, `C` với nội dung nguyên tác khác biệt nhau, **When** các phân đoạn được xử lý và hoàn thành theo bất kỳ thứ tự thời gian nào (kể cả `C` hoàn thành trước `A` và `B`), **Then** kết quả ghép lại cuối cùng luôn giữ đúng thứ tự và nội dung `A` → `B` → `C`, tuyệt đối không trở thành `C` → `B` → `C` hay bất kỳ hoán vị/ghi đè nào khác.
2. **Given** một chương được chia đệ quy nhiều tầng (ví dụ chia lần 1 thành `A`, `B`, `C`, sau đó `A` tiếp tục tách thành `A1`, `A2` và `C` tách thành `C1`, `C2`), **When** toàn bộ nhánh con hoàn tất và ghép ngược lên từng tầng, **Then** kết quả cuối cùng luôn theo đúng thứ tự `A1` → `A2` → `B` → `C1` → `C2` và mỗi vị trí chứa đúng bản dịch của đoạn nguồn tương ứng.
3. **Given** quy trình chia nhỏ đệ quy có thể xảy ra ở cả giai đoạn dịch thô ban đầu lẫn giai đoạn biên tập/chuốt văn, **When** một chương trải qua chia nhỏ ở một hoặc cả hai giai đoạn, **Then** tính toàn vẹn nội dung và đúng vị trí từng phân đoạn được bảo toàn nhất quán xuyên suốt cả hai giai đoạn.

---

### User Story 2 - Cô lập tuyệt đối ngữ cảnh và kết quả giữa các nhánh chia khi thử lại, cứu nguy hoặc hủy giữa chừng (Priority: P1)

Khi một nhánh phân đoạn gặp lỗi, bị từ chối xử lý, phải thử lại, phải chia sâu thêm hoặc rơi về phương án cứu nguy cục bộ trong lúc các nhánh anh em đang chạy song song hoặc đã hoàn thành, dữ liệu đầu vào, ngữ cảnh liên kết và kết quả đầu ra của từng nhánh phải được cô lập hoàn toàn để nhánh này không thể vô tình đọc nhầm, dùng chung hoặc ghi đè kết quả của nhánh khác.

**Why this priority**: Trong thực tế, lỗi ghi đè phân đoạn thường bùng phát khi có nhánh lỗi phải chia đệ quy sâu thêm hoặc thử lại đồng thời với các nhánh khác; cô lập chặt từng nhánh loại trừ triệt để nguyên nhân gốc gây ghi đè.

**Independent Test**: Mô phỏng kịch bản chia chương thành `A`, `B`, `C` trong đó nhánh `A` gặp sự cố phải chia nhỏ tiếp và thử lại chậm hơn, trong khi nhánh `C` hoàn thành nhanh nhất; xác nhận nhánh `C` không thể ghi đè vị trí của `A`, và nếu người dùng hủy giữa chừng thì không có kết quả trễ nào ghi đè sang chương kế tiếp.

**Acceptance Scenarios**:

1. **Given** nhánh `A` gặp lỗi phải chia đệ quy sâu thêm và hoàn thành sau cùng trong khi nhánh `B` và `C` đã hoàn thành trước, **When** hệ thống ghép kết quả của cả ba nhánh, **Then** kết quả của nhánh `A` (sau khi phục hồi/chia sâu) vẫn đặt đúng tại vị trí đầu tiên và không bị thay thế bởi kết quả của `B` hay `C`.
2. **Given** một nhánh con rơi về phương án dự phòng cục bộ do nội dung khó xử lý trong khi các nhánh còn lại xử lý thành công, **When** hệ thống hợp nhất toàn chương, **Then** chỉ riêng vị trí của nhánh lỗi dùng kết quả dự phòng, còn các nhánh khác giữ nguyên kết quả đã xử lý đúng vị trí.
3. **Given** một chương đang trong quá trình chia đệ quy thì bị hủy bỏ hoặc chuyển sang chương khác, **When** các nhánh chạy dở kết thúc trễ, **Then** kết quả trễ bị loại bỏ hoàn toàn và không được ghi vào chương hiện tại hay chương kế tiếp.

---

### User Story 3 - Phát hiện và ngăn chặn ghép nhầm hoặc lặp khối phân đoạn bất thường trước khi chấp nhận kết quả (Priority: P2)

Trước khi chấp nhận và lưu bản ghép cuối cùng của một chương đã qua chia nhỏ đệ quy, hệ thống phải kiểm tra tính nhất quán giữa các phân đoạn đã ghép so với các phân đoạn nguyên tác tương ứng: nếu phát hiện hai phân đoạn có nguyên tác khác nhau nhưng đầu ra bị trùng lặp nguyên khối (kiểu `C`, `B`, `C`) hoặc một phân đoạn mang nhầm nội dung thuộc phân đoạn khác, hệ thống phải phát hiện và xử lý khắc phục (hoặc báo lỗi rõ ràng thay vì âm thầm lưu bản bị mất đoạn).

**Why this priority**: Ngay cả khi cơ chế điều phối đã cô lập các nhánh, chốt kiểm tra toàn vẹn sau khi ghép đóng vai trò lớp phòng vệ cuối cùng giúp phát hiện sớm trường hợp đầu ra bất thường từ phía bộ sinh bản dịch (ví dụ trả nhầm nội dung ngữ cảnh/phân đoạn khác) và không để người dùng nhận phải chương thiếu nội dung.

**Independent Test**: Tạo tình huống giả lập hai phân đoạn nguyên tác `A` và `C` khác nhau hoàn toàn nhưng đầu ra tại vị trí `A` bị trùng hệt đầu ra của `C`; xác nhận chốt kiểm tra phát hiện đúng lỗi lặp/ghi đè phân đoạn, không âm thầm chấp nhận bản ghép `C, B, C`, và xử lý lại riêng phần bị sai hoặc đánh dấu cần rà soát rõ ràng.

**Acceptance Scenarios**:

1. **Given** nguyên tác phần `A` và phần `C` khác nhau rõ rệt nhưng kết quả thu được tại vị trí `A` trùng lặp nguyên khối với phần `C`, **When** hệ thống hợp nhất các phân đoạn, **Then** hệ thống phát hiện bất thường ghi đè/trùng lặp phân đoạn thay vì âm thầm chấp nhận bản ghép `C, B, C`.
2. **Given** nguyên tác vốn có câu văn hoặc lời thoại ngắn lặp lại tự nhiên giữa hai phân đoạn (không phải ghi đè toàn khối), **When** hệ thống kiểm tra sau khi ghép, **Then** hệ thống không báo lỗi giả và vẫn ghép bình thường đúng thứ tự `A` → `B` → `C`.

---

### Edge Cases

- **Hoàn thành đảo ngược hoàn toàn**: Chia thành `A`, `B`, `C`, `D` nhưng thứ tự hoàn thành thực tế là `D` → `C` → `B` → `A`; kết quả ghép phải luôn là `A` → `B` → `C` → `D`.
- **Cây đệ quy lệch tầng**: Nhánh `A` hoàn thành ở độ sâu 1, nhánh `B` chia tới độ sâu 3, nhánh `C` chia tới độ sâu 2; việc hợp nhất ở mỗi tầng phải bất biến với độ sâu nhánh anh em.
- **Số phân đoạn lớn hơn 2 (chia 3, 4 phần hoặc nhiều lần chia đôi nối tiếp)**: Bao gồm trực tiếp ví dụ người dùng nêu (`A`, `B`, `C` → không bao giờ thành `C`, `B`, `C`).
- **Ngữ cảnh nối tiếp (continuity context) giữa các phân đoạn**: Khi truyền đoạn cuối của phần trước làm ngữ cảnh cho phần sau, đầu ra của phần sau không được lặp lại hoặc ghi đè nội dung của phần trước, và ngược lại phần trước không bị chèn nội dung phần sau.
- **Phân đoạn đầu chứa tiêu đề chương**: Khi phần `A` mang tiêu đề chương và phần `C` là phần cuối chương, việc ghép lại phải bảo toàn đúng tiêu đề ở đầu phần `A` và không để phần `C` chiếm vị trí đầu chương.
- **Nội dung lặp lại hợp lệ trong truyện**: Các đoạn thoại ngắn, tên chiêu thức, hoặc câu cảm thán lặp tự nhiên trong nguyên tác không được kích hoạt cảnh báo giả khi kiểm tra trùng lặp phân đoạn.
- **Phân đoạn không thể chia nhỏ thêm (1 đoạn duy nhất)**: Hệ thống xử lý an toàn mà không rơi vào vòng lặp chia vô hạn hay làm rỗng dữ liệu.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Khi chia một văn bản thành danh sách các phân đoạn theo thứ tự (`1..N`) ở bất kỳ tầng đệ quy nào, hệ thống PHẢI ánh xạ và lưu kết quả của mỗi phân đoạn vào đúng vị trí chỉ mục cố định tương ứng với phân đoạn nguyên tác của nó, bất kể thứ tự hoàn thành thời gian giữa các phân đoạn.
- **FR-002**: Mỗi phân đoạn và mỗi nhánh đệ quy con PHẢI nhận bản sao dữ liệu đầu vào và ngữ cảnh độc lập, tuyệt đối không dùng chung hay ghi đè trạng thái khả biến giữa các nhánh anh em hoặc giữa nhánh con với nhánh cha.
- **FR-003**: Nguyên tắc bảo toàn đúng vị trí và cô lập nhánh chia đệ quy PHẢI được áp dụng đồng nhất cho cả luồng dịch thô ban đầu lẫn luồng biên tập/chuốt văn.
- **FR-004**: Khi hợp nhất các phân đoạn con ở mọi tầng đệ quy, toàn bộ nội dung nguyên tác từ phân đoạn đầu đến phân đoạn cuối PHẢI được bao phủ đủ 100% đúng thứ tự gốc (không rơi mất phân đoạn nào, không chèn dư hoặc ghi đè phân đoạn này bằng phân đoạn khác).
- **FR-005**: Hệ thống PHẢI có bước kiểm tra toàn vẹn sau khi ghép phân đoạn để phát hiện trường hợp hai phân đoạn có nguyên tác khác nhau nhưng đầu ra bị trùng lặp nguyên khối (ví dụ `A, B, C` bị biến thành `C, B, C`), và xử lý khắc phục cục bộ hoặc từ chối chấp nhận âm thầm bản ghép hỏng.
- **FR-006**: Cơ chế phát hiện trùng lặp phân đoạn PHẢI phân biệt được sự ghi đè bất thường toàn khối với việc lặp câu ngắn hoặc lời thoại tự nhiên vốn có trong nguyên tác để tránh báo lỗi giả.
- **FR-007**: Khi một nhánh đệ quy gặp lỗi cần thử lại, chia sâu thêm, rơi về phương án cứu nguy cục bộ hoặc bị hủy ngang, kết quả hoặc trạng thái của nhánh đó KHÔNG ĐƯỢC làm sai lệch vị trí hay ghi đè kết quả của bất kỳ nhánh nào khác hoặc chương nào khác.

### Key Entities *(include if feature involves data)*

- **Phân đoạn nguồn (Source Chunk)**: Một phần liên tiếp cắt ra từ văn bản gốc của chương, gắn với vị trí thứ tự xác định (`vị trí 1..N`) và cấp độ chia đệ quy tương ứng.
- **Kết quả phân đoạn (Chunk Result)**: Nội dung đã xử lý (dịch thô hoặc biên tập) gắn chặt với đúng một phân đoạn nguồn theo vị trí cố định để hợp nhất theo đúng thứ tự.
- **Kiểm tra toàn vẹn hợp nhất (Merge Integrity Check)**: Cơ chế đối chiếu tập hợp kết quả phân đoạn trước khi ghép thành chương hoàn chỉnh nhằm phát hiện mất phân đoạn, sai vị trí hoặc trùng lặp nguyên khối bất thường giữa các phân đoạn có nguyên tác khác nhau.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% các trường hợp chia văn bản thành nhiều phân đoạn (2, 3 hoặc nhiều hơn) và chia đệ quy nhiều tầng trong điều kiện các phân đoạn hoàn thành bất kỳ thứ tự nào đều ghép ra đúng thứ tự `A → B → C` tương ứng với nguyên tác, 0 trường hợp ghi đè kiểu `C → B → C`.
- **SC-002**: 100% các tình huống có nhánh gặp lỗi phải thử lại, chia sâu thêm hoặc dùng cứu nguy cục bộ vẫn bảo toàn nguyên vẹn nội dung và vị trí của tất cả các nhánh anh em còn lại.
- **SC-003**: 100% trường hợp giả lập ghi đè/trùng lặp nguyên khối giữa hai phân đoạn có nguyên tác khác nhau đều bị phát hiện trước khi lưu kết quả, trong khi 0% trường hợp văn bản có câu lặp tự nhiên hợp lệ bị chặn nhầm.
- **SC-004**: 100% các kiểm định chất lượng và bộ kiểm thử hiện có của dự án tiếp tục đạt toàn vẹn sau khi khắc phục, không phát sinh suy giảm hiệu năng hay hồi quy trên các tính năng dịch, biên tập và bảo toàn tiêu đề.

## Assumptions

- Mục tiêu khắc phục áp dụng cho mọi luồng chia văn bản đệ quy hiện có trong ứng dụng (cả chia trước cho chương dài lẫn chia khi cứu nguy/thử lại, ở cả giai đoạn dịch thô và giai đoạn biên tập/chuốt văn).
- Không thay đổi cấu trúc lưu trữ chương hay định dạng dữ liệu người dùng hiện có.
- Không cần câu hỏi làm rõ bổ sung vì triệu chứng (`A B C` bị ghép thành `C B C`) và yêu cầu bất biến về thứ tự/toàn vẹn phân đoạn đã hoàn toàn rõ ràng.
