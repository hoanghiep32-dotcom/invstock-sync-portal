# Bước 21 · Duyệt cả đề xuất v007, áp vào Registry, dựng bản xuất v007

Lệnh Founder 21, 28/12/2026 09:19 (giờ VN). Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Bản xuất v007 chờ Founder duyệt bằng mã xác nhận.

## 1. Đã làm (migration reg_56, áp 28/12 09:30 VN)

| Việc | Kết quả |
|---|---|
| 30 quyết định | Ghi qua `lib_registry_proposal_item_decide` (hàm không sửa, vẫn kiểm Founder), lý do "Lệnh Founder 21 ngày 28/12/2026, gửi trong chat website". Một dòng nhật ký `proposal_decisions_recorded_by_order` ghi rõ là ghi theo lệnh, không qua nút Admin. 30/30 approved. |
| CORP_SHORT_TERM_BORROWINGS, CORP_BORROWINGS_TOTAL | Quy tắc v2 = v1 + nối 3 giá trị debt_type đúng typed_rule của gói + chốt máy `hold_values: [BORROWINGS_COMPOSITION_UNVERIFIED]`. Trạng thái `proposed`: bộ kiểm chưa dùng. Khi Founder duyệt đúng sha256 bản v007, v2 → staging và v1 → retired. Mã vẫn active. |
| Chốt máy | Bộ kiểm thêm: giá trị chiều nằm trong `hold_values` → HOLD `dim_value_held_until_founder_exception`. Tự kiểm V7-01/02: HPG-19, HPG-20 điền COMPOSITION_UNVERIFIED → HOLD. |
| CORP_EPS_BASIC | Quy tắc không đổi. Lưu hướng dẫn `share_adjustment_basis` (quy tắc chung controls.EPS + NVL, FPT, MSN Q3/2026) vào `lib_metric_fill_guidance`, trạng thái proposed → effective khi duyệt bản xuất. |
| BANK_CIR, BANK_PROVISION_USED | Bật qua `activate_ids` khi Founder duyệt bản xuất (cơ chế v006). Quy tắc giữ v2, v1. |
| 25 mã BROKER_ | Định nghĩa draft, nhóm ngành mới `securities` (Chứng khoán), quy tắc staging v1 theo typed_rule của gói. Tên hiển thị: BROKER_ASSETS "Tổng tài sản (công ty chứng khoán)", BROKER_EQUITY "Vốn chủ sở hữu (công ty chứng khoán)". Draft nên chưa nhập được. |
| Bản xuất | `METRIC_REGISTRY_v007_2026-12-28.json`, export 260, registry_version 7, bản cha v6 export 152 sha ed89c369…, sha256 `908609778a5675d038eded91f907c6d2dd91267a4606f732aeee2f90d4cc3bd0`, 1.718.802 byte, for_acceptance. Đã lên Cloud 2/04_SYNC_REPORTS kèm RELEASE_MANIFEST lúc 09:30 VN. Mã xác nhận: `d4cc3bd0`. |

Hàm đổi: `lib_registry_validate_obs` (tách thành vỏ + `lib_registry_validate_obs_rule`, chọn quy tắc bỏ qua retired và proposed), `lib_registry_import_scope`, `lib_registry_rule_typed` (chỉ sửa cụm chọn quy tắc), `lib_registry_build_export_proposal` (câu kích hoạt chung, khối proposal có rules_switch_on_approval, fill_guidance_on_approval, founder_item_decisions; yêu cầu mọi mã đã duyệt), `lib_registry_approve_export` (thêm bước chuyển quy tắc và hướng dẫn khi duyệt). Thân cũ lưu trong `lib_registry_fn_backup`.

Admin: thêm nhãn nhóm ngành Chứng khoán; hộp duyệt Bản xuất hiện thêm dòng quy tắc mới và hướng dẫn điền có hiệu lực khi duyệt.

## 2. Kiểm

- Chạy thử trong giao dịch hoàn tác trước khi áp: đạt.
- Sau áp: tự kiểm v007 10/10, B35 11/11, W1 19/19.
- Bất biến: active 55 (chưa đổi tới khi duyệt), observations 320, ưu tiên 179, md5 obs a1b2128e…; định nghĩa cũ md5 d9d33cf6… và quy tắc cũ (toàn dòng) 3389a97b… không đổi; không mã nào bị hạ trạng thái.
- Bản xuất không chứa liên kết Cloud 1 (đã dò drive/docs.google, 1drv, onedrive: 0).

## 3. Khi Founder duyệt bản v007

active 55 → 57 (BANK_CIR, BANK_PROVISION_USED); quy tắc nợ v2 có hiệu lực (v1 retired); 4 hướng dẫn EPS effective. Bước sau cần cập nhật mốc B35-07/W1 nếu bộ tự kiểm dùng số mã active.

## 4. Không làm

Không duyệt bản xuất, không tạo lô, không ghi observations, không đổi dòng ưu tiên, không tạo thực thể SSI/VIX, không đọc hay ghi Cloud 1, không chạy trong khung 18h30–21h00.

Quay lại (chỉ khi chưa duyệt): `20261228_reg_56_registry_v007_apply_build_down.sql`.
