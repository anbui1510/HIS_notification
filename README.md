# Báo hội chẩn

Webapp hội chẩn của bệnh viện chỉ hiện số đỏ ở biểu tượng chuông, ai mở webapp mới thấy. Tiện ích Chrome này đọc trang
**Hội chẩn liên khoa** đang mở trên máy tính của khoa, và báo ngay trên máy đó khi khoa có phiếu mời mới:

- **Kêu chuông** qua loa máy tính. Tới khi có người bấm “Đã nhận”, ca khẩn kêu liên tục bằng tiếng riêng, ca thường kêu
  lại mỗi 15 phút.
- **Hiện cửa sổ nổi và thông báo của Windows** ghi khoa mời, giờ mời, khẩn hay không. Không hiện tên bệnh nhân.

Mặc định tiện ích không gửi gì ra khỏi máy và không cần Internet. Phần [gửi về điện thoại](#gửi-thêm-về-điện-thoại-tùy-chọn)
là tùy chọn, chỉ dùng khi phòng CNTT cho phép.

## Cài đặt trên máy khoa

1. Trên GitHub, bấm **Code → Download ZIP**, giải nén vào một chỗ cố định (ví dụ `C:\bao-hoi-chan`). Đừng xóa hay dời
   thư mục này sau khi cài.
2. Mở `chrome://extensions`, bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc trên bên phải.
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked), chọn thư mục `extension`. Trang cài đặt tự mở ra; sau này bấm biểu
   tượng tiện ích để mở lại.
4. Đăng nhập webapp như bình thường, vào **Hội chẩn liên khoa**, chép địa chỉ trên thanh trình duyệt, dán vào trang cài
   đặt.
5. Kiểm tra ô **Khoa cần báo**, bấm **Bắt đầu theo dõi → Cho phép**. Một tab được ghim ở đầu cửa sổ Chrome: đừng đóng tab
   này; cần dùng webapp thì mở tab khác.
6. Mở Word hay ứng dụng khác che Chrome đi, rồi bấm **Thử ca khẩn** để chỉnh loa và xem thông báo có hiện lên trên
   không. Nếu không, xem [phần dưới](#khi-không-thấy-báo-hiện-lên).
7. Để yên máy vài phút rồi xem đầu trang cài đặt: giờ ở dòng **Kiểm tra lúc…** phải tự nhảy mỗi một, hai phút, và ghi **đọc
   đủ …/…** với con số bằng ô **Tổng lượt mời** của webapp.

Để máy chạy liên tục: đặt Chrome tự mở cùng Windows (`Win + R` → `shell:startup` → chép lối tắt Chrome vào đó). Tiện ích
giữ cho máy không ngủ. Màn hình vẫn tắt theo cài đặt của Windows; lúc đó chỉ nghe được chuông.

**Cập nhật:** tải ZIP mới, chép đè lên thư mục cũ, vào `chrome://extensions` bấm nút tải lại của tiện ích. Cài đặt giữ
nguyên.

## Cách hoạt động

- Mỗi phút bấm **Tải lại** trong tab theo dõi rồi đọc bảng, kể cả các trang sau của bảng.
- Báo mỗi phiếu một lần. Báo lại khi phiếu chuyển thành khẩn, hoặc khi khoa mời bấm **Mời nhắc lại** (webapp tạo phiếu
  mới). Phiếu đã hội chẩn thì không báo, đang báo thì tự tắt.
- Đóng cửa sổ nổi bằng dấu X thì trong vòng một phút nó mở lại. Bấm **Đã nhận** mới tắt. Giờ bấm được ghi ở mục “Đã báo
  gần đây”.
- “Đã nhận” chỉ tắt chuông trên máy này, không đổi trạng thái phiếu trong webapp.
- Tên khoa phải khớp trọn: “Tim mạch” không nhận phiếu của “Ngoại Lồng ngực – Tim mạch”.
- Chỉ ghi “Không khẩn” khi khớp với ô **Ca khẩn** của webapp; không chắc thì ghi “Chưa rõ mức khẩn”.
- So thêm với số ở chuông. Chuông nhiều hơn bảng thì vẫn báo, kèm lời nhắc mở webapp.
- Có người thao tác trong tab theo dõi thì chờ 2 phút mới tải lại. Dùng lâu hơn 3 phút thì tiện ích nhường hẳn tab đó và
  ghim một tab khác để theo dõi tiếp.
- Webapp cài dạng app (cửa sổ riêng) vẫn dùng được, miễn là cài từ chính Chrome có tiện ích này. Tiện ích không đọc cửa
  sổ app mà đọc tab ghim riêng; đóng hết cửa sổ Chrome thường mà app còn mở thì nó tự mở lại một cửa sổ thu nhỏ.
- Cài trên nhiều máy thì mỗi máy báo riêng: bấm “Đã nhận” ở máy này không tắt chuông ở máy kia.
- Webapp đăng xuất, không mở được hoặc đổi giao diện thì sau khoảng 3 phút cửa sổ nổi nhắc kiểm tra, và nhắc lại mỗi 30
  phút cho tới khi chạy lại.

**Khi máy tắt, Chrome đóng hoặc loa tắt tiếng thì không có báo nào.** Biểu tượng tiện ích hiện dấu `!` đỏ khi không theo
dõi được. Đây là công cụ nhắc thêm, không thay cho việc xem webapp và gọi điện khi có ca khẩn.

## Khi không thấy báo hiện lên

Tiện ích báo bằng ba đường cùng lúc, vì mỗi đường có lúc bị che:

| Đang làm gì trên máy | Cửa sổ nổi | Thông báo của Windows | Chuông |
| --- | --- | --- | --- |
| Dùng Chrome, ở trang khác | Hiện lên trên | Có | Có |
| Dùng ứng dụng khác (Word, Excel…) | Có thể nằm sau, nháy ở thanh tác vụ | Hiện ở góc phải dưới | Có |
| Thu nhỏ Chrome | Có thể nằm sau, nháy ở thanh tác vụ | Hiện ở góc phải dưới | Có |
| Màn hình tắt hoặc khóa máy | Không thấy | Không thấy | Có |
| Đóng hẳn Chrome | Không | Không | Không |

Thông báo của Windows chỉ hiện khi Windows cho phép: **Settings → System → Notifications**, bật **Google Chrome**, và tắt
**Focus assist / Do not disturb**. Chưa ai bấm “Đã nhận” thì thông báo hiện lại: ca khẩn mỗi phút, ca thường mỗi 15 phút.
Đang trình chiếu hoặc dùng ứng dụng toàn màn hình thì Windows thường tự giấu thông báo; lúc đó vẫn có chuông.

Loa có dấu chéo đỏ ở góc phải dưới màn hình là máy chưa có loa hoặc đang tắt tiếng: chuông sẽ không nghe được.

## Dữ liệu bệnh nhân

- **Hiện trên cửa sổ nổi, thông báo của Windows, và lưu ở “Đã báo gần đây”:** tên khoa mời, ngày giờ mời, mức khẩn.
- **Không hiện, không lưu, không gửi:** họ tên, mã hồ sơ, ngày sinh, chẩn đoán, vấn đề mời hội chẩn.
- **Lưu trên máy khoa:** mã băm của từng phiếu để khỏi báo trùng, tự xóa sau 7 ngày.
- Tiện ích chỉ có quyền đọc địa chỉ webapp mà bạn bấm “Cho phép”. Bản cài mặc định không có quyền liên lạc với máy chủ
  nào khác, và không giữ mật khẩu webapp.

## Khi không đọc được bảng

Tiện ích dò theo chữ hiện trên màn hình (“Khoa được mời:”, “MHS”, “Tải lại”…). Nếu webapp đổi các chữ này, vào trang
cài đặt → **Tải khung trang**, rồi gửi tệp đó cho người sửa. Trong tệp, tên, mã hồ sơ và nội dung đã bị che. Phần cần sửa nằm trong
[`extension/reader.js`](extension/reader.js).

## Gửi thêm về điện thoại (tùy chọn)

Chỉ dùng khi phòng CNTT cho phép máy khoa gửi thông báo ra ngoài. App nhận thông báo nằm ở [`docs/`](docs/), chạy trên
GitHub Pages. Cách đẩy giống CHD Management v6 (web push), nhưng tiện ích gửi thẳng tới Apple / Google, không qua server.

1. Trên điện thoại, mở địa chỉ GitHub Pages của repo. iPhone: dùng Safari, **Chia sẻ → Thêm vào MH chính**, rồi mở app từ
   biểu tượng vừa thêm (cần iOS 16.4 trở lên).
2. Bấm **Bật thông báo → Cho phép**, rồi **Gửi mã** hoặc **Chép mã** sang máy khoa.
3. Trên trang cài đặt của tiện ích, mở mục **Gửi thêm về điện thoại**, điền tên, dán mã, bấm **Kết nối điện thoại** và
   cho phép quyền Chrome hỏi.

Nội dung gửi đi là tên khoa mời, khoa được mời, ngày giờ mời, mức khẩn; được mã hóa đầu cuối nên Apple và Google không đọc
được. Mất mạng thì tin được giữ lại và gửi bù trong 12 giờ.

### Khi không gửi được tới điện thoại

Bấm **Gửi thử** ở trang cài đặt, tiện ích tự kiểm tra và ghi lý do. Thường gặp nhất là máy tính không ra được Internet
hoặc mạng bệnh viện chặn. Máy tính của khoa cần đi ra được, bằng HTTPS (cổng 443):

| Điện thoại | Địa chỉ cần mở |
| --- | --- |
| iPhone, iPad | `web.push.apple.com` |
| Android | `fcm.googleapis.com` |

Tự kiểm tra bằng cách mở `https://web.push.apple.com` và `https://fcm.googleapis.com` trong Chrome của máy đó. Trang hiện
chữ báo lỗi như `MethodNotAllowed` hay `404` là **tới được**; Chrome báo không truy cập được trang web là **bị chặn**.

## Kiểm thử

Cần Node 22 và Playwright. Webapp trong bài thử là bản giả, dữ liệu bịa.

```bash
npm test
```

```bash
npm run test:e2e
```
