# Phần 4 – Nâng cao quản lý tài chính cá nhân

Các chức năng yêu cầu đăng nhập và xác minh email; dữ liệu được lấy theo tài khoản hiện tại. Trang quản trị có thể bật/tắt các trang mới theo cơ chế kiểm soát truy cập sẵn có.

1. **Ví → Đối soát ví**: chọn ví, nhập số dư trên sao kê/thực tế và ghi chú, xem chênh lệch với số dư hệ thống. Lưu lịch sử riêng; không sửa số dư hay tạo giao dịch ngân hàng. Yêu cầu tải lại nếu số dư hoặc tiền tệ thay đổi khi đang nhập.
2. **Giao dịch → Nhãn**: gắn tối đa 10 nhãn (mỗi nhãn tối đa 40 ký tự), lọc theo nhãn và tìm kiếm. Nhãn được chuẩn hóa chữ thường, loại trùng và khôi phục cùng giao dịch từ thùng rác.
3. **Báo cáo → Báo cáo cuối tháng**: tự động tổng hợp tháng vừa kết thúc theo giờ Việt Nam (UTC+7) khi API khởi động và kiểm tra định kỳ mỗi phút. Thông báo trong ứng dụng nếu bật tùy chọn tương ứng. Có thể tạo lại các tháng đã kết thúc và xuất CSV. Danh sách lưu gần nhất tối đa 60 báo cáo; có thể tạo lại tháng cũ hơn theo nhu cầu. Thu, chi, chênh lệch và số giao dịch tách riêng từng tiền tệ; danh mục chi tiêu lớn nhất dùng VND và tính cả giao dịch chia danh mục. Không coi bản báo cáo là số dư lịch sử. Kỳ đã lưu là ảnh chụp tổng hợp tại lúc tạo; tạo lại để phản ánh thay đổi sổ giao dịch.
4. **Tổng quan → Tùy chỉnh**: chọn/ẩn và sắp xếp 6 tiện ích, đổi dạng biểu đồ danh mục và thu chi, khôi phục mặc định. Bố cục lưu theo tài khoản. Thẻ thu/chi/số dư và biểu đồ chính dùng VND, không cộng ngoại tệ chưa quy đổi.
5. **Danh mục đầu tư**: danh sách cổ phiếu, quỹ, vàng, tiền gửi và khoản khác; nhập vốn và định giá hiện tại bằng VND, tính lãi/lỗ chưa thực hiện và tỷ suất trên vốn. Không lấy giá thị trường trực tiếp, không đặt lệnh, không tính cổ tức/thuế, không thay đổi ví hoặc tự cộng vào tài sản ròng. Vốn bằng 0 không tính tỷ suất.
6. **Kế hoạch dài hạn**: mục tiêu, số tiền đã tích lũy, đóng góp hằng tháng, hạn theo tháng, dự kiến tích lũy và khoản thiếu. Dự tính tuyến tính từ tháng sau đến tháng mục tiêu, không giả định lãi suất, tăng trưởng hay lạm phát. Không trích tiền tự động từ ví.

## API

Tất cả endpoint dưới đây có tiền tố `/api`. Token truy cập và quyền sở hữu được kiểm tra trên server.

| Method | Endpoint | Nội dung |
| --- | --- | --- |
| GET, POST | `/reconciliations` | Lịch sử phân trang / đối soát mới (walletId, expectedBalance, expectedCurrency, actualBalance, note) |
| GET | `/transactions/labels` | Nhãn của người dùng |
| PUT | `/transactions/:id/labels` | Thay danh sách `{labels: [...]}` |
| GET | `/transactions?label=...` | Lọc giao dịch theo nhãn |
| GET | `/reports/monthly-summaries` | Báo cáo đã lưu |
| POST | `/reports/monthly-summaries/:month` | Tạo/làm mới tháng YYYY-MM đã kết thúc |
| GET, PUT | `/dashboard/preferences` | Bố cục (widgets, categoryChart, flowChart) |
| GET, POST | `/investments` | Danh sách/tổng hợp hoặc tạo khoản đầu tư |
| PUT, DELETE | `/investments/:id` | Cập nhật hoặc xóa khoản đầu tư |
| GET, POST | `/long-term-plans` | Danh sách / tạo kế hoạch |
| PUT, DELETE | `/long-term-plans/:id` | Cập nhật hoặc xóa kế hoạch |

Triển khai: sao lưu cơ sở dữ liệu theo quy trình hiện có, cập nhật mã nguồn, chạy `npm ci`, `npx prisma generate` và `npx prisma migrate deploy` trong backend, rồi khởi động lại API; trong frontend-web chạy `npm ci` và `npm run build`. Migration bổ sung sáu bảng; không xóa dữ liệu ví/giao dịch cũ. Phần này cập nhật web và API, không thay đổi ứng dụng Flutter.

Kiểm thử riêng: `node --test test/finance-part-four.unit.test.js` trong backend; kiểm thử API với MySQL và server đang chạy bằng `node --test test/finance-part-four.integration.test.js`; kiểm thử frontend bằng `npm test`. CI áp dụng migration trên MySQL, chạy integration test và build web.
