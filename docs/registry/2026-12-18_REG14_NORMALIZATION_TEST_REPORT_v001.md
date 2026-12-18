# reg_14 — Báo cáo kiểm thử chuẩn hóa MBB 60 + stage NVL 22 / PNJ 7 (v001, 18/12/2026)

Trạng thái: **CHƯA GHI CHÍNH THỨC.** reg_14 chưa áp dụng lên DB chính, hàm `lib-observations` chưa triển khai. Mọi kiểm thử trên máy chủ chạy trong khối hoàn tác (lỗi P0099 cuối khối), chỉ để lại bằng chứng trong `lib_registry_log` (object `test`, id `REG14_PROD_DRYRUN` log 560, `REG14_PROD_DRYRUN_WRITE` log 568).

Phạm vi Founder duyệt (18/12 17:05 VN): xây migration, hoàn thiện hàm Số liệu, kiểm thử tách biệt, chuẩn bị 2 đợt stage riêng NVL 22 + PNJ ≤7. Giữ nguyên 64 quan sát cũ, 20 nguồn ưu tiên, 5 quan sát DB17. Chưa duyệt v004, chưa mở nhập tự động, chưa phát hành.

## 1. Phạm vi và hash (cần Founder duyệt đúng từng dòng)

| scope_key | loại | số dòng | sha256 | bytes |
|---|---|---|---|---|
| MBB_NORM_SCOPE_v002 | NORMALIZE (thêm bản chuẩn hóa, không ghi đè) | 60 | `6ae553541fc07b97a9115a7605abc74ed05527568a0dd408d7f3c9899cea5ba2` | 52898 |
| STAGE_NVL_CORP_W1_SCOPE_v001 | STAGE, batch `CORP_W1_NVL_SOURCE_RECHECK_v001` | 22 | `01ca585a6eb2aae89a2d19d4a9d8a9f012fdd31462a7060c5f178a9d32e8c252` | 18193 |
| STAGE_PNJ_RECON_SCOPE_v001 | STAGE, batch `PNJ_RECONCILIATION_STAGE_v001` | 7 | `2b5dffb0597f1b1b0192bcb4759bf3337acf15e451eb3787a75cd6e3aa48ba26` | 6303 |

Tệp phạm vi nằm trên Cloud 2 (00_DATA_INTERFACE), không lưu trong repo công khai. MBB_NORM_SCOPE_v002 thay bản nháp v001 (2f6ce2c6…), vì v002 khóa thêm quan hệ và điều kiện sử dụng.

Migration (commit 5989f7b): `20261218_reg_14_normalization_scope.sql` sha `cb1f93e0b4886f6eb82bf28454f18f25d4204f3831fec430f5628809c4ce4ae8`; `20261218_reg_14_down.sql` sha `100cacd4374f9939c353cbd675370331b54c4b7d9c210ec1e0e616e0df245950`.

## 2. Bốn yêu cầu bổ sung của Founder → cách làm

1. **Kiểm soát nguồn chứng từ.** Mỗi dòng phải trỏ `source_key` khai trong mục `sources`. Nguồn phải có loại, tên tài liệu, sha256 (64 hex) và ngày công bố, hoặc lý do để trống. Không được chứa URL. `disclosed_on` của dòng phải bằng ngày của nguồn và nằm trong [cuối kỳ, hôm nay]. `source_locator` phải nhắc tới nguồn (MBB) hoặc chứa sha của tệp (stage). Nguồn bên thứ ba bắt buộc có provider. Dòng TCBS (idx 63) phải là EXTERNAL_SOURCE, dims THIRD_PARTY_AS_REPORTED.
2. **Hash khóa cả quan hệ và điều kiện sử dụng.** `relation`, `usage_restriction`, `legacy_obs_id` và giá trị nằm trong từng dòng của tệp phạm vi, nên sha256 phủ toàn bộ. Trigger chặn thay bytes. Phê duyệt phải ghi đúng sha. Thực thi lại kiểm sha bytes trình vào. Bảng `lib_observation_relations` chỉ thêm, không sửa/xóa ngoài lệnh hoàn tác.
3. **Quy tắc ưu tiên theo bản chất kinh tế.** Trigger mới giới hạn tối đa 1 dòng ưu tiên cho mỗi (mã, chỉ tiêu, loại kỳ, đầu kỳ, cuối kỳ, phiên bản định nghĩa), bất kể dims. Chỉ mục cũ có dims nên không chặn được trường hợp này. Dòng chuẩn hóa (NORM) và dòng có điều kiện sử dụng hạn chế không bao giờ được đặt ưu tiên.
4. **Kiểm thử hoàn tác đầy đủ.** Gồm: hoàn tác từng phạm vi, snapshot trước = sau (legacy, ưu tiên, trial, stage, alias, rule, export, entity), không sót log, chạy lại sau hoàn tác bị từ chối, migration down/up.

## 3. Kết quả kiểm thử

Môi trường tách biệt (Postgres 16 riêng, bản sao 64 dòng, md5 khớp prod):
- norm selftest 29/29, snapshot không đổi;
- PNJ stage selftest đạt;
- down/up đạt.

Máy chủ chính, trong khối hoàn tác (18/12 11:52 UTC = 18:52 VN):

| Kiểm tra | Kết quả |
|---|---|
| Kiểm tra phạm vi MBB / NVL / PNJ | ok / ok / ok, 0 lý do từ chối |
| `lib_registry_norm_selftest` MBB | **29/29**, snapshot không đổi |
| Stage selftest NVL | đạt: ghi 22, chạy lại bị từ chối, hoàn tác 22, snapshot bằng |
| Stage selftest PNJ | đạt: ghi 7, chạy lại bị từ chối, hoàn tác 7, snapshot bằng |
| Bộ cũ b35 / w1 / ttm / trial DB17 / ref BANK35 | 11/11, 19/19, 7/7, 26/26, 122/122 |
| Mô phỏng ghi chính thức cả 3 phạm vi | quan sát 124 (64 cũ + 60 NORM ứng viên), ưu tiên 20, NORM ưu tiên 0, quan hệ 60 (NONE 57, STANDALONE_ONLY 2, EXTERNAL_TTM_ONLY 1), trial 5, stage 99 (70 + NVL 22 + PNJ 7), md5 64 dòng cũ không đổi |
| Chạy lại MBB sau khi đã ghi | idempotent_noop (không ghi thêm) |
| Hoàn tác cả 3 | xóa 60 + 60 quan hệ, 22, 7; snapshot bằng trước khi ghi |
| Down sau khi đã ghi | bị từ chối (còn dòng NORM) |
| Up → down trên trạng thái sạch | sạch, không còn bảng reg_14 |
| Sau toàn bộ | 64/20, md5 `bce5ad8258133185b6dd6bec5b4c1ad5`, trial 5, stage 70, 0 bảng reg_14 |

Kịch bản đầu-cuối MBB còn xác nhận các thao tác sau đều bị từ chối:
- thực thi khi còn draft;
- duyệt sai sha;
- thực thi với bytes sửa;
- sửa giá trị, đặt verified hoặc xóa dòng NORM;
- xóa quan hệ;
- đặt ưu tiên thứ hai cùng khóa kinh tế.

## 4. Lớp quan hệ MBB 60 (giữ nguyên quyết định Research)

| Quan hệ | Số dòng |
|---|---|
| NORMALIZED_REPRESENTATION_OF | 48 |
| PRECISION_OF (NPAT 35–42 và CAR 3) | 9 |
| RECALCULATED_FROM_SAME_INPUTS (LDR 25–26) | 2 |
| EXTERNAL_SOURCE (TTM TCBS 63, EXTERNAL_TTM_ONLY) | 1 |

- NPL 44/45 giữ đúng số cũ.
- Dự phòng 27/28 mang STANDALONE_ONLY.
- 4 dòng tạm giữ (4, 6, 7, 62) không có trong phạm vi; hàm kiểm tra từ chối nếu chúng xuất hiện.

## 5. Hàm Số liệu (`lib-observations`, chưa triển khai)

Màn theo dõi, danh sách admin và danh sách mã bỏ qua dòng `source_vintage` dạng `NORM:*`. Mở trực tiếp một dòng NORM trả 409 `normalized_row_locked`. Như vậy sau khi ghi, giao diện vẫn hiển thị đúng 64 dòng cũ.

## 6. Việc cần Research xử lý (không chặn bước ghi)

- NVL idx 11 `CORP_EPS_BASIC` 30/09/2026: quy tắc yêu cầu dims `eps_basis`, `share_adjustment_basis` nhưng gói không có. Core không tự suy dims, nên dòng vào stage ở trạng thái **hold**.
- NVL idx 8, 19 (so sánh 9T2025 trình bày lại) dùng vintage `Q3_2026_ISSUER_CONSOLIDATED_RESTATED_COMPARATIVE`.
- PNJ: Research để `disclosed_on` trống (chưa xác minh), trong khi 60 dòng PNJ stage cũ dùng 29/04/2026 và 30/07/2026. Cần thống nhất một cách.
- ENT_NVL, ENT_PNJ vẫn unverified. Stage không bị ảnh hưởng (cổng nhập vẫn đóng), nhưng không dòng nào được lên ưu tiên.

## 7. Bước ghi chính thức (chỉ chạy khi Founder duyệt đúng 3 sha ở mục 1)

1. Áp dụng reg_14 (sha cb1f93e0…) lên DB chính.
2. Triển khai `lib-observations` từ commit đã merge.
3. Nạp 3 phạm vi ở trạng thái draft từ tệp trên Cloud 2 (khớp sha).
4. Gắn phê duyệt (message id của Founder và sha) → `approved`.
5. `lib_registry_norm_execute('MBB_NORM_SCOPE_v002', …)`, `lib_registry_stage_scope_execute` cho NVL và PNJ (mỗi phạm vi chỉ chạy 1 lần).
6. Đọc lại, gửi biên nhận lên Cloud 2.

Kết quả dự kiến: quan sát 124, ưu tiên 20, DB17 5, stage 99, 64 dòng cũ md5 không đổi.

Hoàn tác:
- `select invstock.lib_registry_norm_rollback('MBB_NORM_SCOPE_v002','<lý do>');`
- `select invstock.lib_registry_stage_scope_rollback('STAGE_NVL_CORP_W1_SCOPE_v001','<lý do>');`
- `select invstock.lib_registry_stage_scope_rollback('STAGE_PNJ_RECON_SCOPE_v001','<lý do>');`
- Gỡ cấu trúc: `20261218_reg_14_down.sql`. Lệnh này chỉ chạy được khi không còn dòng NORM và không còn stage scope đã thực thi.
