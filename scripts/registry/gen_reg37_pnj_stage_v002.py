# Bổ sung bước 9 (24/12/2026): sinh migration reg_37 đưa lô PNJ_FS_Q3_2026_HOSE_v002 (27 dòng) vào stage, đăng ký lô (mã băm bản 2),
# đánh dấu lô v001 đã thay. Chạy: python3 gen_reg37_pnj_stage_v002.py <repo> <w1_old> <w1_new>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1]); w_old, w_new = int(sys.argv[2]), int(sys.argv[3])
rows = json.load(open(root / "docs/registry/2026-12-24_PNJ_FS_Q3_2026_HOSE_ROWS_v002.json"))
t = json.dumps(rows, ensure_ascii=False)
assert "$rows$" not in t
h = hashlib.sha256(t.encode()).hexdigest()
n = len(rows); B = "PNJ_FS_Q3_2026_HOSE_v002"; OLD = "PNJ_FS_Q3_2026_HOSE_v001"
sql = f"""-- reg_37 (24/12/2026, lệnh Founder bổ sung bước 9 mục 3-4, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuTMYVynpGE8BvQXBd5kVuBQ).
-- Lô {B}: {n} dòng = 26 dòng của lô {OLD} giữ nguyên nội dung (chỉ đổi định danh lô; biên gộp trỏ đầu vào sang dòng lô mới)
-- + 1 dòng CORP_BORROWINGS_TOTAL tại 30/09/2026, CALCULATED, nguồn 321, 330, 338, 343 trang PDF 5, 4.320.567.064.944 VND.
-- Tệp dòng: docs/registry/2026-12-24_PNJ_FS_Q3_2026_HOSE_ROWS_v002.json (scripts/registry/gen_pnj_fs_q3_2026_hose_v002.py).
-- Lô {OLD} chuyển 'superseded' (không duyệt, không xóa; 26 dòng stage của nó giữ nguyên). Doc 7 trỏ sang lô mới.
-- 2 dòng EPS vẫn HOLD. Không duyệt, không áp, không ghi kho chính. Tự kiểm W1 INVARIANTS {w_old} -> {w_new}.
-- Quay lại: 20261224_reg_37_pnj_fs_q3_stage_v002_down.sql.
set search_path = invstock, public, extensions;
alter table lib_write_batches add column if not exists superseded_by text, add column if not exists superseded_at timestamptz;
alter table lib_write_batches drop constraint if exists lib_write_batches_status_check;
alter table lib_write_batches add constraint lib_write_batches_status_check check (status = any (array['staged', 'approved', 'applied', 'rolled_back', 'superseded']));
alter table lib_write_batches drop constraint if exists lib_write_batches_check;
alter table lib_write_batches add constraint lib_write_batches_check check (status in ('staged', 'superseded') or (approved_sha256 is not null and approved_by is not null));
alter table lib_write_batches add constraint lib_write_batches_superseded_check check (status <> 'superseded' or (approved_at is null and applied_at is null and superseded_by is not null));
do $do$
declare
  rows_text text := $rows${t}$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; d text; n_valid int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_old},$a$;
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then raise exception 'reg_37: tệp dòng trích khác bản đã commit, dừng'; end if;
  if (select pdf_sha256 from lib_fs_documents where doc_id = 7) <> 'a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f' then raise exception 'reg_37: doc 7 khác mã băm, dừng'; end if;
  if not exists (select 1 from lib_registry_exports where version = 6 and approval_status = 'for_acceptance' and body->'proposal'->>'proposal_id' = 'REGISTRY_v006_PROPOSAL_PNJ_v002') then
    raise exception 'reg_37: chưa có v006 từ đề xuất v002, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where not (e->>'metric_id' = any (coalesce((select activate_ids from lib_registry_proposals where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v002'), '{{}}'::text[])))) then
    raise exception 'reg_37: có dòng ngoài 20 mã của v006, dừng'; end if;
  if (select status from lib_write_batches where batch_key = '{OLD}') <> 'staged' then raise exception 'reg_37: lô {OLD} không còn ở trạng thái chờ duyệt, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'reject') then raise exception 'reg_37: có dòng bị bộ kiểm từ chối, dừng'; end if;
  select count(*) into n_valid from jsonb_array_elements(rows) e where lib_registry_validate_obs(e)->>'status' = 'valid';

  res := lib_registry_stage_batch('{B}', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> {n} then raise exception 'reg_37: stage không đủ {n} dòng: %', res; end if;
  update lib_write_batches set status = 'superseded', superseded_by = '{B}', superseded_at = now() where batch_key = '{OLD}';
  update lib_fs_documents set status = 'staged', stage_batch_key = '{B}' where doc_id = 7;
  reg := lib_write_batch_register('{B}', 'HOSE tin 2510173, BCTC hợp nhất Q3/2026 PNJ (fs-fetch, doc 7); thay lô {OLD}', 7);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_37: không thấy đúng một mốc W1 {w_old}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_new},$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', {w_old}, 'superseded_batch', '{OLD}'),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', {w_new}, 'doc_id', 7, 'pdf_sha256', 'a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f',
      'rows_file_sha256', '{h}', 'valid_at_stage', n_valid, 'stage_result', res, 'register', reg, 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuTMYVynpGE8BvQXBd5kVuBQ'));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{OLD}', 'batch_superseded', null, jsonb_build_object('status', 'staged'), jsonb_build_object('status', 'superseded', 'by', '{B}'));
end $do$;
"""
(root / "supabase/migrations/20261224_reg_37_pnj_fs_q3_stage_v002.sql").write_text(sql, encoding="utf-8")
down = f"""-- Hoàn tác reg_37: chỉ khi lô {B} chưa duyệt/áp. Xóa bản đăng ký và đúng {n} dòng stage của lô {B}, trả lô {OLD} về 'staged',
-- doc 7 về lô {OLD}, W1 về {w_old}, ràng buộc trạng thái lô như cũ. Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_new},$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = '{B}' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_37_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = '{B}';
  delete from lib_observations_stage where stage_batch = '{B}' and created_by = 'stage:{B}';
  get diagnostics n = row_count;
  if n <> {n} then raise exception 'reg_37_down: xóa % dòng, dự kiến {n}, dừng', n; end if;
  update lib_write_batches set status = 'staged', superseded_by = null, superseded_at = null where batch_key = '{OLD}' and status = 'superseded';
  update lib_fs_documents set status = 'staged', stage_batch_key = '{OLD}' where doc_id = 7;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_37_down: không thấy mốc W1 {w_new}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_old},$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', {w_old}, 'restored_batch', '{OLD}'));
end $do$;
alter table lib_write_batches drop constraint if exists lib_write_batches_superseded_check;
alter table lib_write_batches drop constraint if exists lib_write_batches_check;
alter table lib_write_batches add constraint lib_write_batches_check check (status = 'staged' or (approved_sha256 is not null and approved_by is not null));
alter table lib_write_batches drop constraint if exists lib_write_batches_status_check;
alter table lib_write_batches add constraint lib_write_batches_status_check check (status = any (array['staged', 'approved', 'applied', 'rolled_back']));
alter table lib_write_batches drop column if exists superseded_by, drop column if exists superseded_at;
"""
(root / "supabase/migrations/20261224_reg_37_pnj_fs_q3_stage_v002_down.sql").write_text(down, encoding="utf-8")
print(n, h)
