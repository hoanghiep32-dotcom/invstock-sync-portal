# Bước 11 (24/12/2026): sinh migration reg_40
#  (1) lưu gói BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 thành quy tắc phạm vi ở trạng thái chờ (STAGE_SCOPE_RULES_ONLY, không đổi Registry);
#  (2) đưa lô TCB_FS_Q3_2026_HOSE_SCOPE_v001 (9 dòng, mã băm bản 2) vào stage và đăng ký lô với doc 6. Không duyệt, không áp.
# Chạy: python3 gen_reg40_tcb_scope_stage.py <repo> <w1_old> <w1_new>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1]); w_old, w_new = int(sys.argv[2]), int(sys.argv[3])
inp = root / "docs/registry/inputs"
rules_b = (inp / "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223.json").read_bytes()
man_b = (inp / "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223_MANIFEST.json").read_bytes()
RULES_SHA = "0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38"
MD_SHA = "7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025"
PARENT = "6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa"
assert hashlib.sha256(rules_b).hexdigest() == RULES_SHA
man = json.loads(man_b); rules = json.loads(rules_b)
files = {f["role"]: f for f in man["files"]}
assert files["SCOPE_RULES"]["sha256"] == RULES_SHA and files["SCOPE_RULES"]["bytes"] == len(rules_b)
assert files["READER"]["sha256"] == MD_SHA == man["source_rules"]["sha256"] == rules["source_rules"]["sha256"]
assert man["predecessor"]["sha256"] == rules["predecessor"]["sha256"] == PARENT
assert man["allowed_action"] == rules["allowed_action"] == "STAGE_SCOPE_RULES_ONLY"
assert rules["activate_on_import"] is False and rules["registry_changes"] == [] and rules["observations"] == []
assert man["metric_count"] == rules["metric_count"] == len(rules["metrics"]) == 15
rules_t = rules_b.decode("utf-8"); man_t = man_b.decode("utf-8")
MAN_SHA = hashlib.sha256(man_b).hexdigest()
rows = json.load(open(root / "docs/registry/2026-12-24_TCB_FS_Q3_2026_HOSE_SCOPE_ROWS_v001.json"))
t = json.dumps(rows, ensure_ascii=False)
for s in (t, rules_t, man_t):
    assert "$rows$" not in s and "$rules$" not in s and "$man$" not in s
h = hashlib.sha256(t.encode()).hexdigest()
n = len(rows); B = "TCB_FS_Q3_2026_HOSE_SCOPE_v001"; PKG = "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001"
FREF = "cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj"
sql = f"""-- reg_40 (24/12/2026, lệnh Founder bước 11, tin {FREF}).
-- 1) Gói quy tắc {PKG} (Cloud 2/00_DATA_INTERFACE; JSON sha {RULES_SHA[:8]}…, MANIFEST sha {MAN_SHA[:8]}…, bản đọc .md sha {MD_SHA[:8]}…,
--    bản cha Registry v005 {PARENT[:8]}…) lưu vào bảng mới lib_registry_scope_rules ở trạng thái 'staged', đúng allowed_action STAGE_SCOPE_RULES_ONLY.
--    Không đổi Registry, không bật chỉ tiêu nào, không đổi quy tắc kiểm. Nội dung .md (có đường dẫn nội bộ) không đưa vào repo, chỉ lưu mã băm.
-- 2) Lô {B}: {n} dòng TCB tại 30/09/2026 từ BCTC hợp nhất Q3/2026 bản HOSE (doc 6, SHA-256 fd82d64d…):
--    BANK_LOANS_RESEARCH 813.733,754 tỷ (TM 9.1 tổng nhóm 1–5, OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK), BANK_GROUP2..5_AMT,
--    BANK_NPL_RESEARCH, BANK_GROUP2_RESEARCH, BANK_CASA (hẹp), BANK_COVERAGE_RESEARCH (CALCULATED_MATCHED, tử số 11.826.204 triệu).
--    Trang HOSE: TM 9.1 = PDF 47, TM 10 = PDF 49, TM 18 = PDF 58 (bản Techcombank tự đăng: 45, 47, 56).
--    Tệp dòng: docs/registry/2026-12-24_TCB_FS_Q3_2026_HOSE_SCOPE_ROWS_v001.json (scripts/registry/gen_tcb_fs_q3_2026_hose_scope_v001.py).
--    Chỉ stage + đăng ký lô (mã băm bản 2). Không duyệt, không áp, không ghi kho chính. BANK_LLR giữ nguyên. Không chạm MBB.
-- Tự kiểm W1 INVARIANTS {w_old} -> {w_new}. Quay lại: 20261224_reg_40_tcb_scope_rules_stage_down.sql.
set search_path = invstock, public, extensions;
create table if not exists lib_registry_scope_rules (
  scope_rules_id bigserial primary key,
  package_id text not null,
  version int not null,
  status text not null default 'staged' check (status in ('staged', 'superseded')),
  allowed_action text not null check (allowed_action = 'STAGE_SCOPE_RULES_ONLY'),
  rules_sha256 text not null check (rules_sha256 ~ '^[0-9a-f]{{64}}$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{{64}}$'),
  reader_md_sha256 text not null check (reader_md_sha256 ~ '^[0-9a-f]{{64}}$'),
  parent_registry_version int not null,
  parent_registry_sha256 text not null,
  metric_count int not null,
  metric_ids text[] not null,
  rules jsonb not null,
  manifest jsonb not null,
  source_note text,
  created_at timestamptz not null default now(),
  unique (package_id, rules_sha256)
);
create unique index if not exists lib_registry_scope_rules_one_live_version on lib_registry_scope_rules (package_id, version) where status <> 'superseded';
alter table lib_registry_scope_rules enable row level security;
revoke all on lib_registry_scope_rules from anon, authenticated;
grant select, insert, update on lib_registry_scope_rules to service_role;
grant usage, select on sequence lib_registry_scope_rules_scope_rules_id_seq to service_role;
do $do$
declare
  rules_text text := $rules${rules_t}$rules$;
  man_text text := $man${man_t}$man$;
  rows_text text := $rows${t}$rows$;
  rules jsonb := rules_text::jsonb; man jsonb := man_text::jsonb; rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; d text; n_valid int; v jsonb; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_old},$a$;
  importable text[];
begin
  if encode(digest(convert_to(rules_text,'UTF8'),'sha256'),'hex') <> '{RULES_SHA}' then raise exception 'reg_40: JSON quy tắc khác mã băm, dừng'; end if;
  if encode(digest(convert_to(man_text,'UTF8'),'sha256'),'hex') <> '{MAN_SHA}' then raise exception 'reg_40: MANIFEST khác mã băm, dừng'; end if;
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '{h}' then raise exception 'reg_40: tệp dòng khác bản đã commit, dừng'; end if;
  if not exists (select 1 from lib_registry_exports where version = 5 and approval_status = 'approved' and sha256 = '{PARENT}') then
    raise exception 'reg_40: bản cha v005 không khớp bản đã duyệt, HOLD'; end if;
  if rules->>'allowed_action' <> 'STAGE_SCOPE_RULES_ONLY' or (rules->>'activate_on_import')::boolean or jsonb_array_length(rules->'registry_changes') <> 0 then
    raise exception 'reg_40: gói đòi hơn STAGE_SCOPE_RULES_ONLY, HOLD'; end if;
  if exists (select 1 from lib_registry_scope_rules where package_id = '{PKG}' and version = 1 and rules_sha256 <> '{RULES_SHA}' and status <> 'superseded') then
    raise exception 'reg_40: cùng phiên bản khác mã băm, HOLD'; end if;
  if (select pdf_sha256 from lib_fs_documents where doc_id = 6) <> 'fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199' then raise exception 'reg_40: doc 6 khác mã băm, dừng'; end if;
  select array_agg(e->>'metric_id') into importable from lib_registry_exports x, jsonb_array_elements(x.body->'import_scope'->'importable') e
   where x.version = 5 and x.approval_status = 'approved' and not coalesce((e->>'hold_only')::boolean, false);
  if exists (select 1 from jsonb_array_elements(rows) e where not (e->>'metric_id' = any (importable))) then raise exception 'reg_40: có dòng ngoài mã nhập được của v005, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> 'TCB') then raise exception 'reg_40: có dòng ngoài TCB, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'metric_id' = 'BANK_LLR') then raise exception 'reg_40: lô không được chứa BANK_LLR, dừng'; end if;
  for v in select lib_registry_validate_obs(e) from jsonb_array_elements(rows) e loop
    if v->>'status' <> 'valid' then raise exception 'reg_40: có dòng không hợp lệ ở bộ kiểm v005: %', v; end if;
  end loop;
  n_valid := jsonb_array_length(rows);

  insert into lib_registry_scope_rules (package_id, version, status, allowed_action, rules_sha256, manifest_sha256, reader_md_sha256,
      parent_registry_version, parent_registry_sha256, metric_count, metric_ids, rules, manifest, source_note)
  values ('{PKG}', 1, 'staged', 'STAGE_SCOPE_RULES_ONLY', '{RULES_SHA}', '{MAN_SHA}', '{MD_SHA}', 5, '{PARENT}',
      (rules->>'metric_count')::int, array(select m->>'metric_id' from jsonb_array_elements(rules->'metrics') m), rules, man,
      'Cloud 2/00_DATA_INTERFACE, Research 23/12/2026; lưu theo lệnh Founder bước 11 ({FREF}). Chưa có hiệu lực nào ngoài đối chiếu.')
  on conflict (package_id, rules_sha256) do nothing;

  res := lib_registry_stage_batch('{B}', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> {n} then raise exception 'reg_40: stage không đủ {n} dòng: %', res; end if;
  reg := lib_write_batch_register('{B}', 'HOSE tin 2505924, BCTC hợp nhất Q3/2026 TCB (doc 6), TM 9.1/10/18 theo quy tắc {PKG}', 6);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_40: không thấy đúng một mốc W1 {w_old}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_new},$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('scope_rules', '{PKG}', 'stage_scope_rules', null, null,
    jsonb_build_object('status', 'staged', 'rules_sha256', '{RULES_SHA}', 'manifest_sha256', '{MAN_SHA}', 'reader_md_sha256', '{MD_SHA}',
      'parent_registry', jsonb_build_object('version', 5, 'sha256', '{PARENT}'), 'registry_changed', false, 'founder_ref', '{FREF}'));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', {w_old}),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', {w_new}, 'doc_id', 6, 'pdf_sha256', 'fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199',
      'rows_file_sha256', '{h}', 'valid_at_stage', n_valid, 'stage_result', res, 'register', reg, 'scope_rules', '{PKG}', 'founder_ref', '{FREF}'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
"""
(root / "supabase/migrations/20261224_reg_40_tcb_scope_rules_stage.sql").write_text(sql, encoding="utf-8")
down = f"""-- Hoàn tác reg_40: chỉ khi lô {B} chưa duyệt/áp. Xóa bản đăng ký và đúng {n} dòng stage của lô, xóa bản ghi quy tắc phạm vi đang chờ,
-- W1 về {w_old}. Kho chính, Registry, MBB không bị chạm. Bảng lib_registry_scope_rules được bỏ nếu không còn dòng.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = {w_new},$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = '{B}' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_40_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = '{B}';
  delete from lib_observations_stage where stage_batch = '{B}' and created_by = 'stage:{B}';
  get diagnostics n = row_count;
  if n <> {n} then raise exception 'reg_40_down: xóa % dòng, dự kiến {n}, dừng', n; end if;
  delete from lib_registry_scope_rules where package_id = '{PKG}' and rules_sha256 = '{RULES_SHA}' and status = 'staged';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_40_down: không thấy mốc W1 {w_new}, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = {w_old},$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', '{B}', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', {w_old}, 'scope_rules_removed', '{PKG}'));
  if not exists (select 1 from lib_registry_scope_rules) then drop table lib_registry_scope_rules; end if;
end $do$;
"""
(root / "supabase/migrations/20261224_reg_40_tcb_scope_rules_stage_down.sql").write_text(down, encoding="utf-8")
print(n, h, MAN_SHA)
