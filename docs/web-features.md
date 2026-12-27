# Hướng dẫn 8 chức năng web SafeSpend

## Cập nhật bản đang chạy

Sao lưu cơ sở dữ liệu trước khi cập nhật. Tại thư mục dự án, áp dụng migration `20261227000000_web_tools` và triển khai API cùng bản web mới.

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
cd ../frontend-web
npm ci
npm test
npm run build
```

Khởi động lại dịch vụ backend và phục vụ thư mục `frontend-web/dist` qua HTTPS. Chuyển tiếp `/api` đến backend, giữ nguyên cookie và Origin. Đặt `CORS_ORIGIN` đúng địa chỉ web. Cấu hình SMTP để gửi OTP và đặt lại mật khẩu. Khi chạy local, xem [hướng dẫn ở README](../README.md).

## 1. Đăng nhập Google

- Tạo OAuth Client ID loại Web application trong Google Cloud. Thêm địa chỉ web vào Authorized JavaScript origins, gồm giao thức và cổng nếu có. Khi chạy Vite, dùng `http://localhost:5173`.
- Dùng cùng một Client ID cho `GOOGLE_CLIENT_ID` ở backend và `VITE_GOOGLE_CLIENT_ID` ở frontend **trước khi build**. Nếu dùng Docker Compose, truyền `GOOGLE_CLIENT_ID` từ biến môi trường của Compose. Không đặt Client Secret trong mã web. Để trống cả hai biến nếu chưa muốn bật.
- Chọn **Tiếp tục với Google** tại trang đăng nhập. Tài khoản Gmail hoặc Google Workspace đã xác thực sẽ có ví và danh mục mặc định khi đăng ký lần đầu. Nếu email đã có trên SafeSpend, đăng nhập bằng mật khẩu rồi vào **Cài đặt → Liên kết Google** bằng cùng email. Tài khoản bật 2FA vẫn nhập OTP.
- Tài khoản tạo bằng Google dùng **Quên mật khẩu** để đặt mật khẩu SafeSpend trước khi dùng tính năng yêu cầu mật khẩu hiện tại. Không nhập mật khẩu Google vào SafeSpend.

## 2. Giọng nói

Vào **Giao dịch → Giọng nói → Bắt đầu nói**, cấp quyền micro rồi đọc “Ăn sáng 30 nghìn, đổ xăng 50 nghìn”. Chọn **Xem trước** để sửa ngày, loại, số tiền, danh mục, nội dung và ví. Chỉ bấm lưu sau khi kiểm tra từng dòng.

Trình duyệt cần hỗ trợ nhận dạng giọng nói tiếng Việt. Âm thanh có thể được trình duyệt chuyển cho nhà cung cấp dịch vụ nhận dạng. SafeSpend nhận văn bản và không lưu âm thanh. Nếu thiếu micro hoặc trình duyệt không hỗ trợ, gõ câu hoặc dùng micro trên bàn phím. Bộ tách câu hỗ trợ dạng đơn giản “nội dung + số tiền”, có thể sai với câu phức tạp.

## 3. Sao kê

Vào **Giao dịch → Nhập sao kê**, tải CSV mẫu hoặc chọn tệp CSV UTF-8, Excel .xlsx (trang tính đầu). Tối đa 5 MB và 200 dòng mỗi lần. Dùng ví VND và số tiền nguyên đồng.

| Ngày | Nội dung | Số tiền |
|---|---|---:|
| 01/09/2026 | Lương | 5000000 |
| 02/09/2026 | Đổ xăng | -50000 |

Số âm là chi, số dương là thu. Có thể dùng cột Loại (Thu/Chi) hoặc hai cột Ghi nợ và Ghi có. Chấp nhận ngày dạng ngày/tháng/năm hoặc năm-tháng-ngày. Với mẫu ngân hàng khác, chuẩn hóa theo CSV mẫu rồi xem lại các dòng. Sắp xếp từ cũ tới mới nếu cần cập nhật số dư theo trình tự.

Web đọc tệp trên thiết bị. Chỉ các dòng đã xác nhận được gửi tuần tự đến API. Nếu gặp cảnh báo, kiểm tra trước khi xác nhận. Khi dừng, các dòng đã lưu được bỏ khỏi bản xem trước. Nếu mất mạng, kiểm tra lịch sử trước khi thử lại để tránh ghi trùng. Không có đồng bộ trực tiếp với ngân hàng.

## 4. Ví chung và chia tiền

- Vào **Chi tiêu nhóm**, tạo nhóm với tên các thành viên cách nhau bằng dấu phẩy. Ở **Thành viên và quyền truy cập**, chủ nhóm mời email SafeSpend đã xác thực. Người được mời mở **Chi tiêu nhóm** và bấm **Tham gia**. Lời mời nằm trong ứng dụng. Bấm **Làm mới** để cập nhật.
- Người tham gia có thể xem lịch sử nhóm và ghi góp quỹ hoặc chi từ quỹ. Chủ nhóm có thể thu hồi quyền, thành viên có thể rời nhóm. Các bút toán quỹ độc lập với ví cá nhân. Web hiện 100 bút toán quỹ gần nhất.
- Khi một người ứng tiền riêng, chủ nhóm chọn người thanh toán và nhập từng phần hoặc chọn **Chia đều**. Số đồng lẻ được phân bổ để tổng các phần bằng hóa đơn. Không ghi cùng một khoản chi thêm vào quỹ nếu quỹ không chi tiền.
- Chọn **Tạo QR trả…** tại phần chưa trả, chọn ngân hàng và nhập số tài khoản của người ứng. Mã VietQR được tạo tại trình duyệt. Không lưu số tài khoản vào SafeSpend. Kiểm tra tên người nhận và số tiền trong ứng dụng ngân hàng trước khi chuyển. Chủ nhóm đánh dấu **Đã trả** sau khi xác nhận đã nhận tiền.

## 5. Thùng rác

**Giao dịch → Thùng rác** giữ các giao dịch xóa trực tiếp sau khi nâng cấp trong 30 ngày. Xóa sẽ hoàn tác số dư ngay, khôi phục cập nhật lại ví gốc đúng một lần. Ví đã xóa hoặc không đủ tiền sẽ chặn khôi phục. Nếu danh mục đã mất, giao dịch trở lại ở trạng thái chưa phân loại. Hóa đơn và lịch định kỳ chỉ liên kết lại khi còn phù hợp.

Người dùng có thể xóa vĩnh viễn sớm. API chặn khôi phục ngay khi hết hạn, tác vụ nền dọn dữ liệu hết hạn mỗi phút khi máy chủ chạy. Khoản trả nợ và đóng góp mục tiêu vẫn phải hoàn tác trong màn hình tương ứng.

## 6. Ẩn số dư

Bấm biểu tượng con mắt trên thanh bên hoặc thanh trên của điện thoại. Web ghi nhớ lựa chọn theo tài khoản trên trình duyệt, đồng bộ giữa các thẻ. Chế độ này che số dư và một số số tiền liên quan trên màn hình. Lịch sử giao dịch, hóa đơn, mã QR, tin nhắn, biểu đồ và tệp xuất vẫn có thể chứa số tiền.

## 7. Trung tâm hỗ trợ

Chọn **Trung tâm hỗ trợ → Tạo yêu cầu**, nhập tiêu đề và mô tả. Không đưa OTP, mật khẩu hay thông tin thẻ vào nội dung. Người gửi xem hội thoại, trả lời, đóng hoặc mở lại yêu cầu của mình. Nhân viên vào **Được giao cho tôi** hoặc **Chưa phân công**, chọn một yêu cầu rồi trả lời. Xem [quy trình phân công](web-part-three.md). Người gửi nhận thông báo trong web. Dùng **Làm mới** để tải phản hồi mới.

## 8. Phân quyền

Super Admin vào **Quản trị hệ thống → Người dùng**, chọn vai trò và xác nhận. Sau khi đổi quyền, tải lại trang tài khoản đích để cập nhật menu. API đọc vai trò từ cơ sở dữ liệu cho từng yêu cầu. Tài khoản `admin` hiện có giữ nguyên toàn quyền.

| Vai trò | Phạm vi ngoài chức năng cá nhân |
|---|---|
| Người dùng (`user`) | Gửi và xử lý yêu cầu của mình |
| Hỗ trợ (`support`) | Xem và xử lý yêu cầu chưa phân công hoặc được giao cho mình |
| Admin vận hành (`operator`) | Quyền hỗ trợ và xem báo cáo tổng hợp. Không xuất giao dịch chi tiết |
| Super Admin (`admin`) | Toàn bộ khu vực quản trị, quản lý vai trò, cấu hình và hỗ trợ |

## Kiểm tra

Chạy `npm test` trong `frontend-web` để kiểm tra tách câu và đọc sao kê. Chạy `npm test` trong `backend` trên cơ sở dữ liệu kiểm thử riêng với API đang chạy và `NODE_ENV=test`. Bộ kiểm thử dùng phản hồi Google và dịch vụ gửi email giả lập. Trước khi triển khai, kiểm tra thêm tài khoản Google thật, micro và quét QR trên ứng dụng ngân hàng. Không cần chuyển tiền để kiểm tra thông tin hiển thị.
