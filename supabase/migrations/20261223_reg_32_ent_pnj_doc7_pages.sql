-- reg_32 (23/12/2026, lệnh Founder bước 9 mục 3-4, tin cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ):
-- 1) Sổ tài liệu doc 7: BCTC hợp nhất quý III/2026 của PNJ, máy chủ tự tải từ HOSE (tin 2510173) qua fs-fetch,
--    SHA-256 a7e4de5b…143f khớp mã Research ghi trong đề xuất v006. Ghi số trang 34 qua lib_fs_set_pages (SHA phải khớp, không ghi đè).
-- 2) Xác minh ENT_PNJ (đã có, năm tài chính 12-31, đang unverified) qua lib_entity_verify, cùng luồng với ENT_TCB.
--    Bằng chứng đọc trực tiếp ảnh trang bản lưu: PDF 3 (thông tin chung), PDF 8 (TM I, mã PNJ, niêm yết HOSE), PDF 9 (TM 2.3 Năm tài chính).
--    Không đổi trường nào khác của thực thể, không đổi thực thể khác.
-- Quay lại: 20261223_reg_32_ent_pnj_doc7_pages_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare res jsonb; ev jsonb; d lib_fs_documents;
  doc_sha constant text := 'a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f';
begin
  select * into d from lib_fs_documents where doc_id = 7;
  if not found or d.pdf_sha256 <> doc_sha or d.ticker <> 'PNJ' or d.hose_news_id <> 2510173 or d.period_label <> 'Q3/2026' then
    raise exception 'reg_32: doc 7 không đúng bản PNJ Q3/2026 HOSE 2510173, dừng'; end if;
  if d.pdf_pages is null then perform lib_fs_set_pages(7, doc_sha, 34, 'claude_session'); end if;
  if (select pdf_pages from lib_fs_documents where doc_id = 7) <> 34 then raise exception 'reg_32: số trang doc 7 khác 34, dừng'; end if;

  ev := jsonb_build_object(
    'annual_period', jsonb_build_object('url', d.pdf_url, 'pdf_sha256', doc_sha, 'fs_doc_id', 7,
      'document', 'BCTC hợp nhất quý III/2026 PNJ (VAS, Mẫu B09a-DN/HN), bản HOSE tin 2510173',
      'locator', 'Trang PDF 9 (trang 7 của báo cáo), thuyết minh 2.3 Năm tài chính: "Năm tài chính của Tập đoàn áp dụng cho việc lập các báo cáo tình hình tài chính hợp nhất bắt đầu từ ngày 1 tháng 1 và kết thúc ngày 31 tháng 12." Cùng mục: báo cáo quý 3 lập cho kỳ từ 01/7 đến 30/9.',
      'read_by', 'Core (Claude) đọc ảnh trang bản lưu fs-documents 23/12/2026'),
    'identity', jsonb_build_object('locator', 'Trang PDF 3 (trang 1), Thông tin chung về doanh nghiệp: Công ty Cổ phần Vàng Bạc Đá quý Phú Nhuận, GCN ĐKKD 0300521758; trang PDF 8 (trang 6), thuyết minh I Hình thức sở hữu vốn: mã chứng khoán của Công ty là PNJ',
      'q3_disclosed_on', '2026-10-30', 'hose_news_id', 2510173),
    'exchange', jsonb_build_object('locator', 'Trang PDF 3 và 8: chính thức niêm yết tại Sở Giao dịch Chứng khoán TP.HCM từ 23/03/2009 theo Quyết định 129/ĐKNY; danh mục tài liệu HOSE của mã PNJ (relatedId 2310) có tin 2510173',
      'urls', jsonb_build_array('https://api.hsx.vn/m/api/v1/1/mediafiles/5/2310?pageIndex=1&pageSize=50&year=2026')),
    'calendar_consistency_vnd', jsonb_build_object('check', 'B02a trang PDF 6: cột Quý 3 năm 2026 và cột Lũy kế từ đầu năm 2026, kỳ kết thúc 30/9/2026',
      'Q3_2026_parent', -256865431344, 'YTD_9M_2026_parent', 471664357528));

  res := lib_entity_verify('ENT_PNJ',
    jsonb_build_object('legal_name', 'Công ty Cổ phần Vàng bạc Đá quý Phú Nhuận', 'ticker', 'PNJ', 'exchange', 'HOSE', 'fiscal_year_end', '12-31', 'fiscal_period', jsonb_build_array('01-01', '12-31')),
    ev, null, null,
    jsonb_build_object('checked_by', 'Core (Claude)', 'checked_at', '2026-12-23', 'scope', 'Chỉ ENT_PNJ. Không đổi tên, năm tài chính hay trường khác; không đổi cổng nhập, ưu tiên, Registry chỉ tiêu.',
      'method', 'Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 3 (tên pháp nhân, GCN ĐKKD), trang 8 (mã PNJ, niêm yết HOSE), trang 9 (TM 2.3 năm tài chính); đối chiếu danh mục HOSE.',
      'note', 'Tên trong báo cáo viết "Vàng Bạc Đá quý"; tên pháp nhân trong sổ thực thể giữ nguyên, chỉ khác chữ hoa.'),
    jsonb_build_object('by', 'Founder', 'at', '2026-12-23T15:33:49Z', 'message_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ',
      'text', 'Lệnh bước 9 mục 3: Xác minh ENT_PNJ: năm tài chính lấy từ BCTC (ghi số trang), qua luồng Founder duyệt như ENT_TCB.'));
  if res->>'status' <> 'source_checked' then raise exception 'reg_32: xác minh không đạt: %', res; end if;
end $do$;
