# Lệnh 13c (24/12/2026 14:32 giờ VN): nhận gói THESIS thật và chốt giao diện gói

Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## Thay đổi
- Bộ quét `lib-intel-drive` (v15) nhận gói tệp phẳng trong `01_INTELLIGENCE/<MÃ>/` theo `docs/intelligence/INTEL_PACKAGE_INTERFACE_v001.md` (bản này cũng đã ghi vào Cloud 2/04_SYNC_REPORTS).
  - Cờ sẵn sàng là `ready=true` trong manifest. Website kiểm SHA-256 và kích thước từng tệp, cùng mọi điều khoản của manifest.
  - Biên nhận có thể là ACCEPTED, NO_OP, HOLD hoặc REJECTED, ghi vào `02_RECEIPTS`.
  - Gói ACCEPTED được chuyển vào `01_INTELLIGENCE/<MÃ>/_DA_NHAN`. Website chỉ đổi thư mục cha, ID, tên và nội dung giữ nguyên. Các gói khác để nguyên.
- Migration `20261224_intel_08_flat_packages.sql` (đã áp dụng) + down:
  - `intel_runs` có thêm `package_id`, `manifest`, `review_status`, `provisional`, `baseline_state` (staged / active / superseded) và các trường `activated_*`. Mỗi mã có tối đa một nền active.
  - `intel_runs.payload` là JSON gốc, lưu nguyên. `intel_watch.full_original` chuyển sang jsonb.
  - `intel_ingest_flat`: kiểm điều khoản, trùng hash (NO_OP), cùng phiên bản khác hash (HOLD), gói cha (HOLD).
    - THESIS được nhập staged.
    - DAILY chỉ nối vào nền active, và `thesis_package_id` phải trùng nền đó.
  - `intel_thesis_activate` chỉ Founder gọi được, bắt buộc lý do, ghi nhật ký. Nền active cũ của mã chuyển sang superseded.
  - `intel_settings.daily_expected_by_ticker`: NVL, PNJ 19:00; MBB, TCB 19:30; FPT 20:00. `intel_daily_missing` kiểm từng mã sau giờ của mã cộng 120 phút. Không chạy bù.
- `lib-intel` (v7) có thêm hai hành động:
  - `thesis_baselines` (admin).
  - `thesis_activate` (Founder).
  - `daily_board` lấy nền active cho gói thật.
- Admin › Intelligence › Phiên hằng ngày: thêm bảng "Nền luận điểm", nút "Kích hoạt nền luận điểm (Founder)" và nhãn "tạm thời". Không đổi phần giao diện khác.

## Chạy bộ quét với 5 gói thật (24/12, 14:40 giờ VN)
| Mã | Biên nhận | Giả thuyết / ngưỡng | Cần người xét (chữ hoặc MANUAL / chỉ tiêu chưa active) | Nhãn |
|---|---|---|---|---|
| MBB | ACCEPTED | 5 / 8 | 3 (3 / 1) | |
| TCB | ACCEPTED | 6 / 14 | 8 (7 / 3) | |
| PNJ | ACCEPTED | 5 / 6 | 6 (5 / 5) | |
| FPT | ACCEPTED | 5 / 7 | 7 (4 / 5) | tạm thời (manifest review_status TEMPORARY) |
| NVL | ACCEPTED | 5 / 7 | 6 (4 / 6) | |

Một ngưỡng có thể bị đánh dấu vì cả hai lý do cùng lúc. Chi tiết:

- 5 nền đều ở trạng thái staged và state received. Không nền nào được kích hoạt, không gói nào được xuất bản. MANUAL_PILOT và kill switch giữ nguyên.
- Các tệp đã được chuyển vào `<MÃ>/_DA_NHAN`.
- Chạy thử có hoàn tác, không ghi dữ liệu:
  - DAILY khi chưa có nền active bị HOLD (`no_active_thesis_baseline`).
  - Kích hoạt bằng tài khoản không phải Founder bị từ chối.
  - Manifest có `activate_on_import=true` bị từ chối.
  - Sau khi Founder kích hoạt MBB, DAILY nối đúng `MBB_W01` (BANK_NPL_RESEARCH active, nguồn breached là "do Research gửi") và `MBB_W07` (CORP_SHARES_ISSUED_CASH draft).
