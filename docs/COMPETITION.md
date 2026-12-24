# Curnul khác VERYFY ở quyết định nào?

Ngày đối chiếu 24/12/2026 · Dữ liệu giả lập · [Nghiệm thu](QA.md) · [Rủi ro cần thử](RISKS.md)

**Mục tiêu nội bộ là 5/11 nhiệm vụ khác biệt (45,5%). Hiện có 0/11 được xác minh qua đối chứng.** Sáu nhiệm vụ đáng thử là T4–T6 và T9–T11. Nếu hai trong sáu cho kết quả tương đương với VERYFY hoặc thiếu bằng chứng, trần còn 4/11 (36,4%). Chưa thể nói đã đạt 40–50% hay kết luận hai sản phẩm giống hệt nhau.

[VNPT, mục 3.1–3.2](https://vnptai.io/sovereign-intelligence-now#section-criterias) yêu cầu xem xét các giải pháp hiện có, gồm cả thư viện mã nguồn mở. Khi có sản phẩm tương tự, ngưỡng là 30% tính năng cốt lõi. Mục này không quy định cách đếm 11 nhiệm vụ. Hội đồng có thể gộp các nhiệm vụ khác với đội.

## Đường ranh giữa hai sản phẩm

Một người từng thực hiện đối soát thành công có thể đã hết quyền duyệt giao dịch hôm nay. Trưởng vận hành còn cần biết nếu người duyệt duy nhất nghỉ ngày mai, bước nào sẽ dừng. Hai câu hỏi này quyết định cách thiết kế T9 và T11. Riêng T10 phải giải thích một hồ sơ đang kẹt ngay cả khi đội đủ người.

| Mã | Kết quả người dùng cần | Căn cứ và quyết định chấm |
| --- | --- | --- |
| T1 | Lưu công việc kèm nguồn | [Passport](https://www.veryfy.io/passport) ghi dự án, vai trò và kết quả có xác nhận. Loại khỏi tử số. |
| T2 | Duyệt, sửa và phản đối | [Trust Center](https://www.veryfy.io/trust) có lịch sử xác nhận, tranh chấp và kháng nghị. Loại. |
| T3 | Chia sẻ giới hạn | [Proof](https://www.veryfy.io/proof) tách kết quả khỏi tài liệu riêng. [Điều khoản](https://www.veryfy.io/terms-of-service) nêu phạm vi hiển thị. Loại. |
| T4 | Biết giao dịch nào đổi quyết định sau khi sửa quy trình | Cần thử A. So văn bản hoặc hiển thị lịch sử chưa trả lời được câu hỏi này. |
| T5 | Đếm đúng kết quả của đội và giữ vai trò từng người | Passport đã ghi vai trò. Thử B kiểm tra việc hợp nhất nhiều nguồn khi phát lại và sửa sai. |
| T6 | Quyết định phê duyệt nào còn hiệu lực | Trust Center mô tả xác nhận việc đã làm. Điều khoản cho phép vô hiệu hóa xác nhận vi phạm. Thử C kiểm tra hiệu lực áp dụng quy trình hiện hành. |
| T7 | Xem công việc theo ngày | Trust Center có dòng thời gian từng nhận định. Chuyển sang dạng lịch chưa đủ căn cứ cộng điểm. |
| T8 | Truy ngược kỹ năng về bằng chứng | [Skills mapping](https://www.veryfy.io/mapping) cập nhật bản đồ kỹ năng và liên kết tới việc đã xác nhận. Loại. |
| T9 | Chọn người cho một phiếu hiện tại | [Capability Intelligence](https://www.veryfy.io/intelligence) đã hỗ trợ đánh giá mức sẵn sàng. Thử D kiểm tra thẩm quyền từng giao dịch. |
| T10 | Tìm nguyên nhân chặn hồ sơ đang xử lý | Bản đồ thiếu hụt kỹ năng chỉ là một đầu vào có thể dùng. Thử E không cần dữ liệu nhân sự. |
| T11 | Dự báo bước có nguy cơ gián đoạn khi vắng người | J01 mở rộng cả mẫu số. Chỉ tách khi thử F cho kết quả độc lập với lọc người cho một phiếu. |

Tất cả A–F đều **UNKNOWN** phía VERYFY ở mức đầu ra đầy đủ. Các mô tả công khai chỉ đủ xác nhận phần hãng quảng bá. Chưa có buổi thử doanh nghiệp đối đầu, báo cáo kiểm chứng độc lập hay phản hồi của hãng về sáu ca.

## Đối thủ có thể giải cùng bài toán bằng cách nào?

| Bài thử | Năng lực đã công bố | Đối chứng cần dựng trước khi kết luận |
| --- | --- | --- |
| A | [PowerDMS](https://www.powerdms.com/products/policy-management) đánh dấu nội dung thay đổi và ghi nhận đã đọc. [Camunda Process Test](https://docs.camunda.io/docs/apis-tools/testing/getting-started/) báo độ phủ bảng quyết định DMN. | Soạn hai bảng luật từ quy trình rồi chạy cùng bộ giao dịch. Ghi công chuyển văn bản thành luật và khả năng dẫn đúng điều khoản. |
| B | [ERPNext](https://docs.frappe.io/erpnext/document-versioning) theo dõi thay đổi, thời điểm và người sửa. | Ghép nhật ký với bảng mã nghiệm thu, đơn vị và vai trò. Kiểm tra ai phải xử lý sự kiện thiếu mã. |
| C | [GitLab](https://docs.gitlab.com/user/project/merge_requests/approvals/settings/) có thể bỏ duyệt của Code Owner khi tệp liên quan đổi. PowerDMS có luồng duyệt và lịch sử. | Thử mỗi điều khoản một tệp rồi nhiều điều khoản cùng tệp. Đo số người phải duyệt thừa và kiểm tra chứng nhận cũ. |
| D | [Dynamics 365 Schedule Assistant](https://learn.microsoft.com/en-us/dynamics365/common-scheduler/schedule-assistant) gợi ý theo kỹ năng, lịch trống, vị trí. [Oracle Banking Digital Experience 25.1](https://docs.oracle.com/en/industries/financial-services/banking-digital-experience/25.1.0.0.0/fxcca/approval-rule-create.html) cấu hình theo người hoặc nhóm khởi tạo, khoảng tiền và quy trình duyệt. | Lọc theo lịch rồi áp quy tắc duyệt. Kiểm tra riêng người tạo kiêm người duyệt, quyền hết hạn và hạn mức tại biên. |
| E | [Azure Boards](https://learn.microsoft.com/en-us/azure/devops/boards/plans/track-dependencies) hiển thị phụ thuộc và xung đột lịch. [Power Automate Process Mining](https://learn.microsoft.com/en-us/power-automate/minit/root-cause-analysis-overview) phân tích khác biệt giữa các ca chậm hoặc phải làm lại. | Cho cùng sơ đồ phụ thuộc và nhật ký. Yêu cầu tìm đúng điều kiện chưa thỏa của một hồ sơ. Kiểm chứng bằng cách sửa điều kiện đó. |
| F | [Timefold Employee Shift Scheduling](https://docs.timefold.ai/employee-shift-scheduling/latest/real-time-planning) xếp lại ca khi có người nghỉ và hạn chế xáo trộn. Hãng còn hướng dẫn [giải thích việc chưa phân công](https://docs.timefold.ai/employee-shift-scheduling/latest/faq/explaining-and-reviewing-plans). | Chạy trước và sau khi vắng người, giữ các ca đã khóa. So với [Timefold Solver mã nguồn mở](https://docs.timefold.ai/timefold-solver/latest/introduction) tự mô hình hóa quyền, hạn mức và sức chứa. Tách chi phí viết mô hình khỏi cấu hình sản phẩm có sẵn. |

**Mối đe dọa đáng thử trước là phương án ghép.** Một bảng quyền, lịch và bộ xếp ca có thể đủ cho D và F. Một hệ thống theo dõi phụ thuộc có thể đủ cho E. Nếu cả ba tương đương, chỉ còn tối đa 3/11 (27,3%) trong phép thử nghiêm ngặt so với nhóm giải pháp thay thế, dù điểm riêng với VERYFY có thể cao hơn. Nếu ghép công cụ rẻ hơn và đạt cùng đầu ra, ưu tiên thử bán phần tích hợp theo J06.

## Sáu bài thử độc lập

Dùng cùng dữ liệu giả định, cùng quyền và cùng đáp án cho mọi bên. Đây là tiêu chí đề xuất, chưa phải kết quả chạy. Mỗi bài phải chạy được khi tắt năm bài còn lại.

| Bài | Đầu vào tối thiểu | Đáp án và cách bác bỏ |
| --- | --- | --- |
| A · T4 | Hai văn bản chưa duyệt. §4 đổi từ “từ 50 triệu” sang “trên 50 triệu”. §5 sửa chính tả. | Trong ba giá trị 49.999.999, 50.000.000 và 50.000.001 đồng, chỉ số giữa đổi từ cần sang không cần người thứ hai. Dẫn hai đoạn nguồn. Bản mờ mất dấu phải chuyển người kiểm tra. |
| B · T5 | Năm sửa đổi và ba ticket cùng mã nghiệm thu, bốn vai trò. Đảo thứ tự, phát lại, thêm việc cùng tên khác đơn vị. | Tám sự kiện ban đầu vẫn thuộc một kết quả. Sau khi thêm việc có hai kết quả. Đổi vai trò không đổi tổng. Thiếu mã chung phải chờ duyệt liên kết theo J03. |
| C · T6 | Nhập tay danh sách điều khoản đổi và quan hệ phụ thuộc. Phản hồi v2 đến sau khi v3 khôi phục nội dung v1. | Chỉ mở lại duyệt áp dụng §4. Giữ §5, công viết v2 và trạng thái KPI chưa xác minh. Không nâng hiệu lực v3 bằng phiếu v2. Kiểm tra riêng liên kết đã cấp theo J04–J05. |
| D · T9 | Một phiếu 50 triệu cần duyệt, bốn người đều có kỹ năng và rảnh. Một người tạo phiếu, một người hết quyền, một người chỉ được duyệt dưới 50 triệu, một người được duyệt đến hết 50 triệu. | Chỉ người cuối đủ điều kiện. Nêu căn cứ loại cho quản lý có quyền xem. Tăng một đồng thì không ai đủ quyền. Không tự giao việc. |
| E · T10 | Phiếu A cần cả B và C. B chờ chứng từ D, C đã xong, E ngoài chuỗi bị trễ lâu nhất. | Nêu đường A → B → D và việc cần làm ở D. Hoàn tất D chỉ gỡ chặn B. A vẫn chờ B hoàn tất. Sửa E không tác động A. |
| F · T11 | Ba bước dự kiến, chưa tạo phiếu thật. An tạo, Bình nghỉ, Chi hết ủy quyền, Duy chỉ đủ hạn mức thấp. | Nêu đúng bước ngưỡng cao mất người. Thêm người đủ quyền thì riêng bước đó được phủ. Thử thêm hai bước cùng giờ chỉ có một người, mỗi người làm tối đa một bước. Phải báo thiếu một suất dù từng bước riêng lẻ đều tìm được người. |

Với A, J02 yêu cầu so bốn cách gồm so văn bản, luật, AI và AI kết hợp luật. Bổ sung ca ẩn về phủ định, miễn trừ liên trang và đổi câu giữ nguyên nghĩa. Đo bỏ sót nghiêm trọng, độ đúng trích dẫn, thời gian sửa và chi phí. Với F, nếu chỉ lặp D cho từng bước và bỏ qua tranh chấp nguồn lực, gộp T9 và T11.

## Cách chấm và độ nhạy

1. Khóa trước danh sách nhiệm vụ, quyền, phiên bản, mức tự động hóa, tiêu chí đạt và ca ẩn do người ngoài nhóm thiết kế chọn. Ghi ngày, gói, cấu hình, thao tác ngoài hệ thống, đầu ra và đường dẫn bằng chứng đã loại dữ liệu riêng.
2. Curnul chỉ nhận **PASS** sau khi đạt cả ca đúng và phản chứng có người kiểm tra độc lập. Với từng đối thủ, ghi **EQUIV** nếu cấu hình thông thường đủ, **GAP** nếu hãng xác nhận rõ phạm vi thiếu hoặc thử có giám sát loại trừ sai cấu hình và xác nhận thiếu khả năng đó. Còn lại ghi **UNKNOWN**, kể cả thiếu quyền, chưa thử, cần làm rõ mã tùy chỉnh hoặc chỉ thấy khác về tốc độ.
3. Đếm một lần cho mỗi nhiệm vụ độc lập có PASS và GAP trên cùng bài. Báo riêng từng đối thủ. Khi so cả nhóm, chỉ cộng khi mọi phương án liên quan đã khóa trước, kể cả phương án ghép, đều có GAP. Nếu một phương án ghép chạy được bằng mã riêng, ghi chi phí và không coi đầu ra là độc nhất.

| Giả định | Số nhiệm vụ khác biệt | Hệ quả |
| --- | ---: | --- |
| Cả sáu được chứng minh | 6/11 = 54,5% | Trần giả định, vượt khoảng mục tiêu |
| Một bài thiếu bằng chứng | 5/11 = 45,5% | Nằm trong khoảng mục tiêu |
| Hai bài thiếu bằng chứng | 4/11 = 36,4% | Dưới mục tiêu nội bộ |
| Từ 5/11, gộp một cặp đã được điểm | 4/10 = 40% | Ví dụ T4 với T6 |
| Từ 5/11, gộp hai cặp đã được điểm | 3/9 = 33,3% | Gộp thêm T9 với T11 |
| Từ 5/11, thêm hai nhiệm vụ trùng | 5/13 = 38,5% | Mở rộng sản phẩm có thể hạ tỷ lệ |

Khi gộp, phải kiểm tra lại đầu ra chung. Bảng giả định đầu ra đó vẫn đạt. Với mẫu số 11, ít nhất 4 nhiệm vụ mới qua 30%, 5 mới qua 40% và 6 mới qua 50%.

## Giá và phạm vi nguồn

[VERYFY Pricing](https://www.veryfy.io/pricing) niêm yết Workforce Intelligence tối thiểu 50 người, lần lượt £4, £3 và £2 mỗi người mỗi tháng khi không cam kết, cam kết 6 tháng và 12 tháng. Với 100 người cam kết năm, phần này là £200/tháng, đã bao gồm nếu mua Full View. API và webhook cần báo giá. Đừng lấy giá tháng có cam kết năm làm chi phí hủy sau 90 ngày. Ghi riêng chi phí sử dụng 90 ngày và nghĩa vụ còn lại, cộng cấu hình, vận hành, sửa sai và bảo trì. Theo J07–J08, đảo thứ tự thử giữa nhóm, báo trung vị và phân vị 90 từ lúc tiếp nhận đến duyệt xong, lỗi nghiêm trọng, khiếu nại và tỷ lệ tự nguyện nhận chứng nhận theo vai trò.

Đợt rà soát ngày 24/12/2026 dùng trang tiếng Anh công khai của nhà cung cấp và tiêu chí tiếng Việt của ban tổ chức, không giới hạn năm phát hành. Tìm theo nhóm xác minh công việc, lập lịch khi vắng người, hạn mức duyệt, phụ thuộc, quản lý phiên bản và kiểm thử luật. Chọn nguồn mô tả trực tiếp từng thao tác, loại bài tổng hợp và số liệu hiệu quả không có đối chứng. Tài liệu kỹ thuật cho biết hành vi được mô tả ở phiên bản nêu trên trang. Trang bán hàng chỉ cho biết cam kết của hãng. Nhiều trang cùng hãng là một nguồn. Chưa khảo sát toàn bộ thị trường hoặc triển khai trên dữ liệu ngân hàng.

## Kỳ thi và bằng chứng vòng 2

[Age of AInicorns](https://vnptai.io/age-of-ainicorns) ghi lịch Dreamer tháng 12/2025. [Sovereign Intelligence, NOW!](https://vnptai.io/sovereign-intelligence-now#section-criterias) là nguồn 2026 mà proposal v5 dẫn cho Dreamer 01 BFSI. Ngưỡng 30% ở trên thuộc mục 3.2 vòng ý tưởng của nguồn 2026. Chưa có xác nhận đội đã vào vòng nào. Không dùng lịch hoặc cách tính điểm của hai kỳ thay thế cho nhau.

| Nhóm tiêu chí vòng 2 năm 2026 | Điểm tối đa | Bằng chứng cần trình |
| --- | ---: | --- |
| Ứng dụng AI | 25 | Lần chạy VNPT được phép, so với luật trên cùng ca, chứng minh cơ chế dừng và chuyển người kiểm tra. Mock chỉ chứng minh đường xử lý. |
| Chức năng và trải nghiệm | 30 | Thao tác từ thay đổi SOP đến duyệt, thử mất phản hồi, đổi người và kiểm lại sau đăng nhập. Tách phần mô phỏng khỏi dữ liệu đã lưu. |
| Triển khai | 20 | Đo P90 và chi phí trên hạ tầng được cấp, phục hồi, thu hồi quyền và thử liên nhóm. |
| Thị trường và kinh doanh | 25 | Xác định người mua, so chi phí 90 ngày, kiểm chứng kênh tiếp cận và ý định trả tiền. |

### Đối chiếu mã nguồn cho sáu bài thử

Chạy `npx vitest run tests/engine.test.ts` trên dữ liệu giả. Các kiểm tra sau chỉ chứng minh từng phần của Curnul. Chúng chưa đo mức tương đương của VERYFY.

| Bài | Bằng chứng trong [bộ kiểm thử](../tests/engine.test.ts) | Giới hạn cần ghi khi chấm |
| --- | --- | --- |
| A | T4 dẫn §4 hai phiên bản và kiểm tra ba mức tiền sát ngưỡng | Đo riêng OCR và trường hợp thiếu ngữ cảnh. |
| B | T5 đảo và lặp tám sự kiện, kiểm tra bốn vai trò và mã trùng khác đơn vị | Cần kiểm tra dữ liệu thiếu mã từ hai hệ thống độc lập. |
| C | T6 mở lại phụ thuộc khi khôi phục nội dung và kiểm tra phiên bản quyền | Thử kèm liên kết chia sẻ đã phát hành. |
| D | T9 chỉ cho Hà nhận OPS-44, tăng một đồng thì không ai đủ quyền | Khóa trước thành phần nhóm vì mẫu còn có người vắng. |
| E | T10 truy OPS-43 → OPS-42 → OPS-41 và thử đồ thị A–E trên workspace | D là phiếu cần duyệt. Chưa tự nhận biết thiếu chứng từ. |
| F | T11 chạy khi danh sách phiếu trống, thử thêm người và đảo thứ tự hai bước | Chưa thử lịch doanh nghiệp. |

[VERYFY Pricing](https://www.veryfy.io/pricing) còn nêu chương trình thử ba tháng miễn phí có xét duyệt. Với 100 người, so riêng trường hợp được nhận (£0 phí gói trong kỳ thử), thuê không cam kết (£1.200 cho ba tháng) và cam kết năm (£600 cho ba tháng đầu, £1.800 còn lại). Chưa gồm tích hợp và công vận hành. So với mức miễn phí giúp kiểm tra liệu lợi ích xử lý SOP có đủ để khách hàng đổi công cụ.

### Đối chứng E và F trên dữ liệu giả

Trong `tests/competitionMatrix.test.ts`, bài E giữ nguyên đường A → B → D sau khi xử lý E. Số ngày trễ chỉ mô tả bối cảnh. Bài F bỏ hết phiếu hiện tại trước khi dự báo. Khi Bình nghỉ, riêng bước duyệt 50 triệu thiếu người. Hà có thể bù bước đó. Ở 49.999.999 đồng, Duy làm được từng bước nhưng không thể làm cả hai cùng giờ. Mô hình chỉ xét hai bước kiểm soát cố định.

Trong `e2e/dependencies.spec.ts`, chủ nhóm mở D từ A trên workspace rồi xác minh từng bước. Người dùng khai báo quan hệ và tự kiểm tra chứng từ. Cả hai bài chưa có kết quả đối đầu VERYFY. Giữ nguyên số nhiệm vụ đã xác nhận khác biệt.
