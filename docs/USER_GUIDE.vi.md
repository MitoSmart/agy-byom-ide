# Hướng dẫn sử dụng — BYOM Studio cho Antigravity IDE

Tài liệu này hướng dẫn đầy đủ cách cài đặt, cấu hình, sử dụng **Provider Pool / Fallback / Retry**, **Remote SSH**, và xử lý các lỗi thường gặp trên **BYOM Studio for Antigravity IDE** (`agy-byom-ide`).

---

## 1. Cài đặt & Thiết lập lần đầu

1. Cài đặt **`mito-agy-byom.agy-byom-ide`** trong Antigravity IDE (qua OpenVSX hoặc file `.vsix` trong `dist/`):
   ```powershell
   antigravity-ide --install-extension dist/agy-byom-ide-remote-0.1.0.vsix
   antigravity-ide --install-extension dist/agy-byom-ide-0.1.0.vsix
   ```
2. Ở lần khởi động đầu tiên, **Quick Setup** tự chạy (có thể chạy lại bất cứ lúc nào bằng `Ctrl+Shift+P` → **`BYOM: Quick Setup (Gateway + IDE Routing)`**):
   - Tìm binary `agy-byom` trên máy (hoặc tự tải bản mới nhất từ GitHub Releases và xác thực SHA-256 với `SHA256SUMS.txt`).
   - Khởi động gateway cục bộ tại `http://127.0.0.1:24180` và bật **`agyByom.autoStartGateway`**.
   - Gỡ bỏ script khởi động cùng hệ điều hành cũ (như `agy-byom.vbs` trong Windows Startup) để gateway **chỉ chạy khi mở Antigravity IDE**, không tự chạy lúc bật Windows.
   - Đồng bộ `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, `codeiumDev.languageServerEnv` trong `settings.json` của Antigravity IDE.
   - Đăng ký `mito-agy-byom.agy-byom-ide-remote` vào `remote.SSH.defaultExtensions`.

---

## 2. Vòng đời Gateway (Quản lý theo IDE)

Mặc định gateway gắn liền với phiên làm việc của Antigravity IDE:

- **`agyByom.autoStartGateway` (`true`)**: Tự động chạy `agy-byom serve --port 24180` khi Antigravity IDE mở và tự khởi động lại nếu tiến trình dừng ngoài ý muốn.
- **`agyByom.stopGatewayOnExit` (`true`)**: Tự động dừng tiến trình gateway do IDE khởi tạo khi bạn đóng Antigravity IDE.
- Lệnh điều khiển thủ công trong Command Palette (`Ctrl+Shift+P`):
  - **`BYOM: Start Local Gateway`** — bật gateway nếu đang offline.
  - **`BYOM: Stop Managed Gateway`** — dừng gateway do phiên IDE hiện tại quản lý.

> **Lưu ý quan trọng:** Khi gateway đang chạy, nó giữ cấu hình đang hoạt động trong bộ nhớ (RAM). Nếu bạn cần thêm/sửa provider hoặc key, hãy thao tác trực tiếp trên **BYOM Studio** (hoặc gọi `PUT /api/v1/config`) thay vì chạy lệnh CLI `agy-byom add-provider`, tránh việc lần bấm **Save & Apply** tiếp theo trên Studio ghi đè mất thay đổi từ CLI.

---

## 3. Hai chế độ định tuyến trên Windows

Trên Windows, Antigravity IDE đọc biến môi trường `CLOUD_CODE_URL` tại thời điểm tiến trình IDE được mở:

1. **Always-On (Khuyến nghị)**
   - Chạy lệnh **`BYOM: Enable Always-On IDE Routing (Windows User Env)`** (hoặc chọn **Enable Always-On** trong Quick Setup).
   - Thiết lập các biến môi trường Windows cấp `User`: `CLOUD_CODE_URL`, `GOOGLE_GEMINI_BASE_URL`, `AICODE_ENDPOINT_URL`, và `GEMINI_API_KEY` (nếu chưa có).
   - **Đóng hẳn toàn bộ cửa sổ Antigravity IDE rồi mở lại 1 lần** để tiến trình IDE nhận biến môi trường mới. (Các biến này chỉ mang tính cấu hình đường dẫn, không làm gateway tự chạy khi khởi động Windows).
   - Để tắt: chạy **`BYOM: Disable Always-On IDE Routing`**.

2. **Desktop Shortcut (Theo từng phiên)**
   - Chạy **`BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)`**.
   - Tạo shortcut `Antigravity IDE (BYOM).lnk` trên Desktop trỏ tới `%APPDATA%\agy-byom\launch-antigravity-ide.cmd`.

---

## 4. Thêm Provider, Catalog 61 nhà cung cấp & Pool nhiều Key

Mở **BYOM Studio** từ thanh Activity Bar → tab **Connect**:

### A. Provider Cloud & Danh mục 61 Provider
1. Tại **Add API provider**, mở danh sách chọn preset hoặc chọn bất kỳ mục nào trong nhóm **All providers (catalog)** (55 provider hoạt động ngay chỉ với API key).
2. Mở **Settings** của provider → dán **API key** chính.
3. Tùy chọn Pool & Ưu tiên Free:
   - **Extra API keys** (mỗi dòng 1 key): Khi key chính hết hạn mức hoặc bị `429` rate limit, gateway tự xoay vòng sang các key dự phòng trước khi chuyển sang provider khác.
   - **Free-tier provider**: Bật công tắc này cho các provider miễn phí (ví dụ Google AI Studio, NVIDIA NIM, OpenRouter free, Groq...). Model bạn chọn luôn được thử đầu tiên; khi cần fallback, các provider **Free-tier** sẽ được ưu tiên trước provider trả phí.
4. Bấm **Fetch models** để lấy danh sách model hiện có (hoặc nhập thủ công ID model rồi bấm **+ Add**).
5. Bấm **Test** trên model để kiểm tra kết nối thực tế, bật công tắc các model muốn dùng, rồi bấm **Save & Apply**.
6. Bấm **Reload Window** khi được nhắc để danh sách model trong khung chọn của Antigravity IDE được cập nhật.

### B. LLM chạy cục bộ (Ollama, LM Studio, vLLM, llama.cpp)
- Bấm **Detect local** ở tab **Connect** để tự dò các cổng cục bộ, hoặc chọn **Ollama (Local)** / **LM Studio (Local)** trong danh sách preset.

### C. ChatGPT Subscription (OAuth)
- Tại mục **ChatGPT Sign-in** trong tab **Connect**, bấm **+ Add account** (hoặc **Import ~/.codex**), hoàn tất đăng nhập trên trình duyệt, rồi bấm **Fetch & add models**.

---

## 5. Quản lý Model, Fallback & Trạng thái Key

- **Bật / Tắt model**: Gạt công tắc ở tab **Models** hoặc **Connect**, rồi bấm **Save & Apply**.
- **Xóa model / provider**: Bấm nút `×` ở dòng model (hoặc **Delete** ở thẻ provider), xác nhận **Confirm** trong hộp thoại của IDE, rồi bấm **Save & Apply**.
- **Fallback & Retry theo loại lỗi**:
  - `401` (sai key), `402` / `403` hết quota, `429` rate limit, `404`/`503` thiếu model → tự động tạm bỏ qua key lỗi (quarantine theo thời gian hợp lý) và chuyển ngay sang key kế hoặc provider fallback tiếp theo.
  - `5xx` / lỗi mạng / timeout → retry có backoff rồi mới chuyển fallback.
  - `400` request sai định dạng → dừng ngay, không phạt key và không chuyển sang provider khác.
  - Fallback chỉ diễn ra trước khi byte đầu tiên của stream được gửi về client.
- **Kiểm tra sức khỏe Key**: Xem trực tiếp trong **Settings** của từng provider, hoặc gọi `GET /api/v1/keys` (`POST /api/v1/keys` để xóa toàn bộ thời gian chờ cooldown).

---

## 6. Sử dụng qua Remote SSH

1. Trên máy local, chạy **`BYOM: Configure SSH Host Tunnel (RemoteForward 24180)`** và chọn host trong `~/.ssh/config`.
2. Kết nối tới host đó bằng Remote SSH trong Antigravity IDE.
3. Antigravity IDE tự động cài companion extension **`mito-agy-byom.agy-byom-ide-remote`** lên máy từ xa qua `remote.SSH.defaultExtensions`, kiểm tra kết nối tunnel `http://127.0.0.1:24180/healthz`, và đồng bộ cấu hình IDE từ xa — **toàn bộ API key chỉ nằm trên máy local của bạn**.

---

## 7. Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách khắc phục |
|---|---|---|
| Thanh trạng thái báo `BYOM: Online (No Env)` | Antigravity IDE trên Windows mở khi chưa có biến `CLOUD_CODE_URL` | Chạy `BYOM: Enable Always-On IDE Routing (Windows User Env)`, sau đó **đóng hẳn toàn bộ Antigravity IDE và mở lại 1 lần**. |
| Đã lưu nhưng chưa thấy model trong khung chọn | Catalog model của IDE chưa tải lại | Chạy **Developer: Reload Window** (`Ctrl+Shift+P`). |
| Test báo `HTTP 402` hoặc `HTTP 403 insufficient_user_quota` | Tài khoản hết số dư hoặc token trên trang chủ chưa bật **Unlimited** | Nạp thêm / bật Unlimited quota cho key trên dashboard nhà cung cấp, hoặc thêm key/provider khác vào pool. |
| Test Gemini báo `HTTP 404` (vd `gemini-2.5-flash`) | Model cũ đã ngừng cấp cho key mới | Bấm **Fetch models** và dùng các model hiện hành như `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3.1-flash-lite`. |
| Trạng thái báo `BYOM: Offline` | Gateway chưa chạy hoặc bị chặn cổng `24180` | Chạy `BYOM: Start Local Gateway` hoặc kiểm tra `agyByom.binaryPath` trong Settings. |
| Remote SSH không gọi được gateway | Thiếu `RemoteForward 24180 127.0.0.1:24180` hoặc phiên SSH cũ | Chạy `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` rồi kết nối lại SSH. |
