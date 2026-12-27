# SafeSpend web · Phần 2

## Nâng cấp từ bản trước

Áp dụng migration `20261227150000_web_part_two` trước khi chạy API mới. Migration bổ sung các cột và hai bảng cho quy tắc, biên nhận đồng bộ. Lịch và nhóm hiện có vẫn là lịch thường và nhóm thường. Thành viên nhóm thường giữ quyền ghi sổ.

Từ thư mục gốc, dùng cấu hình cơ sở dữ liệu của môi trường đích và sao lưu trước khi nâng cấp.

```bash
cd backend
npm ci
npx prisma generate
npx prisma migrate deploy
cd ../frontend-web
npm ci
npm run build
```

Khởi động lại API và phục vụ nội dung `frontend-web/dist` tại gốc tên miền qua HTTPS. Cấu hình chuyển đường dẫn trang như `/offline` về `index.html`. Phục vụ đúng tệp `/sw.js`, biểu tượng, manifest và `/assets/`. Chuyển `/api/` đến backend. Không đặt bộ nhớ đệm dài hạn cho `sw.js` và `index.html`. Có thể kiểm tra bản build trên localhost bằng `npm run preview` khi API chạy trên cổng 4000 và CORS cho phép địa chỉ preview. Chế độ `npm run dev` không đăng ký service worker.

## 9. Gói đăng ký

Chọn **Gói đăng ký**, nhập tên dịch vụ, mức phí VND theo tháng hoặc năm, kỳ gia hạn tiếp theo và ví. Xác nhận tự ghi chi. Tổng dự kiến chỉ tính gói đang hoạt động. Chọn **Tạm dừng** để dừng lịch hoặc **Kích hoạt lại** và chọn ngày mới. Xóa gói vẫn giữ các khoản đã ghi.

Tiến trình API kiểm tra mỗi phút. Trong 72 giờ trước hạn, hệ thống tạo một thông báo cho mỗi kỳ nếu cho phép thông báo định kỳ. Khi đến hạn, lịch chỉ ghi một lần cho mỗi kỳ. Nếu thiếu số dư, hệ thống bỏ qua kỳ đó và thông báo theo cài đặt. Không kết nối ngân hàng hay thanh toán, đăng ký hoặc hủy dịch vụ tại nhà cung cấp.

## 10. Ngân sách chuyển tháng

Vào **Ngân sách**, tạo hoặc sửa hạn mức và bật **Tự chuyển phần dư**. Có thể chuyển thủ công khi đã hết tháng. Chỉ áp dụng cho ngân sách trọn tháng theo mốc UTC của hệ thống. Mỗi danh mục cần một ngân sách duy nhất ở mỗi tháng. Nếu đã có nhiều ngân sách trùng, hãy xử lý các bản trùng trước khi chuyển.

Ví dụ hạn mức 1.000.000 ₫, chi 800.000 ₫ thì chuyển 200.000 ₫. Nếu tháng sau chưa có ngân sách, hệ thống lấy hạn mức gốc (đã trừ tiền chuyển đến) cộng phần dư và kế thừa tùy chọn tự chuyển. Nếu tháng sau đã có ngân sách, chỉ cộng phần dư vào hạn mức đó và giữ cài đặt riêng. Chi vượt hạn mức thì phần dư bằng 0. Chi tách danh mục chỉ tính phần thuộc danh mục đó. Việc này không thay đổi số dư ví.

Kỳ đã chốt không cho sửa, xóa hay chuyển lại. Thêm hay sửa giao dịch cũ sau khi chốt không tính lại khoản đã chuyển. Khi sửa hạn mức kỳ nhận, nhập tổng hạn mức lớn hơn phần đã chuyển đến.

## 11. Quy tắc phân loại

Chọn **Quy tắc phân loại**, tạo một từ khóa mỗi lần, ví dụ Grab cho di chuyển hoặc Shopee cho mua sắm. Khi tạo giao dịch, để trống danh mục. Hệ thống tìm trong tên cửa hàng và ghi chú, bỏ qua chữ hoa, chữ thường và dấu tiếng Việt. Chỉ xét quy tắc đang bật của chủ tài khoản, đúng loại thu hoặc chi. Từ khóa dài nhất được ưu tiên. Nếu bằng nhau thì ưu tiên quy tắc tạo trước. Có thể sửa, tắt hoặc xóa từng quy tắc.

Danh mục chọn tay và các phần của giao dịch chia nhỏ được giữ nguyên. Đổi quy tắc không phân loại lại giao dịch cũ. Bản nháp dùng các quy tắc có hiệu lực khi đồng bộ.

## 12. Ví gia đình

Tạo ví, nhập tên thành viên cách nhau bằng dấu phẩy rồi mở **Thành viên và quyền truy cập**. Mời bằng email của tài khoản SafeSpend đã xác minh. Người nhận vào **Ví gia đình** và chọn tham gia. Chủ ví có thể thêm thành viên, đổi quyền hoặc thu hồi truy cập. Mỗi ví có tối đa 30 thành viên ngoài chủ ví.

| Quyền | Xem lịch sử | Góp quỹ | Chi quỹ | Phân quyền, quản lý hóa đơn |
| --- | --- | --- | --- | --- |
| Chỉ xem (mặc định khi tạo thành viên) | Có | Không | Không | Không |
| Xem và góp quỹ | Có | Có | Không | Không |
| Ghi thu chi | Có | Có | Có | Không |
| Chủ ví | Có | Có | Có | Có |

Ví gia đình ghi sổ VND riêng. Góp và chi quỹ không làm thay đổi ví cá nhân. Tổng tháng theo giờ Việt Nam tính toàn bộ bút toán, kể cả khi danh sách chỉ hiện 100 bút toán gần nhất.

## 13. Ghi chi ngoại tuyến

Khi đang có mạng và đã đăng nhập trên thiết bị cá nhân, mở **Ngoại tuyến và cài đặt** → **Bật ghi ngoại tuyến**. Đợi thông báo giao diện đã sẵn sàng trước khi tắt mạng. Nếu thêm ví khi đang dùng, có thể bấm **Cập nhật danh sách ví**. Khi mất mạng, vào mục này hoặc mở lại ứng dụng đã chuẩn bị, chọn ví, nhập số tiền và nội dung rồi lưu bản nháp.

- Trình duyệt giữ tên, mã, đơn vị tiền của ví, danh mục và các bản nháp trong localStorage. Dữ liệu này không được mã hóa riêng. Chỉ bật trên thiết bị cá nhân. Service worker chỉ lưu tệp giao diện công khai theo từng phiên bản. Không lưu phản hồi API, token, lịch sử giao dịch hoặc số dư vào bộ nhớ đệm ngoại tuyến.
- Đăng xuất xóa danh sách ví và danh mục của phiên. Bản nháp chưa gửi vẫn ở thiết bị. Xóa dữ liệu trình duyệt sẽ làm mất chúng. Khi chưa khôi phục được phiên, ứng dụng chỉ mở biểu mẫu ghi chi và số lượng bản nháp.
- Khi có mạng trở lại và ứng dụng đang mở hoặc khi mở lại bằng đúng tài khoản, hệ thống gửi lần lượt từng bản nháp. Nếu phiên hết hạn, đăng nhập lại. Giao dịch có cảnh báo phải xác nhận thủ công. Nếu ví thiếu tiền, hãy kiểm tra số dư rồi bấm **Đồng bộ ngay**. Chỉ bỏ bản nháp khi chắc chắn không cần gửi.
- Máy chủ kiểm tra chủ tài khoản, mã bản nháp và dấu vân tay nội dung. Biên nhận được tạo cùng giao dịch và thay đổi số dư trong một giao dịch cơ sở dữ liệu. Gửi lại cùng bản nháp sau khi mất phản hồi không trừ tiền hai lần.

## 14. Thử thách tiết kiệm

Chọn **Thử thách tiết kiệm**, nhập mục tiêu và chọn 7, 30, 60 hoặc 90 ngày. Hạn tính từ hôm nay đến hết ngày cuối theo giờ Việt Nam. Mỗi lần đóng góp sẽ trừ tiền trong ví theo đơn vị tiền tài khoản. Mở **Mục tiêu** để xem lịch sử và hoàn tác. Hạn và số tiền mục tiêu của thử thách được cố định khi tạo.

Huy hiệu ghi nhận lần góp đầu, chuỗi 3, 7 hoặc 30 ngày, mốc 50% và lúc hoàn thành. Nhiều khoản góp trong cùng ngày chỉ tính một ngày. Hoàn tác sẽ tính lại tiến độ và huy hiệu.

## 15. Cài ứng dụng web

Trên iPhone hoặc iPad, mở trang bằng Safari, chọn **Chia sẻ** → **Thêm vào Màn hình chính**. Trên máy tính hoặc Android có hỗ trợ, dùng nút **Cài ứng dụng** trong trang ngoại tuyến hoặc trình đơn cài đặt của trình duyệt. Mở ứng dụng vừa cài khi có mạng và bật ghi ngoại tuyến trong ứng dụng đó nếu muốn dùng lúc mất mạng.
