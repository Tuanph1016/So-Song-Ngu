# Sổ Song Ngữ

Công cụ web tĩnh để lưu và sắp xếp các cặp nội dung gốc và bản dịch theo dự án. Ứng dụng dùng HTML, CSS, JavaScript và IndexedDB trên trình duyệt. Bạn có thể sử dụng ngay mà không cần cài thư viện, tạo tài khoản hay cấu hình API.

## Mở trên máy

Giải nén đầy đủ file ZIP. Mở trực tiếp `index.html` bằng Chrome và giữ `styles.css`, `storage.js`, `backup.js`, `app.js` trong cùng thư mục. Bạn có thể mở và lưu dự án ngay trong trình duyệt.

Nếu muốn chạy qua HTTP, mở terminal tại thư mục có `index.html` và chạy lệnh sau với Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Sau đó mở [http://127.0.0.1:8000/](http://127.0.0.1:8000/) bằng trình duyệt. Nếu trình duyệt chặn nút **Dán**, đặt con trỏ vào ô và dùng `Ctrl+V` hoặc `⌘V`.

## Đưa lên GitHub Pages

1. Đưa các tệp từ thư mục mã nguồn vào thư mục gốc của repo GitHub, gồm cả `.nojekyll`. Đặt `index.html` ngay tại thư mục gốc.
2. Trong repo, vào **Settings → Pages**. Ở **Build and deployment**, chọn **Deploy from a branch**.
3. Chọn nhánh chứa mã (ví dụ `main`), thư mục **`/ (root)`** rồi bấm **Save**. Khi GitHub báo trang đã sẵn sàng, mở địa chỉ trong phần **Pages**. Với repo dự án, địa chỉ thường có dạng `https://<username>.github.io/<repo>/`. [Hướng dẫn GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Dùng và sao lưu dữ liệu

- Bấm **Tạo dự án** rồi chọn **Thêm post**. Post mới nằm ngay đầu kho và mở sẵn hai ô **Ngôn ngữ gốc** và **Bản dịch**. Nhập hoặc dán nội dung rồi bấm **Xong** hoặc nhấn `Ctrl+Enter` (`⌘+Enter` trên Mac). Khi cuộn xuống, nút **+** trên thanh trên cùng cho phép thêm post ngay.
- Mỗi hàng mặc định hiện nội dung gốc. Bấm biểu tượng bình luận để mở hoặc thu phần dịch của một post. Dấu chấm tím cho biết post đã có bản dịch. Chọn **Hiện bản dịch** để xem tất cả bản dịch trong danh sách hiện tại. Nút hai cột đặt bản dịch cạnh bản gốc trên màn hình rộng và bên dưới bản gốc trên màn hình hẹp.
- Nhấn `/` khi đang đọc để tìm nội dung hoặc số post, ví dụ `#5`. Dùng các tab **Tất cả**, **Chưa dùng** và **Đã dùng** để lọc kết quả.
- Bấm **Sửa** để chỉnh nội dung từng phần. Nút **Sound tag** dưới bản gốc mở bảng chọn kèm nghĩa tiếng Việt. Đặt con trỏ vào đúng vị trí trong câu rồi chọn tag. Công cụ chỉ chèn tag, ví dụ `(chuckle)`. Bấm `Esc` để đóng bảng chọn hoặc **Xong** để về chế độ đọc.
- Trong bảng **Sound tag**, bấm **Xóa Sound tag** nếu có một tag. Khi có nhiều tag, bấm dấu **×** trên tag cần bỏ hoặc **Xóa tất cả** để gỡ các tag trong bản gốc của post này. Các tag được liệt kê theo thứ tự xuất hiện trong câu. Bấm **Hoàn tác** để khôi phục lần xóa gần nhất trước khi sửa tiếp hoặc đóng bảng.
- Bấm **Toàn màn hình** để xem kho post ở giữa màn hình cùng các thao tác của post. Bấm **Thoát toàn màn hình** hoặc phím `Esc` để về giao diện dự án và thêm post.
- Bấm **Đánh dấu đã dùng** để làm mờ nội dung, gạch ngang tên và đưa post xuống cuối kho. Bấm **Đã sử dụng** để bỏ đánh dấu và đưa lên đầu. Số trong tên, ví dụ **Post 5**, được giữ nguyên khi đổi vị trí. Với dữ liệu cũ, công cụ cấp số theo thứ tự hiện có khi nâng cấp.
- Menu ba chấm có thể mở sang bên cạnh hoặc phía trên khi gần mép dưới. Dùng menu để sửa cả hai nội dung, đổi vị trí hoặc xóa post.
- Chờ trạng thái **Đã lưu** trước khi đóng tab. Khi cần ghi lại phần đang sửa, dùng **Lưu ngay**.
- **Xóa post** hoặc **Xóa dự án** sẽ đưa mục vào **Thùng rác**. Dùng **Hoàn tác** ngay sau khi xóa hoặc **Khôi phục** trong Thùng rác. Nếu dự án chứa một post đã xóa cũng đang nằm trong Thùng rác, hãy khôi phục dự án trước.
- **Xuất dữ liệu** tải một file JSON UTF-8 chứa dự án, số post, trạng thái đã sử dụng, thứ tự, dự án đang mở và Thùng rác. Để phục hồi, bấm **Mở file sao lưu**, chọn file, kiểm tra thông tin hiển thị và xác nhận. Công cụ vẫn đọc được file sao lưu phiên bản 1 và 2. Dự án trùng ID được tạo thành bản sao với liên kết được cập nhật tương ứng.
- IndexedDB gắn với địa chỉ mở trang và hồ sơ trình duyệt. Mở `index.html` từ ổ đĩa, mở qua HTTP và dùng GitHub Pages là ba địa chỉ riêng. Khi đổi thư mục, địa chỉ, máy hoặc trình duyệt, hãy xuất file ở nơi cũ và nhập ở nơi mới. Hãy giữ bản sao lưu nếu bạn định xóa dữ liệu trang.
