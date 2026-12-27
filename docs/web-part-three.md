# SafeSpend web · Phần 3 · Quản trị

Đăng nhập bằng tài khoản quản trị đã xác minh email, mở **Quản trị hệ thống**. Nhấn **Về SafeSpend** để trở về giao diện cá nhân. Phiên bản này mặc định bật 20 nhóm chức năng và tắt bảo trì. Việc nâng cấp không tự thay đổi quyền tài khoản hiện có hoặc gửi thông báo.

## Nâng cấp

Sao lưu cơ sở dữ liệu theo quy trình của môi trường triển khai. Từ thư mục gốc, dùng cấu hình của môi trường đích và áp dụng migration `20261227170000_admin_operations` trước khi khởi động API mới.

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
cd ../frontend-web
npm ci
npm run build
```

Khởi động lại backend và triển khai nội dung `frontend-web/dist` sau khi API mới đã phục vụ `GET /api/site`. Giữ cấu hình HTTPS, chuyển tiếp `/api/` và các đường dẫn React như ở [phần 2](web-part-two.md). Dùng cơ sở dữ liệu kiểm thử riêng cho `npm test` ở backend vì các bài kiểm thử có thay đổi cấu hình toàn hệ thống trên cơ sở dữ liệu đó.

## 16. Quản lý và phân công hỗ trợ

1. Vào **Người dùng**, tìm tài khoản, chọn vai trò **Hỗ trợ** hoặc **Admin vận hành**. Chỉ tài khoản đang hoạt động và đã xác minh email mới có thể nhận việc.
2. Vào **Phân công hỗ trợ**. Con số bên cạnh nhân viên cho biết số yêu cầu chưa đóng đang giao cho người đó.
3. Chọn yêu cầu, chọn người phụ trách rồi nhấn **Lưu phân công**. Nhân viên nhận thông báo trong SafeSpend. Có thể chuyển người phụ trách hoặc chọn **Chưa phân công** để đưa yêu cầu về hàng chờ. Yêu cầu đã đóng cần được mở lại trước khi giao việc.
4. Nhân viên mở **Trung tâm hỗ trợ → Được giao cho tôi**. Nhân viên cũng có thể phản hồi yêu cầu chưa phân công. Khi đã giao cho người khác, hội thoại chỉ còn hiển thị cho người gửi, người phụ trách và quản trị viên.

Quản trị viên không thể giao yêu cầu cho chính người gửi. Nếu hai người cùng phân công, phiên lưu sau phải làm mới. Khi khóa tài khoản hoặc đổi sang vai trò ngoài nhóm hỗ trợ và vận hành, các yêu cầu của nhân viên được bỏ phân công. Trạng thái đóng và lịch sử hội thoại vẫn được giữ.

## 17. Hoạt động hằng ngày

Mở **Hoạt động hằng ngày** và chọn 7, 14, 30 hoặc 90 ngày. Mỗi tài khoản có truy cập API nghiệp vụ sau xác thực được tính một lần mỗi ngày theo giờ Việt Nam, kể cả khi dùng nhiều thiết bị. Số liệu bao gồm nhân viên và quản trị viên. Việc kiểm tra trạng thái công khai hoặc chỉ làm mới phiên không được tính.

Biểu đồ hiển thị số tài khoản mỗi ngày. Tổng trong kỳ đếm từng tài khoản một lần cho cả khoảng thời gian. Trung bình ngày tính trên tất cả ngày của khoảng đã chọn, kể cả hôm nay. Số liệu bắt đầu từ lúc triển khai. Các ngày trước đó hiển thị 0 vì chưa thu thập dữ liệu. Bảng hoạt động chỉ lưu mã tài khoản và ngày, tự xóa theo tài khoản.

## 18. Thông báo theo nhóm

Vào **Thông báo** và chọn tất cả tài khoản đang hoạt động, một trong bốn vai trò, trạng thái xác minh email hoặc nhóm có hoạt động trong 7 ngày gần nhất. Tài khoản khóa luôn bị loại. Kiểm tra số người nhận, nhập tiêu đề và nội dung rồi xác nhận. Nếu số người nhận đã thay đổi, nhấn **Đếm lại** và kiểm tra trước khi gửi lại.

Thông báo xuất hiện trong ứng dụng. Màn hình lịch sử hiển thị nhóm, số người nhận, lượt đã đọc và chưa đọc dựa trên các bản ghi còn lưu. Các thông báo hệ thống cũ chưa có thông tin nhóm hiển thị nhãn **Hệ thống**.

## 19. Bật và tắt chức năng

Trong **Điều khiển website**, thay đổi công tắc rồi chọn **Lưu cài đặt**. Có thể hoàn tác trước khi lưu. Máy chủ kiểm tra ngay từ yêu cầu tiếp theo. Giao diện sẽ cập nhật khi lấy lại tiêu điểm, kết nối lại hoặc trong khoảng 30 giây nếu trang đang hiển thị.

- 20 công tắc điều khiển quản lý ví, danh mục, hộp thông báo, giao dịch, chuyển tiền, ngân sách, mục tiêu, nợ, trả góp, thẻ tín dụng, tài sản, ngoại tệ, lịch định kỳ, nhóm, quy tắc, lịch chi tiêu, báo cáo, trợ lý AI, hỗ trợ và ghi ngoại tuyến.
- Các chức năng dùng chung dữ liệu được nhóm trên một công tắc. Mục tiêu bao gồm thử thách. Nhóm bao gồm ví gia đình. Chi định kỳ bao gồm gói đăng ký. Tắt giao dịch cũng ngừng nhận bản nháp ngoại tuyến.
- Khi tắt quản lý ví hoặc danh mục, các trang khác vẫn được đọc danh sách để chọn ví và danh mục đã có. Không thể tạo, sửa hoặc xóa trực tiếp các mục này. Tắt quy tắc sẽ dừng phân loại tự động cho giao dịch mới.
- Công tắc chặn thao tác trực tiếp trên API tương ứng cho tất cả ứng dụng dùng chung backend. Dữ liệu đã ghi vẫn được tính trong tổng hợp. Lịch tự động trên máy chủ vẫn chạy. Bản nháp chưa đồng bộ vẫn ở thiết bị.

## 20. Bảo trì website

Trong **Điều khiển website**, bật **Chế độ bảo trì**, nhập thông báo công khai và tùy chọn thời điểm mở lại theo giờ thiết bị. Lưu và xác nhận. Để kết thúc sớm, vào `/admin/controls`, tắt bảo trì và lưu. Nếu không đặt thời điểm kết thúc, quản trị viên cần chủ động tắt.

Trong thời gian bảo trì, người dùng thường, nhân viên hỗ trợ và vận hành không thể sử dụng các API nghiệp vụ. Quản trị viên vẫn truy cập được trang điều khiển. Đăng nhập, quản lý xác thực, kiểm tra sức khỏe máy chủ và xem trạng thái công khai vẫn khả dụng. Giao diện đã lưu khi ngoại tuyến không thể nhận thay đổi cho tới khi kết nối lại.

Các thay đổi điều khiển, phân công và gửi thông báo đều có bản ghi trong **Audit logs**. Nếu cài đặt đã được quản trị viên khác cập nhật, hãy tải lại trước khi lưu để tránh ghi đè.
