# Bước 25 (28/12/2026): kiểm kho sau áp lô SSI/VIX và danh sách ưu tiên 50 dòng

Lệnh Founder 25, 28/12/2026 13:29 giờ VN. Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Mục 3 (reg_65) chờ Founder áp hai danh sách.

## 1. Kiểm kho chính sau áp (đạt)

| Kiểm | Kết quả |
|---|---|
| Registry v008 (export 333, mã 0a9bf40f) | approved, mã active 82 |
| Lô SSI_FS_Q3_2026_HOSE_v001 | applied, sha 7db0c781…481a63, 25 dòng, fs_doc_id 12 |
| Lô VIX_FS_Q3_2026_HOSE_v001 | applied, sha f49d7ad9…26cad5ca07d9855767f022f6ce1bd167140ecf, 25 dòng, fs_doc_id 13 |
| Số dòng kho chính | 383 |
| Trùng khóa (mã, chỉ tiêu, kỳ, period_start, period_end, phạm vi, dims, vintage) | 0 |
| Trùng source_obs_id | 0 |
| 50 dòng mới so với stage của lô (giá trị, đơn vị, kỳ, phạm vi, dims, locator, chỉ tiêu, nature, ngày công bố, content_sha256, fs_doc_id) | 0 khác, chưa dòng nào ưu tiên |
| md5 333 dòng cũ | 5859f973717b9be590b01adc033ad266, đúng mốc trước khi áp |
| md5 toàn kho 383 dòng | 7aafe91047a3ba72ab8dfd8f38669715, đúng số log áp lô ghi lại |

Từ lúc áp lô đến khi chạy reg_65, B35 báo 10/11: chỉ B35-07 (mốc cũ 333 dòng). W1 19/19, v007 10/10.

## 2. Danh sách ưu tiên (reg_64, đã chạy)

- PREFSET:SSI_FS_Q3_2026_HOSE_v001: 25 dòng proposed. PREFSET:VIX_FS_Q3_2026_HOSE_v001: 25 dòng proposed.
- Mỗi (mã, chỉ tiêu, kỳ, phạm vi) một dòng; không chuỗi nào đã có dòng ưu tiên; không thay dòng ưu tiên nào của 7 mã cũ.
- Cờ ưu tiên chưa đổi: 192 (FPT 27, HPG 23, MBB 23, MSN 27, NVL 27, PNJ 25, TCB 40).
- Founder duyệt trong Admin › Danh sách ưu tiên. Claude không duyệt.

## 3. Tự kiểm sau duyệt (reg_65, đã chuẩn bị, CHƯA chạy)

- Điều kiện: cả hai danh sách đã áp đủ 25 + 25.
- B35-07: 333 → 383 dòng; md5 5859f973… → 280ef513723d69bd5355ae2d7ca689fe.
- Ưu tiên 242: FPT 27, HPG 23, MBB 23, MSN 27, NVL 27, PNJ 25, SSI 25, TCB 40, VIX 25.
- Mô phỏng trong giao dịch hoàn tác (50 dòng chuyển verified + ưu tiên như lib_pref_set_apply): W1 19/19, B35 11/11, v007 10/10, ưu tiên 242. Đã hoàn tác, kho không đổi.
- Hạn: nếu đến 18h20 giờ VN Founder chưa áp thì dừng, để lại. Không chạy 18h30–21h00.

## Không đổi

Registry, quy tắc, giá trị, mã khác, FV, MOS, nội dung bài. Không đọc hay ghi Cloud 1.

## Quay lại

reg_65_down (B35-07 về 333 / 5859f973…), reg_64_down (bỏ hai danh sách còn proposed).
