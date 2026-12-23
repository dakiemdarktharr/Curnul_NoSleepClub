# Kết nối VNPT cho bài thử quy trình đối soát

**Mặc định tắt.** Máy chủ đã có mã gửi yêu cầu HTTPS cho một bài thử cố định. Đã thử với phản hồi giả lập. Chưa xác nhận được địa chỉ SmartBot, cách xác thực hay cấu trúc phản hồi do ban tổ chức cấp. Chưa gọi VNPT, chưa đo độ chính xác và chưa tích hợp OCR. Không dùng kết quả mẫu để tuyên bố đạt tiêu chí tích hợp AI.

## Nguồn kiểm tra ngày 24/12/2026

- Mục 4 và 5 trong danh mục tài nguyên trên [trang cuộc thi VNPT AI](https://vnptai.io/sovereign-intelligence-now) liệt kê API hội thoại, hỏi đáp dựa trên tài liệu của SmartBot và OCR của SmartReader. Danh mục công khai không đính kèm hợp đồng API hoặc SDK cho hai mục này. [Cổng thí sinh](https://hackathon.vnptai.io/) yêu cầu đăng nhập.
- [Thông số SmartBot](https://vnptai.io/smartbot/vi/engine-specs) nêu khả năng tích hợp API và tạo văn bản theo định dạng. [Trang GenAI](https://vnptai.io/genai/landing.html) giới thiệu quản lý khóa theo workspace. Hai trang chưa đủ căn cứ để chọn đường dẫn Chat Completions, mã mô hình hay quy ước header.
- [SmartReader](https://vnptai.io/smartreader/vi) có chức năng đọc tài liệu. [Hướng dẫn tích hợp](https://console-smartreader.vnpt.vn/docs) chuyển tới đăng nhập khi tra cứu. Đội chưa dùng tài khoản hoặc gửi tệp.

## Điều kiện vận hành

Chỉ cấu hình sau khi người quản trị đối chiếu tài liệu dành cho đội thi với mã [vnpt.ts](../server/vnpt.ts), kiểm tra quyền gọi, hạn mức và chi phí. Nếu chưa khớp, giữ kết nối tắt. Tất cả biến dưới đây chỉ dành cho môi trường máy chủ. Không đặt trong biến `VITE_*`, mã giao diện, nhật ký hay kho Git.

| Biến | Vai trò |
| --- | --- |
| `VNPT_ENABLED` | Chỉ chuỗi `true` mới cho phép gọi. Bỏ biến để tắt. |
| `VNPT_WORKSPACE_CODE` | Mã của đúng một không gian Curnul được phép dùng. [service.ts](../server/service.ts) kiểm tra phiên và quyền chủ sở hữu trước khi gọi, giới hạn một lần thử mỗi 60 giây trong không gian này. |
| `VNPT_SMARTBOT_CONTRACT` | Cấu hình JSON do quản trị viên lập theo tài liệu được cấp. Không nhận cấu hình từ người dùng cuối. |
| `VNPT_ACCESS_TOKEN` | Bí mật bắt buộc để thay vào header đã khai báo. |
| `VNPT_TOKEN_ID`, `VNPT_TOKEN_KEY`, `VNPT_BOT_ID` | Chỉ cần khi mẫu cấu hình tham chiếu từng biến tương ứng. |

### Cấu trúc cấu hình của Curnul

Đây là quy ước nội bộ. Các tên biến, giới hạn và mẫu thử trong repo chưa được VNPT xác nhận là giao thức của hãng.

1. `url` là địa chỉ POST cố định. Mã hiện chỉ cho phép HTTPS trên `api.idg.vnpt.vn` với đường dẫn gồm chữ, số, gạch nối, gạch dưới và dấu phân cách thư mục. Đây là giới hạn triển khai, chưa xác nhận SmartBot dùng máy chủ này. Không gắn bí mật trong URL. Không tự thử đường dẫn khác. Nếu tài liệu cấp cho đội chỉ máy chủ khác, cần rà soát và sửa danh sách cho phép cùng bài kiểm thử trước khi bật.
2. `headers` ánh xạ tên header được phép sang một biến như `{{ACCESS_TOKEN}}` hoặc `Bearer {{ACCESS_TOKEN}}`. Các biến còn lại có dạng `{{TOKEN_ID}}`, `{{TOKEN_KEY}}`, `{{BOT_ID}}`. Chọn đúng quy ước theo tài liệu. Máy chủ tự đặt kiểu nội dung và kiểu phản hồi JSON.
3. `body` là đối tượng JSON chỉ chứa cấu hình cố định của bot và đúng một giá trị `{{PROMPT}}` để máy chủ thay bằng câu hỏi mẫu. Có thể dùng `{{BOT_ID}}` nếu được yêu cầu. Không đặt khóa, tài liệu hoặc dữ liệu khách hàng vào đây.
4. `path` là mảng chuỗi chỉ từng khóa đến câu trả lời trong JSON. Chỉ số mảng cũng viết dưới dạng chuỗi. Bộ đọc chỉ chấp nhận đối tượng JSON hoặc chuỗi JSON đúng định dạng của bài thử. Chưa hỗ trợ luồng sự kiện hay tệp nhị phân.

## Kết quả và cách kiểm tra

Chủ sở hữu yêu cầu thao tác `analyze`. Máy chủ tự dựng hai câu giả lập của §4 cùng ba số tiền lân cận 50 triệu đồng. Không dùng tên người, mã không gian, ticket hay văn bản do người dùng nhập. Mỗi lần gửi một yêu cầu, giới hạn 8 giây, không theo chuyển hướng và không tự thử lại. Phản hồi tối đa 64 KiB.

Đáp án kỳ vọng là `{"amount":50000000,"v1":true,"v2":false,"clause":4}`. Chỉ khi đủ và đúng cả bốn trường, Curnul mới trả thông báo chuẩn hóa. Dấu ✓ cho biết cần người thứ hai duyệt, ✗ cho biết không cần. Điều này chỉ kiểm tra một ca có đáp án biết trước. Không có thao tác phê duyệt tự động. Nếu dịch vụ trả lời khác, cấu hình thiếu hoặc kết nối lỗi, ứng dụng không dùng đáp án giả thay cho dịch vụ.

Chạy `npx vitest run tests/vnpt.test.ts` để kiểm tra bằng hàm gửi giả. Đường dẫn và cấu trúc trong [tệp kiểm thử](../tests/vnpt.test.ts) là ví dụ hư cấu, không dùng để cấu hình triển khai. Sau khi có tài liệu và quyền thử thực tế, cần xác minh riêng phản hồi từ dịch vụ, ghi ngày, phiên bản, độ trễ và chi phí. Không lưu bí mật hoặc nội dung thô trong biên bản.
