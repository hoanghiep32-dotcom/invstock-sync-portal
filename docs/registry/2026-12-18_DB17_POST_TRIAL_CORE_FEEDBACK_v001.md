# DB17 MBB | Biên bản hậu kiểm của Core (v001)

**Core → Research và Founder · 18/12/2026 · giờ Việt Nam**

Đây là phản hồi cho hồ sơ `2026-12-18_DB17_MBB_RESEARCH_TO_CORE_v001.md` (sha256 `b183f252…`). Biên bản gắn với scope_sha256 `4e7ac6b9…`, registry_sha256 `eeacf64d…` (v004) và biên nhận cũ `RECEIPT_TRIAL_DB17_MBB_SCOPE_v001_20261218T0735Z_ACCEPTED`. Kết quả này tách riêng khỏi biên nhận cũ và không ghi đè lên biên nhận đó.

Phạm vi lượt này:
- không chạy lại thao tác ghi của DB17;
- không ghi lib_observations, không đổi is_preferred;
- không mở cổng nhập, không duyệt v004, không phát hành cho thành viên.

Toàn bộ số liệu chi tiết nằm trong `DB17_POST_TRIAL_REVALIDATION_REPORT_v001_2026-12-18.json`.

## 1. Bằng chứng ENT_MBB và xác minh lịch tài chính

- **Đối chiếu DB:**
  - ENT_MBB khớp duy nhất với: "Ngân hàng Thương mại Cổ phần Quân đội", mã MBB, sàn HOSE, ngày cuối năm tài chính 12-31.
  - Mã MBB chỉ thuộc đúng một pháp nhân công ty.
  - Không sửa ngày cuối năm.
- **Core tự đọc tài liệu MB có chữ:**
  - Báo cáo thường niên 2023: tên pháp nhân và mã MBB ở trang 19, niêm yết HOSE từ 01/11/2011 ở trang 14.
  - Tài liệu nhà đầu tư quý III/2026: dòng "Niêm yết trên HOSE" ở trang 3.
- **Kiểm số học niên độ (triệu đồng):**
  - Q1 + Q2 = 7.515.513 + 8.229.062 = 15.744.575, đúng bằng số bán niên đã soát xét.
  - H1 + Q3 = 15.744.575 + 8.039.497 = 23.784.072, đúng bằng số lũy kế từ 01/01.
- **Giới hạn của Core:**
  - Trang 16, mục 2.1 (kỳ kế toán năm 01/01–31/12) của BCTC bán niên là bản quét.
  - CDN của MB chặn máy chủ của Core nên Core không tự mở được trang này. Phần niên độ dựa trên lần đọc trang gốc của Research.
  - Giới hạn này được ghi trong hồ sơ xác minh.
- **Ghi nhận theo thẩm quyền:**
  - Founder giao việc lúc 15:11 ngày 18/12. Core chỉ ghi `ENT_MBB` thành `source_checked` qua `lib_entity_verify`.
  - Hồ sơ `lib_entity_verifications` v1 có evidence_sha256 `19a1b840…`, nguồn Research `ENT_MBB_CALENDAR_EVIDENCE_v002.json` (sha256 `dd1436c0…`).
  - Hồ sơ chỉ được thêm, không sửa hay xoá. Muốn thu hồi thì tạo phiên bản mới bằng `lib_entity_verification_revoke`.
- **Phạm vi ảnh hưởng của `source_checked`:**
  - Trong DB, cờ này chỉ được validator đọc: nó bỏ cảnh báo lịch và cho phép TTM của MBB vượt qua bước kiểm lịch.
  - Cổng nhập, bản xuất Registry, cờ ưu tiên và Intelligence không đọc cờ này.
  - Bản xuất Registry sau này sẽ hiện ENT_MBB = source_checked.

## 2. Kiểm soát TTM tự khai (reg_13)

- **Trước reg_13:** pháp nhân chưa kiểm nguồn vẫn qua được bước kiểm lịch nếu gói tự ghi `calendar_checked=true`.
- **Sau reg_13:** pháp nhân chưa kiểm nguồn thì TTM luôn bị giữ (`ttm_needs_source_checked_fiscal_calendar`). Cờ tự khai không còn tác dụng.
- **Tự kiểm 7/7:**
  - chưa kiểm nguồn + TTM + cờ tự khai → giữ;
  - chưa kiểm nguồn + TTM → giữ;
  - Q vẫn hợp lệ nhưng còn cảnh báo lịch;
  - MBB tạm thu hồi trong khối huỷ → giữ;
  - trạng thái MBB không đổi sau tự kiểm;
  - hồ sơ xác minh chỉ thêm được;
  - xác minh sai tên → từ chối.
- **TTM vẫn nằm ngoài DB17:** hàm kiểm vùng thử chỉ nhận Q và YTD, kể cả khi MBB đã được xác minh. Không chuyển TTM sang thực thể khác.
- **Ảnh hưởng tới bộ kiểm thử cũ:**
  - Hai ca trước đây ngầm dựa vào cờ tự khai hoặc giả định MBB chưa kiểm nguồn: fixture `SYNTHETIC_POS_BANK_ROE_TTM` (mặc định ticker MBB, có calendar_checked) và ca B35-03 "TTM chưa kiểm lịch".
  - B35-03 nay dùng một pháp nhân còn unverified (reg_13b).
  - Fixture SYNTHETIC_POS_BANK_ROE_TTM hợp lệ trở lại vì ENT_MBB đã được xác minh. Research nên ghi ticker rõ ràng cho fixture TTM ở phiên bản sau.
- **Kết quả:** BANK35 11/11, W1 19/19, tham chiếu 122/122, TTM 7/7.

## 3. Kiểm tra lại chỉ đọc cho năm quan sát DB17

Truy vấn của Research được chạy qua `lib_registry_trial_revalidate`, không gọi execute.
- **Kết quả mới:** 5/5 hợp lệ, 0 cảnh báo lịch tài chính.
- **Toàn vẹn:** cả hai cột hash khớp 5/5, cờ ưu tiên sai 5/5.
- **Lịch sử:** năm cảnh báo gốc vẫn còn trong bảng thử và biên nhận cũ. md5 của bảng thử và của biên nhận không đổi.

## 4. Số dư và phiên bản

So với ảnh chụp trước khi thay đổi, các số dư không đổi:
- 64 quan sát chính, 20 nguồn ưu tiên, md5 nội dung không đổi;
- 70 dòng stage;
- 5 dòng thử, chưa dòng nào ưu tiên;
- 0 Registry được duyệt, 0 phiên Intelligence;
- v004 vẫn `for_acceptance`, byte của v004 không đổi;
- lượt thử ở trạng thái executed/1.

Chỉ có các thay đổi đã nằm trong kế hoạch: validator đổi nhánh TTM, ENT_MBB chuyển unverified → source_checked, ca tự kiểm B35-03 dùng pháp nhân khác.

Hoàn tác (reg_13_down, reg_13b_down) đã được thử trong khối huỷ trên máy chủ:
- validator trở về đúng byte cũ;
- ENT_MBB trở về unverified;
- dữ liệu vẫn 64/20, vùng thử 5 dòng.

## 5. Đối soát 64 quan sát cũ (MBB_64_LEGACY_REVIEW_v002)

- **Bản chụp khớp máy chủ:** 64/64 dòng khớp nguyên văn theo id, chỉ tiêu, kỳ, phạm vi, giá trị, ưu tiên và trạng thái (md5 `455345ad…`). Không có thay đổi ngoài kế hoạch.
- **Đối chiếu số của Research:** 45 khớp chính xác, 8 làm tròn tới tỷ, 1 CAR làm tròn 1 chữ số thập phân, 6 tái tính khớp, 2 LDR chỉ khớp khi làm tròn tử số, 2 chưa đủ bằng chứng.
- **Validator mới, chỉ đọc:**
  - 64/64 dòng gốc vẫn bị từ chối (thiếu nature và dims). Các dòng này được giữ nguyên, không viết lại.
  - 61/61 bản đề xuất hợp lệ, 0 cảnh báo lịch (v002 có 25 cảnh báo vì khi đó ENT_MBB chưa xác minh).
  - Trạng thái từng dòng không khác Research.
- **Ưu tiên:** 19/20 nguồn ưu tiên cũ có bản đề xuất. Riêng BANK_ROE FY2025 không có, vì chưa rõ phương pháp lấy bình quân vốn.

Các trường hợp cần Research quyết định, theo đề nghị của Core (Core chưa sửa dòng nào):

1. **LNST cổ đông mẹ, 8 quý từ Q4/2024 đến Q3/2026, làm tròn tới tỷ.** Hai dòng đang ưu tiên là Q3/2025 (5.571) và Q3/2026 (8.039). Đề nghị giữ bản cũ và đưa số chính xác (5.571,024 và 8.039,497) vào luồng mới như một quan sát khác nguồn, không ghi đè. Chỉ làm tròn khi hiển thị. Việc đổi ưu tiên là quyết định riêng của Founder.
2. **CAR hợp nhất 31/12/2025:** bản cũ 11 (ưu tiên, phạm vi `regulatory_consolidated_tbc`), nguồn ghi 11,02. Đề nghị Research chốt phạm vi `consolidated` kèm regulatory_scope=REGULATORY_CONSOLIDATED rồi mới lập quan sát mới. Không dùng con số này cho CAR hiện hành.
3. **22 dòng đổi cách ghi phạm vi:** 18 dòng `research_loan_book` → consolidated, 2 dòng `proxy` → consolidated, 1 dòng `regulatory_consolidated_tbc` → consolidated, 1 dòng vốn điều lệ consolidated → issuer. Validator v3 không nhận các nhãn phạm vi cũ. Đề nghị Research xác nhận cách ghi theo dims (loan_book_basis, regulatory_scope) thay cho nhãn phạm vi.
4. **LDR proxy cuối 2025 và cuối Q3/2026:** chênh khoảng 0,00004 điểm %, chỉ khớp khi làm tròn tử số. Giữ bản cũ, chờ Research chốt quy trình.
5. **Hai tỷ lệ bao phủ nợ xấu (BANK_COVERAGE_RESEARCH):** số khớp, nhưng chờ kiểm phạm vi dự phòng so với khoản margin và ứng trước của MBS.
6. **BANK_CAR_CURRENT Q3/2026** (null, phạm vi unknown, hold_only): giữ trống.
7. **BANK_ROE_TTM 22,9:** thiếu nguồn và phương pháp, nên bị giữ. TTM không thuộc DB17.
8. **BANK_ROE FY2025 21,1 (ưu tiên):** cần phương pháp lấy bình quân vốn và phạm vi lợi nhuận trước khi lập bản đề xuất.

## 6. Việc chưa làm trong lượt này

- PNJ_RECONCILIATION_v001 và CORP_W1_34_RESEARCH_v001: chờ một phản hồi riêng của Core.
- 19 pháp nhân khác vẫn unverified. reg_13 chỉ xác minh ENT_MBB.
- Không đề nghị chuyển sang production.
