<div align="center">

# Session Hub — Văn phòng 9.0

**Một màn hình để thấy mọi session Claude Code của bạn — dưới dạng một văn phòng pixel đầy thú chibi.**

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/chillspace9)
[![MoMo](https://img.shields.io/badge/MoMo-Vi%E1%BB%87t%20Nam-ae2070?style=for-the-badge)](#support)
![License: MIT](https://img.shields.io/badge/license-MIT-green?style=for-the-badge)
![Windows](https://img.shields.io/badge/Windows-0078d6?style=for-the-badge&logo=windows&logoColor=white)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen?style=for-the-badge)

</div>

> **EN —** A local pixel-art dashboard for every Claude Code session running on your PC. See at a glance who is working, who is waiting for *you*, and who is stuck — with sub-agents, token & quota bars, desktop/sound alerts and a phone view. Zero dependencies, 100% local, nothing leaves your machine.

<p align="center"><img src="docs/screenshot-office.png" alt="Session Hub - Văn phòng 9.0: mỗi project một văn phòng, mỗi session một nhân viên thú pixel" width="920"></p>
<p align="center"><sub>Ba project, sáu session. Dữ liệu trong ảnh là giả, dựng bằng <code>kiem-thu/mkfake.js</code>.</sub></p>

## Vì sao có Session Hub?

Dùng Claude Code trong VS Code, bạn mở 3, rồi 5, rồi 10 session cùng lúc: mỗi project một cái, thêm vài agent con chạy ngầm. Rồi:

- Session nào đang **chờ bạn duyệt** mà bạn không để ý, nằm im cả buổi?
- Session nào **treo**, tab VS Code vẫn giữ tiến trình chạy ngầm?
- Token, ngữ cảnh, hạn mức 5 giờ / tuần còn bao nhiêu?

Không có chỗ nào nhìn hết một lượt. **Session Hub là chỗ đó** — và nó còn dễ thương nữa.

## Điểm nổi bật

- 🏢 **Mỗi project một văn phòng, mỗi session một nhân viên.** 7 nhân vật pixel: Mèo Code, Bò Sữa Cày Cuốc, Hamster Vận Hành, Lười Siêu Cấp, Cừu Đếm Bug, Rắn Văn Phòng, Ma Bánh Bao. Nét mặt theo dữ liệu thật: gõ phím khi đang làm, giơ bảng "?" khi chờ bạn, ôm đầu khi gặp lỗi, gục xuống khi ngữ cảnh gần đầy, ngủ gật khi rảnh. Bạn là **Sếp Rồng** đứng sau lưng, chỉ lên tiếng khi có việc chờ.
- 🧑‍🤝‍🧑 **Agent con ngồi bàn tròn.** Thấy đủ từng agent con đang làm hoặc vừa xong, mỗi con một nhãn token riêng, rê chuột xem việc nó đang làm.
- 🔔 **Báo đúng lúc.** Thông báo desktop và âm báo khi có session chờ bạn; trong VS Code thành thông báo của VS Code, có nút mở thẳng project.
- 🪟 **Nhảy thẳng vào VS Code.** Một cú bấm mở đúng cửa sổ của project đó.
- ⏻ **Tắt session treo.** Nút tắt nhanh cho session mà tab VS Code còn giữ (bấm hai lần mới tắt, phòng bấm nhầm).
- 📊 **Token, ngữ cảnh, hạn mức 5H / 7D** kiểu thanh game, từng session và cả tài khoản.
- 📱 **Xem trên điện thoại.** Quét QR qua wifi, chỉ xem; có việc chờ thì điện thoại báo (rung trên Android).
- 🔒 **100% local, không gửi gì đi.** Chỉ nghe `127.0.0.1`, không npm, không API key, không gọi mạng ra ngoài, chỉ đọc log của Claude Code.
- 🕘 **Lịch sử** mọi session cũ, mở lại xem từng bước.

<p align="center"><img src="docs/screenshot-waiting.png" alt="Session chờ bạn: nhân viên đứng dậy giơ bảng ?, Sếp Trâu báo việc chờ, agent con ngồi bàn tròn phía sau" width="720"></p>
<p align="center"><sub>Khi session cần bạn: nhân viên đứng dậy giơ bảng "?", Sếp Trâu báo việc chờ, agent con ngồi quanh bàn tròn phía sau.</sub></p>

<p align="center"><img src="docs/screenshot-answer.png" alt="Câu trả lời của Claude hiển thị định dạng đẹp trên màn hình lớn thay vì đọc trong VS Code" width="860"></p>
<p align="center"><sub>Bấm vào màn hình treo tường để đọc câu trả lời đã định dạng (in đậm, danh sách, mã), khỏi phải lục trong VS Code.</sub></p>

<p align="center"><img src="docs/screenshot-phone.png" alt="Hộp thoại chia sẻ qua wifi với mã QR để xem dashboard trên điện thoại" width="340"></p>
<p align="center"><sub>Xem trên điện thoại: quét mã QR cùng wifi. IP và mã trong ảnh là dữ liệu thử.</sub></p>

> **Quyền riêng tư:** kho mã này không chứa dữ liệu phiên làm việc nào. Công cụ chỉ đọc log Claude Code **trên máy của bạn** (`%USERPROFILE%\.claude`), không gửi gì ra ngoài. Giấy phép: MIT.

**Yêu cầu:** Windows, Node.js (không cần `npm install`; đã thử trên Node 24, chỉ dùng module có sẵn), Claude Code đã dùng ít nhất một lần.

> Đây là công cụ cộng đồng, **không liên kết với Anthropic**. Nó đọc định dạng log / file trạng thái hiện tại của Claude Code (`~/.claude`); nếu Claude Code đổi định dạng thì có thể cần cập nhật.

## Bắt đầu nhanh

1. Tải mã: `git clone` kho này, hoặc bấm **Code → Download ZIP** trên GitHub rồi giải nén.
2. Cài [Node.js](https://nodejs.org) nếu máy chưa có (kiểm tra: `node --version`).
3. Bấm đúp **`Open Session Hub.cmd`**: tự chạy server ngầm và mở `http://localhost:4747/` trong trình duyệt. Tắt bằng **`Close Session Hub.cmd`**. Trên macOS: bấm đúp **`Open Session Hub.command`** / **`Close Session Hub.command`** (lần đầu nếu macOS chặn: chuột phải → Open).
4. Mở một session Claude Code bất kỳ; vài giây sau nhân viên của session đó xuất hiện trong văn phòng.

Chạy tay, dùng trong VS Code, cấu hình, cách hoạt động: xem [tài liệu kỹ thuật](docs/KY_THUAT.md).

## Xem trên điện thoại

Bấm nút **📱** trên thanh trên → chọn IP wifi của máy → **▶ Bật chia sẻ**, rồi quét mã QR bằng camera điện thoại (cùng wifi). Mặc định **tắt**, chỉ **xem**, có mã bí mật riêng, chỉ trong mạng nội bộ. Hướng dẫn đầy đủ (tường lửa Windows, đổi wifi, các hàng rào an toàn): [docs/KY_THUAT.md](docs/KY_THUAT.md#xem-trên-điện-thoại-qua-wifi).

## An toàn và quyền riêng tư

- Chỉ nghe `127.0.0.1`; chặn Host / Origin lạ.
- Không gọi mạng ra ngoài, không npm, không API key, không `eval`.
- Chỉ **đọc** file của Claude Code. Hành động duy nhất lên Claude Code là nút ⏻ tắt session (bấm hai lần mới tắt).
- Chia sẻ điện thoại chỉ mở khi bạn bấm Bật: mã bí mật ngẫu nhiên, chỉ cho phép xem.
- Dữ liệu từ log hiển thị bằng `textContent`, CSP chặn mọi đích ngoài.

Tự kiểm chứng bằng vài lệnh: [Kiểm tra an toàn](docs/KY_THUAT.md#kiểm-tra-an-toàn).

## Support

Session Hub **miễn phí và mã mở**, tác giả làm vào thời gian rảnh. Nếu nó giúp bạn bớt chạy qua chạy lại giữa chục tab session, mời mình một ly cà phê ☕ — mỗi ly là thêm một buổi tối để sửa lỗi, vẽ thêm nhân vật, và mua cuộn len cho con mèo văn phòng 🐱.

| 🌍 Quốc tế | 🇻🇳 Việt Nam (MoMo) |
|:---:|:---:|
| [**☕ Buy Me a Coffee**](https://buymeacoffee.com/chillspace9) | <img src="docs/momo-qr.png" width="220" alt="Mã QR MoMo"> |

Không tiện ủng hộ cũng không sao, vẫn giúp rất nhiều: ⭐ **star** repo này, kể cho đồng nghiệp đang dùng Claude Code, hoặc mở **issue** góp ý.

## Tài liệu kỹ thuật

[**docs/KY_THUAT.md**](docs/KY_THUAT.md): thành phần và vai trò từng file, cách chạy, cấu hình, cách suy trạng thái từ log, giao diện chi tiết, kiểm tra an toàn, kiểm thử giao diện và giới hạn đã biết.

---

<div align="center">

Session Hub làm ngày làm việc của bạn đỡ rối hơn? **[☕ Mời tác giả một ly cà phê](https://buymeacoffee.com/chillspace9)** · [MoMo](#support) · ⭐ Star repo

</div>
