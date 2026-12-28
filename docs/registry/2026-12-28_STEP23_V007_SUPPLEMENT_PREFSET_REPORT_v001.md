# Bước 23 · Danh sách ưu tiên cho 13 dòng lô V007_SUPPLEMENT

Lệnh Founder 23, 28/12/2026 11:01 (giờ VN). Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Danh sách chờ Founder duyệt trong Admin.

## 0. Điều kiện
Lô `V007_SUPPLEMENT_Q3_2026_v001` được Founder duyệt 04:01:01 UTC và áp 04:01:12 UTC, sha bản 2 `2419bf2e…0768524bb`, 13 dòng, Registry v7. Đạt.

## 1. Kiểm kho sau áp (reg_59)
- Kho chính 333 dòng; 13 dòng BATCH khớp stage từng trường (mã, chỉ tiêu, giá trị, đơn vị, kỳ, phạm vi, dims, locator, nature, lineage, ngày công bố, content_sha256, fs_doc_id theo dòng: NVL 8, MSN 11, FPT 9, MBB 3, TCB 6), chưa dòng nào ưu tiên.
- Không dòng HOLD nào trong kho: HPG-19, HPG-20, PNJ v002-11, PNJ v002-12 (và NVL-12) vẫn chỉ ở stage.
- B35-07 cập nhật: 320 → 333 dòng, md5 a1b2128e… → `76192b79da15b11ad558718cda439e18` (đúng số ghi trong nhật ký áp lô). B35 11/11, W1 19/19.

## 2. Danh sách ưu tiên
`PREFSET:V007_SUPPLEMENT_Q3_2026_v001`: 13 đề xuất, 0 bỏ qua. Mỗi chuỗi một dòng, không thay dòng ưu tiên cũ (không chuỗi nào đã có dòng ưu tiên):
FPT EPS quý; MBB CIR quý, CIR lũy kế, sử dụng dự phòng lũy kế; MSN tổng nợ vay, EPS quý, vay ngắn hạn; NVL tổng nợ vay, EPS quý, vay ngắn hạn; TCB CIR quý, CIR lũy kế, sử dụng dự phòng lũy kế.
Cờ ưu tiên chưa đổi lúc đề xuất (179). Founder duyệt và áp danh sách 28/12 ~11:06 VN: 179 → 192 (FPT 27, HPG 23, MBB 23, MSN 27, NVL 27, PNJ 25, TCB 40).

## 3. Tự kiểm sau duyệt (reg_60, ĐÃ CHẠY 28/12 ~11:07 VN: B35 11/11, W1 19/19, md5 khớp mô phỏng)
Chỉ chạy khi danh sách đã áp đủ 13 dòng: kiểm ưu tiên 192 và md5 kho `5859f973717b9be590b01adc033ad266` (số mô phỏng), rồi thay mốc B35-07. Duyệt một phần thì md5 khác và reg_60 dừng.

## 4. Không làm
Không đổi giá trị, không tạo thực thể SSI/VIX, không đọc hay ghi Cloud 1, không chạy trong khung 18h30–21h00.
