# Browser Limit

Extension chặn các trang web gây xao nhãng trên **Chrome, Edge, Brave, Opera, Cốc Cốc, Firefox và Safari** (macOS/iOS).

- Thêm trang vào danh sách chặn (chặn luôn tên miền con: `facebook.com` → `m.facebook.com`, `web.facebook.com`...).
- Vào trang bị chặn → hiện màn hình khoá. Muốn vào phải **nhập mật khẩu** và **chọn thời gian sử dụng** (5/15/30/60 phút hoặc tự nhập).
- **Hết thời gian tự khoá lại**: tab đang mở sẽ bị chuyển về màn hình khoá. Góc dưới trang có đồng hồ đếm ngược (chuyển đỏ khi còn < 1 phút).
- **Lịch chặn theo giờ**: mỗi trang chọn *Luôn luôn* hoặc *Theo lịch*. Tạo các khung giờ (chọn ngày trong tuần + giờ bắt đầu/kết thúc, hỗ trợ qua đêm như 22:00 → 06:00). Trong khung giờ trang bị chặn (cần mật khẩu để mở); ngoài khung giờ dùng tự do. Đến giờ bắt đầu, tab đang mở bị khoá ngay; hết khung giờ, màn hình khoá tự mở lại trang.
- Giới hạn tổng thời gian **mỗi ngày** cho từng trang (tuỳ chọn). Hết quota thì không mở được tới hôm sau, kể cả có mật khẩu.
- Nhập sai mật khẩu quá N lần → khoá nhập trong M phút.
- Muốn sửa/xoá danh sách hoặc đổi cài đặt phải có mật khẩu. **Thêm** trang chặn thì không cần (nút “Chặn trang này” trong popup).
- **Chạy cả ở chế độ ẩn danh/riêng tư** (cần bật quyền một lần, xem bên dưới). Nếu chưa bật, popup và trang Cài đặt hiện cảnh báo đỏ kèm nút mở thẳng trang bật quyền. Trạng thái mở khoá dùng chung giữa cửa sổ thường và ẩn danh.
- Mật khẩu lưu dạng hash PBKDF2‑SHA256 + salt, không lưu mật khẩu gốc.
- Trạng thái mở khoá lưu theo mốc giờ tuyệt đối, nên đóng/mở lại trình duyệt không làm “reset” thời gian.

## Cấu trúc

```
extension/        mã nguồn extension (Manifest V3, dùng chung cho mọi trình duyệt)
  manifest.json
  background.js   logic chặn, mở khoá, hẹn giờ tự khoá
  content.js      đồng hồ đếm ngược trên trang + khoá ngay khi hết giờ
  blocked.html/js màn hình khoá (nhập mật khẩu + chọn thời gian)
  popup.html/js   popup trên thanh công cụ
  options.html/js trang cài đặt
  lib.js          hàm dùng chung
scripts/build.sh  đóng gói zip vào dist/
scripts/safari.sh chuyển thành app Safari (cần macOS + Xcode)
tests/            unit test (node --test)
```

## Cài đặt

### Chrome / Edge / Brave / Opera / Cốc Cốc
1. Mở `chrome://extensions` (Edge: `edge://extensions`).
2. Bật **Developer mode**.
3. Bấm **Load unpacked** → chọn thư mục `extension/`.
4. Trang cài đặt tự mở → đặt mật khẩu → thêm các trang muốn chặn → **Lưu thay đổi**.
5. **Bật chạy ẩn danh:** bấm icon extension → nút **Mở cài đặt Chrome** trong ô cảnh báo đỏ (hoặc vào `chrome://extensions` → Browser Limit → Details) → bật **Allow in Incognito**. Trình duyệt không cho extension tự bật quyền này.

### Firefox (121+)
- Thử nhanh: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → chọn `extension/manifest.json` (mất khi tắt Firefox).
- Cài lâu dài: chạy `npm run build`, upload `dist/browser-limit-*.zip` lên [addons.mozilla.org](https://addons.mozilla.org/developers/) để ký (có thể chọn “On your own”/unlisted), rồi cài file `.xpi` đã ký.
- Trong `about:addons` → Browser Limit → bật **Run in Private Windows**.

### Safari (macOS 13+/iOS 16.4+)
Safari bắt buộc extension phải nằm trong một app, nên cần Mac có Xcode:
```bash
npm run safari          # = xcrun safari-web-extension-converter extension ...
```
1. Mở `safari/Browser Limit/Browser Limit.xcodeproj` trong Xcode, chọn target macOS → **Run**.
2. Safari → Settings → Advanced → bật **Show features for web developers**; Develop → **Allow Unsigned Extensions** (khi chưa ký bằng Apple Developer ID).
3. Safari → Settings → Extensions → bật Browser Limit, phần quyền chọn **Always Allow on Every Website** (nếu không cấp quyền mọi website, Safari sẽ không cho extension chặn).
4. iOS: chạy target iOS lên iPhone, rồi Settings → Safari → Extensions → bật Browser Limit và cho phép All Websites.

## Sử dụng
- **Popup** (bấm icon): xem trang hiện tại có bị chặn không, “Chặn trang này”, danh sách trang đang mở khoá + thời gian còn lại, nút **Khoá** ngay.
- **Cài đặt**: danh sách chặn, chế độ chặn (luôn luôn / theo lịch), các khung giờ chặn, giới hạn phút/ngày từng trang, thời gian tối đa mỗi lần mở khoá, các mốc thời gian nhanh, số lần nhập sai, đổi mật khẩu.

## Phát triển
```bash
npm test         # unit test logic chặn/mở khoá/quota/khoá nhập sai
npm run build    # tạo dist/browser-limit-<version>.zip
python3 scripts/make_icons.py   # vẽ lại icon
```

## Về chế độ ẩn danh
- Extension dùng `"incognito": "split"`: Chrome chạy một bản riêng cho cửa sổ ẩn danh để màn hình khoá hiển thị được trong tab ẩn danh (ở chế độ `spanning`, Chrome không cho mở trang của extension trong tab ẩn danh). Hai bản dùng chung dữ liệu nên mở khoá/khoá ở bên nào cũng áp dụng cho bên kia.
- Firefox và Safari không có chế độ `split`; chúng dùng chung một bản và vẫn hiển thị màn hình khoá trong cửa sổ riêng tư.
- Người dùng vẫn có thể tắt lại quyền ẩn danh. Để chặn hẳn: tắt chế độ ẩn danh bằng policy `IncognitoModeAvailability = 1` (Chrome/Edge), trên Safari bật Screen Time → Content & Privacy → giới hạn nội dung web (Safari sẽ tắt duyệt web riêng tư).

## Giới hạn cần biết
Extension chỉ là một lớp “kỷ luật”: người dùng có quyền admin máy vẫn có thể gỡ/tắt extension, hoặc dùng trình duyệt khác chưa cài. Muốn chặt hơn:
- **Chrome/Edge**: cài bắt buộc qua policy `ExtensionInstallForcelist` (Windows Group Policy / macOS configuration profile) để không gỡ được, và chặn `chrome://extensions` bằng `URLBlocklist`; tắt chế độ khách/ẩn danh nếu cần.
- **Safari / macOS / iOS**: kết hợp **Screen Time** (Content & Privacy Restrictions) với passcode riêng để khoá việc tắt extension.
- Cài extension lên **tất cả** trình duyệt trên máy, hoặc chặn các trình duyệt còn lại.
