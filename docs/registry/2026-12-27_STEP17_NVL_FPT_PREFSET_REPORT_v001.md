# Lệnh 17 · Dòng ưu tiên NVL và FPT quý III/2026 (báo cáo v001, 27/12/2026)

Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Hai danh sách ưu tiên ở trạng thái **proposed**, chờ Founder duyệt trong Admin.
Không đổi giá trị, không đổi cờ ưu tiên nào, không đổi Registry, không đụng MBB/TCB/PNJ, không xuất bản, không Cloud 1.

## 1. Kiểm kho chính sau khi Founder áp hai lô (27/12 16:59 VN)

| Lô | Áp | Kho chính | fs_doc | Trạng thái | Khớp stage từng trường |
|---|---|---|---|---|---|
| NVL_FS_Q3_2026_HOSE_v001 | 23 | 23 dòng BATCH | 8 | candidate | 23/23 |
| FPT_FS_Q3_2026_HOSE_v001 | 26 | 26 dòng BATCH | 9 | candidate | 26/26 |

So khớp từng dòng theo source_obs_id: giá trị, đơn vị, loại kỳ, ngày đầu/cuối kỳ, phạm vi, dims, nature, locator: không lệch dòng nào.
Không có dòng HOLD nào trong kho chính; không có chuỗi trùng; không chuỗi nào đã có dòng khác trong kho.
Sổ tài liệu doc 8 và doc 9: staged → applied.

## 2. Đề xuất dòng ưu tiên (lib_preference_changes)

| Danh sách | Dòng | Bỏ qua | Thay dòng ưu tiên cũ |
|---|---|---|---|
| PREFSET:NVL_FS_Q3_2026_HOSE_v001 | 23 | 0 | 0 |
| PREFSET:FPT_FS_Q3_2026_HOSE_v001 | 26 | 0 | 0 |

Mỗi dòng của mỗi danh sách ứng với một chuỗi (mã, chỉ tiêu, kỳ, phạm vi). Kiểm: không có dòng ngoài NVL/FPT, không có hai dòng cho cùng chuỗi, không chuỗi nào đã có dòng ưu tiên.
Khi Founder duyệt, mỗi dòng chuyển thành verified + ưu tiên; giá trị không đổi.

## 3. Số dòng trước/sau

| | Trước hai lô | Sau áp lô (hiện tại) | Sau khi Founder duyệt cả hai danh sách |
|---|---|---|---|
| Kho chính | 223 | 272 | 272 |
| Dòng ưu tiên | 82 (MBB 20, TCB 37, PNJ 25) | 82 | 131 (thêm NVL 23, FPT 26) |

## 4. Tự kiểm

- reg_47 (đã chạy): B35-07 223 → 272 dòng, md5 f5e4df7c… → 3fd398f9… (đúng số log áp lô); B35 11/11, W1 19/19.
- reg_48 (CHUẨN BỊ, chỉ chạy sau khi Founder duyệt cả hai danh sách): md5 → 15b35171… (mô phỏng duyệt trên kho thật). Nếu chỉ duyệt một danh sách, migration dừng không đổi gì (NVL riêng 3f0beddb…, FPT riêng 4221afd2…).

## 5. Dòng HOLD còn trong stage

| Dòng | Chỉ tiêu | Kỳ | Giá trị | Lý do |
|---|---|---|---|---|
| NVL_FS_Q3_2026_HOSE_v001-11 | CORP_EPS_BASIC | Q3/2026 | 466 VND/cp | Số cổ phần thay đổi trong kỳ; TM 29(a) trang PDF 80 không nói mẫu số đã điều chỉnh hay chưa, không có mẫu số quý. |
| NVL_FS_Q3_2026_HOSE_v001-12 | CORP_EPS_BASIC | 9T/2026 | 1.245 VND/cp | Như trên. |
| NVL_FS_Q3_2026_HOSE_v001-21 | CORP_SHORT_TERM_BORROWINGS | 30/09/2026 | 29.749,6 tỷ | Gồm trái phiếu, vay bên liên quan; không có thuê tài chính (TM 24 trang PDF 55); v006 chỉ có BORROWINGS_INCL_FINANCE_LEASE. |
| NVL_FS_Q3_2026_HOSE_v001-22 | CORP_BORROWINGS_TOTAL | 30/09/2026 | 72.412,8 tỷ | Như trên, thêm «hợp tác đầu tư» 5.317,3 tỷ ở dài hạn. |
| FPT_FS_Q3_2026_HOSE_v001-11 | CORP_EPS_BASIC | Q3/2026 | 1.174 VND/cp | TM 27 trang PDF 46 không có mẫu số quý; số in không tái lập được. |

Các dòng HOLD chờ Research quyết định (căn cứ điều chỉnh EPS, loại nợ vay mới trong Registry).
