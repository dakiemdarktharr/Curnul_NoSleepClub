# Quyết định sản phẩm · 24/12/2026

Đã chốt tên Curnul, đội NoSleepClub, Dreamer 01 BFSI. Các mục dưới là hướng đã duyệt. Để biết phần đã thực sự triển khai hãy đọc [kiến trúc](ARCHITECTURE.md) và chạy [QA](QA.md).

## Nguyên tắc được giữ

- Cá nhân, nhóm, nhà tuyển dụng và doanh nghiệp dùng chức năng cơ bản miễn phí. Chỉ thu khi doanh nghiệp cần đồng bộ lớn, tích hợp hoặc AI nâng cao. Không bán dữ liệu cá nhân.
- Mặc định Activity theo ngày. Độ đậm phản ánh số kết quả khác nhau. Mở ngày xem sự kiện, khử trùng khi tính tổng. Không dùng biểu đồ đánh giá năng suất, đề xuất sa thải, chấm điểm con người hay phê bình tự động.
- Người viết tự soạn hoặc chọn công cụ viết riêng có quyền. Trong trình soạn, AI của Curnul chỉ cảnh báo dữ liệu nhạy cảm. Phân tích nghiệp vụ và gợi ý phân công là các luồng riêng.
- Doanh nghiệp được cấu hình phiếu bằng chứng chuyển tự động vào hộp thư riêng. Người nhận xác nhận, từ chối hoặc hỏi lại. Im lặng không phải đồng ý. Xác nhận vai trò, tác động, quyền xuất và xuất bản là các quyết định riêng. Khi nghỉ việc giữ phần được cấp, không giữ tài liệu gốc.
- Nhân viên có thể tự khai trước khi công ty tham gia. Reviewer có người thay và cơ chế kháng nghị. Thiếu lịch sử không được diễn giải là thiếu năng lực.

## H, G, I, J đã duyệt

| Nhóm | Phạm vi |
|---|---|
| H01–04 | Phân tích nghĩa thay đổi, truy nguyên nhiều vai trò trên cùng kết quả, bản đồ kỹ năng có nguồn, duyệt theo phiên bản |
| G01–04 | Giảm xác nhận hàng loạt, chống thông đồng, chống lộ metadata, giải thích lịch thưa theo giai đoạn công việc |
| G05–08 | Giá trị vận hành độc lập với tuyển dụng, đối chứng AI, chính sách theo thời điểm cấp, hiển thị bên trả phí và dừng khi vượt hạn mức |
| I01–04 | Gộp theo mã đáng tin, tách lịch sử và hiệu lực, kiểm soát xung đột người duyệt, đề cử người hỗ trợ bị bỏ sót |
| I05–08 | Lọc trước khi dùng dịch vụ ngoài, pilot không hồ sơ công khai, dự báo lượng phiếu mở lại, thử nhận diện tên |
| J01 | Mô phỏng vắng người và tính khả năng tiếp tục vận hành |
| J02 | So luật, AI, phương án kết hợp trên cùng đầu vào và ca ẩn |
| J03 | Chọn nguồn nghiệm thu chuẩn, nhờ chủ việc xác nhận nếu thiếu mã chung |
| J04 | Phê duyệt gắn phiên bản nội dung và quyền. Phiếu đến muộn chỉ có giá trị lịch sử |
| J05 | Phân biệt mất nguồn, thu hồi chia sẻ, tranh chấp và bác bỏ |
| J06 | Đo tổng chi phí 90 ngày so với cách ghép công cụ |
| J07 | Đo toàn bộ thời gian gồm chờ, sửa, ca chuyển người và phân vị 90 |
| J08 | Đo tính tự nguyện, khiếu nại và thời gian sửa theo vai trò |

[K01–08](RISKS.md) chờ duyệt. Tình huống kỹ thuật dùng để kiểm tra trước quyết định không thay đổi trạng thái này.
