# Curnul · NoSleepClub
Dreamer 01 · BFSI | VNPT AI Hackathon | 24.12.2026 | Proposal v5

## VI 01 · Một thay đổi nhỏ trong quy trình đối soát
### Đúng 50 triệu đồng, ai phải duyệt?
Quy trình giả lập v1 yêu cầu người thứ hai duyệt giao dịch từ 50 triệu đồng trở lên. Bản v2 dùng cụm “trên 50 triệu đồng”. Giao dịch đúng 50 triệu đã đổi điều kiện. Người phụ trách cần tìm câu bị sửa, xác định ai đã kiểm tra và quyết định phần nào cần duyệt lại.
### Người dùng và vấn đề
Trưởng vận hành ngân hàng quản lý thay đổi, kiểm soát viên rà ngoại lệ, nhân viên cần được ghi nhận đúng vai trò. Khi ticket, tài liệu và phê duyệt nằm ở ba nơi, nhóm có thể cộng trùng kết quả hoặc bỏ sót người phát hiện lỗi qua điện thoại. Tài liệu OCC giải thích giá trị của đối soát độc lập [2]. Mức độ đau và chi phí tại ngân hàng Việt Nam cần phỏng vấn thực tế.
### Quy trình Curnul
1. Nhóm tạo dự án, nhiệm vụ và phiên bản. Trước khi gửi bất cứ nội dung nào ra dịch vụ ngoài, áp chính sách dữ liệu của tổ chức. Bản so sánh dẫn đúng đoạn và đưa ra ví dụ giao dịch chịu tác động.
2. Gắn sự kiện vào mã nghiệm thu. Nếu thiếu mã, chủ việc xác nhận liên kết đề xuất. Mỗi kết quả giữ nhiều vai trò. Cho đề cử người bị bỏ sót và chuyển duyệt độc lập nếu xung đột.
3. Sau nghiệm thu, gửi phiếu riêng để nhân viên xác nhận, từ chối hoặc hỏi lại. Từ chối gắn tên không xóa nhật ký nghiệp vụ. Tách xác minh vai trò, hiệu quả, quyền xuất và quyết định chia sẻ.
4. Lịch riêng 2D/3D đếm mỗi kết quả một lần theo ngày, tháng và năm giờ Việt Nam. Biểu đồ 7, 30 hoặc 90 ngày tính mỗi phiếu được phép xem theo lần cập nhật cuối. Trưởng ca thử thiếu người. Chủ nhóm so ngưỡng SOP và giữ lịch liên dự án. Ca đôi cần hai xác nhận độc lập. Người thứ hai có thể từ chối giờ hẹn. Chủ nhóm xem vòng phụ thuộc và duyệt lại phiếu bị ảnh hưởng. Sau khi rời nhóm, có thể tách ngoại tuyến từng mục đã ký riêng. Với phiếu đã chia sẻ, tác giả có thể cấp thẻ 7 ngày để người có quyền xem tra cứu. Chưa xác thực danh tính hay nơi làm việc.

## VI 02 · MVP và cách đánh giá
### Kiến trúc dự kiến
Mỗi nhóm có SQLite riêng tại /#workspace. Chủ nhóm đặt quyền theo dự án và xếp tối đa 12 phiếu mỗi ca 30 phút. Phiếu bị chặn tự trả ca. Nhân viên tự mở ca rảnh, tạm dừng hoặc quay lại xác nhận trực tiếp. Ca chia sẻ cần xác nhận trong 24 giờ trước khi đặt. Người duyệt có thể nhận, từ chối hoặc rút xác nhận trước giờ hẹn. Chỉ người giữ ca nhận thông báo hủy trong ứng dụng. Ưu tiên ghép đủ rồi xét kinh nghiệm cùng vai trò trong dự án. Nếu dừng sớm, hệ thống cho tìm lại và chưa kết luận thiếu người. Máy chủ kiểm tra số tiền và hạn mức theo người và vai trò khi giao, giữ lịch và duyệt. Hạn mức phải còn hiệu lực và được đối chiếu đúng kỳ. Rời dự án mất quyền xuất tại đó. Chuyển sang người xem hoặc rời nhóm sẽ thu hồi quyền chia sẻ và xuất. Đổi người duyệt cần xác nhận mới. Đăng nhập cục bộ hỗ trợ xác thực hai bước, mã dự phòng dùng một lần trong 30 ngày. Tab cũ không thể hủy mã mới. Tổ chức có thể chỉ định người mở khóa. Mới thử đăng nhập giả lập. Đặt lại mật khẩu đóng mọi phiên và giữ xác thực hai bước. Chủ nhóm có thể hủy lời mời, khóa chia sẻ và tải chứng nhận. Nếu có người duyệt lúc khóa, cần một người duyệt mở lại trong 24 giờ từ khi yêu cầu. Quyền cũ đã hủy. Tệp đã tải không thể thu hồi. Trên Vercel, Blob riêng tư lưu bản chụp với ETag để phát hiện ghi đè đồng thời. Chủ nhóm lấy hai nguồn mẫu chỉ đọc từ GitHub, ghép phiếu với SOP rồi đề cử vai trò. Ghi đủ bốn trang cùng lúc và đối chiếu phiên bản từng mã trong 48 dòng. Nhân viên có thể hỏi lại, từ chối hoặc nhận để gửi duyệt. Tác giả có thể đề nghị người khác xem lại một lần mỗi phiên bản đủ điều kiện. Chủ nhóm xem phiếu thiếu người duyệt và thời gian xem lại, sửa phiếu theo vai trò. Khi nhập thay đổi hoặc lệnh rút nguồn, Curnul dừng chia sẻ chứng nhận liên quan. Bản cũ không khôi phục liên kết. Khi mất kho mẫu, bản cũ khôi phục 1/3 phiếu, bản theo dõi thay đổi 3/3. Quyền cũ bị đóng. Thử tải cục bộ 10 nhóm × 20 phiên với hai hàng đợi và Blob mô phỏng. Chưa đo tải Vercel. Giới hạn mỗi nhóm 4 MiB và 50 tài khoản.
### AI chịu trách nhiệm gì?
Sau khi khóa nhãn, 30 cặp SOP được thử thủ công, có gợi ý so văn bản và có gợi ý theo luật. Khi đủ 90 lượt, bảng tách thời gian chờ ban đầu và thời gian từ lúc nhận đến quyết định cuối. Ca công khai chỉ dùng diễn tập. Lô dừng nếu người duyệt kết luận không đổi dù có thay đổi, hoặc kết luận dứt khoát khi nhãn chuẩn chưa đủ căn cứ. SmartBot và OCR SmartReader [1] chưa chạy thật. Đối chiếu so văn bản, luật, bot mô phỏng và bot kết hợp luật trên cùng hồ sơ. Đo độ trễ từng lần gọi, ghi phí cả lô một lần theo bảng kê chủ nhóm nhập. Kết nối tắt, chờ tài liệu API và khóa.
### Phạm vi vòng 2
Mô phỏng trong trình duyệt dùng luật so hai phiên bản, thử phiếu trễ, gom 3 ticket và 5 lần sửa thành một kết quả có 4 vai trò. Tại không gian máy chủ, người duyệt độc lập kiểm tra bằng chứng và cấp quyền. Người viết tự sửa nội dung khi trình duyệt cảnh báo. Máy chủ kiểm tra lại theo quy tắc. Người đóng góp xác nhận, chọn chia sẻ hoặc rút lại. Chưa kết nối ngân hàng. K01–K08 đã duyệt, còn phải kiểm thử.
### Ngưỡng thử đề xuất
Hai người nghiệp vụ gán nhãn độc lập 30 cặp tài liệu, dùng 10 cặp phát triển và giữ riêng 20 cặp theo họ tài liệu. Đảo thứ tự thử. So từng ca với cách làm thủ công, tính cả thời gian chờ và bàn giao. Đếm riêng ca từ sai thành đúng và từ đúng thành sai. Báo số ca, trung vị, phân vị 90, lỗi nghiêm trọng và chi phí.
Mục tiêu thử gồm phát hiện ít nhất 90% thay đổi quan trọng, ít nhất 95% trích dẫn đúng, giảm 25% thời gian duyệt trung vị, không lộ dữ liệu mồi hoặc đếm trùng khi phát lại. Chưa có số đo pilot. Thử bỏ từng ca để xem kết luận có đổi. Ca chuyển người được báo riêng, không tính là AI tự phát hiện.

## VI 03 · Khác biệt và thương mại
### Đối chiếu VERYFY
VERYFY đã có hồ sơ xác nhận, tranh chấp, bản đồ kỹ năng và API theo báo giá [3–5]. Curnul cần thử sáu quyết định độc lập.
A. Tìm giao dịch đổi cách xử lý và dẫn đúng điều khoản. D. Chọn người đủ thẩm quyền cho một phiếu theo lịch, hạn mức và xung đột.
B. Đếm một kết quả qua nhiều nguồn, giữ đúng từng vai trò. E. Truy ngược hồ sơ bị chặn đến chứng từ còn thiếu.
C. Mở lại đúng phê duyệt phụ thuộc, giữ công cũ. F. Dự báo bước mất người khi nghỉ phép, kể cả khi hai bước cần cùng một người.
Mục tiêu 5/11 = 45,5%. Chưa xác minh được nhiệm vụ nào qua đối chứng. Nếu gộp hai cặp đã được điểm, 5/11 còn 3/9 = 33,3%. Cần so với Dynamics 365, Oracle Banking và Timefold [6–8], kể cả phương án ghép, trước khi kết luận về tiêu chí 3.2 [1].
### Pilot và mô hình doanh thu
Thử tại một phòng đối soát, tắt chia sẻ công khai. Đo thời gian duyệt, khiếu nại, thời gian sửa và tỷ lệ phiếu được tác giả nhận ghi công theo vai trò. Khảo sát riêng về áp lực. Kịch bản 5 đơn vị × 2 nhóm × 20 người = 200 người dùng tiềm năng. Chưa có cam kết mua.
Cá nhân và nhóm cơ bản miễn phí. Thu phí đồng bộ lớn, tích hợp và AI nâng cao. Giá thử 6 triệu đồng/tháng cần tiết kiệm 40 giờ ở mức 150.000 đồng/giờ trước chi phí triển khai. Chủ nhóm so chi phí 90 ngày với bộ công cụ ghép, gồm thiết lập, vận hành, API và giờ thực làm. Cam kết sau kỳ tính riêng. Chưa có số liệu triển khai. Nếu ghép công cụ hiệu quả hơn, thử bán riêng phần tích hợp.

## EN 01 · A change in reconciliation rules
### Who reviews exactly VND 50 million?
A fictional bank requires a second reviewer for transactions of at least VND 50 million. A revision says “above VND 50 million.” A transaction at exactly VND 50 million now follows a different path. Operations staff need to locate the change, identify contributors and decide which approvals to reopen.
### Users and problem
Operations leads manage revisions, controllers check exceptions and employees need accurate credit. When tickets, documents and approvals sit in separate tools, a team can count a result twice or overlook a colleague who spotted the problem by phone. The OCC discusses independent reconciliation [2]. Local demand and costs still need validation with Vietnamese banks.
### Workflow
1. A team creates a project, tasks and versions. Apply the organization’s data policy before any external processing. Show the relevant clauses and an affected example.
2. Link events to an accepted outcome. If an ID is missing, ask the owner to confirm the proposed link. Record each role, invite missing contributors and route conflicts to an independent reviewer.
3. Send employees a private request to confirm, decline or ask for clarification. Declining attribution retains the operational record. Separate role verification, impact verification, export authorization and personal publication.
4. Private 2D/3D calendars count outcomes once per day, month and year in Vietnam time. Charts group visible records by latest update over 7, 30 or 90 days. Leads simulate absences. Owners compare SOP thresholds and book across projects. Paired reviews need two independent decisions. The second reviewer can decline the time slot. Teams trace cycles and recheck affected approvals. Individually signed entries can be saved offline after leaving. Authors may issue a 7-day pass for authorized viewers to check sharing. Identity and employment remain unverified.

## EN 02 · MVP and evaluation
### Proposed architecture
Each team uses a separate SQLite file at /#workspace. Owners assign project roles and book up to 12 reviews per 30 minutes. Blocked reviews free slots. Staff can offer hours, pause or switch to manual booking. Offers expire after 24h. Reviewers can accept, decline or withdraw before the start. Only the reviewer sees cancellation notices. Matching prioritizes coverage, then verified experience in the same role and project. Interrupted searches allow a retry without claiming a shortage. The server checks amounts and role-specific limits per reviewer at assignment, booking and decision time. Limits must be current and rechecked on schedule. Leaving a project revokes its grants. Removal or viewer status resets sharing and export. Reconfirm reviewer changes. Local accounts support two-step sign-in and a single-use 30-day backup. Stale tabs cannot revoke a new code. An optional policy limits unlock approval to designated organization reviewers. Only simulated sign-in has been tested. Password resets end all sessions and keep two-step verification enabled. Owners can cancel invitations or lock credential sharing and downloads across the workspace. With reviewers at lock time, one must approve reopening within 24h of a request. Grants reset. Previously downloaded files cannot be recalled. On Vercel, private Blob storage uses ETags to detect concurrent updates. Owners pull two read-only sample feeds from GitHub, pair tickets with SOPs and nominate contributors. All four pages commit together. Owners can check received and stored versions for all 48 IDs. Employees can ask, decline or accept for review. Authors can appeal once per eligible version to a different reviewer. Owners see reviewer gaps and appeal and correction times by contribution role. Imported changes or withdrawals stop sharing affected credentials. Older releases cannot restore links. Local recovery restored 1/3 items from an older copy and 3/3 from a monitored copy. Old access ended. Local tests covered 10 teams of 20 sessions with two queues and simulated Blob storage. Vercel load remains untested. Each team allows 4 MiB and 50 accounts.
### AI boundaries
Once labels are locked, reviewers try 30 public SOP pairs manually, with text comparison and with rules. After 90 decisions, the report separates initial queue time from time between pickup and final decision. This rehearsal stops if a change is marked unchanged or a reviewer makes a definitive call against an uncertain reference. No live SmartBot or SmartReader OCR runs [1]. Paired tests compare text, rules, mock bot and hybrid. We time each call and record one owner-entered charge per batch. Live calls remain disabled pending API details and credentials.
### Round two scope
Browser simulations use rules to compare versions, test late votes and reconcile three tickets and five edits into one outcome with four roles. In the server workspace an independent reviewer checks evidence and grants permission. Authors correct flagged text before sending. The server repeats the rule checks. Contributors confirm, opt into sharing or withdraw. No live bank connection. K01–K08 are approved for testing.
### Proposed evaluation
Two practitioners independently label 30 document pairs. Use ten for development and hold back twenty by document family. Counterbalance trial order. Compare each case with manual review, including waits and handoffs. Count corrections and new errors separately. Report counts, median and 90th percentile times, serious errors and cost.
Pilot targets include at least 90% recall on material changes, 95% citation accuracy, 25% lower median review time, zero seeded disclosures and zero duplicate results on replay. These are targets. Omit one case at a time to test sensitivity. Count human escalations separately.

## EN 03 · Competition and adoption
### VERYFY comparison
VERYFY offers verified records, disputes, live skill maps and enterprise APIs by quotation [3–5]. Six decisions need independent tests.
A. Cite the clause and identify a transaction whose treatment changes. D. Check availability, authority limits and conflicts for a single request.
B. Count one outcome across sources and retain each role. E. Trace a stalled case to the missing document.
C. Reopen dependent approvals while preserving past credit. F. Predict gaps during leave, including two steps competing for one person.
Our target is 5/11 (45.5%). No difference has been verified head to head. Merging two successful pairs would reduce 5/11 to 3/9 (33.3%). Compare Dynamics 365, Oracle Banking and Timefold [6–8], including a combined setup, before claiming criterion 3.2 [1].
### Pilot and revenue
Pilot in one reconciliation department with public sharing disabled. Track review time, disputes, correction time and the share of records confirmed by authors per role. Survey pressure separately. Five organizations × two teams × twenty staff would reach 200 potential users. No buyer has committed.
Basic individual and team use is free. Charge for large-scale synchronization, integrations and advanced AI. A proposed VND 6 million monthly fee requires 40 hours saved at VND 150,000 per hour before deployment costs. Owners compare 90-day scenarios against combined tools, including setup, operations, API and active labor. Later commitments are separate. No field results yet. If a combined setup wins, test selling the integration separately.

## Sources · Nguồn tham chiếu
[1] VNPT AI Hackathon · Dreamer 01, Round 1 and criteria 3.2, 4.1–4.3 | https://vnptai.io/sovereign-intelligence-now#section-criterias
[2] OCC · Regulatory Reporting, p. 13. US context, illustrative only | https://www.occ.treas.gov/publications-and-resources/publications/comptrollers-handbook/files/regulatory-reporting/pub-ch-regulatory-reporting.pdf#page=13
[3] VERYFY · Trust Center | https://www.veryfy.io/trust
[4] VERYFY · Skills mapping | https://www.veryfy.io/mapping
[5] VERYFY · Plans and enterprise integrations | https://www.veryfy.io/pricing
[6] Microsoft · Schedule Assistant | https://learn.microsoft.com/en-us/dynamics365/common-scheduler/schedule-assistant
[7] Oracle Banking · Approval rules | https://docs.oracle.com/en/industries/financial-services/banking-digital-experience/25.1.0.0.0/fxcca/approval-rule-create.html
[8] Timefold · Real-time planning | https://docs.timefold.ai/employee-shift-scheduling/latest/real-time-planning
