# Bước 22 · Lô bổ sung V007_SUPPLEMENT_Q3_2026_v001 (13 dòng theo Registry v007)

Lệnh Founder 22, 28/12/2026 10:29 (giờ VN). Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Lô đã đăng ký, chờ Founder duyệt và áp trong Admin.

## 0. Điều kiện (kiểm 10:30 VN)
Bản v007 (sha …d4cc3bd0) được Founder duyệt 28/12 03:29 UTC; 57 mã active (thêm BANK_CIR, BANK_PROVISION_USED); CORP_SHORT_TERM_BORROWINGS@v2 và CORP_BORROWINGS_TOTAL@v2 staging, v1 retired; 4 hướng dẫn EPS effective. Đạt.

## 1. Lô (reg_58)
`V007_SUPPLEMENT_Q3_2026_v001`, 13 dòng, mã băm bản 2 `2419bf2e2445410f1ff2775ddc41ea71fbe6741044bfbfcd005966d0768524bb`, trạng thái staged. Mã băm tệp 13 dòng dựng ra: `67eab393…37dd71`.

| Dòng mới | Dòng stage gốc | Trường điền |
|---|---|---|
| -01, -02 | NVL_FS_Q3_2026_HOSE_v001-21, -22 | debt_type = BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE |
| -03, -04 | MSN_FS_Q3_2026_HOSE_v001-21, -22 | debt_type = BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE |
| -05, -06, -07 | NVL-11, FPT-11, MSN-11 (EPS quý) | share_adjustment_basis = đúng chuỗi hướng dẫn effective của từng mã (REPORTED_Q_DENOMINATOR_YTD_ONLY …) |
| -08, -09, -10 | MBB_FS_Q3_2026_HOSE_v001-36, -38, -39 | không (BANK_CIR Q/YTD, BANK_PROVISION_USED YTD như stage) |
| -11, -12, -13 | TCB_FS_Q3_2026_HOSE_v001-29, -31, -32 | không (như trên) |

Mọi trường khác (giá trị, đơn vị, kỳ, phạm vi, locator, lineage, ngày công bố, bản chất) so từng trường với dòng gốc: giống hệt. fs_doc_id theo lô gốc: NVL 8, MSN 11, FPT 9, MBB 3, TCB 6. NVL-12 không vào lô.

Lưu ý cho người duyệt: locator giữ nguyên văn dòng gốc nên vẫn còn câu "HOLD … để trống debt_type / share_adjustment_basis" viết lúc v006. Câu đó tả lý do HOLD cũ, không phải trạng thái của dòng mới.

## 2. Kiểm
- Bộ kiểm v007: 13/13 valid. Xem trước: mới 13, khớp 0, lệch 0, ngoài Registry 0, sẽ áp 13 (Registry v7).
- HPG-19, HPG-20 thử với BORROWINGS_COMPOSITION_UNVERIFIED: HOLD (dim_value_held_until_founder_exception). PNJ v002-11, v002-12: HOLD (thiếu share_adjustment_basis).
- Không trùng chuỗi (mã, chỉ tiêu, kỳ, ngày, phạm vi) với kho chính.
- B35 11/11, W1 19/19 (mốc stage 269 → 282), tự kiểm v007 10/10. Kho chính không đổi: 320 dòng, 179 ưu tiên, md5 a1b2128e….

## 3. Thay đổi máy đi kèm (reg_57)
- Sau khi duyệt v007, tự kiểm W1 DB09 hỏng (W1 18/19, B35 10/11): v007 là bản duyệt đầu tiên ghi CORP_ASSETS active, và 3 trong 10 ánh xạ bị chặn trỏ tới BANK_CIR, BANK_PROVISION_USED nay đã active. Sửa ca kiểm cho khớp thực tế; vẫn thử nhánh "chưa có bản phát hành" bằng 10 ánh xạ khi không mô phỏng. Cả 10 vẫn bị chặn.
- fs_doc_id theo từng dòng stage (lô gồm 5 tài liệu): cột `lib_observations_stage.fs_doc_id`, stage_batch đọc trường này, mã băm dòng chỉ thêm fs_doc_id khi có (mã băm mọi lô cũ không đổi, đã kiểm), apply dùng fs_doc_id của dòng trước rồi mới tới của lô.

## 4. Sau khi Founder áp
Kho chính 320 → 333. Cần bước sau cập nhật B35-07 (số dòng, md5) và đề xuất dòng ưu tiên nếu Founder muốn; lệnh này không đổi dòng ưu tiên.

## 5. Không làm
Không duyệt, không áp lô, không đổi dòng ưu tiên, không tạo thực thể SSI/VIX, không đọc hay ghi Cloud 1, không chạy trong khung 18h30–21h00.

Quay lại (khi lô còn staged): reg_58 down rồi reg_57 down.
