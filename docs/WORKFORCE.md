# Đối thủ workforce planning · 24/12/2026

Đọc cùng [ma trận T1–T11](COMPETITION.md). Phạm vi dưới đây mở rộng thêm chín sản phẩm ngoài VERYFY, Dynamics 365, Oracle Banking, Power Automate, Azure Boards và Timefold. Nguồn là tài liệu và công bố của hãng. Cột cuối là câu hỏi kiểm chứng, chưa phải nhận định đối thủ thiếu tính năng.

## Ai có khả năng thay thế Curnul?

| Sản phẩm | Khả năng đã công bố | Bài kiểm chứng cho Curnul và đối thủ |
|---|---|---|
| [Workday Adaptive Planning](https://www.workday.com/en-us/products/adaptive-planning/workforce-planning/overview.html) | Mô phỏng nhân sự, kỹ năng, chi phí, lương và biên chế trước phê duyệt. | Nếu chuyển một kiểm soát viên sang nhóm B tiết kiệm được ngân sách, nhóm A có còn người phê duyệt lúc 15h? |
| [Anaplan](https://www.anaplan.com/solutions/strategic-workforce-planning/) | Thay đổi nhu cầu, nguồn cung nhân lực và chi phí để so sánh kịch bản. | Giữ tổng biên chế không đổi, đổi đúng một ủy quyền đã hết hạn. So xem nhu cầu chưa đáp ứng có đổi ở cấp phiếu. |
| [Orgvue](https://www.orgvue.com/resources/articles/orgvue-vs-visier/) | Mô hình cơ cấu, số lượng người và chi phí của tổ chức tương lai. | Sáp nhập hai đội có quy trình cùng tên. Kiểm tra việc giữ tách biệt quyền và kết quả. |
| [SAP SuccessFactors Succession](https://help.sap.com/docs/successfactors-succession-and-development/implementing-and-managing-succession/succession-planning-with-sap-successfactors-succession-planning?q=matrix+grid+report) | Gắn người kế nhiệm và nhóm nhân tài với vị trí chủ chốt, xem tác động của dịch chuyển. | Một người sẵn sàng kế nhiệm nhưng chưa có ủy quyền hiện hành. Kiểm tra xem hệ thống có phân biệt hai trạng thái. |
| [Cinode Planner](https://support.cinode.com/en/articles/91299-overview-of-planner) | Kết nối hồ sơ, lịch trống, năng lực phân bổ và đặt người vào vai trò. | Người có kinh nghiệm nhưng đã tạo giao dịch. Kiểm tra từ chối làm người duyệt chính giao dịch đó. |
| [AG5](https://docs.ag5.com/skills/skill-planning) | Hẹn thời điểm đóng khoảng trống kỹ năng, theo dõi yêu cầu và bằng chứng hết hạn. | Ngày dự kiến hoàn thành đào tạo không cấp quyền trước ngày đủ điều kiện. |
| [Deputy](https://help.deputy.com/hc/en-au/articles/4755140802319-Enterprise-Creating-Training-Modules-and-applying-Training-Records) | Quản lý hồ sơ đào tạo và lọc theo thời hạn. | Một ứng viên đủ chứng nhận hôm nay nhưng hết hạn giữa ca. Kiểm tra toàn khoảng thời gian. |
| [Quinyx Auto Assign](https://help.quinyx.com/help-centre/docs/auto-assign) | Tự xếp ca theo lịch rảnh, vắng mặt, kỹ năng, thỏa thuận và mức độ phủ ca. | Một người hợp lệ cho hai bước trùng nhau. Phải phản ánh thiếu một suất trước và sau khi thêm người. |
| [ServiceNow Operational Resilience](https://www.servicenow.com/docs/r/governance-risk-compliance/scenario-analysis-ov.html) | Đánh giá tác động kịch bản bất lợi lên dịch vụ quan trọng và các phụ thuộc. | Từ sự cố mất nhân sự truy đến khoản duyệt bị ảnh hưởng, rồi đổi người thay thế và chạy lại trên đúng phiên bản quy trình. |

## Ba đối chứng khó nhất

1. **Timefold + Quinyx**. Việc xếp lại ca khi có người nghỉ đã có sẵn. [Timefold](https://docs.timefold.ai/employee-shift-scheduling/latest/real-time-planning) còn tối ưu để hạn chế xáo trộn. Thử cùng lịch, yêu cầu kép, người tạo phiếu, hạn mức và hiệu lực ủy quyền. Nếu chỉ cần cấu hình để cho cùng kết quả, bỏ điểm mới và so chi phí tích hợp.
2. **ServiceNow + công cụ nghiệp vụ ngân hàng**. Mô phỏng gián đoạn dịch vụ đã có tiền lệ. Yêu cầu truy ngược đến phiếu bị tác động, điều khoản, người đang có quyền và bằng chứng cụ thể. Chạy tình huống giả rồi kiểm tra lịch thật không bị sửa. Xác định phần nào cần lập trình thêm.
3. **Cinode + VERYFY + Microsoft**. Hồ sơ gắn với bố trí nhân sự, bản đồ kỹ năng và lịch rảnh đều đã xuất hiện. [Dynamics 365](https://learn.microsoft.com/en-us/dynamics365/common-scheduler/schedule-assistant) là đối chứng để giao một việc. Không dùng số kỹ năng hay tín hiệu lịch làm căn cứ duy nhất. Đo riêng số gợi ý vi phạm quyền, tỷ lệ từ chối sai và thời gian điều phối.

## Cách bán và cách bác bỏ

- Phỏng vấn trưởng vận hành về ba lần đổi ca hoặc đổi quy trình gần nhất. Lấy số bước kiểm tra thủ công, phút tìm người, chi phí họp lại và số trường hợp phải chuyển cấp. Xác định ai nắm ngân sách và ai có quyền cho kết nối dữ liệu. Không thu tài liệu ngân hàng thật trong demo.
- Trình diễn tuần tự một phòng dùng công cụ hiện tại, một cấu hình ghép và Curnul, sau đó đảo thứ tự. Cho đối tác tự chọn ca bất lợi. Đo thời gian thiết lập ban đầu, độ trễ cập nhật quyền, chi phí bảo trì hàng tháng, thời gian người xử lý trường hợp ngoại lệ. Giữ riêng giá thuê bao, chi phí tùy chỉnh và nghĩa vụ cam kết dài hạn.
- Công thức giá trị tháng = số hồ sơ × phút tiết kiệm ròng/60 × chi phí giờ công, trừ phí dịch vụ, bảo trì và khấu hao triển khai. Ví dụ giả định 600 hồ sơ × 4 phút = 40 giờ, tương ứng 6 triệu đồng ở 150.000 đồng/giờ. Với phí thử 6 triệu, trường hợp này chưa bù chi phí triển khai. Không dùng số liệu giả định như traction.
- Nếu hệ thống hiện tại chặn đúng các xung đột, tạo đủ bằng chứng và chi phí thấp hơn thì ưu tiên thử mô-đun nối lịch sử đóng góp. Không xây lại bộ hoạch định chiến lược hoặc bảng lương.
- Số nhiệm vụ đạt so với VERYFY chỉ đo đối thủ đó. Tạo một bản scorecard riêng cho từng đối chứng gần và phương án ghép. Không trộn các ô thuận lợi của nhiều đối thủ thành một tỷ lệ.
