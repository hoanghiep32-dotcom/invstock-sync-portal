# Lệnh 16 (27/12/2026): sinh reg_45 (NVL) và reg_46 (FPT): ghi số trang tài liệu, xác minh thực thể từ chính BCTC, đưa lô vào stage,
# đăng ký lô (mã băm bản 2). Không duyệt, không áp, không đặt dòng ưu tiên. Chạy: python3 gen_reg45_46_nvl_fpt_stage.py <repo>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1])
FOUNDER = {"by": "Founder", "at": "2026-12-27T09:07:29Z", "message_ref": "cmsg_016tfZrLx9ezjKtULUQ4yNeuWRNbpU9JYWq27rhejt6MZn",
           "text": "Lệnh 16 mục 2: Xác minh ENT_NVL và ENT_FPT từ chính BCTC (tên pháp lý, năm tài chính, sàn); ghi bằng chứng (trang, thuyết minh) như ENT_PNJ."}
CASES = [
 dict(n=45, tk="NVL", w_old=162, w_new=189, doc=8, news=2510488, pages=94, sha="cc2dcc034e68f707bbe519d24736aa4ba1d43780725a8a5afb16c1628d93d2e3",
      rows="docs/registry/2026-12-27_NVL_FS_Q3_2026_HOSE_ROWS_v001.json", B="NVL_FS_Q3_2026_HOSE_v001", hose_id=2219,
      legal="Công ty Cổ phần Tập đoàn Đầu tư Địa ốc No Va",
      fy_loc="Trang PDF 21 (trang in 15), thuyết minh 2.2 Năm tài chính: \"Năm tài chính của Tập đoàn bắt đầu từ ngày 1 tháng 1 đến ngày 31 tháng 12.\"",
      id_loc="Trang PDF 16 (trang in 10), thuyết minh 1 Đặc điểm hoạt động: Công ty Cổ phần Tập đoàn Đầu tư Địa ốc No Va, GCN ĐKDN 0301444753 (thay đổi lần 77 ngày 28/10/2026); trang PDF 7 thông tin về doanh nghiệp",
      ex_loc="Trang PDF 16 (trang in 10), thuyết minh 1: cổ phiếu chính thức giao dịch tại Sở Giao dịch Chứng khoán TP.HCM từ 28/12/2016, mã NVL, Quyết định 500/QĐ-SGDHCM ngày 19/12/2016",
      cal={"check": "B02a trang PDF 12-13: cột Quý 3/2026 và Kỳ kế toán kết thúc ngày 30/09/2026 (9 tháng)", "Q3_2026_parent": 1118731451578, "YTD_9M_2026_parent": 2988780736353},
      method="Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 16 (tên pháp nhân, GCN ĐKDN, mã NVL, niêm yết HOSE), trang 21 (TM 2.2 năm tài chính); đối chiếu danh mục HOSE.",
      note="Tên pháp nhân trong sổ thực thể giữ nguyên (trùng tên trong báo cáo)."),
 dict(n=46, tk="FPT", w_old=189, w_new=216, doc=9, news=2508914, pages=54, sha="e32a7edba4e40fd08af58587abaf8b95c9c7b70cd120c14e5f33b6153b1c9e14",
      rows="docs/registry/2026-12-27_FPT_FS_Q3_2026_HOSE_ROWS_v001.json", B="FPT_FS_Q3_2026_HOSE_v001", hose_id=2129,
      legal="Công ty Cổ phần FPT",
      fy_loc="Trang PDF 15 (trang in 14), thuyết minh 2 Cơ sở lập BCTC hợp nhất và năm tài chính: \"Năm tài chính của Tập đoàn bắt đầu từ ngày 01 tháng 01 và kết thúc vào ngày 31 tháng 12.\" (cùng đoạn ghi nhầm \"kỳ 6 tháng\" cho kỳ 01/01-30/09/2026; tiêu đề các báo cáo ghi đúng 01/01-30/09/2026)",
      id_loc="Trang PDF 12 (trang in 11), thuyết minh 1 Thông tin khái quát: Công ty Cổ phần FPT, GCN ĐKDN 0101248141 (thay đổi lần 62 ngày 20/10/2026, vốn điều lệ 18.857.276.480.000 VND)",
      ex_loc="Trang PDF 12 (trang in 11), thuyết minh 1: từ tháng 12/2006 cổ phiếu niêm yết trên Sở Giao dịch Chứng khoán TP.HCM, mã giao dịch FPT",
      cal={"check": "B02a trang PDF 7: cột Quý III năm 2026 và Lũy kế năm 2026; B03a cột Từ ngày 01/01/2026 đến ngày 30/09/2026", "Q3_2026_parent": 2723122579228, "YTD_9M_2026_parent": 7778081180761},
      method="Đọc trực tiếp ảnh trang PDF bản lưu (SHA-256 khớp sổ tài liệu): trang 12 (tên pháp nhân, GCN ĐKDN, mã FPT, niêm yết HOSE), trang 15 (TM 2 năm tài chính); đối chiếu danh mục HOSE.",
      note="Từ 01/01/2026 FPT thôi hợp nhất FTEL (TM 1 trang PDF 14); không ảnh hưởng thực thể ENT_FPT, chỉ ảnh hưởng phạm vi hợp nhất của số liệu."),
]
out = []
for c in CASES:
    rows = json.load(open(root / c["rows"])); t = json.dumps(rows, ensure_ascii=False)
    assert "$rows$" not in t and "$ev$" not in t
    h = hashlib.sha256(t.encode()).hexdigest(); n = len(rows); B = c["B"]; tk = c["tk"]; doc = c["doc"]
    ev = {"annual_period": {"pdf_sha256": c["sha"], "fs_doc_id": doc, "document": f"BCTC hợp nhất quý III/2026 {tk} (VAS, Mẫu B09a-DN/HN), bản HOSE tin {c['news']}",
                             "locator": c["fy_loc"], "read_by": "Core (Claude) đọc ảnh trang bản lưu fs-documents 27/12/2026"},
          "identity": {"locator": c["id_loc"], "hose_news_id": c["news"]},
          "exchange": {"locator": c["ex_loc"], "urls": [f"https://api.hsx.vn/m/api/v1/1/mediafiles/5/{c['hose_id']}?pageIndex=1&pageSize=50&year=2026"]},
          "calendar_consistency_vnd": c["cal"]}
    claimed = {"legal_name": c["legal"], "ticker": tk, "exchange": "HOSE", "fiscal_year_end": "12-31", "fiscal_period": ["01-01", "12-31"]}
    check = {"checked_by": "Core (Claude)", "checked_at": "2026-12-27", "scope": f"Chỉ ENT_{tk}. Không đổi tên, năm tài chính hay trường khác; không đổi cổng nhập, ưu tiên, Registry chỉ tiêu.",
             "method": c["method"], "note": c["note"]}
    J = lambda o: json.dumps(o, ensure_ascii=False)
    sql = f"""-- reg_{c['n']} (27/12/2026, lệnh Founder 16, tin {FOUNDER['message_ref']}): BCTC hợp nhất quý III/2026 của {tk},
-- bản HOSE tin {c['news']} (máy chủ tự tải qua fs-fetch, kho fs-documents doc_id {doc}, SHA-256 {c['sha'][:8]}…, {c['pages']} trang, bản quét).
-- 1) Sổ tài liệu doc {doc}: ghi số trang {c['pages']} qua lib_fs_set_pages (SHA phải khớp, không ghi đè).
-- 2) Xác minh ENT_{tk} từ chính BCTC qua lib_entity_verify (như ENT_PNJ). Không đổi trường khác, không đổi thực thể khác.
-- 3) {n} dòng trích cho 20 mã CORP active của v006 ({c['rows']}, sinh bởi scripts/registry/gen_{tk.lower()}_fs_q3_2026_hose.py)
--    vào stage, lô {B}. Mỗi dòng ghi trang PDF, mã số chỉ tiêu, tên dòng. Không ghi kho chính, không đổi cờ ưu tiên, Registry hay dữ liệu MBB/TCB/PNJ.
-- 4) Doc {doc} status 'staged'; đăng ký lô (mã băm bản 2). Không duyệt, không áp.
-- 5) Tự kiểm W1 INVARIANTS: stage ngoài lô đã đăng ký {c['w_old']} -> {c['w_new']}. B35-07 giữ nguyên (kho chính không đổi).
-- Quay lại: 20261227_reg_{c['n']}_{tk.lower()}_fs_q3_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows_text text := $rows${t}$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; ver jsonb; d text; n_valid int; n_hold int; dd lib_fs_documents;
  anchor text := $a$and action = 'stage_corp_w1_source_series')) = {c['w_old']},$a$;
  doc_sha constant text := '{c['sha']}';
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then raise exception 'reg_{c['n']}: tệp dòng trích khác bản đã commit, dừng'; end if;
  select * into dd from lib_fs_documents where doc_id = {doc};
  if not found or dd.pdf_sha256 <> doc_sha or dd.ticker <> '{tk}' or dd.hose_news_id <> {c['news']} or dd.period_label <> 'Q3/2026' then
    raise exception 'reg_{c['n']}: doc {doc} không đúng bản {tk} Q3/2026 HOSE {c['news']}, dừng'; end if;
  if dd.pdf_pages is null then perform lib_fs_set_pages({doc}, doc_sha, {c['pages']}, 'claude_session'); end if;
  if (select pdf_pages from lib_fs_documents where doc_id = {doc}) <> {c['pages']} then raise exception 'reg_{c['n']}: số trang doc {doc} khác {c['pages']}, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where not exists (select 1 from lib_metric_defs m where m.metric_id = e->>'metric_id' and m.status = 'active' and m.sector = 'cross')) then
    raise exception 'reg_{c['n']}: có dòng ngoài 20 mã CORP active, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> '{tk}' or e->>'source_vintage' <> '{B}') then raise exception 'reg_{c['n']}: dòng sai mã hoặc lô, dừng'; end if;
  if exists (select 1 from lib_write_batches where batch_key = '{B}') then raise exception 'reg_{c['n']}: lô {B} đã có, dừng'; end if;

  if coalesce(dd.pdf_url, '') = '' then raise exception 'reg_{c['n']}: doc {doc} thiếu pdf_url, dừng'; end if;
  ver := lib_entity_verify('ENT_{tk}', $ev${J(claimed)}$ev$::jsonb, jsonb_set($ev${J(ev)}$ev$::jsonb, '{{annual_period,url}}', to_jsonb(dd.pdf_url)), null, null, $ev${J(check)}$ev$::jsonb, $ev${J(FOUNDER)}$ev$::jsonb);
  if ver->>'status' <> 'source_checked' then raise exception 'reg_{c['n']}: xác minh ENT_{tk} không đạt: %', ver; end if;

  if exists (select 1 from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'reject') then raise exception 'reg_{c['n']}: có dòng bị bộ kiểm từ chối, dừng'; end if;
  select count(*) filter (where s = 'valid'), count(*) filter (where s = 'hold') into n_valid, n_hold
    from (select lib_registry_validate_obs(e)->>'status' s from jsonb_array_elements(rows) e) x;

  res := lib_registry_stage_batch('{B}', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> {n} then raise exception 'reg_{c['n']}: stage không đủ {n} dòng: %', res; end if;
  update lib_fs_documents set status = 'staged', stage_batch_key = '{B}' where doc_id = {doc};
  reg := lib_write_batch_register('{B}', 'HOSE tin {c['news']}, BCTC hợp nhất Q3/2026 {tk} (fs-fetch, doc {doc})', {doc});

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_{c['n']}: không thấy đúng một mốc W1 {c['w_old']}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {c['w_new']},$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', {c['w_old']}),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', {c['w_new']}, 'doc_id', {doc}, 'pdf_sha256', doc_sha, 'rows_file_sha256', '{h}',
      'valid_at_stage', n_valid, 'hold_at_stage', n_hold, 'entity_verify', ver, 'stage_result', res, 'register', reg, 'founder_ref', '{FOUNDER['message_ref']}'));
end $do$;
"""
    (root / f"supabase/migrations/20261227_reg_{c['n']}_{tk.lower()}_fs_q3_stage.sql").write_text(sql, encoding="utf-8")
    down = f"""-- Hoàn tác reg_{c['n']}: chỉ khi lô {B} chưa duyệt/áp. Xóa bản đăng ký lô và đúng {n} dòng stage, trả doc {doc} về 'fetched',
-- W1 về {c['w_old']}. Thu hồi xác minh ENT_{tk} bằng phiên bản mới (như reg_32_down). Số trang doc {doc} giữ (ghi một lần, khớp SHA). Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {c['w_new']},$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = '{B}' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_{c['n']}_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = '{B}';
  delete from lib_observations_stage where stage_batch = '{B}' and created_by = 'stage:{B}';
  get diagnostics n = row_count;
  if n <> {n} then raise exception 'reg_{c['n']}_down: xóa % dòng, dự kiến {n}, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = {doc};
  perform lib_entity_verification_revoke('ENT_{tk}', 'hoàn tác reg_{c['n']}', '{{"by":"reg_{c['n']}_down"}}'::jsonb);
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_{c['n']}_down: không thấy mốc W1 {c['w_new']}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {c['w_old']},$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', {c['w_old']}, 'entity', 'ENT_{tk} unverified'));
end $do$;
"""
    (root / f"supabase/migrations/20261227_reg_{c['n']}_{tk.lower()}_fs_q3_stage_down.sql").write_text(down, encoding="utf-8")
    print(c["n"], tk, n, h)
