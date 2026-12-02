# Cài Browser Limit trên iPhone / iPad

Trên iPhone/iPad, **chỉ Safari** chạy được extension: Chrome, Firefox, Edge trên iOS không hỗ trợ extension. Apple cũng bắt buộc extension Safari phải nằm trong một app, nên phải **build app bằng Xcode trên máy Mac** rồi cài lên máy. Hướng dẫn gồm 3 phần:

1. Build và cài app lên iPhone/iPad
2. Bật và cấu hình extension trong Safari
3. Khoá bằng Screen Time để không tự tắt/gỡ được và không lách sang trình duyệt khác

---

## Cần chuẩn bị

| Thứ cần có | Ghi chú |
|---|---|
| Máy Mac có **Xcode** (miễn phí trên App Store) | Không có cách build app iOS trên Windows/Linux |
| iPhone/iPad chạy **iOS/iPadOS 16.4 trở lên** (nên dùng 17+) | Cáp kết nối với Mac (lần đầu) |
| **Apple ID** | Tài khoản miễn phí: app hết hạn sau **7 ngày**, phải build lại. Apple Developer Program (99 USD/năm): app dùng được 1 năm, và cài được qua TestFlight cho nhiều máy |

---

## Phần 1: Build và cài app

### 1.1 Tạo project Xcode (trên Mac)
```bash
git clone <repo> && cd Browser-Limit
git checkout claude/optimistic-ptolemy-lqbin4
BUNDLE_ID=com.<tenban>.browserlimit npm run safari
```
Đổi `<tenban>` thành tên bất kỳ, không trùng với ai (Apple yêu cầu Bundle ID là duy nhất). Lệnh sẽ tạo `safari/Browser Limit/Browser Limit.xcodeproj` với cả bản macOS và iOS. Chỉ cần bản iOS thì thêm `-- --ios-only`.

> Converter có thể cảnh báo một số khoá trong manifest (`incognito`, `options_ui`...) không dùng trên Safari. Bỏ qua được.

### 1.2 Ký app bằng Apple ID
1. Mở `Browser Limit.xcodeproj` trong Xcode.
2. **Xcode → Settings → Accounts** → **+** → đăng nhập Apple ID.
3. Ở cột trái chọn project **Browser Limit**. Với **từng target iOS** (app *Browser Limit (iOS)* và *Browser Limit Extension (iOS)*):
   - Tab **Signing & Capabilities** → tick **Automatically manage signing**
   - **Team**: chọn Apple ID của bạn (*Personal Team* nếu dùng tài khoản miễn phí)
   - Bundle Identifier của extension phải bắt đầu bằng Bundle ID của app (vd `com.tenban.browserlimit.Extension`). Converter đã đặt sẵn, chỉ sửa nếu Xcode báo lỗi.

### 1.3 Bật Developer Mode trên iPhone/iPad
1. Cắm máy vào Mac → trên máy bấm **Tin cậy (Trust)** máy tính này.
2. Trong Xcode, chọn máy của bạn ở thanh trên cùng (cạnh scheme **Browser Limit (iOS)**).
3. Trên iPhone: **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển (Developer Mode)** → bật → máy khởi động lại → xác nhận **Bật**.
   (Mục này chỉ xuất hiện sau khi máy đã được Xcode nhận.)

### 1.4 Chạy app lên máy
1. Trong Xcode bấm **▶ Run** (⌘R).
2. Nếu dùng Apple ID miễn phí, lần đầu iPhone sẽ báo “Untrusted Developer”:
   **Cài đặt → Cài đặt chung → Quản lý VPN & thiết bị** → chọn Apple ID của bạn → **Tin cậy**. Rồi bấm Run lại.
3. App **Browser Limit** xuất hiện trên màn hình chính. Mở ra chỉ để thấy hướng dẫn, extension mới là phần làm việc.

---

## Phần 2: Bật extension trong Safari

### 2.1 Bật và cấp quyền
- **iOS 18 trở lên:** Cài đặt → **Ứng dụng → Safari → Phần mở rộng** → **Browser Limit**
- **iOS 17:** Cài đặt → **Safari → Phần mở rộng** → **Browser Limit**

Trong đó:
1. Bật **Cho phép phần mở rộng (Allow Extension)**.
2. Bật **Duyệt web riêng tư (Allow in Private Browsing)**. Nếu không bật, tab riêng tư sẽ không bị chặn.
3. Mục **Quyền (Permissions) → Trang web khác (Other Websites)** → chọn **Cho phép (Allow)**.
   ⚠️ Bắt buộc phải chọn bước này. Nếu để *Hỏi (Ask)*, extension không chặn được trang nào cho tới khi bạn tự cấp quyền.

### 2.2 Đặt mật khẩu và danh sách chặn
1. Mở **Safari** → bấm biểu tượng **ⓐA** (hoặc biểu tượng mảnh ghép 🧩) ở thanh địa chỉ → **Browser Limit**.
2. Trong popup bấm **Cài đặt**: trang cài đặt mở trong một tab.
3. Đặt mật khẩu → thêm trang (vd `facebook.com, youtube.com, tiktok.com`) → chọn *Luôn luôn* hoặc *Theo lịch*, thêm khung giờ nếu cần → **Lưu thay đổi**.
4. Thử vào một trang bị chặn: phải thấy màn hình khoá, nhập mật khẩu + chọn số phút thì vào được, và có đồng hồ đếm ngược ở góc dưới.

> Mẹo: đang ở một trang muốn chặn thì mở popup → **Chặn trang này**, không cần mật khẩu.

---

## Phần 3: Khoá bằng Screen Time (rất nên làm)

Trên iPhone, ai cũng có thể vào Cài đặt tắt extension, xoá app Browser Limit, hoặc dùng Chrome thay Safari. iOS **không có cách khoá công tắc extension Safari** trên máy cá nhân, nhưng **Screen Time** (Thời gian sử dụng) bịt được gần hết các lối lách. Hãy để **người khác đặt và giữ mật mã Screen Time**.

Cài đặt → **Thời gian sử dụng (Screen Time)**:

1. **Bật Thời gian sử dụng** → **Dùng mật mã Thời gian sử dụng** (người khác nhập mật mã, khác mật mã mở máy).
2. **Giới hạn nội dung & quyền riêng tư (Content & Privacy Restrictions)** → bật, rồi:
   - **Mua hàng iTunes & App Store** →
     - **Xoá ứng dụng: Không cho phép** → không xoá được app Browser Limit (xoá app là mất extension).
     - **Cài đặt ứng dụng: Không cho phép** → không cài thêm được Chrome/Firefox hay trình duyệt khác để lách.
   - **Thay đổi mật mã** và **Thay đổi tài khoản: Không cho phép**.
3. **Chặn các trình duyệt khác đã có sẵn** (Chrome, Firefox, Edge, Opera, DuckDuckGo...): xoá chúng *trước* khi bật “Xoá ứng dụng: Không cho phép”. Hoặc vào **Giới hạn ứng dụng (App Limits) → Thêm giới hạn** → chọn các app đó → 1 phút → bật **Chặn khi hết giới hạn**.
4. Không chặn được app trong các ứng dụng như Facebook, YouTube, TikTok bằng extension, vì extension chỉ chặn trang web. Hãy xoá các app đó, hoặc đặt **Giới hạn ứng dụng** cho chúng.

### Còn một lối: công tắc extension trong Cài đặt
Người dùng vẫn có thể vào Cài đặt → Safari → Phần mở rộng và tắt Browser Limit. Screen Time không khoá được công tắc này. Bạn có thể giảm rủi ro bằng cách:
- Thêm các trang quan trọng nhất vào **Screen Time → Giới hạn nội dung & quyền riêng tư → Nội dung App Store, Phương tiện, Web & Trò chơi → Nội dung web → Giới hạn trang web người lớn → Không bao giờ cho phép (Never Allow)**. Những trang này bị iOS chặn kể cả khi tắt extension, và muốn mở phải nhập **mật mã Screen Time**. Lưu ý: bật *Giới hạn trang web người lớn* cũng sẽ **tắt duyệt web riêng tư** của Safari.
- Hoặc dùng **Giới hạn ứng dụng → Thêm giới hạn → Trang web** để đặt thời gian mỗi ngày cho từng trang. Hết giờ iOS sẽ chặn, muốn thêm giờ cần mật mã Screen Time.

Như vậy Browser Limit lo phần mở khoá theo phiên, đếm ngược và lịch theo giờ, còn Screen Time là lớp chốt chặn cuối cùng.

### Khoá tuyệt đối (nâng cao)
Muốn khoá cả công tắc extension thì máy phải là **thiết bị được giám sát (supervised)** qua Apple Configurator hoặc MDM. Cách này phải **xoá trắng máy** khi thiết lập. Các bản iOS mới cho phép MDM quản lý trạng thái extension Safari; hãy kiểm tra MDM bạn dùng có hỗ trợ không. Cách này thường chỉ hợp với máy của trẻ em hoặc máy công ty.

---

## Bảo trì

| Tình huống | Cách xử lý |
|---|---|
| Dùng Apple ID miễn phí, sau 7 ngày app không mở được / extension ngừng chạy | Cắm máy vào Mac, mở project, bấm **Run** lại. Cài đè lên app cũ, cài đặt và danh sách chặn được giữ nguyên |
| Không muốn build lại mỗi tuần | Tham gia Apple Developer Program (99 USD/năm): app có hạn 1 năm, hoặc phát hành qua **TestFlight** (mỗi bản dùng 90 ngày, cài cho nhiều máy không cần cáp) |
| Cập nhật lên bản mới | `git pull` → `npm run safari` lại → **Run** |
| Extension “không chặn gì cả” | Kiểm tra lại bước 2.1: Quyền → Trang web khác phải là **Cho phép** |
| Tab riêng tư không bị chặn | Bật **Cho phép trong Duyệt web riêng tư** (bước 2.1) |
| Quên mật khẩu Browser Limit | Xoá app Browser Limit rồi cài lại (mọi cài đặt sẽ mất). Nếu đã khoá “Xoá ứng dụng”, cần người giữ mật mã Screen Time mở khoá trước |
