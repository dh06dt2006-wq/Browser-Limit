# Browser Limit

Extension chặn các trang web gây xao nhãng trên **Chrome, Edge, Brave, Opera, Cốc Cốc, Firefox và Safari** (macOS/iOS).

- Thêm trang vào danh sách chặn (chặn luôn tên miền con: `facebook.com` → `m.facebook.com`, `web.facebook.com`...).
- Vào trang bị chặn → hiện màn hình khoá. Muốn vào phải **nhập mật khẩu** và **chọn thời gian sử dụng** (5/15/30/60 phút hoặc tự nhập).
- **Hết thời gian tự khoá lại**: tab đang mở sẽ bị chuyển về màn hình khoá. Góc dưới trang có đồng hồ đếm ngược (chuyển đỏ khi còn < 1 phút).
- **Lịch chặn theo giờ**: mỗi trang chọn *Luôn luôn* hoặc *Theo lịch*. Tạo các khung giờ (chọn ngày trong tuần + giờ bắt đầu/kết thúc, hỗ trợ qua đêm như 22:00 → 06:00). Trong khung giờ trang bị chặn (cần mật khẩu để mở); ngoài khung giờ dùng tự do. Đến giờ bắt đầu, tab đang mở bị khoá ngay; hết khung giờ, màn hình khoá tự mở lại trang.
- **Chế độ “Chỉ cho phép”** (allowlist): chặn **mọi** trang web trừ danh sách được phép (vd chỉ cho `google.com`, `wikipedia.org`, `classroom.google.com`). Áp dụng luôn luôn hoặc chỉ trong khung giờ của Lịch chặn (ngoài giờ thì danh sách chặn thường hoạt động như cũ). Trang không được phép vẫn mở được bằng mật khẩu + thời gian, tính theo tên miền chính (mở `youtube.com` là mở luôn `m.youtube.com`).
- **Cho phép vĩnh viễn ngay từ màn hình khoá** (cần mật khẩu): trang bị chặn vì chế độ “Chỉ cho phép” → *Thêm vào danh sách cho phép* (chọn chỉ host đó, vd `accounts.google.com`, hoặc cả tên miền chính `google.com`); trang nằm trong danh sách chặn → *Xoá khỏi danh sách chặn*.
- **Lịch sử sử dụng**: ghi thời gian dùng thực tế từng trang (chỉ tính khi tab đang hiển thị và cửa sổ đang được focus), số lượt truy cập, số lần bị chặn, và nhật ký sự kiện (mở khoá bao nhiêu phút, nhập sai mật khẩu, bị khoá nhập, thêm/bỏ trang, đổi cài đặt...). Trang **Lịch sử** (cần mật khẩu) có biểu đồ theo ngày, bảng các trang dùng nhiều nhất, lọc nhật ký, xuất CSV, xoá lịch sử. Popup hiện tổng thời gian hôm nay + 3 trang dùng nhiều nhất. Tuỳ chọn: bật/tắt, số ngày lưu (mặc định 30), có ghi cửa sổ ẩn danh không. Dữ liệu chỉ lưu trên máy; chỉ bản tóm tắt được gửi đi nếu bạn bật báo cáo Telegram.
- **Ghi từng URL đã truy cập**: mỗi lượt mở trang được ghi lại (thời điểm, URL đầy đủ, tiêu đề, thời gian ở lại), kể cả khi trang đổi URL mà không tải lại như từng video YouTube; lần bị chặn cũng được ghi (“Bị chặn”). Trong trang Lịch sử, **bấm vào tên miền** để xem danh sách URL của tên miền đó, tìm kiếm, mở lại link, xuất CSV. Tắt riêng được trong Cài đặt → Lịch sử.
- Giới hạn tổng thời gian **mỗi ngày** cho từng trang (tuỳ chọn). Hết quota thì không mở được tới hôm sau, kể cả có mật khẩu.
- Nhập sai mật khẩu quá N lần → khoá nhập trong M phút.
- Muốn sửa/xoá danh sách hoặc đổi cài đặt phải có mật khẩu. **Thêm** trang chặn thì không cần (nút “Chặn trang này” trong popup).
- **Chạy cả ở chế độ ẩn danh/riêng tư** (cần bật quyền một lần, xem bên dưới). Nếu chưa bật, popup và trang Cài đặt hiện cảnh báo đỏ kèm nút mở thẳng trang bật quyền. Trạng thái mở khoá dùng chung giữa cửa sổ thường và ẩn danh.
- **Chốt chặn không cho tự tắt/gỡ** (2 lớp, xem mục “Khoá không cho tắt/gỡ extension”).
- **Xác thực 2 lớp (Google Authenticator)**: Cài đặt → *Xác thực 2 lớp* → quét mã QR bằng Google Authenticator (hoặc Microsoft Authenticator, Authy, 1Password…) → nhập mã 6 số để xác nhận. Từ đó mọi thao tác cần mật khẩu (mở khoá trang, cho phép vĩnh viễn, vào Cài đặt/Lịch sử, mở trang quản lý extension) đều phải nhập thêm mã 6 số. Có **8 mã dự phòng** dùng một lần khi mất điện thoại (chỉ hiện một lần lúc bật; tạo bộ mới được). Mã TOTP chuẩn RFC 6238, chấp nhận lệch ±30 giây, mỗi mã chỉ dùng được một lần; nhập sai mã tính vào số lần nhập sai. Tắt 2 lớp cần mã hiện tại. Trang Cài đặt/Lịch sử không giữ mật khẩu trong bộ nhớ nữa mà dùng phiên đăng nhập 30 phút (tự gia hạn khi đang dùng; đổi mật khẩu sẽ đăng xuất các trang khác).
- **Báo cáo hằng ngày qua Telegram**: mỗi ngày vào giờ đã chọn (mặc định 21:00) gửi tóm tắt: tổng thời gian, các trang dùng nhiều nhất (kèm %), số lượt truy cập, số lần bị chặn, các lần mở khoá, số lần nhập sai mật khẩu/mã, số lần đổi cài đặt. Nếu đúng giờ đó trình duyệt đang tắt, báo cáo được gửi bù khi mở lại; gửi lỗi sẽ thử lại sau 10 phút. Kèm **cảnh báo tức thì** (tuỳ chọn) khi: mở khoá, nhập sai quá nhiều lần, thêm trang được phép / bỏ trang chặn, đổi cài đặt / mật khẩu, mở trang quản lý extension, bật/tắt 2 lớp, dùng mã dự phòng, xoá lịch sử — và khi **extension bị gỡ** (trình duyệt mở URL báo về Telegram lúc gỡ). Tắt Telegram hoặc đổi người nhận sẽ báo trước cho người nhận cũ. Có nút **Gửi thử**; đặt *Tên thiết bị* để phân biệt khi nhiều máy cùng gửi về một chat.
  - Cách cài: Telegram → **@BotFather** → `/newbot` → lấy token; người nhận mở bot và bấm **Start**; lấy chat ID qua **@userinfobot** (nhóm: thêm bot vào nhóm, ID là số âm `-100…`). Dán vào Cài đặt → *Báo cáo qua Telegram* → Gửi thử → bật → Lưu.
  - Bot token được lưu trong storage của extension trên máy (không hiện lại trên trang Cài đặt). Lưu ý: URL báo gỡ extension chứa token, nên người gỡ có thể thấy nó — sau khi nhận báo gỡ, nên vào @BotFather `/revoke` để đổi token.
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
  history.html/js  trang lịch sử sử dụng (cần mật khẩu)
  guard.html/js    trang chặn chrome://extensions, about:addons... (cần mật khẩu)
  vendor/qrcode.js thư viện vẽ mã QR (qrcode-generator, MIT) cho bước bật 2 lớp
policies/         script cài policy để KHÔNG thể tắt/gỡ extension (Windows/macOS/Linux)
scripts/build.sh  đóng gói zip vào dist/
scripts/safari.sh chuyển thành app Safari (cần macOS + Xcode)
tests/            unit test (node --test)
```

## Cài đặt

Chạy `npm run build` trước: mỗi nhóm trình duyệt cần manifest hơi khác nhau nên có bản riêng trong `dist/` (`chromium/`, `firefox/`, `safari/` + file zip).

### Chrome / Edge / Brave / Opera / Cốc Cốc
1. Mở `chrome://extensions` (Edge: `edge://extensions`, Cốc Cốc: `coccoc://extensions`).
2. Bật **Developer mode**.
3. Bấm **Load unpacked** → chọn thư mục `dist/chromium/` (thư mục `extension/` cũng chạy được khi phát triển, nhưng Chrome sẽ hiện cảnh báo về các khoá dành cho Firefox).
4. Trang cài đặt tự mở → đặt mật khẩu → thêm các trang muốn chặn → **Lưu thay đổi**.
5. **Bật chạy ẩn danh:** bấm icon extension → nút **Mở cài đặt Chrome** trong ô cảnh báo đỏ (hoặc vào `chrome://extensions` → Browser Limit → Details) → bật **Allow in Incognito**. Trình duyệt không cho extension tự bật quyền này.

### Firefox (121+)
- **Dùng bản `dist/firefox/`, không dùng `extension/`**: Firefox không hỗ trợ `"incognito": "split"` và coi nó là *không cho chạy trong cửa sổ riêng tư* — người dùng sẽ vượt rào chỉ bằng cách mở cửa sổ riêng tư. Bản `dist/firefox/` dùng `"spanning"`.
- Thử nhanh: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → chọn `dist/firefox/manifest.json` (mất khi tắt Firefox).
- Cài lâu dài: upload `dist/browser-limit-<version>-firefox.zip` lên [addons.mozilla.org](https://addons.mozilla.org/developers/) để ký (có thể chọn “On your own”/unlisted), rồi cài file `.xpi` đã ký.
- Trong `about:addons` → Browser Limit → bật **Run in Private Windows**.
- Firefox không cho extension mở trang `about:addons`/`about:debugging`. Sau khi nhập mật khẩu ở trang bảo vệ, hãy tự gõ lại địa chỉ đó (trang sẽ mở được trong thời gian cho phép).
- Đăng lên addons.mozilla.org (Firefox 140+): cần khai báo `data_collection_permissions` trong manifest vì báo cáo Telegram gửi dữ liệu duyệt web ra ngoài.

### Safari (macOS 13+/iOS 16.4+)
Safari bắt buộc extension phải nằm trong một app, nên cần Mac có Xcode:
```bash
npm run safari          # = build + xcrun safari-web-extension-converter dist/safari ...
```
1. Mở `safari/Browser Limit/Browser Limit.xcodeproj` trong Xcode, chọn target macOS → **Run**.
2. Safari → Settings → Advanced → bật **Show features for web developers**; Develop → **Allow Unsigned Extensions** (khi chưa ký bằng Apple Developer ID).
3. Safari → Settings → Extensions → bật Browser Limit, phần quyền chọn **Always Allow on Every Website** (nếu không cấp quyền mọi website, Safari sẽ không cho extension chặn).
4. Safari không hỗ trợ “báo khi extension bị gỡ” (API có nhưng không hoạt động) — báo cáo hằng ngày không đến là dấu hiệu thay thế.
5. **iPhone/iPad:** xem hướng dẫn chi tiết từng bước ở [docs/ios.md](docs/ios.md) (build bằng Xcode, bật extension, khoá bằng Screen Time).

## Sử dụng
- **Popup** (bấm icon): xem trang hiện tại có bị chặn không, “Chặn trang này”, danh sách trang đang mở khoá + thời gian còn lại, nút **Khoá** ngay.
- **Cài đặt**: danh sách chặn, chế độ chặn (luôn luôn / theo lịch), các khung giờ chặn, giới hạn phút/ngày từng trang, thời gian tối đa mỗi lần mở khoá, các mốc thời gian nhanh, số lần nhập sai, lịch sử, báo cáo Telegram, xác thực 2 lớp, đổi mật khẩu.

## Phát triển
```bash
npm test         # unit test + kịch bản tấn công + chạy lại ở chế độ giả lập Firefox + kiểm tra bản đóng gói
npm run build    # tạo dist/chromium, dist/firefox, dist/safari + zip cho Chromium và Firefox
npm run e2e -- shots/   # chạy toàn bộ tính năng trong trình duyệt thật (cần Playwright)
# Edge/Chrome/Cốc Cốc: BROWSER=edge BROWSER_PATH=/đường/dẫn/msedge npm run e2e -- shots/
python3 scripts/make_icons.py   # vẽ lại icon
```

## Khoá không cho tắt/gỡ extension

Bản thân một extension **không thể** ngăn trình duyệt tắt hay gỡ nó: nút tắt/gỡ là của trình duyệt. Vì vậy có 2 lớp:

### Lớp 1 – có sẵn trong extension (bật mặc định)
Các trang quản lý extension bị thay bằng màn hình yêu cầu mật khẩu: `chrome://extensions`, `edge://extensions`, `brave://extensions`, `opera://extensions`, `chrome://inspect`, `chrome://serviceworker-internals`, `about:addons`, `about:debugging`. Nhập đúng mật khẩu → mở được trong 5 phút (chỉnh được), hết giờ tự khoá lại; popup có nút **Khoá** để đóng sớm. Tắt/bật lớp này cần mật khẩu (Cài đặt → Bảo vệ).

Lớp này chặn đường thông thường, nhưng vẫn còn lối khác: chuột phải icon → “Remove from Chrome”, mở DevTools (F12) trên trang của extension, dùng trình duyệt/profile khác.

### Lớp 2 – policy của hệ điều hành (khoá thật)
Policy “cài bắt buộc” (force-install) làm trình duyệt **ẩn hẳn nút tắt và nút gỡ**; muốn bỏ phải có **quyền admin của máy**. Script trong `policies/` đồng thời:
- tắt chế độ khách và tạo profile mới (để không lách bằng profile trống),
- tắt ẩn danh/InPrivate/Tor của Brave (thêm `--keep-incognito` / `-KeepIncognito` nếu muốn giữ),
- cấm DevTools trên trang của extension (để không sửa dữ liệu qua F12).

**Chuẩn bị:** Chrome/Edge trên Windows và macOS (máy cá nhân, không thuộc domain/MDM) chỉ cho cài bắt buộc extension **từ Chrome Web Store**. Hãy đăng Browser Limit lên Chrome Web Store ở chế độ *Unlisted* (phí đăng ký developer 5 USD, một lần) và lấy **ID** 32 ký tự. Edge và Brave dùng được luôn ID này. Firefox: ký file `.xpi` miễn phí trên addons.mozilla.org (chọn “On your own”), đặt ở một URL `https://` hoặc `file://`.

| Hệ điều hành | Cài | Gỡ |
|---|---|---|
| Windows | PowerShell *Run as Administrator*: `.\policies\install-windows.ps1 -ExtensionId <ID> [-FirefoxXpi <URL>]` | thêm `-Uninstall` |
| macOS | `./policies/make-macos-profile.sh --id <ID> [--firefox-xpi <URL>]` → nhấp đúp `BrowserLimit.mobileconfig` → System Settings → Privacy & Security → Profiles → Install (cần mật khẩu admin) | xoá profile “Browser Limit lock” ở cùng chỗ |
| Linux | `sudo ./policies/install-linux.sh --id <ID> [--firefox-xpi <URL>]` | `sudo ./policies/install-linux.sh --uninstall` |

Khởi động lại trình duyệt rồi kiểm tra ở `chrome://policy` / `edge://policy` / `about:policies`.

**Quan trọng:** chốt chặn chỉ chắc khi bạn **không có quyền admin** trên máy hằng ngày. Cách làm: dùng tài khoản Standard để dùng hằng ngày, còn mật khẩu tài khoản admin (và mật khẩu Browser Limit) đưa cho người khác giữ. Nhớ áp policy cho mọi trình duyệt có trên máy, hoặc gỡ các trình duyệt không dùng.

**Safari:** macOS/iOS không có policy khoá extension Safari cho máy cá nhân. Hãy dùng thêm Screen Time → Content & Privacy → giới hạn nội dung web, với passcode Screen Time do người khác giữ.

## Bảo mật (đã kiểm thử tấn công)
Mô hình đe doạ: chính người dùng trình duyệt muốn vượt rào. `tests/security.test.js` chứa các kịch bản tấn công; mỗi kịch bản phải bị chặn.

| Cách vượt rào | Cách chặn |
|---|---|
| Mở DevTools (F12) ngay trên màn hình khoá rồi gõ `chrome.storage.local.set(...)` để xoá mật khẩu, tự thêm lượt mở khoá, reset số lần nhập sai, xoá sạch storage, sửa trạng thái báo cáo Telegram, xoá nhật ký | Mỗi giá trị quan trọng (`config`, `state`, `telegram`, `history`) được ký HMAC‑SHA256 khi ghi; bản sao lưu nằm trong IndexedDB của extension. Giá trị bị sửa → khôi phục bản đúng, ghi sự kiện “Phát hiện chỉnh sửa trái phép” và báo Telegram |
| DevTools của một trang web thường → chọn context của content script → đọc/sửa storage | `storage.local.setAccessLevel(TRUSTED_CONTEXTS)` (Chrome/Edge 102+): content script không truy cập được storage |
| Từ content script gửi lệnh `unlock`/`verify`… để dò mật khẩu, hoặc ghi thời gian giả cho trang khác | Content script chỉ được gọi 5 lệnh cần cho đồng hồ/lịch sử; URL báo về phải cùng trang với tab gửi |
| Nhúng trang bị chặn vào iframe của trang khác (YouTube embed…) | Content script chạy cả trong iframe, trang trong danh sách chặn bị thay bằng thông báo “đang bị chặn” |
| Chỉnh đồng hồ máy lùi lại để kéo dài thời gian mở khoá / lấy lại quota ngày | Phát hiện đồng hồ lùi > 5 phút → khoá lại mọi trang đang mở, báo Telegram; quota ngày không reset khi ngày lùi |
| Dò mã 2 lớp qua chức năng “Tắt 2 lớp” (trước đây không tính lượt sai) | Tắt 2 lớp / tạo mã dự phòng mới cần mật khẩu + mã, sai tính vào giới hạn nhập sai |
| Trang Cài đặt/Lịch sử bỏ quên đang đăng nhập → đổi mật khẩu | Đổi mật khẩu cần mật khẩu hiện tại (+ mã 2 lớp); phiên đăng nhập tối đa 8 giờ |
| Đọc hash mật khẩu rồi bẻ offline | Mật khẩu mới tối thiểu 8 ký tự (PBKDF2 150.000 vòng) |
| Vào `chrome://settings/reset` (“Khôi phục cài đặt” tắt mọi extension), `about:support` (Troubleshoot/Refresh Firefox), `about:config`, `about:profiles` | Thêm vào danh sách trang quản lý cần mật khẩu |
| Đặt tiêu đề trang dạng `=HYPERLINK(...)` để chèn công thức vào file CSV xuất ra | Ô CSV bắt đầu bằng `= + - @` được thêm `'` |

**Giới hạn còn lại (không sửa được từ bên trong extension):**
- Khoá ký HMAC nằm trong storage của extension. Người đọc hiểu mã nguồn và mở được DevTools trên trang của extension vẫn có thể ký giả + sửa IndexedDB. Lớp policy ở mục “Khoá không cho tắt/gỡ” (`DeveloperToolsAvailability = 0` trên Chrome/Edge, `DisableDeveloperTools` trên Firefox) chặn DevTools trên extension cài bắt buộc — **hãy cài policy** nếu cần khoá thật.
- Firefox/Safari chưa hỗ trợ `setAccessLevel`: content script ở đó vẫn đọc được storage (việc sửa vẫn bị phát hiện và khôi phục).
- Bot token Telegram lưu trên máy: người mở được storage có thể dùng token để xoá tin nhắn bot đã gửi (trong 48 giờ). Nếu nghi ngờ, `/revoke` token ở @BotFather. Báo cáo hằng ngày *không đến* cũng là dấu hiệu extension đã bị tắt.
- Chỉnh đồng hồ **tiến** lên (sang ngày mới) vẫn reset quota ngày, vì không phân biệt được với máy ngủ qua đêm. Đổi giờ hệ thống thường cần quyền admin.
- Danh sách URL chi tiết (`visits:*`) không được ký (khối lượng lớn); tổng hợp theo trang và nhật ký sự kiện thì có.

## Về chế độ ẩn danh
- Extension dùng `"incognito": "split"`: Chrome chạy một bản riêng cho cửa sổ ẩn danh để màn hình khoá hiển thị được trong tab ẩn danh (ở chế độ `spanning`, Chrome không cho mở trang của extension trong tab ẩn danh). Hai bản dùng chung dữ liệu nên mở khoá/khoá ở bên nào cũng áp dụng cho bên kia.
- Firefox và Safari không có chế độ `split`. Firefox **coi `split` là không cho chạy riêng tư**, nên bản Firefox (`dist/firefox/`) dùng `spanning` (một bản chạy chung cho cả cửa sổ thường và riêng tư). Safari bật/tắt riêng tư trong Settings → Extensions → “Allow in Private Browsing”.
- Người dùng vẫn có thể tắt lại quyền ẩn danh. Để chặn hẳn: tắt chế độ ẩn danh bằng policy `IncognitoModeAvailability = 1` (Chrome/Edge), trên Safari bật Screen Time → Content & Privacy → giới hạn nội dung web (Safari sẽ tắt duyệt web riêng tư).

## Giới hạn cần biết
Extension chỉ là một lớp “kỷ luật”: người dùng có quyền admin máy vẫn có thể gỡ/tắt extension, hoặc dùng trình duyệt khác chưa cài. Muốn chặt hơn:
- **Chrome/Edge**: cài bắt buộc qua policy `ExtensionInstallForcelist` (Windows Group Policy / macOS configuration profile) để không gỡ được, và chặn `chrome://extensions` bằng `URLBlocklist`; tắt chế độ khách/ẩn danh nếu cần.
- **Safari / macOS / iOS**: kết hợp **Screen Time** (Content & Privacy Restrictions) với passcode riêng để khoá việc tắt extension.
- Cài extension lên **tất cả** trình duyệt trên máy, hoặc chặn các trình duyệt còn lại.
