# Lệnh 18 (27/12/2026): sinh reg_49 (HPG), reg_50 (MSN), reg_51 (lô bổ sung EPS).
# reg_49/50: tạo thực thể, ghi số trang, xác minh thực thể (tên pháp lý, năm tài chính từ BCTC; sàn từ HOSE theo quyết định Founder),
# đưa lô vào stage, đăng ký lô (mã băm bản 2). reg_51: đưa 1 dòng EPS NVL vào stage, đăng ký lô. Không duyệt, không áp, không đặt dòng ưu tiên.
# Chạy: python3 gen_reg49_51_hpg_msn_eps_stage.py <repo>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1])
J = lambda o: json.dumps(o, ensure_ascii=False)
ORDER = "cmsg_016tfZrLx9ezjKtULUQ4yNeuE6k6pDm1Ey1fiEQAaV2rFf"
FOUNDER = {"by": "Founder", "at": "2026-12-27T13:15:04Z", "message_ref": ORDER,
           "text": "Lệnh 18 mục A.2: Tạo ENT_HPG và ENT_MSN, xác minh từ BCTC (tên pháp lý, GCN ĐKDN, năm tài chính, sàn) như ENT_NVL.",
           "decision": {"at": "2026-12-27T13:22Z", "card_ref": "cmsg_016tfZrLx9ezjKtULUQ4yNeu38s5rDYLfEZubUUscZEFjs",
                        "question": "Chấp nhận dữ liệu niêm yết của HOSE làm bằng chứng sàn cho HPG, MSN?", "chosen": "Chấp nhận, ghi nguồn HOSE"}}
CASES = [
 dict(n=49, tk="HPG", w_old=216, w_new=241, doc=10, news=2509615, pages=36, scan="có lớp chữ nhưng lỗi mã hóa, đọc ảnh trang",
      sha="2ad37ccd3812a3bc021b61da1ef50df8d63dc065b08e2a8e0c32cb4bc9a6675e",
      rows="docs/registry/2026-12-27_HPG_FS_Q3_2026_HOSE_ROWS_v001.json", B="HPG_FS_Q3_2026_HOSE_v001", hose_id=2458, valid=23,
      name="Tập đoàn Hòa Phát", legal="Công ty Cổ phần Tập đoàn Hòa Phát",
      fy_loc="Trang PDF 11 (trang in 10), thuyết minh II.1 Kỳ kế toán: \"Kỳ kế toán năm của Công ty là từ ngày 1 tháng 1 đến ngày 31 tháng 12.\"",
      id_loc="Trang PDF 9 (trang in 8), thuyết minh I.1 Hình thức sở hữu vốn: \"Công ty Cổ phần Tập đoàn Hòa Phát (\u201cCông ty\u201d) là một công ty cổ phần được thành lập tại Việt Nam\". GCN ĐKDN: thuyết minh không ghi số và ngày; mã số doanh nghiệp 0900189284 chỉ có trên con dấu và chữ ký số (trang PDF 1, 5, 6, 36)",
      gcn={"number": "0900189284", "date": None, "source": "con dấu và chữ ký số trong BCTC (trang PDF 1, 5, 6, 36); BCTC quý không ghi ngày cấp"},
      ex_loc="BCTC không ghi sàn niêm yết. Theo quyết định Founder (chọn «Chấp nhận, ghi nguồn HOSE»): hồ sơ chứng khoán HOSE mã HPG (mã nội bộ 2458, tên pháp lý khớp) và HOSE công bố chính báo cáo này dưới mã HPG (tin 2509615)",
      cal={"check": "B02a trang PDF 6: cột Quý III năm 2026 và 9 tháng năm 2026; B03a 9 tháng năm 2026", "Q3_2026_parent": 8217339610974, "YTD_9M_2026_parent": 23582361859679},
      method="Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 9 (TM I.1 tên pháp nhân), trang 11 (TM II.1 kỳ kế toán năm); sàn theo dữ liệu HOSE (quyết định Founder).",
      note="Phạm vi hợp nhất thay đổi trong năm 2026 (thanh lý công ty con; Công ty CP Phát triển Bất động sản Hòa Phát là công ty liên kết 26,547% tại 30/09/2026); không ảnh hưởng thực thể ENT_HPG."),
 dict(n=50, tk="MSN", w_old=241, w_new=268, doc=11, news=2506950, pages=75, scan="bản quét",
      sha="9b12cf1a94d3c39aeab5dbe7238ed868a4442994fe858bd4c22729603743ef2a",
      rows="docs/registry/2026-12-27_MSN_FS_Q3_2026_HOSE_ROWS_v001.json", B="MSN_FS_Q3_2026_HOSE_v001", hose_id=2462, valid=24,
      name="Tập đoàn Masan", legal="Công ty Cổ phần Tập đoàn Masan",
      fy_loc="Trang PDF 23 (trang in 19), thuyết minh 2(c) Kỳ kế toán năm: \"Kỳ kế toán năm của Công ty là từ ngày 1 tháng 1 đến ngày 31 tháng 12.\"",
      id_loc="Trang PDF 17 (trang in 13), thuyết minh 1 Đơn vị báo cáo: Công ty Cổ phần Tập đoàn Masan; trang PDF 5 (trang in 1) Thông tin về doanh nghiệp: Giấy chứng nhận Đăng ký Doanh nghiệp số 0303576603 ngày 18 tháng 11 năm 2004, thay đổi gần nhất 17/07/2026, do Sở Kế hoạch và Đầu tư (nay là Sở Tài chính) TP. Hồ Chí Minh cấp",
      gcn={"number": "0303576603", "date": "2004-11-18", "latest_amendment": "2026-07-17", "source": "trang PDF 5"},
      ex_loc="BCTC không ghi sàn niêm yết; thư công bố (trang PDF 1) ghi mã MSN, gửi UBCKNN, HNX và HOSE. Theo quyết định Founder (chọn «Chấp nhận, ghi nguồn HOSE»): hồ sơ chứng khoán HOSE mã MSN (mã nội bộ 2462, tên pháp lý khớp) và HOSE công bố chính báo cáo này dưới mã MSN (tin 2506950)",
      cal={"check": "B02 trang PDF 11-12: cột Từ 1/7/2026 đến 30/9/2026 và Từ 1/1/2026 đến 30/9/2026 (triệu VND)", "Q3_2026_parent_mn": 3670901, "YTD_9M_2026_parent_mn": 8041863},
      method="Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 5 (GCN ĐKDN), trang 17 (TM 1 tên pháp nhân), trang 23 (TM 2(c) kỳ kế toán năm); sàn theo dữ liệu HOSE (quyết định Founder).",
      note="Trong kỳ có hợp nhất kinh doanh và thanh lý một phần lợi ích công ty con (B03 mã 25, 26); sau kỳ (01/10/2026) công ty con gián tiếp chuyển nhượng 4,99% MSR. Không ảnh hưởng thực thể ENT_MSN."),
]
for c in CASES:
    rows = json.load(open(root / c["rows"])); t = json.dumps(rows, ensure_ascii=False)
    assert "$rows$" not in t and "$ev$" not in t
    h = hashlib.sha256(t.encode()).hexdigest(); n = len(rows); B = c["B"]; tk = c["tk"]; doc = c["doc"]; N = c["n"]
    assert c["w_new"] - c["w_old"] == n
    urls = [f"https://api.hsx.vn/l/api/v1/1/securities/stock?pageIndex=1&pageSize=10&code={tk}",
            f"https://api.hsx.vn/m/api/v1/1/mediafiles/5/{c['hose_id']}?pageIndex=1&pageSize=50&year=2026"]
    ev = {"annual_period": {"pdf_sha256": c["sha"], "fs_doc_id": doc, "document": f"BCTC hợp nhất quý III/2026 {tk} (VAS), bản HOSE tin {c['news']}",
                             "locator": c["fy_loc"], "read_by": "Core (Claude) đọc ảnh trang bản lưu fs-documents 27/12/2026"},
          "identity": {"locator": c["id_loc"], "hose_news_id": c["news"], "business_registration": c["gcn"]},
          "exchange": {"locator": c["ex_loc"], "urls": urls, "source": "HOSE", "hose_security_id": c["hose_id"], "founder_decision_ref": FOUNDER["decision"]["card_ref"]},
          "calendar_consistency": c["cal"]}
    claimed = {"legal_name": c["legal"], "ticker": tk, "exchange": "HOSE", "fiscal_year_end": "12-31", "fiscal_period": ["01-01", "12-31"]}
    check = {"checked_by": "Core (Claude)", "checked_at": "2026-12-27", "scope": f"Chỉ ENT_{tk} (tạo mới theo lệnh 18). Không đổi thực thể khác, cổng nhập, ưu tiên, Registry chỉ tiêu.",
             "method": c["method"], "note": c["note"]}
    sql = f"""-- reg_{N} (27/12/2026, lệnh Founder 18, tin {ORDER}): BCTC hợp nhất quý III/2026 của {tk},
-- bản HOSE tin {c['news']} (máy chủ tự tải qua fs-fetch v4, kho fs-documents doc_id {doc}, SHA-256 {c['sha'][:8]}…, {c['pages']} trang, {c['scan']}).
-- 1) Tạo ENT_{tk} (company, active, HOSE, năm tài chính 12-31) theo lệnh 18 mục A.2.
-- 2) Sổ tài liệu doc {doc}: ghi số trang {c['pages']} qua lib_fs_set_pages (SHA phải khớp, không ghi đè).
-- 3) Xác minh ENT_{tk} qua lib_entity_verify: tên pháp lý, năm tài chính từ chính BCTC; sàn từ dữ liệu HOSE theo quyết định Founder
--    (thẻ {FOUNDER['decision']['card_ref']}, chọn «Chấp nhận, ghi nguồn HOSE»).
-- 4) {n} dòng trích cho 20 mã CORP active của v006 ({c['rows']}, sinh bởi scripts/registry/gen_hpg_msn_fs_q3_2026_hose.py)
--    vào stage, lô {B}. Không ghi kho chính, không đổi cờ ưu tiên, Registry hay dữ liệu đã áp.
-- 5) Doc {doc} status 'staged'; đăng ký lô (mã băm bản 2). Không duyệt, không áp.
-- 6) Tự kiểm W1 INVARIANTS: stage ngoài lô đã đăng ký {c['w_old']} -> {c['w_new']}. B35-07 giữ nguyên (kho chính không đổi).
-- Quay lại: 20261227_reg_{N}_{tk.lower()}_fs_q3_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows_text text := $rows${t}$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; ver jsonb; d text; n_valid int; n_hold int; dd lib_fs_documents;
  anchor text := $a$and action = 'stage_corp_w1_source_series')) = {c['w_old']},$a$;
  doc_sha constant text := '{c['sha']}';
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then raise exception 'reg_{N}: tệp dòng trích khác bản đã commit, dừng'; end if;
  select * into dd from lib_fs_documents where doc_id = {doc};
  if not found or dd.pdf_sha256 <> doc_sha or dd.ticker <> '{tk}' or dd.hose_news_id <> {c['news']} or dd.period_label <> 'Q3/2026' then
    raise exception 'reg_{N}: doc {doc} không đúng bản {tk} Q3/2026 HOSE {c['news']}, dừng'; end if;
  if coalesce(dd.pdf_url, '') = '' then raise exception 'reg_{N}: doc {doc} thiếu pdf_url, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where not exists (select 1 from lib_metric_defs m where m.metric_id = e->>'metric_id' and m.status = 'active' and m.sector = 'cross')) then
    raise exception 'reg_{N}: có dòng ngoài 20 mã CORP active, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> '{tk}' or e->>'source_vintage' <> '{B}') then raise exception 'reg_{N}: dòng sai mã hoặc lô, dừng'; end if;
  if exists (select 1 from lib_write_batches where batch_key = '{B}') then raise exception 'reg_{N}: lô {B} đã có, dừng'; end if;
  if exists (select 1 from lib_entities where entity_id = 'ENT_{tk}' or ticker = '{tk}') then raise exception 'reg_{N}: đã có thực thể ENT_{tk} hoặc mã {tk}, dừng'; end if;

  insert into lib_entities (entity_id, kind, name, legal_name, ticker, exchange, fiscal_year_end, status, verification, source, note, aliases, members)
  values ('ENT_{tk}', 'company', '{c['name']}', '{c['legal']}', '{tk}', 'HOSE', '12-31', 'active', 'unverified', 'founder_order18_2026-12-27',
    'Thêm theo lệnh Founder 18 (27/12/2026); sàn HOSE theo quyết định Founder chấp nhận dữ liệu niêm yết HOSE.', '{{}}', '{{}}');

  if dd.pdf_pages is null then perform lib_fs_set_pages({doc}, doc_sha, {c['pages']}, 'claude_session'); end if;
  if (select pdf_pages from lib_fs_documents where doc_id = {doc}) <> {c['pages']} then raise exception 'reg_{N}: số trang doc {doc} khác {c['pages']}, dừng'; end if;

  ver := lib_entity_verify('ENT_{tk}', $ev${J(claimed)}$ev$::jsonb, jsonb_set($ev${J(ev)}$ev$::jsonb, '{{annual_period,url}}', to_jsonb(dd.pdf_url)), null, null, $ev${J(check)}$ev$::jsonb, $ev${J(FOUNDER)}$ev$::jsonb);
  if ver->>'status' <> 'source_checked' then raise exception 'reg_{N}: xác minh ENT_{tk} không đạt: %', ver; end if;

  if exists (select 1 from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'reject') then raise exception 'reg_{N}: có dòng bị bộ kiểm từ chối, dừng'; end if;
  select count(*) filter (where s = 'valid'), count(*) filter (where s = 'hold') into n_valid, n_hold
    from (select lib_registry_validate_obs(e)->>'status' s from jsonb_array_elements(rows) e) x;
  if n_valid <> {c['valid']} or n_hold <> {n - c['valid']} then raise exception 'reg_{N}: hợp lệ % / HOLD %, dự kiến {c['valid']} / {n - c['valid']}, dừng', n_valid, n_hold; end if;

  res := lib_registry_stage_batch('{B}', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> {n} then raise exception 'reg_{N}: stage không đủ {n} dòng: %', res; end if;
  update lib_fs_documents set status = 'staged', stage_batch_key = '{B}' where doc_id = {doc};
  reg := lib_write_batch_register('{B}', 'HOSE tin {c['news']}, BCTC hợp nhất Q3/2026 {tk} (fs-fetch, doc {doc})', {doc});

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_{N}: không thấy đúng một mốc W1 {c['w_old']}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {c['w_new']},$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', {c['w_old']}, 'entity', 'ENT_{tk} chưa có'),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', {c['w_new']}, 'doc_id', {doc}, 'pdf_sha256', doc_sha, 'rows_file_sha256', '{h}',
      'valid_at_stage', n_valid, 'hold_at_stage', n_hold, 'entity_created', 'ENT_{tk}', 'entity_verify', ver, 'stage_result', res, 'register', reg,
      'founder_ref', '{ORDER}', 'founder_decision_ref', '{FOUNDER['decision']['card_ref']}'));
end $do$;
"""
    down = f"""-- Hoàn tác reg_{N}: chỉ khi lô {B} chưa duyệt/áp. Xóa bản đăng ký lô và đúng {n} dòng stage, trả doc {doc} về 'fetched', W1 về {c['w_old']}.
-- Thu hồi xác minh ENT_{tk} bằng phiên bản mới (bảng xác minh chỉ ghi thêm) và đặt thực thể về retired (như reg_27_down). Số trang doc {doc} giữ (ghi một lần, khớp SHA).
-- Kho chính không bị chạm. Chạy theo thứ tự ngược: reg_51_down, reg_50_down rồi reg_49_down (mốc W1 nối tiếp).
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {c['w_new']},$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = '{B}' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_{N}_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  if exists (select 1 from lib_observations where ticker = '{tk}') then raise exception 'reg_{N}_down: kho chính đã có dòng {tk}, dừng'; end if;
  delete from lib_write_batches where batch_key = '{B}';
  delete from lib_observations_stage where stage_batch = '{B}' and created_by = 'stage:{B}';
  get diagnostics n = row_count;
  if n <> {n} then raise exception 'reg_{N}_down: xóa % dòng, dự kiến {n}, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = {doc};
  perform lib_entity_verification_revoke('ENT_{tk}', 'hoàn tác reg_{N}', '{{"by":"reg_{N}_down"}}'::jsonb);
  update lib_entities set status = 'retired', fiscal_year_end = null, updated_at = now() where entity_id = 'ENT_{tk}';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_{N}_down: không thấy mốc W1 {c['w_new']}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {c['w_old']},$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', {c['w_old']}, 'entity', 'ENT_{tk} retired, unverified'));
end $do$;
"""
    base = root / f"supabase/migrations/20261227_reg_{N}_{tk.lower()}_fs_q3_stage"
    open(f"{base}.sql", "w").write(sql); open(f"{base}_down.sql", "w").write(down)
    print(N, tk, n, h)

# ---------- reg_51: lô bổ sung EPS
B = "EPS_SUPPLEMENT_Q3_2026_v001"; rf = "docs/registry/2026-12-27_EPS_SUPPLEMENT_Q3_2026_ROWS_v001.json"
rows = json.load(open(root / rf)); t = json.dumps(rows, ensure_ascii=False); h = hashlib.sha256(t.encode()).hexdigest()
assert len(rows) == 1 and rows[0]["ticker"] == "NVL"
NVL_SHA = "cc2dcc034e68f707bbe519d24736aa4ba1d43780725a8a5afb16c1628d93d2e3"
sql = f"""-- reg_51 (27/12/2026, lệnh Founder 18 mục B, tin {ORDER}): lô bổ sung EPS {B}.
-- 1 dòng: NVL CORP_EPS_BASIC 9T/2026 = 1.245 VND/cp, tái lập từ TM 29(a) trang PDF 80 của doc 8 (SHA-256 cc2dcc03…):
--   2.988.780.736.353 / 2.401.260.150 = 1.244,67 → 1.245; vốn tăng là phát hành mới (Founder xác nhận trong lệnh 18), không điều chỉnh hồi tố.
-- PNJ 2 dòng EPS (lô PNJ_FS_Q3_2026_HOSE_v002) không tái lập được nên giữ HOLD, không đưa vào lô (lý do ở báo cáo bước 18).
-- Dòng HOLD cũ NVL_FS_Q3_2026_HOSE_v001-11/-12 giữ nguyên trong stage. Doc 8 đã 'applied' nên không đổi trạng thái tài liệu.
-- Đăng ký lô (mã băm bản 2), gắn doc 8. Không duyệt, không áp. W1: 268 -> 269. B35-07 giữ nguyên.
-- Quay lại: 20261227_reg_51_eps_supplement_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows_text text := $rows${t}$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; v jsonb; d text; dd lib_fs_documents;
  anchor text := $a$and action = 'stage_corp_w1_source_series')) = 268,$a$;
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then raise exception 'reg_51: tệp dòng trích khác bản đã commit, dừng'; end if;
  select * into dd from lib_fs_documents where doc_id = 8;
  if not found or dd.pdf_sha256 <> '{NVL_SHA}' or dd.ticker <> 'NVL' or dd.hose_news_id <> 2510488 then raise exception 'reg_51: doc 8 không đúng bản NVL, dừng'; end if;
  if (select verification from lib_entities where entity_id = 'ENT_NVL') <> 'source_checked' then raise exception 'reg_51: ENT_NVL chưa xác minh, dừng'; end if;
  if exists (select 1 from lib_write_batches where batch_key = '{B}') then raise exception 'reg_51: lô {B} đã có, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> 'NVL' or e->>'source_vintage' <> '{B}' or e->>'metric_id' <> 'CORP_EPS_BASIC') then raise exception 'reg_51: dòng sai mã, lô hoặc chỉ tiêu, dừng'; end if;
  if (select count(*) from lib_observations_stage where stage_batch = 'NVL_FS_Q3_2026_HOSE_v001' and metric_id = 'CORP_EPS_BASIC') <> 2 then raise exception 'reg_51: dòng EPS NVL cũ trong stage không đủ 2, dừng'; end if;
  v := lib_registry_validate_obs(rows->0);
  if v->>'status' <> 'valid' then raise exception 'reg_51: dòng EPS NVL không hợp lệ: %', v; end if;

  res := lib_registry_stage_batch('{B}', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> 1 then raise exception 'reg_51: stage không đủ 1 dòng: %', res; end if;
  reg := lib_write_batch_register('{B}', 'Lô bổ sung EPS lệnh 18: NVL 9T/2026 tái lập từ TM 29(a) doc 8 (HOSE tin 2510488)', 8);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_51: không thấy đúng một mốc W1 268, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 269,$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_eps_supplement', null, jsonb_build_object('w1_stage_outside_registered', 268),
    jsonb_build_object('w1_stage_outside_registered', 269, 'doc_id', 8, 'rows_file_sha256', '{h}', 'validate', v, 'stage_result', res, 'register', reg,
      'reproduction', jsonb_build_object('numerator_vnd', 2988780736353, 'weighted_shares', 2401260150, 'eps_exact', 1244.67, 'eps_reported', 1245, 'note', 'TM 29(a) trang PDF 80'),
      'pnj_not_included', 'PNJ_FS_Q3_2026_HOSE_v002 EPS Q và YTD giữ HOLD: BCTC quý không có thuyết minh EPS, mẫu số suy ra không khớp số cổ phiếu sau thưởng hay bình quân theo thời gian',
      'founder_ref', '{ORDER}'));
end $do$;
"""
down = f"""-- Hoàn tác reg_51: chỉ khi lô {B} chưa duyệt/áp. Xóa bản đăng ký lô và đúng 1 dòng stage, W1 về 268. Doc 8 và kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 269,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = '{B}' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_51_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = '{B}';
  delete from lib_observations_stage where stage_batch = '{B}' and created_by = 'stage:{B}';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'reg_51_down: xóa % dòng, dự kiến 1, dừng', n; end if;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_51_down: không thấy mốc W1 269, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 268,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_eps_supplement_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 268));
end $do$;
"""
base = root / "supabase/migrations/20261227_reg_51_eps_supplement_stage"
open(f"{base}.sql", "w").write(sql); open(f"{base}_down.sql", "w").write(down)
print(51, B, 1, h)
