# agy-byom-ide

[English](README.md) | **Tiếng Việt**

**BYOM Studio cho Antigravity IDE** — dùng API key riêng, LLM chạy cục bộ (Ollama, LM Studio, vLLM, llama.cpp), và ChatGPT Subscription OAuth trực tiếp trong **Antigravity IDE**, với **gateway tự quản lý theo vòng đời IDE** và **tự động hỗ trợ Remote SSH** qua `RemoteForward`.

Phát triển dựa trên nền tảng Go gateway và Studio UI (giấy phép MIT) từ [minhdevtry/agy-byom](https://github.com/minhdevtry/agy-byom).

## Tính năng chính

- **Cài đặt nhanh 1 chạm (`BYOM: Quick Setup (Gateway + IDE Routing)`)**: Tự chạy ở lần cài đầu tiên để khởi động gateway, đồng bộ cấu hình IDE, đăng ký extension Remote SSH và chọn chế độ định tuyến trên Windows.
- **Tự khởi động & tắt cùng Antigravity IDE**: Tự bật `agy-byom serve` khi mở Antigravity IDE (`agyByom.autoStartGateway: true`) và tự tắt khi đóng IDE (`agyByom.stopGatewayOnExit: true`) — **không cài script chạy ngầm cùng Windows Startup**.
- **Tự tải binary kèm kiểm tra SHA-256**: Nếu máy chưa có `agy-byom`, extension tự tải bản phát hành từ GitHub Releases (`agyByom.releaseRepo`) và đối chiếu `SHA256SUMS.txt`.
- **2 chế độ định tuyến trên Windows**:
  - **Always-On (Khuyến nghị)**: Ghi biến môi trường Windows cấp `User` (`CLOUD_CODE_URL`, `GOOGLE_GEMINI_BASE_URL`, `AICODE_ENDPOINT_URL`, `GEMINI_API_KEY`) để mở Antigravity IDE bình thường là nhận ngay model BYOM.
  - **Desktop Shortcut**: Tạo shortcut `Antigravity IDE (BYOM).lnk` trỏ tới `launch-antigravity-ide.cmd` nếu bạn chỉ muốn bật định tuyến theo từng phiên mở từ shortcut.
- **Provider Pool 61 nhà cung cấp + Fallback + Retry**: Tích hợp danh mục 61 provider (`internal/catalog/providers.json`, 55 provider dùng được ngay khi dán key), hỗ trợ nhiều API key trên mỗi provider để tự động xoay vòng, ưu tiên fallback **Free-tier trước**, và retry/fallback thông minh theo mã lỗi (`401`, `402`, `403`, `429`, `404`/`503`, `5xx`). Xem [docs/provider-pool.md](docs/provider-pool.md).
- **Nhắc Reload khi lưu**: Lưu cấu hình trong BYOM Studio sẽ gợi ý **Reload Window** để model mới bật xuất hiện trong khung chọn.
- **Hỗ trợ Remote SSH tự động**: Đăng ký `mito-agy-byom.agy-byom-ide-remote` vào `remote.SSH.defaultExtensions` và hỗ trợ thêm `RemoteForward 24180 127.0.0.1:24180` vào `~/.ssh/config` — API key luôn nằm ở máy local, không bao giờ sao chép sang máy chủ từ xa.

## Bắt đầu nhanh

> Xem hướng dẫn chi tiết từng bước (vòng đời gateway, pool nhiều key, Remote SSH và xử lý lỗi) tại [docs/USER_GUIDE.vi.md](docs/USER_GUIDE.vi.md).

1. **Cài extension** (`mito-agy-byom.agy-byom-ide`) trong Antigravity IDE.
2. **Onboarding lần đầu** tự chạy (hoặc mở `Ctrl+Shift+P` → **`BYOM: Quick Setup (Gateway + IDE Routing)`**):
   - Tự tải `agy-byom` nếu thiếu và khởi động gateway tại `http://127.0.0.1:24180`.
   - Đồng bộ `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, và `codeiumDev.languageServerEnv`.
   - Trên Windows, chọn **Enable Always-On (Recommended)** (sau đó đóng hẳn và mở lại Antigravity IDE 1 lần) hoặc **Create Desktop Shortcut**.
3. **Thêm Provider**: Mở **BYOM Studio** ở thanh công cụ bên trái → tab **Connect** → chọn preset hoặc mục trong **All providers (catalog)** → dán API key → **Fetch models** → bật các model muốn dùng → **Save & Apply**.
4. **Reload Window** khi được nhắc, rồi chọn model BYOM trong khung chọn model của Antigravity IDE.

## Danh sách lệnh (Command Palette)

| Lệnh | Mô tả |
|---|---|
| `BYOM: Open BYOM Studio` | Mở bảng điều khiển BYOM Studio. |
| `BYOM: Quick Setup (Gateway + IDE Routing)` | Chạy thiết lập trọn gói (gateway theo IDE, đồng bộ settings, Remote SSH, routing Windows). |
| `BYOM: Start Local Gateway` | Khởi động `agy-byom serve` nếu đang offline. |
| `BYOM: Stop Managed Gateway` | Dừng tiến trình gateway do phiên IDE hiện tại khởi chạy. |
| `BYOM: Sync Antigravity IDE Settings` | Đồng bộ `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, `codeiumDev.languageServerEnv`. |
| `BYOM: Enable Always-On IDE Routing (Windows User Env)` | Bật biến môi trường User trên Windows để luôn định tuyến qua gateway (gateway vẫn chỉ chạy theo IDE). |
| `BYOM: Disable Always-On IDE Routing` | Xóa các biến môi trường BYOM cấp User trên Windows. |
| `BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)` | Tạo shortcut `Antigravity IDE (BYOM).lnk` ngoài Desktop. |
| `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` | Thêm `RemoteForward 24180 127.0.0.1:24180` cho host trong `~/.ssh/config`. |
| `BYOM: Enable Auto-Install on Remote SSH` | Thêm `mito-agy-byom.agy-byom-ide-remote` vào `remote.SSH.defaultExtensions`. |

## Khắc phục sự cố nhanh

- **Thanh trạng thái báo `BYOM: Online (No Env)` trên Windows**: Antigravity IDE khởi động mà chưa có `CLOUD_CODE_URL`. Chạy `BYOM: Enable Always-On IDE Routing (Windows User Env)`, rồi **đóng hẳn toàn bộ cửa sổ Antigravity IDE và mở lại 1 lần**.
- **Đã bật model mới nhưng chưa thấy trong khung chọn**: Bấm **Save & Apply** trong BYOM Studio rồi chạy **Developer: Reload Window**.
- **Test model báo `HTTP 402` hoặc `HTTP 403 insufficient_user_quota`**: Key upstream hết số dư hoặc token chưa bật hạn mức **Unlimited** trên trang nhà cung cấp.
- **Remote SSH báo không kết nối được gateway**: Đảm bảo máy local đang `BYOM: Online` và `~/.ssh/config` của host đó có `RemoteForward 24180 127.0.0.1:24180` (sau khi sửa hãy kết nối lại SSH).

## Build & Đóng gói phát triển

```powershell
npm install
npm run build
npm test
npm run package
```

Cài đặt VSIX trực tiếp vào Antigravity IDE:

```powershell
antigravity-ide --install-extension dist/agy-byom-ide-remote-0.1.0.vsix
antigravity-ide --install-extension dist/agy-byom-ide-0.1.0.vsix
```

## Giấy phép

MIT — xem [LICENSE](LICENSE). Lưu ý về dữ liệu danh mục provider trích từ `free-claude-code` (AGPL-3.0) được ghi rõ trong [docs/provider-pool.md](docs/provider-pool.md).
