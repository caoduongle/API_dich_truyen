# Feature Specification: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao, phục hồi lỗi định dạng đầu ra, tối ưu phân bổ lượt chuốt văn và chuẩn hóa kiểm tra tiêu đề ngoại lệ

**Feature Branch**: `187-stabilize-paragraph-structure-recovery`

**Created**: 2027-01-02

**Status**: Draft

**Input**: User description: "Phân tích kết quả dịch và nhật ký thực tế 10 chương truyện Nhà Sách Nửa Đêm (DAT_AUTO_Nhà_Sách_Nửa_Đêm_20270102_backup.json) trên mô hình nhẹ tốc độ cao: (1) 7/10 chương rơi vào vòng lặp chia đệ quy cấp 1→2→3 vì lệch cấu trúc đoạn 1-1 trên chương mật độ đoạn ngắn dày đặc rồi chạm trần ngân sách 12/12 và sót chữ Hán; (2) rò rỉ ký hiệu đánh dấu đoạn nội bộ (ví dụ `*<<P89>>`) vào bản dịch đã lưu ở chương `第一章 不要烧我！`; (3) chương `深夜书屋` (mục lục ngoại cỡ ~249 KB) chết ngay lần đầu do lỗi phân tích đầu ra có cấu trúc mà không phục hồi; (4) 4 chương bị cắt cụt ở GĐ2 và lượt chuốt thứ 2 tiêu cạn ngân sách khiến GĐ3 kiểm duyệt bị bỏ qua; (5) chương lời tác giả không đánh số `求打赏！` bị báo lỗi giả thiếu tiêu đề chương tiếng Việt và kẹt ở trạng thái cần người xem."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Dịch ổn định chương có mật độ đoạn ngắn dày đặc (100–250+ đoạn) mà không vỡ cấu trúc 1-1 hay rò rỉ ký hiệu nội bộ (Priority: P1)

Người dùng dịch các chương tiểu thuyết mạng có nhịp văn ngắt dòng rất ngắn (120–250+ đoạn ngắn chỉ vài chữ đến một câu mỗi đoạn) mà không còn gặp cảnh báo lệch cấu trúc 1-1 liên tiếp dẫn tới chia đệ quy 3 cấp, rơi xuống phiên âm Hán-Việt dự phòng và chạm trần ngân sách yêu cầu. Bản dịch sau khi lưu hoặc xuất hoàn toàn sạch ký hiệu đánh dấu đoạn nội bộ.

**Why this priority**: Trong nhật ký thực tế 10 chương, có tới **7/10 chương** (70%) bị vỡ cấu trúc đoạn ngay từ Giai đoạn 1, chiếm hết 12/12 yêu cầu khiến 6 chương bị chặn chuốt văn hoặc kiểm duyệt và 2 chương bị đánh dấu lỗi nghiêm trọng vì sót chữ Hán trên 50% số đoạn; đồng thời chương `第一章 不要烧我！` còn bị lọt trực tiếp `*<<P89>>` vào văn bản xuất ra.

**Independent Test**: Dịch thử một chương có 150–250 đoạn ngắn bằng mô phỏng phản hồi AI có gộp nhẹ vài cặp câu ngắn và kèm ký hiệu đánh dấu đoạn nội bộ bị bọc ký tự định dạng hoặc đặt cùng dòng; xác nhận hệ thống tiền phân đoạn theo mật độ đoạn trước lượt gọi đầu tiên, bóc sạch 100% ký hiệu nội bộ, không kích hoạt chia đệ quy sâu và giữ trọn bản dịch sạch.

**Acceptance Scenarios**:

1. **Given** một chương có mật độ đoạn ngắn dày đặc (ví dụ 120–250 đoạn, tổng số từ ở mức trung bình), **When** bắt đầu Giai đoạn 1, **Then** hệ thống chủ động tiền phân đoạn theo mật độ số đoạn trước lượt gọi đầu tiên để mỗi phần luôn nằm trong giới hạn theo dõi cấu trúc an toàn thay vì gửi nguyên khối lớn rồi rơi vào chia cứu nguy cấp 1 → 2 → 3.
2. **Given** phản hồi AI có chứa ký hiệu đánh dấu đoạn nội bộ bị bọc bởi ký tự trang trí/định dạng (ví dụ dấu hoa thị, dấu gạch ngang, ngoặc) hoặc nằm giữa dòng sau câu trước, **When** hệ thống giải mã, kiểm định và lưu bản dịch, **Then** ranh giới đoạn được khôi phục chính xác và **0** ký hiệu đánh dấu đoạn nội bộ còn sót trong bản dịch đã lưu hoặc tệp xuất.
3. **Given** một phân đoạn dài chỉ bị thiếu, gộp hoặc còn sót chữ Hán ở một tỷ lệ nhỏ số đoạn văn, **When** hệ thống hậu kiểm kết quả, **Then** chỉ nhóm đoạn lỗi được phục hồi cục bộ hoặc áp dụng dung sai hợp lý (khi đã dịch đủ nghĩa và sạch chữ Hán), thay vì hủy bỏ toàn bộ nhánh sạch và chia đệ quy nhiều tầng.

---

### User Story 2 - Phục hồi an toàn khi gặp phản hồi sai/cắt ngang định dạng cấu trúc hoặc chương ngoại cỡ (Priority: P1)

Khi AI trả về phản hồi có cấu trúc bị cắt ngang hoặc sai cú pháp (đặc biệt trên chương cực dài hoặc trang mục lục bị nhập nhầm thành chương), hệ thống không dừng đột ngột và bỏ qua chương ngay lần gọi đầu tiên mà chủ động chia nhỏ thích ứng hoặc hạ cấp an toàn trong phạm vi ngân sách yêu cầu của chương.

**Why this priority**: Trong nhật ký thực tế, chương đầu tiên (`深夜书屋`, chứa ~249 KB mục lục) thất bại ngay ở lần gọi đầu tiên với lỗi không thể phân tích dữ liệu cấu trúc và bị bỏ qua hoàn toàn mà không hề thử phục hồi bằng phân đoạn thích ứng.

**Independent Test**: Mô phỏng một chương ngoại cỡ hoặc phản hồi AI bị cắt ngang giữa cấu trúc; xác nhận hệ thống tự động chuyển sang nhánh phục hồi phân đoạn thích ứng trong giới hạn ngân sách yêu cầu, không sập hàng đợi và vẫn giữ an toàn dữ liệu các chương khác.

**Acceptance Scenarios**:

1. **Given** AI trả về dữ liệu có cấu trúc bị cắt cụt hoặc sai cú pháp trong quá trình dịch, **When** bộ phân tích phát hiện lỗi, **Then** hệ thống xếp sự cố này vào nhóm có thể phục hồi bằng phân đoạn thích ứng trong phạm vi ngân sách chương thay vì ném lỗi kết thúc và bỏ qua chương ngay lần thất bại đầu tiên.
2. **Given** một mục nhập có dung lượng hoặc số dòng vượt xa ngưỡng chương thông thường (như trang mục lục hàng trăm dòng), **When** bắt đầu xử lý, **Then** hệ thống chia trước thành nhiều phân đoạn giới hạn (không bị bó cứng chỉ chia đôi 1 lần) hoặc suy giảm an toàn trong trần ngân sách mà không làm gián đoạn hàng đợi dịch tự động.
3. **Given** người dùng chọn một mô hình nhẹ hoặc mô hình suy luận thế hệ mới chưa có trong danh sách cấu hình cứng, **When** gửi yêu cầu dịch hoặc chuốt văn, **Then** hệ thống vẫn cấp giới hạn độ dài đầu ra đủ rộng để giảm nguy cơ cắt ngang phản hồi giữa chừng.

---

### User Story 3 - Giảm cắt cụt Giai đoạn 2 và phân bổ ngân sách hợp lý giữa các lượt chuốt văn với kiểm duyệt chất lượng (Priority: P2)

Trong các chương cần mài giũa văn phong 2 lượt, Giai đoạn 2 không bị cắt cụt hàng loạt do gửi quá nhiều đoạn ngắn trong một lượt, và nếu ngân sách yêu cầu của chương sắp cạn sau khi lượt 1 đã hoàn tất sạch, hệ thống ưu tiên dành phần ngân sách còn lại cho bước kiểm duyệt chất lượng thay vì đốt hết vào lượt chuốt thứ 2.

**Why this priority**: Trong nhật ký thực tế, 4 chương (`第二章`, `第四章`, `第五章`, `第七章`) bị cắt cụt ở Giai đoạn 2; riêng `第四章` lượt 2 tốn thêm nhiều yêu cầu chia cứu nguy chỉ để cải thiện `6.7%` rồi chạm trần `12/12` khiến bước kiểm duyệt chất lượng bị bỏ qua hoàn toàn. Chỉ 2/10 chương đi tới được Giai đoạn 3.

**Independent Test**: Mô phỏng chu trình 2 lượt chuốt văn trên chương có nhiều đoạn ngắn và ngân sách giới hạn; xác nhận Giai đoạn 2 tiền phân đoạn theo mật độ đoạn, hoàn tác cục bộ các đoạn lỗi không tốn thêm yêu cầu, và dừng sớm sau lượt 1 để chừa ngân sách cho kiểm duyệt chất lượng khi số yêu cầu còn lại không đủ.

**Acceptance Scenarios**:

1. **Given** bản dịch thô có mật độ đoạn ngắn dày đặc, **When** bước chuốt văn Giai đoạn 2 bắt đầu, **Then** hệ thống tiền phân đoạn theo cả mật độ đoạn lẫn độ dài văn bản để hạn chế cắt cụt và tránh chia cứu nguy đệ quy sâu.
2. **Given** kết quả chuốt văn Giai đoạn 2 chỉ bị mất ranh giới hoặc thiếu neo ở một tỷ lệ nhỏ số đoạn, **When** hệ thống hậu kiểm, **Then** chỉ các đoạn lỗi được hoàn tác cục bộ về bản sạch của lượt trước (0 yêu cầu bổ sung) và toàn bộ các đoạn chuốt tốt còn lại được giữ nguyên.
3. **Given** lượt chuốt văn thứ 1 đã hoàn tất sạch và chương còn lại ít yêu cầu trong ngân sách (không đủ để vừa chạy lượt 2 vừa chạy kiểm duyệt chất lượng), **When** hệ thống chuẩn bị bắt đầu lượt 2, **Then** hệ thống dừng chuốt sớm, bảo lưu bản sạch lượt 1, ghi rõ lý do trong nhật ký và dành ngân sách còn lại cho kiểm duyệt/sửa lỗi.

---

### User Story 4 - Loại bỏ báo lỗi giả "thiếu tiêu đề chương" đối với chương ngoại lệ hoặc lời tác giả không đánh số (Priority: P2)

Các chương ngoại lệ hoặc lời tác giả không đánh số (như lời xin ủng hộ, thông báo nghỉ đăng, cảm nghĩ) sau khi được dịch sang tiếng Việt sạch chữ Hán không còn bị báo lỗi nghiêm trọng giả về việc thiếu tiêu đề chương tiếng Việt và kẹt ở trạng thái `"Cần người xem"`.

**Why this priority**: Trong nhật ký thực tế, chương `求打赏！` hoàn tất cả 2 lượt chuốt và kiểm duyệt sạch sẽ nhưng vẫn bị đánh lỗi nghiêm trọng `"Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch"`, sửa tự động không giảm được lỗi và kẹt lại danh sách `"Cần người xem"`.

**Independent Test**: Chạy kiểm tra tính toàn vẹn tiêu đề trên cả chương lời tác giả không đánh số (đã dịch sạch tiếng Việt, còn sót chữ Hán, hoặc mất dòng đầu) và chương chính có đánh số (thiếu tiêu đề, lệch số chương, còn chữ Hán); xác nhận loại bỏ 100% báo lỗi giả nhưng giữ nguyên 100% khả năng bắt lỗi thật.

**Acceptance Scenarios**:

1. **Given** một chương ngoại lệ/lời tác giả không đánh số (ví dụ `求打赏！`, thông báo nghỉ đăng, cảm nghĩ) có dòng mở đầu đã được dịch sang tiếng Việt tự nhiên và không còn sót chữ Hán, **When** kiểm tra tính toàn vẹn tiêu đề, **Then** không phát sinh lỗi thiếu tiêu đề chương tiếng Việt giả.
2. **Given** một chương chính có đánh số hoặc cấu trúc chính thức (ví dụ `Chương N`, `Hồi N`, `Ngoại truyện`, `Mở đầu`), **When** tiêu đề bị thiếu, còn chữ Hán hoặc lệch số chương so với nguyên tác, **Then** hệ thống vẫn phát hiện lỗi nghiêm trọng chính xác như trước đây.

---

### Edge Cases

- **Chương có hàng trăm dòng cảm thán/đối thoại cực ngắn (1–3 chữ mỗi dòng)**: Nếu AI tự nhiên gộp 2 dòng vi mô liền kề mà không mất nội dung và sạch chữ Hán, ngưỡng dung sai co giãn theo quy mô đoạn phải tránh kích hoạt chia đệ quy lãng phí toàn bộ ngân sách.
- **Ký hiệu đánh dấu đoạn nội bộ bị biến dạng**: AI có thể chèn dấu `*`, `**`, `-`, dấu ngoặc hoặc đặt ký hiệu tiếp theo ở cuối dòng trước thay vì đầu dòng mới — bộ giải mã và làm sạch phải xử lý triệt để cả hai trường hợp để không bao giờ rò rỉ ra bản dịch.
- **Mục nhập ngoại cỡ bất thường (như trang mục lục > 200 KB hoặc > 500 dòng)**: Nếu việc tách trước nhiều phân đoạn vượt trần ngân sách chương, hệ thống phải dừng gọn ở trần ngân sách, đánh dấu cần rà soát rõ ràng và không làm treo hay sập các chương tiếp theo trong hàng đợi.
- **Chương không đánh số nhưng bị bỏ sót dòng đầu hoặc còn chữ Hán ở dòng đầu**: Vẫn phải bị đánh lỗi sót nội dung/sót chữ Hán bình thường; chỉ miễn yêu cầu bắt buộc tiền tố `"Chương <số>"`.
- **Lượt chuốt văn thứ 1 chưa thể chạy do hết ngân sách**: Vẫn giữ nguyên hành vi bảo lưu bản dịch thô và đánh dấu cần rà soát rõ ràng; quy tắc dừng sớm bảo vệ ngân sách kiểm duyệt chỉ áp dụng từ lượt chuốt thứ 2 trở đi sau khi lượt 1 đã thành công.
- **Tương thích ngược với chương thường (20–60 đoạn) và dữ liệu đã lưu**: Không chia tách thừa đối với các chương ngắn/trung bình ổn định và không làm thay đổi dữ liệu lịch sử đang lưu trữ cục bộ.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI tiền phân đoạn chủ động theo **cả mật độ số đoạn văn lẫn độ dài nội dung** trước lượt gọi đầu tiên ở cả Giai đoạn 1 (dịch thô) và Giai đoạn 2 (chuốt văn) để mỗi phân đoạn luôn nằm trong giới hạn theo dõi cấu trúc an toàn của mô hình đang dùng.
- **FR-002**: Hệ thống PHẢI hỗ trợ tách trước thành nhiều hơn 2 phân đoạn (dựa trên kích thước và mật độ đoạn mục tiêu an toàn) đối với các chương cực dài hoặc có số lượng đoạn quá lớn thay vì chỉ chia đôi cố định một lần.
- **FR-003**: Bộ giải mã ký hiệu đánh dấu đoạn nội bộ PHẢI nhận diện chính xác cả các ký hiệu bị đặt trên cùng một dòng hoặc bị bọc bởi ký tự trang trí/định dạng văn bản, đồng thời PHẢI làm sạch 100% mọi ký hiệu đánh dấu đoạn nội bộ trước khi kiểm định, lưu trữ hoặc xuất bản dịch.
- **FR-004**: Khi một chương dài chỉ bị thiếu, gộp hoặc còn sót chữ Hán ở một tỷ lệ nhỏ số đoạn văn, hệ thống PHẢI ưu tiên phục hồi cục bộ từng nhóm đoạn lỗi (ở Giai đoạn 1) hoặc giữ lại cục bộ đoạn sạch từ lượt trước không tốn thêm yêu cầu (ở Giai đoạn 2) thay vì hủy toàn bộ bản dịch và kích hoạt chia đệ quy nhiều tầng.
- **FR-005**: Ngưỡng dung sai sai lệch cấu trúc đoạn ở Giai đoạn 1 PHẢI co giãn hợp lý theo quy mô số đoạn của chương đối với các chương mật độ đoạn dày đặc khi nội dung đã được dịch đầy đủ và không còn sót chữ Hán, tránh báo lỗi giả gây chia đệ quy không cần thiết.
- **FR-006**: Hệ thống PHẢI xem lỗi phân tích phản hồi có cấu trúc bị cắt ngang hoặc sai cú pháp là sự cố có thể phục hồi bằng phân đoạn thích ứng (trong phạm vi ngân sách chương) thay vì ném lỗi kết thúc và bỏ qua chương ngay lần thất bại đầu tiên.
- **FR-007**: Hệ thống PHẢI áp dụng giới hạn độ dài đầu ra phù hợp cho cả các mô hình nhẹ/suy luận thế hệ mới chưa có trong danh sách cấu hình cứng, tránh tình trạng cắt cụt phản hồi sớm do giới hạn đầu ra mặc định quá thấp.
- **FR-008**: Trước khi bắt đầu lượt chuốt văn thứ 2 trở đi (khi lượt 1 đã hoàn tất sạch), hệ thống PHẢI kiểm tra ngân sách yêu cầu còn lại của chương; nếu ngân sách còn lại không đủ để hoàn tất an toàn lượt chuốt bổ sung cùng bước kiểm duyệt chất lượng, hệ thống PHẢI dừng chuốt sớm, bảo lưu kết quả lượt 1 và dành ngân sách còn lại cho kiểm duyệt/sửa lỗi.
- **FR-009**: Bộ kiểm tra tính toàn vẹn tiêu đề chương PHẢI phân biệt giữa tiêu đề chương có đánh số/cấu trúc chính thức với tiêu đề chương ngoại lệ hoặc lời tác giả không đánh số (như lời xin ủng hộ, thông báo nghỉ đăng, cảm nghĩ).
- **FR-010**: Đối với chương ngoại lệ/lời tác giả không đánh số, hệ thống KHÔNG ĐƯỢC yêu cầu bắt buộc tiền tố `"Chương <số>"` mà chỉ kiểm tra dòng mở đầu đã có nội dung tiếng Việt hợp lệ và không còn sót chữ Hán; đối với chương có đánh số/cấu trúc chính thức, toàn bộ quy tắc kiểm tra hiện có (có tiêu đề tiếng Việt, không sót chữ Hán, khớp chính xác số chương) PHẢI được bảo toàn tuyệt đối.
- **FR-011**: Mọi hành vi phân đoạn, phục hồi cục bộ và bỏ qua lượt chuốt bổ sung PHẢI tuân thủ nghiêm ngặt giới hạn ngân sách yêu cầu mỗi chương đã thiết lập và ghi nhận nhật ký tiến trình rõ ràng cho người dùng.
- **FR-012**: Cải tiến KHÔNG ĐƯỢC làm thay đổi lược đồ dữ liệu lưu trữ hiện có, không yêu cầu thêm thư viện phụ thuộc ngoài, và bảo toàn nguyên vẹn toàn bộ quy chuẩn xuất bản và kiểm định hiện hành.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Trên tập chương mật độ đoạn cao tương tự *Nhà Sách Nửa Đêm* (130–250 đoạn/chương), tỷ lệ chương phải rơi vào chia cứu nguy đệ quy sâu (từ cấp 2 trở lên) ở Giai đoạn 1 giảm từ mức 70% (7/10 chương) xuống dưới 15%.
- **SC-002**: 0% bản dịch sau khi lưu hoặc xuất còn rò rỉ ký hiệu đánh dấu đoạn nội bộ (như `*<<P...>>` hoặc `<<P...>>`).
- **SC-003**: 100% trường hợp phản hồi có cấu trúc bị cắt ngang hoặc sai cú pháp đều kích hoạt nhánh phục hồi phân đoạn thích ứng trong ngân sách thay vì làm sập chương ngay lần gọi đầu tiên.
- **SC-004**: Tỷ lệ chương hoàn tất ít nhất 1 lượt chuốt văn phong và bước kiểm duyệt chất lượng trong giới hạn ngân sách mặc định tăng lên ít nhất 80% trên các chương truyện thông thường (so với 20% hoàn tất đủ chu trình trong nhật ký mẫu).
- **SC-005**: 0% cảnh báo giả `"Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch"` trên các chương ngoại lệ/lời tác giả không đánh số đã được dịch sang tiếng Việt sạch chữ Hán, trong khi vẫn giữ 100% khả năng phát hiện thiếu tiêu đề, sót chữ Hán hoặc lệch số chương ở các chương có đánh số.
- **SC-006**: 100% các cổng chất lượng và bộ kiểm thử tự động hiện có cùng kiểm thử hồi quy mới đều vượt qua hoàn toàn.

## Assumptions

- Tập tin sao lưu và nhật ký *Nhà Sách Nửa Đêm* phản ánh đúng đặc thù thực tế của tiểu thuyết mạng Trung Quốc hiện đại (nhiều đoạn thoại/cảm thán cực ngắn 1–5 chữ, xen kẽ các chương lời tác giả không đánh số, và đôi khi nguồn nhập có kèm mục lục rất dài ở chương đầu).
- Chương đầu (`深夜书屋`) trong dữ liệu mẫu thực chất là trang mục lục dài ~249 KB (~600 tiêu đề chương) bị gộp thành một chương từ nguồn nhập; phạm vi feature này tập trung vào năng lực xử lý và phục hồi an toàn của luồng dịch thuật và kiểm duyệt (không thay đổi định dạng tệp sao lưu hay phá vỡ cấu trúc lưu trữ hiện có).
- Giới hạn ngân sách mặc định mỗi chương (`12` yêu cầu) và các thiết lập tối ưu từ Feature 185 vẫn được giữ nguyên làm nền tảng điều phối.
- Không có yêu cầu nghiệp vụ mơ hồ nào cần hỏi thêm người dùng.
