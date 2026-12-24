# Kiến trúc web Curnul

Tài liệu bàn giao cho nhóm sản phẩm, kỹ thuật và kiểm thử. Mục 1 mô tả mô phỏng cục bộ. Đã có [workspace máy chủ](BACKEND.md) độc lập. Từ mục 2 là kiến trúc đích, chỉ những phần được xác nhận ở BACKEND đã triển khai phía máy chủ. Xem [phạm vi sản phẩm](PROPOSAL.md), [ca nghiệm thu](QA.md) và [lộ trình](ROADMAP.md).

## 1. Bản trình diễn

Curnul chạy một ứng dụng React và TypeScript trong trình duyệt. Vite đóng gói tài nguyên tĩnh vào `dist/`. Người xem có thể đọc và sửa toàn bộ trạng thái mẫu của trình duyệt. Chỉ nhập dữ liệu giả.

| Điểm vào | Trách nhiệm và giới hạn |
|---|---|
| [main.tsx](../src/main.tsx) | Điều hướng, đổi ngôn ngữ, tìm kiếm, lọc, thêm đóng góp và đổi trạng thái xét duyệt. Hồ sơ chỉ xuất vai trò mẫu. Chưa có xác thực danh tính hay liên kết xác minh bên ngoài. |
| [data.ts](../src/data.ts) | Sinh dữ liệu mẫu theo ngày đến 24/12/2026. Hợp nhất bản ghi mới và phần sửa với dữ liệu gốc. Khóa lưu cục bộ là `curnul.demo.v1`. |
| [Visuals.tsx](../src/Visuals.tsx) | Hiển thị thành viên, xu hướng và lịch. Kiểm tra từng ngày bằng cách mở các bản ghi nguồn. |
| [Labs.tsx](../src/Labs.tsx) và [engine.ts](../src/engine.ts) | Các tình huống độc lập dùng luật cục bộ. Đổi thẻ sẽ khởi tạo lại tình huống. Thao tác trong thẻ không thay đổi sổ hoạt động chung. |
| [engine.test.ts](../tests/engine.test.ts) | Kiểm tra luật mà không cần dựng giao diện. Phải kiểm tra thêm tích hợp, bàn phím và màn hình hẹp theo [QA](QA.md). |

**Ba đơn vị đếm cần phân biệt.** Một lượt sửa là một sự kiện. Trong cùng ngày, lịch gộp theo mã nguồn nếu có, nếu thiếu thì dùng mã bản ghi. Một kết quả nghiệm thu có thể trải qua nhiều ngày, nên cộng các ô lịch sẽ không cho số kết quả trong tháng. Với OUT-01, giữ cả tám sự kiện, bốn vai trò và một kết quả. Tách đơn vị trước khi gộp mã nghiệm thu.

**Khôi phục demo.** Vào Cài đặt, chọn Đặt lại demo và xác nhận. Trình duyệt xóa phần sửa cùng đóng góp tự thêm tại máy này. Khi trình duyệt chặn lưu, thử tải lại để nhận biết trạng thái tạm thời. Dữ liệu không đồng bộ sang máy khác.

**Giới hạn của luật mẫu.** Phân tích thay đổi chỉ đọc các trích đoạn dựng sẵn. Bản quét mờ và ngoại lệ tham chiếu chéo cần người kiểm tra. Công cụ truy vết xét phụ thuộc của phiếu hiện tại. Phân công kiểm tra người nhận theo quyền, lịch và xung đột. Mô phỏng nhân sự dùng một kịch bản riêng. Đối chiếu các ca nâng cao D–F trong [bài thử cạnh tranh](COMPETITION.md) trước khi ghi nhận kết quả. Chưa có OCR, AI, kết nối ngân hàng, máy chủ phân quyền hay sổ kiểm toán dùng chung. Bộ lọc chuỗi trên biểu mẫu chỉ nhắc người nhập.

### Ba ca vận hành có thể thử ngay

| Ca | Cách tái hiện | Ranh giới của mô phỏng |
|---|---|---|
| D · Phân công | OPS-44 có bốn ứng viên. Đúng 50 triệu đồng chỉ Hà đủ quyền. Tăng một đồng thì không ai đủ quyền. Đổi số tiền sẽ xóa lựa chọn cũ. | Hạn mức gắn với nhóm duyệt mẫu của OPS-44. Chưa đọc lịch hoặc quyền từ hệ thống ngoài. |
| E · Điểm nghẽn | OPS-43 cần OPS-47 đã xong và OPS-42 chờ chứng từ duyệt OPS-41. Duyệt đúng v3, quyền phiên bản 2, sau đó hoàn thành OPS-42 mới gỡ chặn OPS-43. Giao OPS-44 không xử lý được chuỗi này. | Chỉ trả đường chặn đầu tiên theo thứ tự phụ thuộc. Chứng từ là phiếu giả lập. Độ trễ OPS-44 là giả định tình huống, chưa tính từ nhật ký thời gian. |
| F · Mô phỏng nhân sự | Để Bình nghỉ, bỏ dự phòng và nhập 49999999. Chọn kiểm tra và duyệt cùng giờ. Chỉ Duy đủ điều kiện cho cả hai bước nên thiếu một người. Thêm Hà để đủ ca. | Tính sức chứa cho đúng hai bước đồng thời. Chưa tối ưu nhiều ca hay đồng bộ lịch thực. |

### Đăng nhập tổ chức trên workspace máy chủ

[OIDC tùy chọn](BACKEND.md#đăng-nhập-tổ-chức-bằng-oidc) chỉ áp dụng cho workspace máy chủ. Trình duyệt gửi `POST /api/organization/start` cùng origin. Máy chủ tạo `state`, `nonce` và PKCE S256, giữ dữ liệu giao dịch trong cookie mã hóa HttpOnly, SameSite=Lax, hạn 5 phút. Khi nhà cung cấp trả mã về callback, máy chủ dùng `openid-client` đổi mã, kiểm tra ID token bằng JWKS và đối chiếu issuer, audience, nonce cùng danh sách cho phép. Trình duyệt trở về `/#workspace` với phiên Curnul 12 giờ khi thành công.

[Ánh xạ tài khoản](../server/federation.ts) lưu giá trị băm của bộ `issuer`, `clientId`, `sub` trong bảng `federated_accounts` riêng của nhóm. Máy chủ kiểm tra danh sách cho phép khi đọc phiên và dùng vai trò trong SQLite. Khôi phục sang nhóm mới loại bỏ liên kết cũ. Chưa thử với nhà cung cấp thật.

Tham chiếu [OpenID Connect Core 1.0, mục 3.1.3.7](https://openid.net/specs/openid-connect-core-1_0.html) về kiểm tra ID token và [RFC 9700, mục 2.1](https://datatracker.ietf.org/doc/html/rfc9700) về bảo vệ luồng chuyển hướng.

## 2. Kiến trúc đích cho một phòng đối soát

Khởi đầu với một API chia theo mô-đun và một tiến trình xử lý nền. Dùng chung hợp đồng dữ liệu và luật nghiệp vụ. Chỉ tách dịch vụ khi đo được nhu cầu cô lập dữ liệu, mở rộng tải hoặc triển khai độc lập.

```text
Trình duyệt ── phiên đăng nhập ── API ── PostgreSQL
                                 │         └─ nhật ký và hàng đợi giao dịch
Nguồn được phép ─ bộ lọc tại nguồn ─ kho tài liệu riêng
                                 │
                                 └─ tiến trình nền ─ luật nội bộ
                                                  └─ OCR / AI được phép
                                                          │
                                      đề xuất và trích dẫn ─ người duyệt
```

Máy chủ xác định tổ chức, đơn vị, phạm vi và phiên bản quyền từ phiên đăng nhập. Áp cùng chính sách cho danh sách, tổng số, lịch, tìm kiếm, tệp tải và đường dẫn trực tiếp. Chỉ gửi trường cần thiết xuống trình duyệt. Tách kho tài liệu nội bộ khỏi bản xác nhận được phép xuất. Đơn vị vận hành chốt vùng xử lý, thời hạn lưu và cách xử lý yêu cầu xóa trước khi nhận tài liệu.

### Hợp đồng dữ liệu đề xuất

| Nhóm | Khóa và quy tắc |
|---|---|
| Tổ chức, thành viên, ủy quyền | Mọi bản ghi thuộc một tổ chức. Ghi đơn vị, kỹ năng đã xác minh, hạn mức kèm phép so sánh, lịch hiệu lực, múi giờ, vai trò xung đột và phiên bản quyền. |
| Tài liệu, phiên bản, điều khoản | Giữ mã nguồn, phiên bản, trang và khoảng văn bản. Khôi phục tạo phiên bản mới. Ghi quan hệ phụ thuộc giữa điều khoản và từng phiếu. |
| Sự kiện, kết quả, vai trò | Khóa chống trùng gồm tổ chức, đơn vị, hệ nguồn và mã sự kiện. Cùng khóa khác nội dung chuyển đối soát. Khóa kết quả gồm tổ chức, đơn vị và mã nghiệm thu chuẩn. Lưu sửa sai như bản ghi nối tiếp. |
| Phiếu, phụ thuộc, phản hồi | Gắn người duyệt, phiên bản nguồn và phiên bản quyền vào phiếu. Lưu riêng trạng thái đã hoàn tất, đang chờ và đủ điều kiện bắt đầu. Phát hiện chu trình trước khi giao việc. |
| Xác nhận, quyền xuất và chia sẻ | Xác minh vai trò và KPI riêng. Mỗi lần chia sẻ có phạm vi, người nhận, hạn dùng và trạng thái thu hồi. Phân biệt hết nguồn, mất quyền xem, tranh chấp và bị bác. |

### Giao dịch cần bảo toàn

1. **Nhận nguồn.** Kiểm tra quyền và khóa chống trùng trước khi ghi. Cùng một giao dịch ghi sự kiện và yêu cầu xử lý nền. Nếu hệ nguồn gửi lại sau khi mất kết nối, trả kết quả cũ. Thiếu mã nghiệm thu thì lưu đề xuất kèm lý do cho chủ việc xác nhận.
2. **Ghi quyết định.** Đọc lại quyền, lịch, xung đột và phiên bản ngay khi ghi. Nếu hai người cùng thao tác, chỉ cập nhật theo phiên bản phiếu đã đọc. Trả trạng thái xung đột để người đến sau tải lại. Phiếu v2 đến sau v3 chỉ bổ sung lịch sử v2. Không thay đổi xác nhận lịch sử khi xét hiệu lực hiện tại.
3. **Tìm việc bị chặn.** Duyệt các nhánh chưa hoàn tất, trả đường đi, lý do và người có thể xử lý. Khi gỡ một điều kiện, tính lại các phiếu phụ thuộc. Chờ chủ việc hoàn tất bước trung gian. Khi dự báo ca trực, tính sức chứa theo khung giờ để tránh xếp một người vào hai bước đồng thời.
4. **Rút quyền.** Khi nhân viên rời đơn vị, đóng phiên và quyền mở nguồn. Xét lại từng giấy xác nhận đã cấp. Đường dẫn chỉ trả trường còn hiệu lực. Thử cả URL cũ, tổng đếm, dữ liệu lưu tạm và tệp xuất. Tệp đã tải xuống không thể được thu hồi bằng cách khóa một đường dẫn.

## 3. Tác nhân hỗ trợ trong sản phẩm

Luồng này phục vụ người nghiệp vụ. Hoạt động điều phối lập trình viên và tác nhân viết mã được mô tả riêng trong [AGENT_WORKFLOW.md](AGENT_WORKFLOW.md).

| Bước | Tác nhân được làm | Người có quyền quyết định |
|---|---|---|
| Tiếp nhận | Kiểm tra nguồn được phép, phân loại, che dữ liệu và ghi phạm vi xử lý. Nếu chưa rõ quyền thì dừng yêu cầu gửi ra ngoài. | Chủ dữ liệu duyệt nguồn và nơi xử lý. |
| Đọc thay đổi | Trích đoạn đã cho phép, dẫn trang và điều khoản, đưa ví dụ sát ngưỡng. Luật tính lại kết quả số. | Kiểm soát viên đối chiếu hai nguồn và sửa hoặc bác đề xuất. |
| Đối soát | Gợi ý liên kết, nêu bằng chứng và người có thể làm chứng. | Chủ việc xác nhận gộp hoặc tách. Người được ghi công có thể yêu cầu sửa hoặc từ chối. |
| Điều phối | Liệt kê điều kiện còn thiếu, người đủ điều kiện và tác động nếu vắng người. | Trưởng ca chọn người. Máy chủ kiểm tra lại trước khi giao. |
| Công bố | Chuẩn bị bản xem trước theo danh sách trường được phép. | Đơn vị cấp quyền xuất, cá nhân chọn chia sẻ. Mặc định tắt khi thử nghiệm. |

Tác nhân chỉ ghi bản nháp. Tách nội dung tài liệu khỏi chỉ dẫn vận hành. Không cho mô hình tự gọi chức năng duyệt, cấp quyền, gửi thư hoặc chấm điểm nhân viên. Mỗi đề xuất lưu nguồn, phiên bản mô hình và luật, thời gian, chi phí và người quyết định. Nếu nguồn thay đổi, hủy hiệu lực bản nháp. Nếu quá hạn, vượt ngân sách, sai trích dẫn hoặc thiếu quyền, chuyển sang hàng chờ thủ công và ghi lý do. Thử lại theo mã yêu cầu để tránh gửi trùng.

## 4. Vận hành và khôi phục

- Tách môi trường phát triển, thử nghiệm và vận hành. Chỉ dùng dữ liệu giả trong bản web tĩnh và CI. Giữ bí mật kết nối ở phía máy chủ. Kiểm tra chéo hai tổ chức và thử tình huống người tạo phiếu tự duyệt trước mỗi đợt phát hành.
- Theo dõi độ trễ API, tuổi phiếu lâu nhất, lỗi đồng bộ, chi phí mỗi hồ sơ và số ca chuyển người theo nguyên nhân. Dùng mã tương quan để điều tra. Loại nội dung nguồn, danh tính và khóa truy cập khỏi log kỹ thuật.
- Chuẩn bị công tắc tắt từng kết nối và AI. Khi có sự cố, dừng phát sinh yêu cầu mới, giữ hàng chờ, quay lại quy trình thủ công và đối chiếu mã sự kiện trước khi phát lại. Kiểm thử phục hồi bản sao lưu trên môi trường tách biệt. Chỉ mở lại sau khi chủ dữ liệu và vận hành xác nhận số liệu.

## Phân công một lô phiếu duyệt

Trình duyệt chủ nhóm dùng quy hoạch động trên các tập con của tối đa 12 phiếu. Với từng người rảnh, xét các phiếu đúng quyền, loại người tự duyệt và ca đã giữ. Tối đa hóa số phiếu ghép được rồi tối đa hóa số cặp có ít nhất một đóng góp đã xác minh cùng vai trò và dự án. Khối lượng đóng góp không tăng trọng số. Hai phiếu ngoài dự án cùng thuộc phạm vi chung. Chỉ xét lịch sử hiện có trong nhóm. Đây là tín hiệu tham khảo, không xác nhận trình độ hoặc hạn mức nghiệp vụ. Máy chủ kiểm tra quyền và lịch cho lô chủ nhóm xác nhận. Máy chủ không áp đặt lựa chọn theo kinh nghiệm.

## Hạn mức duyệt theo dự án

Chính sách tùy chọn nằm trên dự án. Bảng project_authorities gắn hạn mức với thành viên và vai trò đóng góp. Số tiền giả lập đi cùng lịch sử phiếu, tách khỏi nội dung do tác giả gửi. Trình duyệt lọc ứng viên, máy chủ kiểm tra lại khi ghi. Hạn mức được chủ nhóm khai báo thủ công. Thử nghiệm này chưa xác thực dữ liệu từ hệ thống ủy quyền của tổ chức, chưa chống được việc người quản trị nhập sai số tiền và không gửi lệnh thanh toán.

## Đồng bộ hai nguồn mẫu qua GitHub

Hai tệp JSON công khai theo từng bản phát hành mô phỏng hệ thống phiếu và kho SOP. Đọc ngoài giao dịch SQLite để thao tác đăng xuất, đổi quyền hoặc sửa dữ liệu không phải chờ mạng. Sau kiểm tra lại phiên và dữ liệu nguồn, nhập cả hai, đối chiếu liên kết và ghi nhật ký trong cùng giao dịch. Chỉ giữ lần thành công gần nhất trên giao diện. Mỗi yêu cầu thành công có một dòng lịch sử riêng kể cả khi không đổi nội dung. Hai tệp dùng chung GitHub, chưa kiểm chứng khả năng vận hành của hai nhà cung cấp độc lập.

## Bảng dữ liệu và thử SOP có tính giờ

Màn hình chính dùng bản ghi giả trong trình duyệt. Các biểu đồ cơ cấu và khối lượng loại bản ghi bị từ chối. Bộ chọn thành viên chỉ lọc lịch ngày. Phiên máy chủ có thẻ thống kê riêng theo dự án và vai trò hiện hành. Thẻ lấy dữ liệu từ cùng danh sách được phép hiển thị. Không gửi định danh hay số liệu của nhóm về demo.

Bảng SQLite `trial_releases` ghi một mốc mở hàng đợi trên mỗi phiên bản thử nghiệm của nhóm. Bảng `trial_claims` giữ từng lần giao việc, thời điểm nhận và kết thúc. Phiên bản phụ thuộc vào danh mục ca và gợi ý. Chỉ trả ca đang làm và thống kê chung, không trả đáp án chuẩn. Đối chiếu theo cặp chỉ xuất hiện khi cả ba phương pháp đủ cùng 30 ca. Khi phục hồi sang nhóm mới, giữ điểm thuật toán đã khóa và xóa cả mốc mở lẫn lượt bấm giờ để không trộn hai nhóm người dùng.

### Trạng thái dừng SOP

Máy chủ ghi trial_stops theo phiên bản bộ ca trong cùng giao dịch với quyết định và nhật ký. Đổi thuật toán không mở lại lô. Khi gần đầy, giao dịch dừng được dùng vùng dự phòng trong giới hạn 4 MiB. Trạng thái cuối loại bỏ nhiệm vụ, gợi ý và điểm ở cả hai đường đọc. Người duyệt chỉ nhận thời điểm dừng. Phục hồi giữ chốt và kiểm tra quyết định cũ trước khi xóa hàng đợi. Định dạng cũ chỉ hỗ trợ một lô có một bộ nhãn đã khóa. Dữ liệu mơ hồ khiến phục hồi bị từ chối.

### Phạm vi thống kê

Máy chủ trả tiêu đề HTTP X-Curnul-Snapshot-At theo mili giây cùng các phiếu đã lọc theo tài khoản, dự án và hạn mức. Máy khách kiểm tra lại hạn quyền, dùng chung tập phiếu với danh sách và tính theo ngày Việt Nam. Cột 7 và 30 ngày gom từng ngày, cột 90 ngày gom 6 ngày. Mỗi phiếu thuộc một cột, kể cả khi có nhiều phiên bản. Lịch cá nhân dùng sự kiện theo ngày và có thể có tổng khác. Không lưu nội dung hoặc bộ lọc vào bộ nhớ trình duyệt.

### Rút nguồn có phiên bản

Chỉ chấp nhận cờ withdrawn bằng true với mã và phiên bản hợp lệ. SQLite dành riêng title rỗng cho mã đã rút. Mã này vẫn tính vào giới hạn 200 và số lượng kiểm tra khi đồng bộ. Thống kê added tính mã mới kể cả khi nhận lệnh rút trước bản đầu. updated tính phiên bản mới hơn. Các bản ghi đang rút nằm riêng trong inbox.withdrawn của chủ nhóm. Cùng phiên bản khác nội dung làm hủy cả giao dịch. Phiên bản mới hơn có tiêu đề hợp lệ mở lại bản ghi chờ, cần xác nhận cặp mới và không tự cấp lại quyền. Lịch sử vẫn giữ tiêu đề cũ. Rút nguồn không phải xóa dữ liệu theo yêu cầu.

### Kháng nghị theo phiên bản

Dùng work_history để lấy tài khoản đã từ chối hoặc yêu cầu sửa gần nhất trên đúng phiên bản và kiểm tra yêu cầu trùng. Bản chiếu của tác giả chỉ nhận cờ đủ điều kiện cho nguồn liên kết và mã lý do khi chờ. Chủ nhóm có ID để lọc phân công. Máy chủ kiểm tra riêng tại bước ghi. Người ra quyết định ban đầu không thể tự xử lý kháng nghị, kể cả chủ nhóm. Sau khi xác minh lại, tài khoản đó không thể yêu cầu sửa cùng phiên bản nhưng vẫn có thể thu hồi quyền xuất nếu được phép. Hoàn nguyên đề cử đã đóng và mở phiếu trong cùng giao dịch. Không chạy lại tác dụng phụ đóng đề cử khi phát lại quyết định cũ.

### Cách tính thời gian theo vai trò

Đọc toàn bộ work_history theo seq trong giao dịch đọc của chủ nhóm. Vai trò lấy từ phiên bản tạo hoặc sửa phiếu khi lượt bắt đầu. Thiếu vai trò thì tăng unknownRole, không thế bằng vai trò mới. Kháng nghị hoàn tất khi có quyết định duyệt, yêu cầu sửa hoặc từ chối trên đúng phiên bản. Yêu cầu sửa phiếu thủ công hoàn tất khi có phiên bản kế tiếp. Kháng nghị sau yêu cầu sửa ngắt lượt sửa. Sửa khi đang kháng nghị, rút nguồn hoặc phục hồi có thể ngắt lượt kháng nghị. Phiếu liên kết cần đề cử mới để sửa nên không tính thời gian sửa theo mã phiếu.

Tổng mở bằng đang chờ cộng gián đoạn cộng hoàn tất cho từng loại và vai trò. Mẫu đo chỉ gồm lượt hoàn tất có hai mốc thời gian hợp lệ và không đảo thứ tự. Trung vị lấy trung bình hai giá trị giữa khi số mẫu chẵn. P90 lấy giá trị thứ ceil(0,9 × n) trong danh sách tăng dần, đếm từ 1. Thời gian này bao gồm chờ. Không dùng cho đánh giá nhân viên.

### Mô hình J06

Hai cột dùng chung số hồ sơ trong 90 ngày và đơn giá giờ giả định. Chi phí ngoài nhân công gồm giấy phép, thiết lập, vận hành và API trong kỳ. Tránh đếm hai lần khoản đã nằm trong giấy phép. Nhân công bằng số giờ duyệt, sửa sai và bảo trì thực làm nhân với đơn giá. Không lấy thời gian chờ trong báo cáo J08 làm giờ công. Tổng chia cho số hồ sơ cho chi phí mỗi hồ sơ. Cam kết còn lại cộng riêng vào tổng có nghĩa vụ. Chênh lệch bằng phương án ghép trừ Curnul. Giờ hòa vốn bằng phần chi phí ngoài nhân công tăng thêm của Curnul chia đơn giá, tối thiểu bằng 0.

Chỉ tính tổng khi đủ đầu vào. Khoản chưa biết làm kết quả liên quan chưa xác định. Tạm tính chỉ cộng các phần đã biết. Số tiền là VND. Không tự đổi tỷ giá hay tạo báo giá đối thủ. Máy chủ lưu các giả định, trình duyệt tính lại. Kịch bản không cấp quyền mua dịch vụ hay gọi AI.

### J08 · Lựa chọn ghi công theo vai trò

Mỗi phiếu verified hiện hành đóng góp một lần vào mẫu số của vai trò trên phiếu nếu tác giả còn được phép đóng góp. Kiểm tra tài khoản, liên kết OIDC và quyền dự án. Tác giả có thể có nhiều phiếu. Ưu tiên trạng thái confirmed hiện hành. Nếu chưa xác nhận, chỉ tính đã rút khi sự kiện gần nhất trong nhóm verify, confirm, withdraw cùng phiên bản theo thứ tự ghi là withdraw. Lịch sử cũ thiếu phiên bản không đủ để kết luận đã rút. Thay đổi quyền có thể làm thay đổi mẫu số. Đây là ảnh chụp khi mở báo cáo, không phải đoàn hệ cố định theo thời gian.

### Mốc 3 · Đồng bộ bốn trang

Tách tải mạng khỏi giao dịch ghi. Kiểm tra lại phiên, quyền, số mã và phiên bản hộp thư sau khi tải xong. Dù kết quả đến lệch thứ tự, xử lý ticket 1, 2 rồi SOP 1, 2. Đối soát đề cử một lần sau bốn trang. Mỗi lần nhập thành công ghi một nhật ký tổng hợp theo nguồn, kể cả lần phát lại không đổi nội dung. Bản 4 là tập cố định, không mô phỏng con trỏ động của nhà cung cấp.

### Mốc 6 · Ghi đồng thời và dự phòng dung lượng

Hai tiến trình có thể đọc cùng phiên bản Blob. Hàng đợi cục bộ không khóa được tiến trình kia. Sau khi kho từ chối ghi theo ETag, máy chủ bỏ bản SQLite tạm và mở lại dữ liệu mới, kiểm tra phiên, quyền và phiên bản trước khi ghi lại các thao tác được phép. Giao dịch không thể phát lại dừng ở 409. Mất xác nhận từ kho là trạng thái chưa rõ. Bài đo hai bản dịch vụ dùng chung một tiến trình, hai bộ mô-đun độc lập và kho trong bộ nhớ, chưa đo mạng, thời gian khởi động hàm hoặc mức phí Vercel.

### J05 · Thẻ tra cứu chia sẻ

Đọc tệp tại #wallet luôn ngoại tuyến. Tệp cá nhân cũ giữ nguyên định dạng và không tra cứu được. Thẻ tùy chọn curnul-status-v1 có chữ ký ràng buộc mã tra cứu và hạn sử dụng với một chứng nhận. Chữ ký không tự hết hiệu lực khi mã hết hạn. Chỉ người có vai trò xem phù hợp trong nhóm phát hành mới được hỏi trạng thái trực tuyến. Kết quả chỉ có ý nghĩa tại thời điểm kiểm tra.

status_passes giữ tối đa một hàng mỗi phiếu, gồm id nội bộ, băm SHA-256 của mã, số thứ tự sự kiện gần nhất ngoài export và hạn. Bản tải riêng sau đó không đổi mốc. Ngừng chia sẻ rồi chia sẻ lại không làm sống lại thẻ cũ. Bảng không có khóa ngoại cứng để tương thích với bước thay bảng phiếu khi nâng cấp nhóm cũ. Tra cứu yêu cầu bản ghi, tác giả và sự kiện tương ứng cùng tồn tại. Xóa hàng trong bản sao trước khi đóng gói và khi phục hồi. Bản tải nằm ngoài máy chủ vẫn đọc được.

### K07 và K05 · Xếp lịch duyệt

Trình duyệt chạy quy hoạch động trong Web Worker cùng nguồn. Mỗi trạng thái là tập phiếu đã ghép. Mỗi người chỉ được dùng một lần. Trong cùng tập, giữ phương án có nhiều cặp có ít nhất một đóng góp đã xác minh cùng vai trò và dự án nhất. Không cộng điểm theo số lượng đóng góp. Lượt nhanh xét tối đa 8.192 phép ghép từ trạng thái hợp lệ. Lượt đầy đủ bỏ ngưỡng này. Cả hai có bộ hẹn giờ 10 giây trên trang. Đây là giới hạn thử nghiệm. Thay lựa chọn, đổi dữ liệu, hết ca hoặc rời màn hình sẽ hủy tác vụ. Kết quả chỉ dùng để xem trước.

### K01 · Độ mới của hạn mức duyệt

Mỗi hạn mức trong dự án có kiểm soát gắn với một người và một vai trò. Máy chủ ghi thời điểm chủ nhóm đối chiếu và chu kỳ tính theo giờ. Thời điểm ngừng chấp nhận là mốc sớm hơn giữa ngày hết hiệu lực và hạn đối chiếu tiếp theo. Ca kết thúc đúng tại mốc đó vẫn hợp lệ. Khi đã tới mốc, không cho duyệt. Bản ghi cũ thiếu thời điểm, dữ liệu sai hoặc thời điểm trong tương lai đều không cấp quyền. Bảng cũ bổ sung hai cột khi ghi, không tự gắn thời điểm hiện tại cho các hàng khác.

### K01, K05 và K06 · Giờ rảnh do nhân viên chọn

Một hàng review_availability cho mỗi tài khoản đã tự khai báo, với phiên bản tăng dần, mốc máy chủ và danh sách thời điểm bắt đầu theo UTC. Áp dụng theo tài khoản trong từng nhóm cho mọi dự án. Không có hàng nghĩa là chủ nhóm hỏi trực tiếp. Danh sách trống trong chế độ khai báo chặn đặt mới. Kiểm tra lại trong giao dịch giữ lịch, bao gồm khi lập lô. Kiểm tra độ mới lúc đặt, tách biệt với hạn mức phải còn hiệu lực đến cuối ca. Đặt lại đúng lịch đã giữ không thay đổi lịch. Không hủy lịch cũ khi danh sách thay đổi.

### K06 · Quay lại xác nhận thủ công

Cột manual được thêm khi ghi. Mặc định 0 để không tự đổi cách đặt ca của tài khoản cũ. Danh sách trống kèm manual bằng 0 chặn lịch mới. Khi người dùng chuyển sang thủ công, hệ thống xóa các ca đã chia sẻ, giữ hàng và tăng phiên bản. Nhờ đó phiên cũ không thể mở lại lịch chỉ bằng lệnh tạo lần đầu. Việc đặt lại lịch giống hệt và hủy lịch đã có không phụ thuộc chế độ mới.

### K05 và K06 · Người duyệt trả lời lịch hẹn

Mỗi ca có mã riêng. Trạng thái mặc định là chờ trả lời. Bảng review_responses lưu phản hồi gần nhất cho phiếu. Từ chối hoặc rút xác nhận giải phóng chỗ trong cùng giao dịch, giữ nguyên phân công, quyền xem và lịch sử nội dung. Bảng review_declines giữ mốc giờ bị từ chối cho lượt phân công hiện tại, tránh phát lại yêu cầu cũ sau khi đặt rồi hủy một ca khác. Bản sao lưu và phục hồi xóa hai bảng phản hồi. Nhật ký nghiệp vụ vẫn có thể lưu quyết định.

## J05 · Chứng nhận sau khi rời nhóm

Tác giả tùy chọn ký từng mục khi tải theo lô. Chỉ sau khi kiểm tra chữ ký cả lô và từng mục của curnul-portable-v1, trình đọc mới tạo liên kết tải curnul-receipt-v1 tại thiết bị. Mỗi liên kết chỉ chứa một dòng đã ký. Không có mã tra cứu, dự án hay lịch sử nội bộ.

## C01–C02 · Lịch cá nhân 2D và 3D

Hồ sơ tính lại thống kê từ các sự kiện thuộc phiếu còn hiển thị. Mã kết quả chỉ có nghĩa trong một phản hồi. Tạo tập mã riêng cho từng ngày, từng tháng và cả năm theo nhãn ngày Việt Nam do máy chủ cấp. Giữ mọi sự kiện trong danh sách chi tiết. Không dùng dữ liệu dashboard mẫu, không lưu thêm bản sao lịch ở trình duyệt.

## Mốc 5 · Duyệt mở lại chia sẻ

Cột guard tùy chọn trong workspace_pilot phân biệt khóa demo cũ với khóa cần người duyệt, kể cả khi danh sách rỗng. Kiểm tra hạn, quyền và phiên bản trong giao dịch. Khôi phục giữ khóa có điều kiện, bỏ danh sách và yêu cầu cũ. Duyệt mở khóa không khôi phục quyền xuất và chia sẻ. Hai tài khoản có thể do cùng một người điều khiển, nhất là khi chủ nhóm cấp lời mời. Cần xác minh độc lập danh tính và giám sát thay người trước pilot.

## Mốc 5 · Phê duyệt qua tổ chức

Cấu hình đăng nhập tổ chức xác định danh sách do quản trị viên máy chủ phê chuẩn. Giao với danh sách người duyệt đang hoạt động trong nhóm rồi chốt khi khóa. Danh sách mới không được duyệt thay danh sách cũ trên cùng yêu cầu. Chỉ chủ nhóm được nâng cấp khóa cũ, không cần mở khóa ở giữa. Khôi phục giữ cờ organization, hủy yêu cầu và xóa danh sách cũ. Nguồn sao lưu chưa nâng cấp không chứa cờ này. Không thể suy ra hai cá nhân độc lập nếu bên quản lý danh tính cấp cho cùng người nhiều tài khoản.

## K04 · Điều kiện xác minh trên máy chủ

SQLite lưu cặp item và requires trong work_dependencies. Giao dịch sửa ghi lịch sử phiếu nguồn, vô hiệu hóa lịch gắn phiên bản trước và ghi nhật ký chủ nhóm. Sự kiện không cộng vào lịch đóng góp cá nhân. Khi đọc, máy chủ dùng ngăn xếp duyệt các cạnh chưa được giải quyết và dừng ở phiếu đã xác minh. Chủ nhóm nhận đường đi khép kín khi đủ quyền. Giới hạn tổng 4.096 mã trên các đường đi trả về. Một số đường đi dài hoặc lặp có thể bị lược bỏ. Không dùng giới hạn hiển thị để cho phép xác minh. Người khác chỉ nhận id phiếu họ được xem và cờ bị chặn.

Trong cùng giao dịch, máy chủ duyệt ngược các cạnh bằng tập hợp để mỗi phiếu chỉ mở lại một lần. Sự kiện dependencyReopen do hệ thống ghi không chứa tên người sửa hay mã phiếu điều kiện. Sự kiện này bắt đầu lượt duyệt mới và không tính vào hoạt động cá nhân. Với dữ liệu cũ, máy chủ đối chiếu trạng thái và thứ tự xác minh trong work_history. Lần đọc đã xác thực có thể ghi thay đổi nếu phát hiện xác minh lỗi thời.

## K04–K05 · Điều kiện đặt ca

Sau khi mở lại các phiếu đã xác minh, máy chủ kiểm tra cả ca của phiếu đang chờ. Khi tự trả ca, máy chủ ghi dependencyRelease vào lịch sử, tăng revision và giữ version. Yêu cầu cũ không thể đặt lại ca sau khi phiếu đủ điều kiện. Chỉ chủ nhóm thấy chi tiết trả ca trong lịch sử. Với tài khoản khác, sự kiện hiển thị dưới dạng thay đổi điều kiện, không đổi độ dài lịch sử.

## K05 · Thông báo hủy ca riêng tư

Máy chủ đối chiếu các ca trước và sau thao tác trong cùng giao dịch SQLite. Khi một ca mất hiệu lực, thông báo riêng chỉ cung cấp giờ bắt đầu và mã đọc dùng một lần cho tài khoản đã nhận lịch. Lịch mới trùng giờ có mã đặt riêng. Khôi phục dữ liệu xóa lịch và thông báo cũ. Không gửi thư hay thông báo đẩy.

## J05 · Thu hồi quyền khi rời nhóm

Giao diện chủ nhóm gửi expectedRole và expectedAccess khi gọi setRole hoặc remove. Khi trạng thái được kiểm tra đã thay đổi, giao diện tải lại danh sách trước khi chủ nhóm quyết định lần nữa. Máy chủ bắt buộc cả hai trường trong mọi yêu cầu, kể cả từ bản ứng dụng cũ. Mã đối chiếu do máy chủ tạo dựa trên tên, vai trò, số lần đổi quyền và dữ liệu liên quan đến thành viên. Giá trị này giúp phát hiện thay đổi kể cả khi vai trò đã trở về giá trị trước đó. Quyền thao tác luôn được kiểm tra bằng phiên máy chủ. Sự kiện workspaceAccess không được tính vào đóng góp cá nhân. Mã yêu cầu cũ bị vô hiệu hóa để không phát lại lần xuất trước khi quyền thay đổi.

## Đối chiếu kết quả theo hồ sơ

Mỗi hồ sơ đóng góp một ô cho từng cặp luật và phương pháp. Đúng đòi hỏi khớp cả quyết định lẫn điều khoản. Kết luận thiếu căn cứ hoặc sai điều khoản tính là sai. Lỗi gọi hoặc không kết luận tính là chuyển người duyệt. Số thay đổi bỏ sót gồm cả thay đổi chuyển người duyệt. Điểm tự động được tách khỏi thời gian và quyết định của người dùng.

## Mốc 3 · Đối chiếu từng mã nguồn

Ghi kết quả so phiên bản ngay khi xử lý từng dòng trong cùng giao dịch với cả hai nguồn, xử lý liên kết và nhật ký thành công. Chỉ lưu một bảng đối chiếu gần nhất, gắn với dòng nhật ký thay vì dựa vào thời gian. Không ghi tiêu đề vào bảng đối chiếu hoặc danh sách mã vào nhật ký lấy mẫu. Không kế thừa bảng đối chiếu khi khôi phục.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

server/trialTargets.ts ghép theo mã trong bộ 20 ca đánh giá. Tính phát hiện trên số thay đổi quan trọng, trích dẫn trên mọi quyết định cuối, cả ca chưa đủ căn cứ. Trung vị tổng thời gian gồm chờ ban đầu và thời gian từ lúc nhận đến khi chốt. So với thủ công bằng phép nhân chéo trên hai lần trung vị để giữ nửa mili giây. Nếu thiếu mốc mở hàng đợi hoặc trung vị chuẩn bằng 0, không kết luận về thời gian. Tính lại từng chỉ số trên 19 cặp còn lại sau khi bỏ lần lượt từng mã.

## Mốc 2 · Gỡ quyền người duyệt

Khi xây dựng memberAccess, máy chủ gắn cùng trạng thái SOP và pilot vào dữ liệu đối chiếu của mọi người duyệt. Tính cả phiếu lưu trữ, số ca từng trạng thái, khóa nhãn, mở và dừng lô, hạn yêu cầu mở khóa. Với chính sách tổ chức, đối chiếu thêm tập người được chỉ định theo thứ tự chuẩn bằng HMAC riêng cho mục đích này. Không gửi danh sách chỉ định, mã trung gian, phiếu cá nhân hoặc mã ca trong reviewImpact. Không cần thay lược đồ. Tổng số toàn nhóm vẫn có thể cho phép suy luận ở nhóm rất nhỏ.

## Mốc 2 · Khôi phục trên nhiều thiết bị

Phiên bản mã khôi phục gắn với tài khoản, hạn dùng, giá trị băm lưu trên máy chủ và lần thiết lập xác thực hai bước đang chờ. Phiên bản thay đổi ngay cả khi hai mã có cùng hạn. Kiểm tra trong giao dịch thay hoặc thu hồi mã. Khi từ chối vì dữ liệu cũ, giao dịch hoàn tác cả việc dùng mã xác thực một lần. Trình duyệt đọc lại trạng thái, không tự phát lại thao tác. Đồng hồ máy chủ quyết định hiệu lực. Không cần đổi lược đồ.

## T4 · Mô phỏng ngưỡng duyệt SOP

projectSopQueue dùng quyền theo dự án, trạng thái tài khoản, hạn mức còn hiệu lực đúng vai trò và cùng quy tắc xung đột với assignReviewer. Người đang được giao được tính một lần nếu đủ quyền. SopImpact so sánh hai ngưỡng tại trình duyệt. Không ghi chính sách hay quyết định. Làm mới để lấy số liệu mới. Thẻ Thẩm quyền chỉ đếm người đủ quyền.

## T4 · Ca duyệt theo từng phương án SOP

Thẻ Lịch duyệt xét ca 30 phút trong 14 ngày tới. Giờ bắt đầu hiển thị theo UTC+7. Máy chủ lập chỉ mục lịch đã khai báo trong 24 giờ qua, lịch đã giữ và giờ đã từ chối. Người được phân công phải có mặt, kể cả khi có hai người khác cùng rảnh. Mọi người phải có quyền đến hết ca. Mỗi phiếu được mô phỏng độc lập nên hai kết quả có thể dùng chung một người.

## T4 · Lịch toàn nhóm

Mỗi phương án dùng một lịch riêng. Một người chỉ nhận một phiếu trong cùng ca 30 phút trên mọi dự án có hạn mức. Máy chủ tách các nhóm phiếu không dùng chung người và giờ, xếp thử các phiếu ít lựa chọn trước, rồi tìm phương án xếp được nhiều phiếu nhất. Khi bằng số phiếu, ưu tiên tổng giờ bắt đầu sớm hơn. Không dùng số lượt duyệt để đánh giá nhân viên.

Với N phiếu, N−1 phiếu khác chỉ có thể chiếm N−1 thời điểm. Giữ N thời điểm khả thi sớm nhất cho mỗi loại nhu cầu một hoặc hai người là đủ. Khi chia mức 120.000 cặp người và giờ cho các phiếu, luôn giữ cơ hội đầu cho cả hai loại dù vượt phần được chia. Nếu phải loại thêm giờ, chỉ phương án cần số người tương ứng trên phiếu bị ảnh hưởng mới mất chứng nhận tối ưu. Mỗi lần giải còn có giới hạn 60.000 bước tìm kiếm và 256 phiếu mỗi nhóm khi cần đệ quy. Khi chạm giới hạn, chỉ hiển thị phương án khả thi đã tìm được.

## T4 · Giữ lịch nhóm và duyệt hai người

Máy chủ gắn hai phương án với phiên, ngưỡng, phiên bản dự án, phiếu chờ, quyền, lịch khai báo, điều kiện và ca đã giữ. Khi chủ nhóm chọn một phương án, máy chủ tính lại trong giao dịch ghi. Nếu kết quả đã đổi hoặc một thao tác thất bại, toàn bộ thay đổi đặt lịch của lượt này được hoàn tác. Đã giữ một ca chính thì nâng lên hai người vẫn giữ mã ca và phản hồi cũ. Ca cũ thiếu mã riêng không nâng trực tiếp được.

Yêu cầu hai người gắn với mã phiếu và phiên bản. Xác nhận thứ hai gắn thêm với mã lịch và lịch sử. Hủy hoặc hết ca không biến phiếu thành phiếu một người. Khi hai quyền duyệt không còn hợp lệ, phải đặt lại lịch và xác nhận lại. Bản sao phục hồi xóa liên kết đặt chỗ cùng xác nhận, không phục hồi quyền duyệt.

## T4 · Đổi ca khi người thứ hai từ chối

Khi người thứ hai từ chối giờ hẹn, máy chủ giải phóng cả hai chỗ trong một giao dịch và chỉ báo hủy cho người chính. Phiếu vẫn chờ hai lượt duyệt. Khung giờ bị loại theo người, phiếu, phiên bản và giờ bắt đầu, kể cả sau khi đổi phân công. Người khác vẫn có thể nhận ca đó. Một giờ khác vẫn có thể dùng cùng cặp người. Dữ liệu loại trừ được xóa khi sao lưu và khôi phục.

## Biểu đồ tháng và thời gian xử lý

Khi mở tệp từ xa, xác minh HEAD theo đường dẫn, ETag và số byte. Chỉ dùng lại dữ liệu đã ghi thành công trong cùng tiến trình, môi trường và thông tin truy cập Blob. Mỗi lượt mở SQLite và kiểm tra lại quyền. Giữ HEAD sau đọc và ifMatch khi cập nhật. Phục hồi luôn tải độc lập. Xem [lưu trữ](BACKEND.md).

## Đối soát trên hai tiến trình Node

[Bộ đo](../bench/processBench.mjs) dùng hai tiến trình con và một kho có kiểm soát phiên bản qua IPC. [Tiến trình con](../bench/processWorker.mjs) nạp trực tiếp dịch vụ TypeScript, thay SDK bằng bộ mô phỏng và chặn fetch. [Kịch bản](../bench/processScenario.mjs) phát lại yêu cầu xuyên tiến trình, đối soát bằng hai phiên đọc của chủ nhóm. Mã này chỉ dùng khi thử, không được API sản phẩm nhập.

## Khi gỡ thành viên

[Thu hồi](../server/retirement.ts) tách việc giữ chỗ khỏi việc giữ mật khẩu. Tài khoản đang bật, tài khoản cũ còn thông tin xác thực hoặc mã đã ghi nhận trong retired_accounts đều tính đúng một lần. Danh tính từ bản phục hồi bị vô hiệu hóa, không còn thông tin xác thực và không mang theo dấu giữ chỗ. Cả khâu đóng gói và khâu phục hồi đều xóa dấu này trên bản sao.

## Đối chiếu hộp thư sau khi nhập

[Trình lấy trang](../server/feeds.ts) chỉ thử lại một trang lỗi tạm thời trong hạn chung. [Đối chiếu hộp thư](../server/feedSync.ts) dùng phiên bản đã lưu trên biên nhận làm mốc, kể cả khi bỏ qua bản nhận được vì quá cũ. So sánh hai thời điểm trong dữ liệu nội bộ. Không khẳng định nguồn phía ngoài còn giữ phiên bản đó, không suy ra các thay đổi trung gian.

## Đối chiếu hai bản sao

Lệnh compare của [công cụ phục hồi](../scripts/workspace-dr.mjs) dùng chung bước thử phục hồi với verify. [Bộ đối chiếu](../server/archiveComparison.ts) đọc lại đúng dữ liệu đã xác thực trong tệp tạm chỉ đọc. So sánh dữ liệu và lịch sử JSON nguyên văn từng phiếu theo thứ tự riêng của phiếu. Khác cách mã hóa JSON cũng có thể làm kết quả khác. Không dùng số hàng làm mã nhận diện giữa hai tệp. Chỉ tổng hợp số lượng và trạng thái. Không suy ra quan hệ tổ tiên giữa các bản.

## Sổ đối chiếu cục bộ

Sau COMMIT cục bộ, tiến trình đọc một ảnh nhất quán của work_history và auth_log rồi so khớp các dấu HMAC theo nhóm, luồng và thứ tự. Chi phí mỗi lần ghi tăng tuyến tính theo lịch sử. Lỗi sau commit chỉ phát cảnh báo. Khoảng trống giữa hai lần ghi có thể làm mất dấu sự kiện. Tệp bị cắt rỗng bị từ chối. Nếu mất hẳn tệp, lần ghi kế tiếp khởi tạo lại từ nguồn hiện có. Cần mốc độc lập để phát hiện việc thay cả sổ bằng phiên bản cũ hợp lệ.

## K06 · Rà phiếu đang hiển thị

PrivacyInventory dùng cùng tập records với danh sách phiếu đã lọc quyền, loại vai trò chỉ xem. Khi mở, giao diện tính lại từ dữ liệu hiện tại. Báo cáo không ghi vào bộ nhớ lâu dài, không gửi yêu cầu mạng và không thêm trường vào API. Phần lịch sử chỉ gồm tên người thao tác và ghi chú máy chủ đã trả về. Không nạp nội dung revision. Việc rà trên trình duyệt không thay thế kiểm tra tại máy chủ.

## K06 · Rà phiên bản lưu trên máy chủ

[revisionPrivacy.ts](../server/revisionPrivacy.ts) duyệt work_history theo item và seq, kiểm tra mã phiếu, tác giả, phiên bản, kiểu của sáu trường văn bản. create, revise, expireEvidence và restore cần bản lưu. dependencyReopen có thể tăng phiên bản mà không lưu lại nội dung. Tính một lần mỗi loại cảnh báo trên một bản, một lần mỗi phiếu có cảnh báo. Số bản đã rà gồm cả bản lưu mới nhất, không bao gồm bản thiếu hoặc sai cấu trúc. Đếm riêng khoảng trống, bản thiếu, trùng hoặc sai định dạng phát hiện được. Giả định bản ghi hiện hành và luồng sự kiện đọc được. Nếu mất phiếu hoặc cả nguồn, phép rà này không xác minh được tính đầy đủ.

Lệnh dùng cùng giao dịch đọc và phạm vi phiếu với trạng thái nhóm. Chỉ chạy khi chủ nhóm yêu cầu. Chi phí tăng theo tổng độ dài văn bản và số phiên bản. Không gửi nội dung đến VNPT hay dịch vụ bên ngoài.

## K06 · Theo dõi cảnh báo từng phiên bản

[privacyCases.ts](../server/privacyCases.ts) dùng cùng phép duyệt bản lưu với báo cáo tổng hợp. Chỉ cấp danh sách theo yêu cầu riêng của chủ nhóm. Máy chủ ràng buộc lần đọc với phiên, mã phiếu, bản lưu, bản hiện hành, dấu kiểm tra nội dung cùng loại cảnh báo, trạng thái và bộ đếm thay đổi. Ghi quyết định trong giao dịch SQLite. Bảng privacy_cases được tạo khi lưu lần đầu và giữ quyết định gần nhất cho từng cặp phiếu và phiên bản. Khi khôi phục sang nhóm mới, xóa các quyết định để chủ mới rà lại. Cảnh báo vẫn được tính dù người dùng đánh dấu báo nhầm. Không thay đổi quyền chia sẻ hoặc dữ liệu nguồn.

## K06 · Giao tác giả kiểm tra cảnh báo

Trong trạng thái của thành viên, máy chủ chỉ tra quyết định cho mã phiếu thuộc tác giả trong tập được xem. Chỉ đọc lịch sử của phiếu có yêu cầu đang giao hoặc đã xác nhận. Nếu quyền dự án, tài khoản, phiên hoặc dấu kiểm tra không hợp lệ, không giao cảnh báo đó. Chi phí đọc tăng theo số bản lưu của các phiếu đang xử lý. Chủ nhóm vẫn cần yêu cầu riêng để rà cả nhóm.

[reopenPrivacy.ts](../server/reopenPrivacy.ts) mở lại yêu cầu đang giao hoặc đã xác nhận và tăng số lần đổi trạng thái trong giao dịch gỡ thành viên hay chuyển xuống quyền xem. Gỡ khỏi dự án chỉ ảnh hưởng phiếu của dự án đó. Tạm ngưng qua cấu hình đăng nhập liên kết chặn truy cập trong thời gian cấu hình từ chối. Việc tạm ngưng bên ngoài không tự sửa dữ liệu nhóm.

## K06 · Hạn kiểm tra cảnh báo

Lần giao có hạn đầu tiên thêm cột due_at nullable vào privacy_cases trong giao dịch ghi. Bản cũ vẫn đọc được. Khi truy vấn, SQLite chuẩn hóa hạn ngoài miền ngày hợp lệ trước khi trình điều khiển Node giải mã số nguyên. Cảnh báo có hạn hỏng được đánh dấu cần rà kho cho chủ nhóm và không giao cho tác giả. Xác nhận, rút yêu cầu hoặc mất quyền làm trống hạn. Khôi phục nhận cả hai cấu trúc và xóa quyết định cùng hạn cũ.

## Một tài khoản demo, nhiều không gian

DemoAccount.tsx và SpaceDetail.tsx dựng giao diện từ demoSpaces.ts. Đường dẫn #demo/folio, #demo/atlas, #demo/studio, #demo/club và #demo/company chọn một không gian. Công ty tiếp tục đọc curnul.demo.v1. Mỗi dự án và nhóm riêng có khóa riêng theo mã không gian. Ghi phiếu công ty đối chiếu dữ liệu hiện tại và dùng Web Locks nếu có. Phạm vi hiển thị trong demo chỉ mô phỏng trải nghiệm. Người có quyền trên trình duyệt có thể đọc hoặc sửa dữ liệu mẫu. Không dùng để lưu nội dung thật. Không tạo tài khoản thật, không gửi thông báo và không đồng bộ lên máy chủ.

## Đăng nhập một tài khoản vào nhiều nhóm

Một nhà cung cấp OIDC có thể phục vụ nhiều nhóm. Cookie đăng nhập mã hóa ràng buộc origin, mã nhóm, client và issuer. Khi người dùng trở về, máy chủ đối chiếu nhóm với cấu hình hiện hành rồi kiểm tra danh tính trong đúng cơ sở dữ liệu. Không dùng tên để nối hồ sơ, không chọn nhóm khác nếu nhóm đích biến mất. Một trình duyệt chỉ giữ một phiên Curnul đang hoạt động tại một thời điểm.

## Chuyển nhóm trong phiên OIDC

Giao diện chỉ nhận cờ canSwitchWorkspace khi cấu hình có nhóm khác cho cùng danh tính OIDC. Không gửi danh sách nhóm đích. Nhật ký hai bên ghi thao tác ra hoặc vào, không kèm mã nhóm bên kia. Khi chuyển phiên, các thẻ cùng trình duyệt nhận tín hiệu và đọc lại quyền từ máy chủ. Yêu cầu cũ vẫn chịu kiểm tra ràng buộc phiên.

Hai lần ghi dùng chung đồng hồ đơn điệu. Mỗi hàng đợi chờ tối đa 12 giây và không vượt phần còn lại trong 24 giây. Khi Blob từ chối vì phiên bản thay đổi, máy chủ mở lại đúng kho bị từ chối. Lỗi ở đích không chạy lại bước thu hồi nguồn. Không phát tín hiệu cho trình duyệt gửi lại toàn bộ yêu cầu. Hai kho vẫn có thể ở trạng thái đã ra khỏi nhóm cũ nhưng chưa vào nhóm mới.

## Xác nhận buộc đăng xuất

Chỉ phản hồi dành cho chủ nhóm có memberSessionGuards. Mỗi thành viên đang bật, kể cả người bị tạm dừng OIDC, có một dấu HMAC theo phiên chủ nhóm, mã nhóm, tài khoản, vai trò, phiên bản quyền và tập phiên còn hạn được sắp xếp ổn định. Tập rỗng cũng có dấu. Chủ nhóm không nhận cookie, mã quản lý, số phiên hay hạn từng phiên của người khác. So sánh hai lần đọc trong cùng phiên vẫn có thể cho biết tập phiên hoặc quyền đã thay đổi. Không diễn giải dấu này thành trạng thái trực tuyến.

## Khi nào cần thử PostgreSQL quản lý sẵn

Hiện tại mỗi nhóm dùng SQLite riêng. Một thao tác nhỏ có thể phải tải và ghi lại cả tệp. Tách theo nhóm giảm tranh chấp giữa các nhóm nhưng vẫn tuần tự hóa nhiều thao tác trong một nhóm. Hai lần ghi khi chuyển nhóm không tạo thành một giao dịch chung.

Giữ mô hình hiện tại cho dữ liệu giả trong trần 4 MiB và 50 tài khoản. Trước khi nhận đơn vị vượt trần hoặc cần thu hồi đồng thời nhiều nhóm, thử trên cơ sở dữ liệu tách biệt được cấp phép. So cùng tải, kích thước gần trần, độ trễ P90, tỷ lệ xung đột, chi phí lưu và truyền, thời gian phục hồi và lượng dữ liệu mất sau sự cố. Tách khóa theo đơn vị, thử quyền chéo và khôi phục vào môi trường rỗng. Chỉ đề xuất chuyển sau khi đối chiếu đủ hồ sơ, phiên bản, nhật ký, quyền bị thu hồi và diễn tập quay lại bản cũ. Chưa cấp phát dịch vụ hoặc di chuyển dữ liệu.

## Ràng buộc bản sao với kết quả đối chiếu

`restore-checked local` đọc và giải mã bản sao một lần. Từ cùng bộ byte, công cụ tạo một bản tạm đã đặt lại quyền và một bản chỉ đọc để so lịch sử gốc với sổ. So sánh trước khi công bố và không mở lại đường dẫn bản sao để lấy dữ liệu đích. Sự kiện restore mới chỉ có ở bản đã đặt lại. Nếu dùng bản này để đối chiếu, chính sự kiện mới sẽ làm sai số đếm.

Lệnh không khóa đồng thời nguồn, sổ và đích. Người vận hành cần dừng ghi và bảo vệ các đường dẫn trong suốt diễn tập. Đây là kiểm tra ngoại tuyến cho SQLite cục bộ. Chưa có giao dịch chung với Blob hoặc bản sao sổ độc lập ngoài máy.

## K06 · Ranh giới dữ liệu dự án

Hàm `projects()` vẫn đọc phiên bản để kiểm tra đồng thời trong máy chủ. Trước khi trả dữ liệu, `view()` loại trường này với mọi vai trò ngoài chủ nhóm. Số phiên bản có thể tiết lộ thời điểm chỉnh hạn mức dù phản hồi đã ẩn số tiền và danh sách người được ủy quyền.

## T10 · Tìm phiếu đang chờ ở cuối chuỗi

Khi chủ nhóm xem danh sách, `dependencyIndex` đi ngược từ các phiếu đang chờ có đủ điều kiện phụ thuộc. Mỗi phiếu lưu bước kế tiếp, đích và khoảng cách. Chi phí lập chỉ mục tăng tuyến tính theo tổng số phiếu và liên kết. Nếu có nhiều đường ngắn nhất, chọn bước kế tiếp có mã nhỏ nhất để giữ thứ tự ổn định. Một chuỗi chỉ giải thích một nhánh.

Giao diện dùng dữ liệu chủ nhóm đã nhận. Chuỗi dài hơn ba liên kết chỉ hiện hai đầu và số phiếu giữa cho đến khi mở rộng. Cạnh thiếu thông tin không được dùng để kết luận đã đủ điều kiện. Máy chủ vẫn kiểm tra quyền, phiên bản và điều kiện khi xác minh.
