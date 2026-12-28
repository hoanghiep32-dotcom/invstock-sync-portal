# Bước 24 · SSI và VIX vào kho: thực thể, tài liệu, lô quý III, bản xuất v008

Lệnh Founder 24, 28/12/2026 11:23 (giờ Việt Nam). Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Chưa duyệt, chưa áp (chỉ Founder).

## Kết quả

| Việc | Kết quả |
|---|---|
| Tài liệu | doc 12 SSI tin HOSE 2510039, 76 trang, SHA-256 `ee59d475…9b724e7a`, hợp nhất; doc 13 VIX tin HOSE 2506211, 42 trang, SHA-256 `e272123d…bfcbed28a`, báo cáo của Công ty. Cả hai khớp từng byte với SHA lệnh 24. Trạng thái staged. |
| Thực thể | ENT_SSI «Công ty Cổ phần Chứng khoán SSI», ENT_VIX «Công ty Cổ phần Chứng khoán VIX»: company, active, HOSE, năm tài chính 12-31, source_checked v1 (nguồn HOSE). |
| Lô quý III | SSI_FS_Q3_2026_HOSE_v001 25 dòng (hash bản 2 `7db0c781…`), VIX_FS_Q3_2026_HOSE_v001 25 dòng (hash bản 2 `f49d7ad9…`). 25/25 hợp lệ mỗi lô, 0 HOLD, đã đăng ký. |
| Bản xuất | METRIC_REGISTRY_v008_2026-12-28.json, export 333, SHA-256 `7dfb5924f557ebdce49626f1fced5670874eba5f6119d48f0f20617d0a9bf40f` (mã xác nhận đuôi `0a9bf40f`), 1.719.446 byte, for_acceptance, bản cha v007 export 260 `…d4cc3bd0`. |
| Bất biến | kho chính 333, ưu tiên 192, md5 `5859f973…` không đổi; active 57; W1 19/19, B35 11/11, v007 10/10. |

## 1. Tài liệu

- fs-fetch v6 (pin `b9b19c2`, tải hai tài liệu), sau đó v7 (pin `1b3f192`, chỉ sửa kiểu cho deno check): SSI 2204 và VIX 3090 được fetch khi gọi đích danh, không vào lượt mặc định. Tham số mới `news_ids` chỉ tải đúng tin đã kiểm. VIX không có BCTC hợp nhất trên HOSE nên gọi với `statement: "all"` và `news_ids` [2510039, 2506211]. Mỗi mã tải đúng 1 file.
- Số trang ghi qua lib_fs_set_pages: 76 và 42. Ngày công bố theo HOSE: SSI 30/10/2026, VIX 20/10/2026.
- SSI không có lớp chữ (ảnh trang, trang in = PDF − 3). VIX là bản scan, kèm công văn giải trình 721/2026/VIX-KT ở trang 1–2 (trang in = PDF − 4).

## 2. Thực thể

| | SSI | VIX |
|---|---|---|
| Tên pháp lý | tiêu đề biểu PDF 4–13; TM4 PDF 22 | tiêu đề biểu PDF 7; TM1 PDF 20 |
| Định danh | Giấy CNĐKKD 0301955155 (lần đầu 05/04/2000), GP 3041/GP-UB, GPHĐKD 03/GPHĐKD | GP thành lập và hoạt động 70/UBCK-GP, đổi tên theo 67/GPĐC-UBCK ngày 20/10/2020 |
| Năm tài chính | PDF 26: 01/01 – 31/12 | TM2.3 PDF 22: 1/1 – 31/12 |
| Sàn | HOSE (hồ sơ chứng khoán HOSE mã 2204, tên khớp) | HOSE (mã 3090, tên khớp) |
| Phạm vi | consolidated: 3 công ty con trực tiếp, 1 gián tiếp (PDF 24) | issuer: không có BCTC hợp nhất trên HOSE |

Lưu ý phạm vi VIX: TM9 trang PDF 34 ghi «Đầu tư dài hạn khác» 151,5 tỷ, gồm Công ty CP sàn giao dịch tài sản mã hoá VIX 150 tỷ và Công ty CP Dịch vụ hàng hoá hàng không Việt Nam 1,5 tỷ. Báo cáo không ghi tỷ lệ sở hữu, không xếp vào công ty con. Phạm vi issuer theo lệnh 24. Nếu sau này có bằng chứng VIX phải lập BCTC hợp nhất thì kiểm lại cả 25 dòng (đề xuất v007 mục 6 đã nêu điều kiện này).

## 3. Lô quý III

Đọc trực tiếp ảnh trang hai PDF (tải thẳng từ HOSE, SHA khớp), đúng mã dòng và trang của đề xuất v007 mục 6. B01 lấy số cuối kỳ 30/09/2026 (POINT). B02 lấy cột Quý 3 Năm nay (Q, giữ dấu). Đơn vị tỷ VND (VND / 1e9), REPORTED, dims AS_REPORTED / AS_REPORTED_PERIMETER.

- **Đối chiếu bảng phép thử Research:** 50/50 số khớp tuyệt đối (SSI 25, VIX 25). Không dòng nào lệch, nên không HOLD dòng nào.
- **Đọc lần hai bằng OCR** (tesseract vie). SSI khớp 23/25, VIX 19/25, các số còn lại chỉ lệch dấu chấm hoặc khoảng trắng. Hai số in nghiêng OCR đọc sai: SSI 21.1 OCR ra «396…», còn ảnh là 336.947.614.259; VIX 21.2 OCR ra «…370.150», còn ảnh là 1.362.785.379.159. Đã soi lại cả hai ở 300 dpi. Số trên ảnh khớp bảng Research và khớp phép cộng 21 = 21.1 + 21.2 + 21.3 (+ 21.4 ở SSI).
- **VIX là bản scan:** mọi chữ số trên các trang 7, 8, 9, 12, 13, 14, 32 đọc rõ. Không có số đoán.

Kiểm cân đối (assert trong scripts/registry/gen_ssi_vix_fs_q3_2026_hose.py):

| Phép kiểm | SSI | VIX |
|---|---|---|
| 114 = cho vay ký quỹ + ứng trước | 38.122.126.256.234 + 171.782.520.533 = 38.293.908.776.767 | 12.415.461.105.213 + 26.762.895.143 = 12.442.224.000.356 |
| 270 = 300 + 400 = 440 | 54.474.624.836.256 + 39.352.489.782.405 = 93.827.114.618.661 | 6.994.480.868.406 + 32.865.667.571.237 = 39.860.148.439.643 |
| 270 = 100 + 200 | đạt | đạt |
| 01 = các dòng con | 01.1 + 01.2 + 01.3 + 01.4 (chứng quyền 6.993.021.793) | 01.1 + 01.2 + 01.3 |
| 21 = các dòng con | 21.1 + 21.2 + 21.3 + 21.4 (chứng quyền 62.182.363.457) | 21.1 + 21.2 + 21.3 |
| 20, 40 = tổng dòng | đạt | đạt |
| 70 = 20 + 50 − 40 − 60 − 62; 90 = 70 + 80; 200 = 90 − 100 | đạt; 200 = 201 + 203 | đạt |
| 311 = 312 (chỉ vay, không thuê tài chính) | đạt | đạt |

Ghi chú:
- SSI ghi biểu thuyết minh là «B05-CTCK/HN». TM7.4 ở trang PDF 44 (trang in 41). Đề xuất v007 ghi «B09». Số và trang khớp.
- VIX dòng 112 lấy theo giá trị hợp lý 23.099.132.771.226. Không dùng cột giá trị ghi sổ 19.433.037.618.366 ở TM7.1.

**Bộ kiểm.** Chạy lib_registry_validate_obs như thể v008 đã duyệt (bộ kiểm không xét trạng thái mã): 25/25 hợp lệ mỗi lô. Hệ thống cho đăng ký lô khi mã còn nháp, nên hai lô đã đăng ký ngay. Trước khi v008 được duyệt, xem trước báo 25 dòng outside_registry, will_apply 0.

## 4. Bản xuất v008

- **Đề xuất:** REGISTRY_v008_FOUNDER_ORDER24_BROKER_ACTIVATE_v001, nguồn là lệnh Founder 24, không có tệp Research. Activate 25 mã BROKER_. Không có quy tắc mới, không có hướng dẫn điền, không giữ nháp mã nào. Thân đề xuất không có link lưu trữ đám mây.
- **Dựng:** lib_registry_build_export_proposal → v8 for_acceptance.
- **Phạm vi nhập v8:** importable 82, gồm 57 mã active hiện có và 25 mã bật khi duyệt (rule staging v1). Còn 111 mã nháp khác và 2 mã hold.
- **Đẩy lên Cloud 2:** máy chủ đẩy JSON và RELEASE_MANIFEST vào Cloud 2/04_SYNC_REPORTS ở lượt quét 10 phút kế tiếp. Bản xuất hiện trong tab Bản xuất để Founder duyệt bằng mã xác nhận.
- **Kiểm sau dựng:** định nghĩa mã, quy tắc và kho chính không đổi (so md5 trước và sau khi dựng).
- **Tự kiểm theo trạng thái** (lưu bản cũ trong lib_registry_fn_backup, khóa reg_63):
  - V7-07: 25 mã BROKER_ là draft khi v8 chưa duyệt, active khi đã duyệt.
  - W1 DB09: ánh xạ bị chặn tới mã đã active trong một bản xuất đã duyệt không còn phải mang lý do no_approved_release_with_metric_active. v008 là bản duyệt đầu tiên có BANK_CIR, BANK_PROVISION_USED active. Cổng vẫn phải đóng với cả 10 ánh xạ.
  - Nếu không sửa, chạy thử mô phỏng sau duyệt cho W1 18/19 và B35 10/11.
- **Mô phỏng sau duyệt:** trong giao dịch quay lui, không gọi hàm duyệt, không dùng danh tính Founder. Kết quả: active 82; hai lô will_apply 25 / 25, outside_registry 0; W1 19/19, B35 11/11, v007 10/10.

Lưu ý: khối proposal.unchanged của hàm dựng ghi cố định «entities». Thực tế v8 có thêm ENT_SSI, ENT_VIX, và phần diff của manifest ghi đúng hai thực thể này.

## 5. Việc của Founder (theo thứ tự)

1. Duyệt METRIC_REGISTRY_v008 trong Admin › Registry › Bản xuất, mã xác nhận `0a9bf40f`. Khi duyệt, 25 mã BROKER_ chuyển active (57 → 82).
2. Duyệt và áp hai lô SSI_FS_Q3_2026_HOSE_v001, VIX_FS_Q3_2026_HOSE_v001. Kho chính dự kiến 333 → 383.
3. Sau khi áp: cần một bước nâng mốc B35-07 (383) và đặt dòng ưu tiên cho 50 dòng, giống lệnh 19 và 23. Bước này chưa làm, chờ lệnh.

## 6. Không làm

Không duyệt v008. Không áp lô. Không đổi dòng ưu tiên, mã khác, quy tắc, FV, MOS hay nội dung bài. Không đọc hay ghi Cloud 1. Không chạy trong khung 18h30–21h00.

## Tệp

- `supabase/functions/fs-fetch/index.ts` (v7)
- `scripts/registry/gen_ssi_vix_fs_q3_2026_hose.py`
- `docs/registry/2026-12-28_SSI_FS_Q3_2026_HOSE_ROWS_v001.json` (sha `a80b5d44…`), `docs/registry/2026-12-28_VIX_FS_Q3_2026_HOSE_ROWS_v001.json` (sha `be627e2c…`)
- `supabase/migrations/20261228_reg_61_ssi_fs_q3_stage.sql` (+ _down), áp 28/12 04:41 UTC
- `supabase/migrations/20261228_reg_62_vix_fs_q3_stage.sql` (+ _down), áp 28/12 04:41 UTC. Hoàn tác theo thứ tự: 63 → 62 → 61.
- `supabase/migrations/20261228_reg_63_registry_v008_broker_activate_export.sql` (+ _down), áp 28/12/2026
