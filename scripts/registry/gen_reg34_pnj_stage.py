# Bước 9: sinh migration reg_34 đưa lô PNJ_FS_Q3_2026_HOSE_v001 vào stage và đăng ký lô (mã băm bản 2). Chạy: python3 gen_reg34_pnj_stage.py <repo> <w1_old> <w1_new>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1]); w_old, w_new = int(sys.argv[2]), int(sys.argv[3])
rows = json.load(open(root / "docs/registry/2026-12-23_PNJ_FS_Q3_2026_HOSE_ROWS_v001.json"))
t = json.dumps(rows, ensure_ascii=False)
assert "$rows$" not in t
h = hashlib.sha256(t.encode()).hexdigest()
n = len(rows)
sql = f"""-- reg_34 (23/12/2026, lệnh Founder bước 9 mục 5, tin cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ): BCTC hợp nhất quý III/2026 của PNJ,
-- bản HOSE tin 2510173 (máy chủ tự tải qua fs-fetch, kho fs-documents doc_id 7, SHA-256 a7e4de5b…143f, 34 trang, bản quét).
-- 1) {n} dòng trích cho 19 mã bật trong v006 (docs/registry/2026-12-23_PNJ_FS_Q3_2026_HOSE_ROWS_v001.json, sinh bởi
--    scripts/registry/gen_pnj_fs_q3_2026_hose.py) vào stage, lô PNJ_FS_Q3_2026_HOSE_v001. Mỗi dòng ghi trang PDF, mã dòng và tên dòng.
--    CORP_BORROWINGS_TOTAL giữ nháp, không trích. Không ghi kho chính, không đổi cờ ưu tiên, không đổi Registry hay thực thể.
-- 2) Sổ tài liệu doc 7: status 'staged', stage_batch_key.
-- 3) Đăng ký lô ghi (mã băm bản 2). Không duyệt, không áp.
-- 4) Tự kiểm W1 INVARIANTS: stage ngoài lô đã đăng ký {w_old} -> {w_new}. B35-07 giữ nguyên (kho chính không đổi).
-- Quay lại: 20261223_reg_34_pnj_fs_q3_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows_text text := $rows${t}$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; d text; n_valid int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_old},$a$;
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then
    raise exception 'reg_34: tệp dòng trích khác bản đã commit, dừng'; end if;
  if (select pdf_sha256 from lib_fs_documents where doc_id = 7) <> 'a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f' then
    raise exception 'reg_34: doc 7 khác mã băm, dừng'; end if;
  if not exists (select 1 from lib_registry_exports where version = 6 and body->'proposal'->>'proposal_id' = 'REGISTRY_v006_PROPOSAL_PNJ_v001') then
    raise exception 'reg_34: chưa có v006 từ đề xuất PNJ, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'metric_id' = 'CORP_BORROWINGS_TOTAL'
             or not (e->>'metric_id' = any (coalesce((select activate_ids from lib_registry_proposals where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v001'), '{{}}'::text[])))) then
    raise exception 'reg_34: có dòng ngoài 19 mã bật của v006, dừng'; end if;
  select count(*) into n_valid from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'valid';
  if exists (select 1 from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'reject') then
    raise exception 'reg_34: có dòng bị bộ kiểm từ chối, dừng'; end if;

  res := lib_registry_stage_batch('PNJ_FS_Q3_2026_HOSE_v001', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> {n} then raise exception 'reg_34: stage không đủ {n} dòng: %', res; end if;
  update lib_fs_documents set status = 'staged', stage_batch_key = 'PNJ_FS_Q3_2026_HOSE_v001' where doc_id = 7;
  reg := lib_write_batch_register('PNJ_FS_Q3_2026_HOSE_v001', 'HOSE tin 2510173, BCTC hợp nhất Q3/2026 PNJ (fs-fetch, doc 7)', 7);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_34: không thấy đúng một mốc W1 {w_old}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_new},$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'PNJ_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', {w_old}),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', {w_new}, 'doc_id', 7, 'pdf_sha256', 'a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f',
      'rows_file_sha256', '{h}', 'valid_at_stage', n_valid, 'stage_result', res, 'register', reg));
end $do$;
"""
(root / "supabase/migrations/20261223_reg_34_pnj_fs_q3_stage.sql").write_text(sql, encoding="utf-8")
down = f"""-- Hoàn tác reg_34: chỉ khi lô PNJ_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng {n} dòng stage,
-- trả doc 7 về 'fetched', W1 về {w_old}. Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_new},$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then
    raise exception 'reg_34_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'PNJ_FS_Q3_2026_HOSE_v001' and created_by = 'stage:PNJ_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> {n} then raise exception 'reg_34_down: xóa % dòng, dự kiến {n}, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 7;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_34_down: không thấy mốc W1 {w_new}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_old},$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'PNJ_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', {w_old}));
end $do$;
"""
(root / "supabase/migrations/20261223_reg_34_pnj_fs_q3_stage_down.sql").write_text(down, encoding="utf-8")
print(n, h)
