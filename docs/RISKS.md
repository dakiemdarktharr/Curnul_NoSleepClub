# Rủi ro khi dùng Curnul để điều phối công việc

**K01–K08 và J01–J08 đã duyệt về hướng xử lý.** Các hàng dưới đây là giả thuyết cần kiểm tra bằng dữ liệu giả lập. Chưa có kết quả đối chứng với nhà cung cấp. Xem [sáu bài thử](COMPETITION.md) và [kịch bản nghiệm thu](QA.md).

Tại `/#workspace`, máy chủ xử lý lời mời, phiên đăng nhập, vai trò và quy trình duyệt bằng chứng. Mỗi không gian có tệp SQLite riêng. Trên Vercel, bản chụp được lưu trong Blob riêng tư và kiểm tra ETag khi ghi. Phạm vi thử nghiệm giới hạn 4 MiB và 50 tài khoản mỗi không gian, chỉ dùng dữ liệu giả. Kết nối VNPT cho câu hỏi mẫu và đánh giá từng cặp SOP mặc định tắt, chờ tài liệu API và thông tin xác thực. Chưa gọi mô hình thật hay tích hợp OCR. Phân công theo ca vẫn là mô phỏng trong trình duyệt. Máy chủ đã hỗ trợ giữ lịch duyệt 30 phút trong một nhóm. Cần thử thêm tải đồng thời giữa các máy chủ. Bài thử phân trang và dữ liệu cũ dùng dữ liệu giả, chưa kết nối lịch ngoài.

Một trưởng ca có thể đọc “không tìm thấy người” theo ba nghĩa. Có thể thực sự thiếu người, hệ thống chưa đọc đủ dữ liệu hoặc phép tìm kiếm chưa kết thúc. Chỉ trường hợp đầu đủ căn cứ báo thiếu người. Trong hai trường hợp sau, cần nêu phần chưa kiểm tra và chuyển cho quản lý.

| Mã | Điều có thể sai | Ca thử và điều kiện đạt | Người phụ trách đề xuất |
| --- | --- | --- | --- |
| K01 | Lịch mới nhưng danh sách ủy quyền còn là bản hôm qua | Giữ bản quyền cũ, cập nhật lịch, rồi ngắt đồng bộ. Hiện mốc cập nhật từng nguồn. Khi quá hạn do đơn vị quy định hoặc thiếu mốc, dừng kết luận đủ quyền. Sau đồng bộ, tính lại đúng phiếu chịu ảnh hưởng. | Tích hợp |
| K02 | Hai bước cùng giờ đều tính một người dự phòng | Tạo hai bước 30 phút buộc bắt đầu cùng lúc, một người chỉ làm một bước. Báo thiếu một suất và nêu các bước tranh chấp. Dời một bước sang ngay sau bước kia thì hết thiếu. Nếu có hai phương án ngang nhau, không khẳng định một bước cụ thể chắc chắn sẽ dừng. | Vận hành |
| K03 | Danh sách ứng viên bị cắt ở trang đầu | Đặt người duy nhất đủ quyền ở dòng 101, giới hạn mỗi trang 100. Phải tìm thấy sau khi đọc đủ. Nếu trang hai lỗi, trả “chưa đủ dữ liệu”. Thử lại với thứ tự đảo ngược. | Tích hợp |
| K04 | Vòng phụ thuộc làm báo sai nguyên nhân chặn | Cho A chờ B, B chờ A. Dừng duyệt đồ thị, chỉ ra vòng cho người có quyền. Khi gỡ một cạnh, tính lại. Nếu người xem thiếu quyền đọc B, chỉ thông báo có phụ thuộc cần người phụ trách kiểm tra. | Quy trình |
| K05 | Người đủ điều kiện khi mở phiếu mất quyền trước lúc nhận việc | Hai phiên cùng chọn một người cho cùng khung giờ. Giữa lúc xem và lưu, thử thu hồi quyền hoặc đặt chỗ trước. Kiểm tra lại quyền và sức chứa trong cùng thao tác ghi. Không cho phép hai lần giữ chỗ vượt giới hạn. Ghi lý do từ chối và yêu cầu chọn lại. | Dịch vụ phân công |
| K06 | Người ngoài nhóm suy ra lịch nghỉ hoặc hạn mức cá nhân | Dùng hai tài khoản khác quyền xem cùng bước. Đổi lý do nghỉ nhưng giữ nguyên trạng thái bận. Tài khoản hạn chế phải nhận cùng kết quả, kể cả dữ liệu trả về, bản xuất và thông báo. Thử lọc nhóm nhỏ để phát hiện khả năng suy ra danh tính. | Quản trị dữ liệu |
| K07 | Hết thời gian tìm kiếm bị hiểu là không có lời giải | Dùng bộ nhỏ có phương án hợp lệ đã biết, buộc dừng sớm rồi chạy đủ. Lần đầu ghi “chưa kết luận” nếu chưa tìm thấy. Chỉ xác nhận không thể xếp khi đã kiểm tra hết tổ hợp nhỏ hoặc có bằng chứng ràng buộc loại hết phương án. Ghi riêng tình trạng đã xếp được nhưng chưa biết tối ưu. | Kiểm thử thuật toán |
| K08 | Chọn sai gói đối thủ hoặc cho Curnul biết trước đáp án | Khóa cùng dữ liệu, quyền, thời gian chuẩn bị và ca ẩn. Cho người thành thạo cấu hình từng phương án. Nếu thiếu gói, quyền, bằng chứng hoặc phát hiện lộ đáp án, loại điểm bài đó, giữ nguyên mẫu số và thử lại trên bộ mới. | Người đánh giá độc lập |

K03 xuất phát từ giới hạn mặc định 100 kết quả trong [Microsoft Schedule Assistant](https://learn.microsoft.com/en-us/dynamics365/common-scheduler/schedule-assistant). Đây là con số dùng dựng ca thử. K07 dựa trên việc [Timefold nêu nhiều lý do khiến công việc chưa được giao](https://docs.timefold.ai/employee-shift-scheduling/latest/faq/explaining-and-reviewing-plans). Cả hai đều cần thử riêng trên Curnul.

## Khi nào dừng?

- **Trước khi cho phép giao việc thật**, chặn thao tác nếu dữ liệu quyền quá hạn, chưa đọc đủ ứng viên mà cần kết luận thiếu người, có xung đột chưa giải quyết hoặc không thể kiểm tra lại quyền lúc lưu. Quản lý xử lý theo quy trình hiện hành. Bản mô phỏng trong trình duyệt chưa chứng minh được tính nhất quán giữa nhiều phiên.
- **Trước khi mở quyền xem**, nếu K04 hoặc K06 làm lộ thông tin, dừng chia sẻ phần liên quan. Kiểm tra lại bằng tài khoản hạn chế ở cả giao diện và phản hồi máy chủ.
- **Trước khi công bố tỷ lệ**, nếu T11 chỉ lặp thao tác lọc người của T9, gộp hai nhiệm vụ và chấm lại. Nếu T10 chỉ hiển thị sự cố do T11 dự báo, thử lại T10 bằng hồ sơ thiếu chứng từ, không có dữ liệu nhân sự. Nếu không tạo được quyết định riêng, không cộng thêm điểm.

Mỗi lần thử ghi mã ca, phiên bản, thời điểm, nguồn dữ liệu giả lập, quyền người xem, đáp án dự kiến, kết quả thực tế, bằng chứng, người xác nhận và ngày thử lại. Tách lỗi nghiệp vụ khỏi ca chưa đủ dữ liệu. Không đưa hồ sơ nhân viên hay lịch nghỉ thật vào kho công khai.

## K04 · Điều kiện xác minh trên máy chủ

Điều kiện do chủ nhóm nhập. Thuật toán không thể biết có thiếu một bước ngoài hệ thống. Một đường đi khép kín đủ để giải thích một lý do chặn, không bảo đảm đã liệt kê hết mọi vòng. Sau khi gỡ cạnh phải đọc lại trạng thái mới. Chỉ chủ nhóm thấy đường đi. Người khác chỉ nhận cảnh báo trên phiếu họ có quyền xem.

## K06 · Giới hạn kết quả kiểm tra

Khi phân công không đổi, người cùng dự án từng có thể nhận biết một thay đổi quản trị qua số phiên bản. Máy chủ nay chỉ trả số này cho chủ nhóm. Ca thử dùng lịch rảnh giả, không thu thập lý do nghỉ. Còn cần chủ dữ liệu đánh giá tình huống có thể suy ra danh tính từ thay đổi phân công được phép hiển thị, đặc biệt khi chỉ có một người đủ quyền.
