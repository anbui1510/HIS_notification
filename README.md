# Báo hội chẩn về điện thoại

Webapp hội chẩn của bệnh viện chỉ hiện thông báo trong chính webapp. Bộ này đọc trang **Hội chẩn liên khoa** đang
mở trên máy tính của khoa và gửi thông báo đẩy về điện thoại khi khoa có phiếu mời mới.

Thông báo trên màn hình khóa:

> **🔴 KHẨN: Hội chẩn tại Hồi sức Ngoại**
> Khoa Tim mạch được mời lúc 06:51 ngày 15/01. Ca KHẨN.

| Phần | Thư mục | Chạy ở đâu |
| --- | --- | --- |
| Tiện ích Chrome | [`extension/`](extension/) | Máy tính của khoa, mở 24/24 |
| App nhận thông báo | [`docs/`](docs/) | Điện thoại, thêm ra màn hình chính |

Cách đẩy thông báo giống CHD Management v6 (web push), khác ở chỗ không cần server: tiện ích gửi thẳng tới máy chủ
đẩy của Apple / Google.

## Cài đặt

### 1. Đưa app điện thoại lên mạng (làm một lần)

Trên GitHub, vào repo này → **Settings** → **Pages** → **Source: Deploy from a branch** → chọn `main`, thư mục
`/docs` → **Save**. Khoảng một phút sau app có địa chỉ `https://<tên tài khoản>.github.io/<tên repo>/`.

Nếu chuyển repo sang riêng tư thì GitHub Pages miễn phí không chạy; khi đó dùng Render Static Site với
**Publish directory** là `docs`.

### 2. Cài tiện ích trên máy tính của khoa

1. Trên GitHub, bấm **Code → Download ZIP**, giải nén vào một chỗ cố định (ví dụ `C:\bao-hoi-chan`). Đừng xóa hay
   dời thư mục này sau khi cài.
2. Mở `chrome://extensions`, bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc trên bên phải.
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked), chọn thư mục `extension`.
4. Trang cài đặt của tiện ích tự mở ra. Sau này bấm biểu tượng tiện ích để mở lại.

### 3. Kết nối điện thoại

1. Trên điện thoại, mở địa chỉ ở bước 1. iPhone: dùng Safari, **Chia sẻ → Thêm vào MH chính**, rồi mở app từ biểu
   tượng vừa thêm (cần iOS 16.4 trở lên).
2. Bấm **Bật thông báo → Cho phép**.
3. Bấm **Gửi mã** hoặc **Chép mã**, gửi sang máy tính của khoa (Zalo, email…).
4. Trên trang cài đặt của tiện ích, điền tên, dán mã, bấm **Kết nối điện thoại**. Điện thoại nhận được tin
   “Đã kết nối với máy khoa” là xong. Lặp lại cho từng điện thoại.

### 4. Bắt đầu theo dõi

1. Đăng nhập webapp như bình thường, vào **Hội chẩn liên khoa**, chép địa chỉ trên thanh trình duyệt.
2. Dán vào trang cài đặt của tiện ích, kiểm tra ô **Khoa nhận thông báo**, bấm **Bắt đầu theo dõi → Cho phép**.
3. Một tab được ghim ở đầu cửa sổ Chrome. Đừng đóng tab này; cần dùng webapp thì mở tab khác.
4. Đối chiếu số phiếu ghi ở đầu trang cài đặt với webapp.

Để máy chạy liên tục: đặt Chrome tự mở cùng Windows (`Win + R` → `shell:startup` → chép lối tắt Chrome vào đó). Tiện
ích tự giữ cho máy không ngủ, màn hình vẫn tắt bình thường.

## Cách hoạt động

- Mỗi phút bấm **Tải lại** trong tab theo dõi rồi đọc bảng, kể cả các trang sau của bảng.
- Báo mỗi phiếu một lần. Báo lại khi phiếu chuyển thành khẩn, hoặc khi khoa mời bấm **Mời nhắc lại** (webapp tạo
  phiếu mới). Phiếu đã hội chẩn thì không báo. Trên 5 phiếu mới cùng lúc thì gộp thành một tin.
- Tên khoa phải khớp trọn: “Tim mạch” không nhận phiếu của “Ngoại Lồng ngực – Tim mạch”.
- Chỉ ghi “Không khẩn” khi khớp với ô **Ca khẩn** của webapp; không chắc thì ghi “Chưa rõ mức khẩn”.
- So thêm với số ở chuông. Chuông nhiều hơn bảng thì vẫn báo, kèm lời nhắc mở webapp.
- Có người thao tác trong tab theo dõi thì chờ 2 phút mới tải lại.
- Mất mạng ra ngoài thì giữ tin lại, có mạng gửi bù trong 12 giờ.

### Khi hệ thống ngừng chạy

| Chuyện gì xảy ra | Điện thoại thấy gì |
| --- | --- |
| Webapp đăng xuất, không mở được, hoặc đổi giao diện | Sau khoảng 3 phút: “Tạm ngừng báo hội chẩn”, kèm lý do |
| Hoạt động lại | “Đã báo hội chẩn trở lại”, kèm giờ bắt đầu gián đoạn |
| **Máy khoa tắt, Chrome đóng, hoặc máy khoa mất mạng** | **Không có tin nào**, vì không còn gì chạy để gửi |

Vì dòng cuối, mỗi sáng sau 7 giờ tiện ích gửi tin “Báo hội chẩn đang hoạt động”. Sáng nào không thấy tin này thì kiểm
tra máy khoa. Đây là công cụ nhắc thêm, không thay cho việc xem webapp và gọi điện khi có ca khẩn.

## Dữ liệu bệnh nhân

- **Rời khỏi máy khoa:** tên khoa mời, tên khoa được mời, ngày giờ mời, mức khẩn. Nội dung được mã hóa đầu cuối, Apple
  và Google chỉ chuyển tiếp mà không đọc được.
- **Không gửi đi:** họ tên, mã hồ sơ, ngày sinh, chẩn đoán, vấn đề mời hội chẩn.
- **Lưu trên máy khoa:** mã băm của từng phiếu để khỏi báo trùng, tự xóa sau 7 ngày. Không lưu mã hồ sơ.
- Tiện ích chỉ có quyền đọc đúng địa chỉ webapp mà bạn bấm “Cho phép”, không giữ mật khẩu webapp.

## Khi không gửi được tới điện thoại

Bấm **Gửi thử** ở trang cài đặt, tiện ích tự kiểm tra và ghi lý do. Thường gặp nhất là máy tính không ra được Internet
hoặc mạng bệnh viện chặn. Máy tính của khoa cần đi ra được, bằng HTTPS (cổng 443):

| Điện thoại | Địa chỉ cần mở |
| --- | --- |
| iPhone, iPad | `web.push.apple.com` |
| Android | `fcm.googleapis.com` |

Tự kiểm tra bằng cách mở `https://web.push.apple.com` và `https://fcm.googleapis.com` trong Chrome của máy đó. Trang hiện
chữ báo lỗi như `MethodNotAllowed` hay `404` là **tới được**; Chrome báo không truy cập được trang web là **bị chặn**.

## Khi không đọc được bảng

Tiện ích dò theo chữ hiện trên màn hình (“Khoa được mời:”, “MHS”, “Tải lại”…). Nếu webapp đổi các chữ này, vào trang
cài đặt → **Tải khung trang**, rồi gửi tệp đó cho người sửa. Trong tệp, tên, mã hồ sơ và nội dung đã bị che. Phần cần sửa nằm trong
[`extension/reader.js`](extension/reader.js).

Cập nhật tiện ích: tải ZIP mới, chép đè lên thư mục cũ, vào `chrome://extensions` bấm nút tải lại của tiện ích. Điện
thoại đã kết nối vẫn giữ nguyên.

## Kiểm thử

Cần Node 22 và Playwright. Webapp trong bài thử là bản giả, dữ liệu bịa.

```bash
npm test
```

```bash
npm run test:e2e
```
