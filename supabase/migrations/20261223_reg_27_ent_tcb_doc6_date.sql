-- reg_27 (23/12/2026, lệnh Founder bước 7, Founder duyệt 16:30 VN, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuRM4vWYntFwDHwWe64MSU4v):
-- 1) Thêm thực thể ENT_TCB (công ty, HOSE, năm tài chính kết thúc 31/12) và xác minh qua lib_entity_verify, cùng luồng với ENT_MBB.
--    Bằng chứng: BCTC hợp nhất quý III/2026 của TCB, bản HOSE tin 2505924 (kho fs-documents doc 6, SHA-256 fd82d64d…).
--    Không đổi thực thể hay chỉ tiêu nào khác.
-- 2) Sửa ngày công bố doc 6: 2026-07-01 (fs-fetch v2 lấy nhầm publishDate của HOSE, là ngày đầu kỳ) → 2026-10-20
--    (createdDate của file trên HOSE: 20/10/2026 15:32 giờ VN). Chỉ sửa khi giá trị cũ đúng là 2026-07-01; ghi log trước/sau.
--    Doc 3 (MBB) giữ 2026-10-30, khớp createdDate HOSE 30/10/2026 17:49 giờ VN.
-- Không duyệt, không áp lô. Quay lại: 20261223_reg_27_ent_tcb_doc6_date_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare res jsonb; ev jsonb; doc_sha constant text := 'fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199';
  url constant text := 'https://staticfile.hsx.vn/Uploads/UploadDocuments/2505924/20261020%20-%20TCB%20-%20BCTC%20hop%20nhat%20Q3%20nam%202026%20(VAS).pdf';
begin
  if exists (select 1 from lib_entities where entity_id = 'ENT_TCB' or (ticker = 'TCB' and kind = 'company')) then
    raise exception 'reg_27: đã có thực thể TCB, dừng'; end if;
  if (select pdf_sha256 from lib_fs_documents where doc_id = 6) <> doc_sha then raise exception 'reg_27: doc 6 khác mã băm, dừng'; end if;

  insert into lib_entities (entity_id, kind, name, legal_name, ticker, exchange, fiscal_year_end, status, verification, source, note, aliases, members)
  values ('ENT_TCB', 'company', 'Ngân hàng TMCP Kỹ Thương Việt Nam', 'Ngân hàng Thương mại Cổ phần Kỹ Thương Việt Nam', 'TCB', 'HOSE', '12-31',
    'active', 'unverified', 'founder_step7_2026-12-23', 'Thêm theo lệnh Founder bước 7 (23/12/2026).', '{}', '{}');

  ev := jsonb_build_object(
    'annual_period', jsonb_build_object('url', url, 'pdf_sha256', doc_sha, 'fs_doc_id', 6,
      'document', 'BCTC hợp nhất quý III/2026 Techcombank (VAS), bản HOSE tin 2505924',
      'locator', 'Trang PDF 15 (trang 11 của báo cáo), thuyết minh 2.1 Kỳ kế toán: "Kỳ kế toán năm của Ngân hàng bắt đầu vào ngày 1 tháng 1 và kết thúc vào ngày 31 tháng 12."',
      'read_by', 'Core (Claude) đọc ảnh trang bản lưu fs-documents 23/12/2026'),
    'identity', jsonb_build_object('locator', 'Trang PDF 1: công bố thông tin, tên tổ chức NGÂN HÀNG TMCP KỸ THƯƠNG VIỆT NAM, mã chứng khoán TCB; trang PDF 3: bìa "Ngân hàng Thương mại Cổ phần Kỹ Thương Việt Nam"',
      'q3_disclosed_on', '2026-10-20', 'hose_news_id', 2505924),
    'exchange', jsonb_build_object('locator', 'Trang PDF 1: công bố gửi Sở Giao dịch Chứng khoán TP.HCM; danh mục chứng khoán HOSE (api.hsx.vn securities/stock code=TCB): id 2779, ISIN VN000000TCB8, niêm yết 17/04/2018',
      'urls', jsonb_build_array('https://api.hsx.vn/l/api/v1/1/securities/stock?pageIndex=1&pageSize=10&code=TCB')),
    'calendar_consistency_million_vnd', jsonb_build_object('check', 'B03a trang PDF 10: kỳ chín tháng kết thúc 30/9/2026 bắt đầu 01/01', 'Q3_2026_parent', 7942932, 'YTD_9M_2026_parent', 21964072));

  res := lib_entity_verify('ENT_TCB',
    jsonb_build_object('legal_name', 'Ngân hàng Thương mại Cổ phần Kỹ Thương Việt Nam', 'ticker', 'TCB', 'exchange', 'HOSE', 'fiscal_year_end', '12-31', 'fiscal_period', jsonb_build_array('01-01', '12-31')),
    ev, null, null,
    jsonb_build_object('checked_by', 'Core (Claude)', 'checked_at', '2026-12-23', 'scope', 'Chỉ ENT_TCB. Không đổi cổng nhập, ưu tiên, Registry chỉ tiêu.',
      'method', 'Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 1 (tên, mã, nơi công bố), trang 3 (tên pháp nhân), trang 15 (TM 2.1 kỳ kế toán); đối chiếu danh mục HOSE.'),
    jsonb_build_object('by', 'Founder', 'at', '2026-12-23T09:32:26Z', 'message_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuRM4vWYntFwDHwWe64MSU4v',
      'text', 'Lệnh bước 7: thêm thực thể ENT_TCB … năm tài chính kết thúc 31/12 … Làm qua luồng Founder duyệt như ENT_MBB (anh duyệt 16h30 23/12)'));
  if res->>'status' <> 'source_checked' then raise exception 'reg_27: xác minh không đạt: %', res; end if;

  update lib_fs_documents set disclosed_on = '2026-10-20' where doc_id = 6 and disclosed_on = '2026-07-01';
  if not found then raise exception 'reg_27: doc 6 không còn ngày 2026-07-01, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'FS_DOC_6', 'fs_disclosed_on_fix', null, jsonb_build_object('disclosed_on', '2026-07-01', 'cause', 'fs-fetch v2 dùng publishDate (ngày đầu kỳ)'),
    jsonb_build_object('disclosed_on', '2026-10-20', 'evidence', 'HOSE mediafiles createdDate 1792482726 = 20/10/2026 15:32 giờ VN', 'authorized_by', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuRM4vWYntFwDHwWe64MSU4v'));
end $do$;
