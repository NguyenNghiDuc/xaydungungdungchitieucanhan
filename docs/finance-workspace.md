# SafeSpend Web · Giao dịch, trả góp, thẻ và ngoại tệ

## Nâng cấp

Sao lưu cơ sở dữ liệu trước khi triển khai. Tại thư mục dự án, chạy các lệnh sau với cấu hình cơ sở dữ liệu của môi trường đích.

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
cd ../frontend-web
npm ci
npm run build
```

Migration `20261227130000_finance_workspace` thêm các bảng mới. Khởi động lại API và triển khai thư mục `frontend-web/dist` cùng phiên bản. Cần tài khoản đã xác thực email cho nhóm API `/api/money`. Bản này không thay đổi mã Flutter.

## 1. Lọc và tìm kiếm

Mở **Giao dịch → Bộ lọc**. Có thể kết hợp loại thu/chi, ví, danh mục, ngày bắt đầu và kết thúc, số tiền tối thiểu và tối đa. Hai ngày biên đều được tính theo giờ trên thiết bị. Ô tìm kiếm tìm ghi chú, nơi giao dịch và tên danh mục trên tất cả các trang. Nếu lọc theo danh mục thuộc một hóa đơn chia nhỏ, kết quả vẫn hiện cả hóa đơn. Khoảng tiền áp dụng cho tổng giao dịch.

## 2. Phân trang

Chọn 10, 20, 50 hoặc 100 dòng và dùng hai nút chuyển trang bên dưới danh sách. Có thể sắp xếp theo ngày, số tiền hoặc thời điểm nhập. Đổi bộ lọc đưa danh sách về trang đầu.

## 3. Giao dịch yêu thích

Bấm ngôi sao cạnh giao dịch, đặt tên rồi chọn **Lưu mẫu**. Mẫu lưu trong tài khoản. Bấm vào mẫu để điền sẵn biểu mẫu với ngày hôm nay và chỉnh lại trước khi lưu. Nếu ví hoặc danh mục đã bị xóa, chọn lại thông tin còn thiếu. Xóa mẫu không xóa giao dịch gốc.

## 4. Trả góp

Vào **Trả góp → Thêm khoản trả góp**. Nhập tiền gốc sau khi trừ trả trước, tổng lãi đã biết, số kỳ theo tháng và ngày đến hạn đầu tiên. Sổ chia đều gốc và lãi thành số nguyên đồng, phân bổ phần dư vào những kỳ đầu. Ngày 31 tự chuyển sang ngày cuối tháng ngắn và trở lại ngày 31 khi có thể. Với hợp đồng lãi thay đổi hay dư nợ giảm dần, lịch này chỉ là ước tính.

Mở **Lịch trả chi tiết → Ghi đã trả** để đánh dấu trọn một kỳ. Chọn ví VND để tạo một giao dịch chi, hoặc chọn **Đã trả bên ngoài** nếu không muốn thay đổi ví. **Hoàn tác** khôi phục số dư đã trừ. Chỉ xóa được kế hoạch chưa có kỳ nào đang được đánh dấu đã trả.

## 5. Thẻ tín dụng

Vào **Thẻ tín dụng → Thêm thẻ**. Dùng tên gợi nhớ, hạn mức, dư nợ đầu kỳ, ngày chốt sao kê và ngày đến hạn. Không nhập số thẻ, PIN hoặc CVV. Dư nợ ban đầu được ghi nhận tại thời điểm tạo thẻ.

- **Ghi chi tiêu** tăng dư nợ trong hạn mức. **Ghi trả nợ** giảm dư nợ. Chỉ khi chọn nguồn trả từ ví thì web mới ghi chi vào ví. Nếu đã ghi giao dịch chi trước đó, chọn nguồn bên ngoài để tránh tính hai lần.
- **Lịch sử thẻ** cho phép hoàn tác bút toán gần nhất. Không thể sửa trực tiếp các giao dịch trả góp hay trả thẻ trong danh sách giao dịch.
- Sao kê được tính từ sổ nhập tay, chốt vào cuối ngày theo giờ Việt Nam. Hạn trả là ngày đến hạn kế tiếp sau khi chốt. Web không tự tính phí hay lãi thẻ và không gửi lệnh đến ngân hàng.
- Báo cáo, tài sản ròng và chỉ số sức khỏe tài chính tính dư nợ thẻ và gốc trả góp chưa trả. Không nhập trùng các khoản này trong mục Khoản nợ.

## 6. Quy đổi ngoại tệ

Trong **Tiện ích → Quy đổi ngoại tệ**, chọn USD hoặc EUR, nhập số VND cho một đơn vị và số tiền. Có thể đảo chiều và lưu tỷ giá riêng cho tài khoản. Tỷ giá do người dùng nhập, có thời điểm lưu. Kết quả chỉ phục vụ tính toán và không làm thay đổi số dư.

## 7. Chia giao dịch theo danh mục

Khi thêm hoặc sửa, chọn **Chia nhiều danh mục**. Chọn từ 2 đến 20 danh mục khác nhau cùng loại. Tổng các phần phải bằng số tiền giao dịch. Ví chỉ ghi nhận một lần và ảnh hóa đơn gắn với giao dịch gốc. Ngân sách tính theo từng phần. Bản xuất báo cáo thể hiện mỗi phần thành một dòng để cộng theo danh mục.

## 8. Lịch sử chỉnh sửa

Bấm biểu tượng đồng hồ cạnh giao dịch để so sánh trước và sau từng lần sửa kể từ lúc nâng cấp. Khôi phục giao dịch trong thùng rác sẽ khôi phục cả phân bổ và lịch sử. Xóa vĩnh viễn hoặc hết thời hạn giữ trong thùng rác sẽ xóa cả lịch sử.

## Kiểm thử

Dùng cơ sở dữ liệu thử nghiệm riêng. Chạy API với `NODE_ENV=test`, sau đó chạy `npm test` trong `backend` và `frontend-web`. Bộ kiểm thử `finance-workspace.integration.test.js` bao gồm phân trang trên 100 dòng, quyền sở hữu, số dư, phân bổ, khôi phục, các tháng ngắn và thanh toán.
