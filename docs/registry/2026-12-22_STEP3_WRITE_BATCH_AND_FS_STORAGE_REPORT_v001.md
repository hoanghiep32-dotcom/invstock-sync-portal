# Bước 3 Metric Registry: luồng ghi theo lô, kho PDF BCTC riêng (22/12/2026)

Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Chưa áp lô nào vào kho chính.

## 1. Luồng ghi theo lô (reg_20, lib-registry v6)

- Bảng `lib_write_batches`, `lib_write_batch_rows`; hàm preview / approve / apply / rollback; chỉ tài khoản Founder (bảng `lib_founders`) gọi được approve, apply, rollback.
- Áp chỉ thêm dòng mới (`candidate`, không cờ ưu tiên, vintage `BATCH:<lô>`); dòng BATCH không sửa được, chỉ xóa nguyên lô khi hoàn tác.
- Chỉ nhận chỉ tiêu trong bản Registry đã duyệt mới nhất (v005, 34 chỉ tiêu được áp sau khi bỏ chỉ tiêu hold_only).
- Mã băm lô = SHA-256 của chuỗi content_sha256 các dòng stage theo thứ tự; khi duyệt và khi áp đều phải khớp mã băm lúc đăng ký.
- Lô MBB_FS_Q3_2026_HOSE_v001 đã đăng ký, trạng thái `staged` (chờ Founder duyệt). Mã băm lô 20fd16e0f9ed267f1e0a2303a7ab836b340c33c00c401ea9b67cff9157405a14.
- Xem trước: 39 dòng, 39 qua bộ kiểm; khớp 25, lệch 2, mới 12; sẽ áp 36; ngoài Registry 3 (BANK_CIR quý, BANK_CIR lũy kế, BANK_PROVISION_USED lũy kế).
- Thử trong khối hủy trên máy chủ: tài khoản khác Founder bị từ chối; mã băm sai bị từ chối; ghi tay dòng BATCH bị chặn; áp → 160 quan sát, 20 ưu tiên, 124 dòng cũ không đổi; sửa dòng BATCH bị chặn; hoàn tác → 124; gỡ migration chạy được.

Màn Admin › Registry › Lô ghi: chọn lô; đầu màn hiện trạng thái, nguồn, mã, tài liệu, số dòng, mã băm lô đủ 64 ký tự, bản Registry; các nút lọc Tất cả / Khớp / Lệch / Mới / Không áp; dòng "Sẽ áp N · qua bộ kiểm x/y · ngoài Registry z". Nút Duyệt lô, Áp vào kho chính, Hoàn tác lô (chỉ Founder) đều bắt gõ 8 ký tự cuối của mã băm lô. Bảng: chỉ tiêu, kỳ, giá trị lô (kèm vị trí trên PDF), đối chiếu kho chính (khớp/lệch/mới và các giá trị cũ kèm vintage, cờ ưu tiên), cột Áp.

## 2. Kho PDF BCTC riêng (reg_21, hàm fs-fetch v1)

- Bucket `fs-documents` không công khai, chỉ PDF, tối đa 60 MB.
- fs-fetch đọc mục Báo cáo tài chính trên HOSE, tải BCTC hợp nhất chưa có, tính SHA-256 trên byte đã tải, lưu `{MÃ}/{tin}/{16 ký tự đầu mã băm}.pdf`, ghi sổ `lib_fs_documents`. Dòng sổ đã có chỉ được điền chỗ lưu khi mã băm khớp; lệch thì báo, không ghi đè.
- Không tạo khóa mới: máy chủ gọi bằng khóa `intel_scan_cron_key` sẵn có trong Vault (`select invstock.run_fs_fetch(năm, array['MBB'], số_file)`); bấm tay cần tài khoản Founder. Không có lịch chạy hằng ngày.
- Chạy thật 22/12: tải lại BCTC MBB Q3/2026 từ HOSE, SHA-256 bd5b2bad…18ce, 3.862.536 byte, khớp sổ; đã lưu cho dòng sổ 3. Các kỳ khác (H1/2026, Q2, Q1, FY2025…) để lượt sau.
- Phiên trích đọc kho bằng link ký ngắn hạn (60–900 giây) do fs-fetch cấp; đọc xong đối chiếu SHA-256 với sổ.
- Cần Founder quyết: máy chạy phiên Claude hiện không mở được tên miền Supabase của dự án. Để phiên trích tải từ kho cần thêm tên miền đó vào danh sách mạng cho phép của môi trường. Rủi ro: link ký là link mang quyền đọc tạm thời, ai có link trong thời hạn đều tải được file; giảm bằng thời hạn ngắn, không ghi link vào repo, nhật ký hay bảng. Nếu chưa mở, phiên trích tạm tải lại từ HOSE và đối chiếu SHA-256 với bản trong kho.

## 3. Đề xuất về dòng ưu tiên LNST quý III/2026 MBB (để Founder quyết riêng)

- Dòng ưu tiên hiện tại: BANK_NPAT_PARENT quý III/2026, vintage v1, 8.039 tỷ đồng (đã làm tròn), verified.
- BCTC hợp nhất quý III/2026 (HOSE tin 2510179) ghi 8.039,497 tỷ; lô mới đưa giá trị này vào như dòng ứng viên (không ưu tiên). Dòng chuẩn hóa NORM cũng có 8.039,497 nhưng bị chặn làm ưu tiên.
- Đề xuất: giữ nguyên dòng v1. Sau khi lô được áp và Claude Duet kiểm, Founder quyết riêng có chuyển cờ ưu tiên sang dòng BATCH 8.039,497 hay không. Muốn chuyển cần: dòng BATCH được duyệt verified có người duyệt, một lệnh đổi cờ riêng ghi lý do, và cập nhật lại các giá trị tự kiểm (số dòng ưu tiên giữ 20).
- Dòng LDR v1 129,591901 so với 129,591946 tính lại từ BCTC: chênh do làm tròn, không đề xuất đổi.

## 4. Khi áp lô

Lô MBB chờ Founder duyệt qua màn mới. Khi áp, PR áp lô cập nhật trong cùng PR các giá trị tự kiểm của PR 109: B35-07 số quan sát 124 → 160 và md5 mới (hàm áp ghi sẵn md5 vào nhật ký), W1 INVARIANTS theo số dòng stage ngoài lô đã đăng ký.

## Tự kiểm sau khi cài

B35 11/11 (B35-06 nay chấp nhận đúng một bản approved là v005 sha 6d99f13b…, do Founder duyệt 16:33 UTC), W1 19/19, quan sát 124, ưu tiên 20, stage 138.
