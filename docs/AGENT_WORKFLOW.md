# Điều phối phát triển Curnul bằng Codex

Một phiên Codex đang chạy có thể tự phân việc, sửa, kiểm thử và chuyển kết quả cho người kiểm toán trong phạm vi đã giao. Tệp hướng dẫn này không khởi động tác nhân nền. CI chỉ chạy các bước khai báo trong workflow. Muốn xử lý yêu cầu mới, cần mở phiên hoặc có bộ kích hoạt đã được cấp quyền.

## Khởi tạo trên máy khác

Mở thư mục gốc của bản sao Git riêng. Kiểm tra `node --version` (24.x), `npm --version`, `git status --short --branch` và `git rev-parse HEAD`. Ghi SHA ban đầu. Đối chiếu các script trong `package.json` và workflow của kho trước khi chạy.

Trong cấu hình Codex dành cho dự án (`.codex/config.toml` nếu dự án được tin cậy), ghép các khóa sau vào bảng tương ứng. Giữ nguyên chính sách của máy. Xem [cấu hình Codex](https://developers.openai.com/codex/config-reference/) và [thiết lập tác nhân con](https://developers.openai.com/codex/subagents/).

```toml
model = "gpt-6.3-astra"
model_reasoning_effort = "medium"

[agents]
enabled = true
default_subagent_model = "gpt-6.3-astra"
default_subagent_reasoning_effort = "medium"
max_concurrent_threads_per_session = 3
```

Đây là cấu hình đề xuất. Kiểm tra phiên bản Codex hỗ trợ các khóa trên, tài khoản có quyền dùng model và không có hồ sơ vai trò ghi đè. Đối chiếu model và mức suy luận trong thông tin phiên của từng tác nhân nếu có. Ghi “chưa xác minh” khi thiếu bằng chứng. Nếu không tạo được tác nhân độc lập, vẫn chạy các phép thử cục bộ được phép và đánh dấu thiếu kiểm toán.

## Lệnh giao việc cho tác nhân chính

> Thực hiện [yêu cầu] trong [phạm vi tệp và quyền đã cấp]. Đọc AGENTS.md và docs/QA.md. Chốt đầu vào, đáp án và ca phản chứng trước khi sửa. Tạo các tác nhân con theo bảng bên dưới, cùng dùng gpt-6.3-astra medium. Tự điều phối đến khi đạt hoặc gặp điều kiện dừng. Trả về thay đổi, bằng chứng, rủi ro còn lại và trạng thái main.

| Vai trò | Lời giao việc cho từng tác nhân |
| --- | --- |
| Nghiệp vụ | Đọc hợp đồng dữ liệu đã thống nhất. Chỉ sửa [tệp logic]. Tái hiện lỗi, xử lý ca biên và trả về hành vi trước/sau cùng các giả định. |
| Giao diện | Chỉ sửa [tệp React và CSS]. Dùng hợp đồng đã chốt. Thử bàn phím, màn hình hẹp và trạng thái không đủ quyền. Báo tệp đã sửa và cách tái hiện. |
| Kiểm thử | Chỉ sửa [tệp kiểm thử]. Từ yêu cầu gốc, viết ca đúng và phản chứng. Ghi kết quả trước và sau sửa. Không thay kỳ vọng để khớp lỗi hiện tại. |
| Kiểm toán độc lập | Dùng phiên mới, chỉ đọc mã và kiểm thử. Nhận yêu cầu gốc, SHA hoặc bản chụp thay đổi, đáp án đã khóa. Tự chạy lại kiểm thử trong bản sao riêng, kiểm tra web và tìm ca làm sai kết luận. Báo từng lỗi kèm tệp, dòng, cách tái hiện, tác động và bằng chứng. Trả ĐẠT, CẦN SỬA hoặc CHƯA ĐỦ BẰNG CHỨNG. |

Chỉ mở vai trò cần thiết. Điều phối viên giữ các tệp dùng chung, chốt kiểu dữ liệu trước khi chạy song song và tuần tự hóa mọi sửa đổi trùng tệp. Kết thúc phiên triển khai để dành chỗ cho kiểm toán. Không chạy nhiều lần `npm ci` đồng thời trong cùng thư mục.

## Vòng chạy và sửa lỗi

1. Chuẩn bị bản làm việc riêng. Chạy từng lệnh sau và kiểm tra mã thoát. Cài Chromium khi máy chưa có bản phù hợp với Playwright. Trên runner Linux mới có thể cần `npx playwright install --with-deps chromium` nếu được phép cài thư viện hệ thống.

   ```sh
   npm ci
   npx playwright install chromium
   npm run check
   npm run e2e
   ```

2. Đối chiếu Vitest, kiểm tra kiểu, bản dựng Vite và Playwright với các ca liên quan trong [QA](QA.md). Mở ứng dụng ở địa chỉ cục bộ do Vite thông báo khi chạy `npm run dev`. Tự thao tác qua luồng chính, xem lỗi console, yêu cầu mạng và ảnh trước/sau. Tắt tiến trình do phiên tạo sau khi kiểm tra.
3. Chuyển bản đã tích hợp cho kiểm toán viên. Nếu chưa commit, cung cấp cả tệp mới và thay đổi chưa commit trong bản sao riêng. Chỉ ghi SHA gốc sẽ không đủ để tái hiện bản này.
4. Khi lỗi xuất hiện, giao lại đúng người sở hữu tệp, kèm ca tái hiện. Sửa nguyên nhân, thêm kiểm thử hồi quy, chạy lại cả hai bộ lệnh kiểm tra và kiểm toán lại bản mới. Nếu cùng lỗi tái diễn qua hai lần sửa, đổi cách tiếp cận và nhờ một phiên độc lập chẩn đoán. Giữ lại kết quả lỗi ban đầu, kể cả khi lần sau thành công.
5. Dừng nhánh công việc bị chặn khi cần thêm quyền, dữ liệu thật, chi phí ngoài phạm vi, quyết định nghiệp vụ còn mâu thuẫn hoặc đã hết phương án an toàn. Hoàn thành phần độc lập còn lại. Báo điều kiện để tiếp tục, tránh lặp vô hạn.

## Bằng chứng và điều kiện vào main

[Verify](../.github/workflows/verify.yml) chạy khi mở hoặc cập nhật PR, khi đẩy lên `main` và khi kích hoạt thủ công. Job `Audit, build and Chromium` dùng quyền đọc, giới hạn 20 phút. Muốn GitHub bắt buộc job này trước khi hợp nhất, quản trị viên cần chọn nó trong quy tắc bảo vệ nhánh. Tệp workflow tự nó chưa bật quy tắc đó.

Chạy `node scripts/audit.mjs` ở gốc kho sau khi thêm các tệp dự kiến vào Git và trước khi đẩy mã. [Bộ kiểm tra](../scripts/audit.mjs) đọc danh sách đường dẫn trong Git và kiểm tra 10 tài liệu trên đĩa có nội dung. Nó chặn tên bắt đầu bằng `.env` trừ `.env.example`, đồng thời cảnh báo qua mã thoát khác 0 khi tên tệp dữ liệu hay đường dẫn bộ mẫu có dấu hiệu chứa dữ liệu khách hàng, ví dụ `fixtures/customerRecords.ts`. CI chỉ ghi số lượng đường dẫn nghi vấn. Kiểm tra này có thể bỏ sót dữ liệu nhạy cảm trong tệp tên bình thường. Rà cả nội dung thay đổi, kể cả tệp ví dụ, trước khi đẩy. Nếu phát hiện dữ liệu thật, dừng phát hành và báo người phụ trách qua kênh được phép.

Ghi mỗi lượt theo mẫu `bản mã | vai trò | model thực tế | môi trường | lệnh và mã thoát | ca thử | mong đợi | quan sát | bằng chứng | kết luận`. Giữ log, ảnh và trace đã lọc ở nơi được phép. Tách ca chưa thử khỏi ca đạt.

Chỉ đề nghị hợp nhất khi cùng một bản mã đã qua kiểm thử cục bộ, kiểm toán độc lập, không còn lỗi chặn và các kiểm tra CI bắt buộc trên SHA đích của lần kiểm tra đã thành công. Đối chiếu đúng lần chạy trong GitHub Actions. Nếu mã đổi, chạy lại các bước trên bản mới. Khi CI chưa chạy, ghi trạng thái đang chờ.

Nếu đã được phép, đẩy nhánh làm việc, mở PR và theo dõi CI. Khi CI lỗi, lấy log đã lọc rồi quay lại bước sửa. Chỉ hợp nhất khi có quyền tương ứng và đủ phê duyệt theo chính sách kho. Sau đó xác minh mã trên `main` và báo kết quả CI sau hợp nhất riêng. Không ép đẩy, bỏ qua kiểm tra bắt buộc hoặc tự đổi quyền bảo vệ nhánh.
