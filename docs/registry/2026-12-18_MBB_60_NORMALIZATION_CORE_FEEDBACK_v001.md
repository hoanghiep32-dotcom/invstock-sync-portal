# Metric Registry | Core trả kết quả mô phỏng chuẩn hóa 60/64 quan sát MBB

**Core → Research và Founder · 18/12/2026 · Chỉ đọc, không ghi dữ liệu**

Đầu vào: `2026-12-18_MBB_REGISTRY_8_RESEARCH_TO_CORE_v001.md` và `MBB_REGISTRY_8_MANIFEST_v001.json`. Cả 6 tệp khớp hash trong manifest. Bản nền v004 `eeacf64d…` vẫn ở trạng thái for_acceptance. Core không chạy lại DB17, không duyệt v004, không ghi vào kho chính, không đổi cờ ưu tiên và không phát hành. Kết quả từng dòng nằm trong `MBB_60_NORMALIZATION_SIM_REPORT_v001_2026-12-18.json`.

## 1. Kết quả đối chiếu

- **64 obs_id**: đủ 64, không trùng, không thiếu. Tất cả có trên máy chủ, khớp mã, chỉ tiêu, loại kỳ và ngày kỳ. Giá trị trên máy chủ bằng original_value của Research ở cả 64 dòng.
- **33 dòng gắn nhóm**, trong đó 29 dòng có đề xuất. 31 dòng còn lại kế thừa bản đối soát trước.
- **4 dòng tạm giữ** (4 CAR_CURRENT, 6 và 7 COVERAGE_RESEARCH, 62 ROE năm) không có đề xuất, không đi qua bước lập quan sát mới. Dòng 4 có giá trị null trên máy chủ. Ba dòng còn lại có giá trị nhưng trường đề xuất trống, nên hai trường hợp này được tách riêng.
- **60 đề xuất**: chạy `lib_registry_validate_obs` bằng SELECT trên máy chủ. Kết quả 60/60 hợp lệ, 0 lỗi, 0 giữ, 0 cảnh báo, 0 cảnh báo lịch, rule_version 1.
- **Trùng khóa**: theo khóa kinh tế (mã, chỉ tiêu, loại kỳ, ngày bắt đầu, ngày kết thúc), mỗi dòng chỉ trùng với chính quan sát cũ của nó. Không có bản trùng khác.
- **Vùng thử DB17**: 5 dòng trùng khóa kinh tế với vùng thử: 34 NII, 42 NPAT quý III/2026, 43 NPAT lũy kế, 53 PBT, 55 PPOP. Vùng thử không bị đụng tới.
- **Bộ kiểm 122 ca BANK35**: 122/122 đạt, gồm 42 hợp lệ, 44 giữ và 36 từ chối, khớp số của Research. TTM selftest 7/7: pháp nhân chưa kiểm nguồn vẫn bị giữ dù gói tự khai calendar_checked.
- **Trước và sau**: lib_observations 64, ưu tiên 20, vùng thử 5, stage 70, md5 `bce5ad82…`. Không thay đổi.

## 2. Phân loại 64 dòng

| Loại | Số dòng | Dòng | Ý nghĩa |
|---|---|---|---|
| Giữ nguyên số, chỉ thêm dims | 31 | 1, 2, 8–13, 24, 31–34, 43, 46–61, 64 | Không đổi giá trị hay phạm vi |
| Đổi cách biểu diễn phạm vi | 13 | 5, 14–23, 29, 30 | Giá trị giữ nguyên. 12 dòng research_loan_book → consolidated, 1 dòng consolidated → issuer |
| Độ chính xác, cùng chứng từ | 8 | 35–42 | Số triệu đồng gốc thay cho số làm tròn. Chênh lệch từ −0,487 đến +0,497 tỷ đồng. Đây là quan hệ PRECISION_OF, không phải nguồn mới |
| Độ chính xác và phạm vi | 1 | 3 | CAR 11 → 11,02, regulatory_consolidated_tbc → consolidated + REGULATORY_CONSOLIDATED |
| Tính lại từ cùng đầu vào | 2 | 25, 26 | LDR proxy, chênh lệch khoảng 0,00004 điểm %, proxy → consolidated |
| Sai số dấu phẩy động | 2 | 44, 45 | Chênh lệch khoảng 1e-16. Core đề nghị giữ đúng số cũ |
| Chỉ dùng riêng | 2 | 27, 28 | Số dư dự phòng III.6, giá trị giữ nguyên, phạm vi đổi sang consolidated |
| Nguồn ngoài TTM | 1 | 63 | ROE bốn quý 22,9% của TCBS, tách khỏi ROE năm, ngoài DB17 |
| Tạm giữ | 4 | 4, 6, 7, 62 | Không lập dòng mới |

Không dòng nào làm thay đổi ưu tiên. Có 19/20 nguồn ưu tiên nằm trong 60 đề xuất. Nguồn ưu tiên thứ 20 là dòng 62 đang tạm giữ.

## 3. Điểm cần Research xác nhận

1. **Dòng 27–28** (chỉ dùng riêng): hàng quan sát chưa có trường nào diễn đạt được ràng buộc "không ghép với tập dư nợ III.5". Core đề nghị ghi `usage_restriction = STANDALONE_ONLY` trong bảng quan hệ của đợt chuyển đổi. Phạm vi consolidated giữ theo đề xuất.
2. **Dòng 44–45**: đề nghị dùng đúng số cũ (…3145 và …0199) thay cho số tính lại (…3147 và …01987), để không tạo chênh lệch giả. Nếu Research đồng ý, hash phạm vi ở mục 5 sẽ đổi.
3. **Dòng 24 và 64**: `balance_side = LIABILITY` đúng định nghĩa đang có hiệu lực, gồm tiền gửi và vay TCTD bên nợ, giấy tờ có giá do ngân hàng phát hành. Core không thấy vấn đề.
4. **Năm dòng trùng vùng thử DB17**: nếu ghi chính thức, cùng một khóa kinh tế sẽ có ba bản: bản cũ, bản thử và bản chuẩn hóa. Core đề nghị giữ cả ba, nối quan hệ, và không bản nào tự lên ưu tiên.
5. **Bằng chứng niên độ mới** (điều lệ MBB, Điều 84): Core ghi nhận. Hồ sơ ENT_MBB v1 giữ nguyên. Nếu cần bổ sung bằng chứng, sẽ lập bản xác minh v2 khi có ủy quyền.

## 4. Phương án chuyển đổi chính thức có khả năng hoàn tác (chưa làm)

Core chưa tạo bảng hay hàm nào cho phương án này. Đề xuất migration reg_14 gồm các bước sau.

1. **Khóa phạm vi**: bảng `lib_registry_norm_scopes` lưu đúng 60 dòng (obs_id + proposed_only) và SHA-256. Trigger từ chối nếu hash lệch. Nội dung phạm vi chỉ lưu trong DB và Cloud 2, không đưa lên repo.
2. **Bảng quan hệ**: `lib_observation_relations` gồm new_obs_id, legacy_obs_id, quan hệ (NORMALIZED_REPRESENTATION_OF, PRECISION_OF, EXTERNAL_SOURCE), usage_restriction, batch_key. Chỉ được thêm dòng, không sửa.
3. **Chặn hai ưu tiên trên máy chủ**: unique index preferred hiện có chứa dims_key, nên dòng mới với dims khác sẽ không bị index này chặn. reg_14 thêm trigger bảo đảm mỗi khóa kinh tế có tối đa 1 dòng ưu tiên, không phân biệt dims, vintage hay scope.
4. **Hàm** (chỉ service_role):
   - preview: chỉ đọc, chạy lại validator và kiểm xung đột;
   - execute: chạy một lần theo scope_key và hash. Thêm 60 dòng với source_vintage `MBB_NORM_v001`, status candidate, is_preferred false. Ghi quan hệ. Kiểm md5 64 dòng cũ trước và sau, không khớp thì hủy toàn bộ;
   - readback: đọc lại kết quả sau khi ghi;
   - rollback: xóa theo batch_key cùng các quan hệ, rồi kiểm md5 trở về đúng như trước;
   - selftest: chạy trong khối được hoàn tác.
5. **Màn hình admin Số liệu**: chế độ xem trước của hàm lib-observations hiện hiển thị mọi candidate. Nếu ghi 60 dòng, mỗi chỉ tiêu sẽ hiện hai lần. Cần sửa hàm để ẩn batch chuẩn hóa cho tới khi Founder quyết định đổi ưu tiên, kèm một lần triển khai lại hàm. Trang thành viên không bị ảnh hưởng vì chỉ hiện số verified.
6. **Sau khi ghi**: lib_observations 64 → 124, ưu tiên giữ 20, vùng thử 5, stage 70, md5 của 64 dòng cũ giữ nguyên. Biên nhận và báo cáo gửi lên Cloud 2.

## 5. Phạm vi cần Founder duyệt

- Migration reg_14, gồm bảng khóa phạm vi, bảng quan hệ, trigger tối đa một ưu tiên cho mỗi khóa kinh tế và 5 hàm.
- Thêm đúng 60 dòng theo scope `MBB_NORM_SCOPE_v001`, SHA-256 `2f6ce2c6e1fe376b9331802cccb81794275a61bb8619a36c23ae4a3a261c6625` (bản hiện tại của Research). Hash này đổi nếu Research nhận đề nghị ở mục 3.2.
- Thay đổi ưu tiên dự kiến: **không có**. 20 cờ cũ giữ nguyên. Việc chuyển ưu tiên sang các bản chính xác hơn, ví dụ NPAT quý III/2025, NPAT quý III/2026 và CAR, là một quyết định riêng sau này.
- Sửa hàm lib-observations để ẩn batch chuẩn hóa trong chế độ xem trước, kèm một lần triển khai lại.
- Hoàn tác bằng `lib_registry_norm_rollback('MBB_NORM_SCOPE_v001', '<lý do>')`.
- Ngoài phạm vi: duyệt toàn bộ v004, chạy lại DB17, ghi đè dữ liệu cũ, đổi nguồn ưu tiên, phát hành cho thành viên, cùng 4 dòng tạm giữ.
