# Curnul · Hướng dẫn cho Codex

Đọc [quy trình điều phối](docs/AGENT_WORKFLOW.md) và [các ca nghiệm thu](docs/QA.md) trước khi sửa ứng dụng. Dùng Node 24, npm với lockfile, Vite, React và TypeScript. Chỉ dùng dữ liệu giả lập.

- Với yêu cầu triển khai tính năng, tác nhân chính điều phối các tác nhân con theo quy trình. Mọi vai trò dùng `gpt-6.3-astra` với mức suy luận `medium`. Nếu môi trường thiếu cấu hình này, báo rõ giới hạn trước khi xác nhận quy trình đã chạy đúng cấu hình.
- Phân quyền ghi theo tệp. Tác nhân con không tạo thêm tác nhân. Người kiểm toán độc lập không chỉnh mã hoặc đáp án kiểm thử. Không dùng người viết mã tự xác nhận đạt.
- Xem trạng thái Git trước khi sửa. Giữ nguyên phần việc có sẵn của người khác. Không đưa khóa, dữ liệu thật, tài liệu nội bộ, đường dẫn máy cá nhân hoặc bản ghi trình duyệt chưa lọc vào kho.
- Chạy `npm ci` trong thư mục làm việc riêng khi khởi tạo hoặc đổi lockfile. Chạy `npm run check` và `npm run e2e` trên cùng bản mã. Ghi rõ phần chưa chạy, lỗi tái hiện được và bằng chứng. Không bỏ kiểm thử để có kết quả xanh.
- Chỉ commit, đẩy mã, tạo PR, hợp nhất vào `main` hoặc triển khai trong phạm vi người dùng đã cấp. Tôn trọng quy tắc bảo vệ nhánh. Không tự cấp quyền. Báo riêng trạng thái cục bộ, CI và nhánh đích.
