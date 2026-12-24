# Bước 12: bật thu tin công bố hằng ngày (Intelligence), 24/12/2026

Founder duyệt trong lệnh bước 12 (24/12/2026 10:43 giờ VN). Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## Đã làm
- Edge Function `intel-collect` v5 (pin 72167c9): thêm SSI, TCB, VIX (HOSE relatedId 2204, 2779, 3090); mode `since_last_success`.
- Migration `20261224_intel_05_collect_daily_on.sql` (sha256 63f4e1d3…e285), đã chạy trên DB chính. Hoàn tác: `20261224_intel_05_down.sql`.
- Cron `invstock-intel-collect-daily`, biểu thức `30 11 * * 1-5` (UTC) = 18:30 giờ VN, thứ Hai đến thứ Sáu, lệnh `select invstock.run_intel_collect(5)`.
- 5 lịch cũ trong `intel_schedules` vẫn tạm dừng (migration kiểm và dừng nếu có lịch nào đang bật). Không đổi `intel_settings` (MANUAL_PILOT, kill switch).

## Cửa sổ mỗi lần chạy
Từ ngày của lần chạy thành công trước (đã kết thúc, ok hoặc partial, nguồn HOSE đọc được) đến hôm nay, tối đa 14 ngày.
Vẫn lùi ít nhất 4 ngày để không sót tin tối thứ Sáu và cuối tuần; khóa `source + url` giữ mỗi tin chỉ lưu một lần, nên `items_new` chỉ đếm tin mới thật.
Bản tin ghi `window_basis` (lần chạy thành công trước, có bị chặn 14 ngày không).

## Mã và nguồn
Mã: FPT, KOS, MBB, NVL, PNJ, SSI, TCB, VIX (TCB ghi hai lần trong lệnh, chỉ tính một).

| Nguồn | Loại | Ghi chú |
|---|---|---|
| HOSE – tin tổ chức niêm yết | đọc tin | cả 8 mã |
| HOSE – báo cáo tài chính theo mã | đọc tin | cả 8 mã |
| Trang cổ đông PNJ, FPT, NVL, KOS | đọc tin | như bản chạy tay |
| Trang cổ đông MBB, SSI | chỉ kiểm truy cập | chặn máy chủ (403) |
| Trang cổ đông TCB, VIX | chỉ kiểm truy cập | danh sách tin không đọc được từ HTML tĩnh |
| HNX, UBCKNN | chỉ kiểm truy cập | lỗi ghi vào `probe_errors`, không làm lần chạy thành partial |

## Bản tin
Mỗi lần chạy ghi `INTEL_DISCLOSURES_<ngày>_runNNNN.json` vào Cloud 2 / 04_SYNC_REPORTS (qua outbox, máy quét 10 phút một lần đẩy lên). Không ghi 00_DATA_INTERFACE.
Không có tin vẫn ghi lần chạy với `items_new = 0`. Tin hiện ở Admin › Intelligence › Bản tin ngày, chỉ admin xem. Mức P0–P3 là gợi ý của máy, không chấm tác động.

## Tắt nhanh
- Nút "Tắt chạy hằng ngày (Founder)" ở Admin › Intelligence › Bản tin ngày (cần lý do, ghi nhật ký).
- Hoặc SQL: `select cron.unschedule('invstock-intel-collect-daily');`
- Bật lại: nút "Bật chạy hằng ngày (Founder)".

## Chạy thử (run 5, chạy tay 24/12 10:47 giờ VN)
Cửa sổ 20/12 → 24/12 (lần thành công trước: run 4, 22/12 19:13). Trạng thái ok. 6 tin, 6 mới.
