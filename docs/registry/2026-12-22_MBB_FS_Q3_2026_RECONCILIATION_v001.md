# BCTC hợp nhất quý III/2026 MBB: trích vào stage và đối chiếu

Lệnh Founder 22/12/2026, bước 2 mục 1, và tin nhắn Founder 22/12/2026 23:11 VN. Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## Nguồn

| Hạng mục | Giá trị |
|---|---|
| Nguồn | HOSE, tin 2510179 (mục Báo cáo tài chính, mã MBB), đăng 30/10/2026 |
| Link file | https://staticfile.hsx.vn/Uploads/UploadDocuments/2510179/20261030%20-%20MBB%20-%20Bao%20cao%20tai%20chinh%20hop%20nhat%20Q3.2026.pdf |
| SHA-256 file | `bd5b2bad6c4c0669f16e9673c9a076d100fa6eb51bc7085bf66db89053d618ce` |
| Kích thước | 3.862.536 byte, 61 trang, PDF 1.6, bản quét có chữ ký số MB ngày 30/10/2026 |
| Ai tải | Founder tải từ HOSE, gửi trong luồng. Máy chủ Supabase trước đó cũng nhận đúng 3.862.536 byte từ HOSE, nhưng không tính được mã băm phía máy chủ (pg_net lưu nội dung dạng chữ). |
| Sổ tài liệu | `invstock.lib_fs_documents` doc 2, trạng thái `staged`, lô `MBB_FS_Q3_2026_HOSE_v001`. Doc 1 (`missing`, trang MB chặn) giữ nguyên. |
| Bản từ trang MB | Chưa tải được (Akamai 403). Khi tải được: so SHA-256 hai bản và ghi kết quả. |

## Trích và ghi

- Trang đã đọc: 3–4 (B02a bảng cân đối), 6 (B03a kết quả kinh doanh), 31 (III.5 cho vay, chất lượng nợ), 33 (III.5 theo ngành), 34 (III.6 dự phòng).
- 39 dòng, tệp `docs/registry/2026-12-22_MBB_FS_Q3_2026_HOSE_ROWS_v001.json` (SHA-256 `a6b6af56…9a5b74`), sinh bằng `scripts/registry/gen_mbb_fs_q3_2026_hose.py`.
- Bộ kiểm `lib_registry_validate_obs`: 39/39 valid, 0 hold, 0 reject, 0 cảnh báo.
- Ghi bằng migration `20261222_reg_19_mbb_fs_q3_stage.sql` (hoàn tác: `_down`). Chạy thử trong khối hoàn tác trước (lên rồi xuống, stage 99 → 138 → 99), rồi chạy thật.
- Kiểm chéo số học trên PDF: tổng 5 nhóm nợ = 1.288.128.443; số dư dự phòng đầu kỳ + trích lập − sử dụng + chênh lệch tỷ giá = 18.181.887; tổng tài sản = tổng nguồn vốn = 1.837.857.452.

Sau khi ghi: stage 99 → 138; kho chính 124 (không đổi); cờ ưu tiên 20 (không đổi). Tự kiểm: W1 19/19, B35 11/11.

## Tự kiểm PR 109

| Giá trị | Trước | Sau | Ghi chú |
|---|---|---|---|
| W1 INVARIANTS: dòng stage ngoài lô đã đăng ký | 29 | 68 | +39 dòng lô này |
| B35-07: số dòng kho chính | 124 | 124 | không đổi vì không ghi kho chính |
| B35-07: mã băm kho chính | 7e7d20ea… | 7e7d20ea… | không đổi |

## Đối chiếu với 56 dòng kỳ 30/09/2026

56 dòng = 28 chỉ tiêu, phần lớn có 2 bản (bản cũ v1 và bản chuẩn hóa NORM:MBB_NORM_SCOPE_v002). Khóa đối chiếu: chỉ tiêu + loại kỳ.

| Kết quả | Số dòng cũ | Chi tiết |
|---|---|---|
| Khớp đúng | 48 | 24 chỉ tiêu: tài sản, tiền gửi KH, vốn CSH, vốn điều lệ, lợi ích CĐKKS, liên ngân hàng (nợ), giấy tờ có giá phát hành, cho vay (gồm margin), nhóm 2–5, dự phòng, cho vay BĐS và tỷ trọng 13,95%, tỷ lệ nhóm 2, NII/phí/opex/PPOP/dự phòng/LNTT quý, LNST cổ đông mẹ 9 tháng, LNST mẹ quý (bản NORM), LDR (bản NORM) |
| Khớp, sai số dấu phẩy động | 3 | Nợ xấu % (2 bản, lệch 5e-16), bao phủ nợ xấu v1 (lệch 2e-14) |
| Lệch | 2 | LNST cổ đông mẹ quý III bản v1 = 8.039 (làm tròn) so với BCTC 8.039,497 (đang là dòng ưu tiên); LDR bản v1 = 129,591901% so với 129,591946% (1.288.128.443 / 993.988.042), lệch 0,0000446 điểm % |
| Không có trong BCTC này | 3 | CAR quý (v1, giá trị trống: CAR không nằm trong BCTC), ROE TTM 22,9% (2 bản, nguồn bên thứ ba TCBS) |

Dòng mới (có trong stage, chưa có dòng cũ cùng khóa): 12 dòng. 27 dòng stage còn lại trùng khóa với dòng cũ. NII, phí, opex, PPOP, dự phòng, LNTT 9 tháng (6); CIR quý 26,17% và 9 tháng 26,28% (2, tính); thu nhập ngoài lãi quý 3.255,469 và 9 tháng 9.313,218 (2, tính = tổng thu nhập hoạt động − NII); cho vay khách hàng không gồm margin 1.271.432,824 (1); sử dụng dự phòng 9 tháng 7.877,179 (1).

Không sửa dòng cũ nào. Hai dòng lệch vẫn giữ nguyên; dòng BCTC nằm trong stage làm bằng chứng.

## Chỉ tiêu active không trích từ BCTC này

CAR (hiện hành, hợp nhất): không có trong BCTC. CASA, CASA công bố: cần bảng tiền gửi theo loại, chưa đọc. EPS: BCTC quý không trình bày. NIM: cần chọn cơ sở tài sản sinh lãi bình quân. ROE, ROE TTM: chỉ FY hoặc bên thứ ba. BVPS: cần số cổ phiếu có ngày chốt. Khe hở thanh khoản: chưa đọc bảng kỳ hạn.
