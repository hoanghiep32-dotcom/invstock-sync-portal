-- reg_54 (28/12/2026, lệnh Founder 20, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuJTroDWCU7nSVQXTQwctSTE).
-- Nhận đề xuất Registry để Founder duyệt TỪNG MÃ. Chỉ nhận và ghi nhận quyết định; không đổi quy tắc, không đổi trạng thái mã,
-- không dựng hay xuất bản Registry mới, không ghi observations.
-- 1) lib_registry_proposals thêm cột: reader_text/reader_sha256 (tệp .md), intake (kết quả kiểm khi nhận), simulation (mô phỏng vùng thử).
-- 2) lib_registry_proposal_items: mỗi mã của đề xuất một dòng: hành động, quy tắc hiện có (chụp lúc nhận), quy tắc đề xuất,
--    các khóa khác nhau, quyết định của Founder (pending | approved | rejected).
-- 3) lib_registry_proposal_intake(meta, files): nhận nguyên văn ba tệp (manifest, JSON, .md) do lib-intel-drive đọc từ
--    Cloud 2/00_DATA_INTERFACE. Kiểm mã băm từng tệp = manifest = số Founder ghi trong lệnh; bản cha = bản Registry đang hiệu lực;
--    cờ chỉ-nhận; danh sách mã; quy tắc đổi đúng phạm vi khai báo. Lệch → HOLD (raise, không ghi gì). Cùng mã băm → NO_OP.
--    Trường status của từng metric trong JSON KHÔNG được dùng (giá trị lúc xuất v006); trạng thái lấy từ kho.
-- 4) lib_registry_proposal_item_decide: chỉ Founder; chỉ ghi quyết định + nhật ký. Áp vào Registry cần lệnh riêng.
-- 5) lib_registry_proposal_list: cho Admin (không trả thân JSON/nguồn, vì gói có đường dẫn bản lưu riêng của Research).
-- 6) run_registry_proposal_pull(package, expected): gọi lib-intel-drive (khóa lịch trong Vault) để đọc tệp và gọi intake.
-- Quay lại: 20261228_reg_54_registry_proposal_review_items_down.sql.
set search_path = invstock, public, extensions;

alter table lib_registry_log drop constraint if exists lib_registry_log_object_check;
alter table lib_registry_log add constraint lib_registry_log_object_check check (object in ('metric', 'alias', 'entity', 'export', 'observation', 'relation',
  'entity_relation', 'receipt', 'batch', 'rule', 'plan', 'test', 'proposal', 'proposal_item'));
alter table lib_registry_proposals add column if not exists reader_text text, add column if not exists reader_sha256 text,
  add column if not exists intake jsonb, add column if not exists simulation jsonb;

create table if not exists lib_registry_proposal_items (
  proposal_id text not null references lib_registry_proposals (proposal_id),
  metric_id text not null check (metric_id ~ '^[A-Z][A-Z0-9_]{2,60}$'),
  grp text,
  review_action text not null,
  new_code boolean not null default false,
  proposed_status text,
  name_vi text, unit text, definition text, reason text,
  current_status text,
  current_rule_version int,
  current_rule jsonb,
  proposed_rule jsonb not null,
  rule_diff jsonb not null default '[]'::jsonb,
  decision text not null default 'pending' check (decision in ('pending', 'approved', 'rejected')),
  decided_by uuid, decided_at timestamptz, decision_reason text,
  created_at timestamptz not null default now(),
  primary key (proposal_id, metric_id)
);
alter table lib_registry_proposal_items enable row level security;
revoke all on lib_registry_proposal_items from public, anon, authenticated;
grant select, insert, update on lib_registry_proposal_items to service_role;

-- Quy tắc đang hiệu lực của một mã ở dạng so được với typed_rule của gói.
create or replace function lib_registry_rule_typed(p_metric text) returns jsonb
language sql stable set search_path = invstock, public as $f$
  select jsonb_build_object('rule_version', r.rule_version, 'status', r.status,
    'allowed_period_types', to_jsonb(r.allowed_period_types), 'scope_allowed', to_jsonb(r.scope_allowed), 'allowed_nature', to_jsonb(r.allowed_nature),
    'sign', r.sign, 'dimensions', r.dimensions, 'calculated_requires_lineage', coalesce(r.calculated_requires_lineage, false),
    'nature_basis', r.nature_basis, 'excluded_periods', coalesce(r.excluded_periods, '[]'::jsonb))
  from lib_metric_rules r where r.metric_id = p_metric and r.status <> 'retired' order by r.rule_version desc limit 1
$f$;

create or replace function lib_registry_proposal_intake(p_meta jsonb, p_files jsonb) returns jsonb
language plpgsql security definer set search_path = invstock, public, extensions as $f$
declare
  pkg text := p_meta->>'package_id'; exp jsonb := coalesce(p_meta->'expected', '{}'::jsonb);
  mname text := p_meta->>'manifest_file'; mtext text; ptext text; rtext text; pname text; rname text;
  msha text; psha text; rsha text; m jsonb; p jsonb; f jsonb; prev lib_registry_exports; ex lib_registry_proposals;
  mt jsonb; cls jsonb; cur jsonb; tr jsonb; diff text[]; k text; act text; n_items int := 0; reasons text[] := '{}';
  keys constant text[] := array['allowed_period_types','scope_allowed','allowed_nature','sign','dimensions','calculated_requires_lineage','nature_basis','excluded_periods'];
  dstatus text; ids text[];
begin
  if pkg is null or pkg !~ '^REGISTRY_v\d{3}_PROPOSAL_[A-Z0-9_]+_v\d{3}$' then raise exception 'intake_hold:invalid_package_id'; end if;
  mtext := p_files->>mname;
  if mtext is null then raise exception 'intake_hold:manifest_missing'; end if;
  msha := encode(digest(convert_to(mtext, 'UTF8'), 'sha256'), 'hex');
  if msha is distinct from exp->>'manifest' then raise exception 'intake_hold:manifest_sha256_mismatch:%', msha; end if;
  m := mtext::jsonb;
  if m->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL_MANIFEST' or m->>'package_id' <> pkg or coalesce((m->>'approved')::boolean, true)
     or coalesce((m->>'activate_on_import')::boolean, true) or coalesce((m->>'production_import_allowed')::boolean, true)
     or coalesce((m->>'formula_exec_allowed')::boolean, true) or coalesce((m->>'publication_allowed')::boolean, true)
     or m->>'allowed_action' <> 'STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY' or jsonb_array_length(coalesce(m->'observations', '[]'::jsonb)) <> 0 then
    raise exception 'intake_hold:manifest_flags_or_kind'; end if;
  if jsonb_array_length(m->'files') <> 2 or (select count(*) from jsonb_array_elements(m->'files') x where x->>'role' = 'PROPOSAL') <> 1
     or (select count(*) from jsonb_array_elements(m->'files') x where x->>'role' = 'READER') <> 1 then raise exception 'intake_hold:manifest_files'; end if;
  for f in select * from jsonb_array_elements(m->'files') loop
    if p_files->>(f->>'file_name') is null then raise exception 'intake_hold:file_missing:%', f->>'file_name'; end if;
    if encode(digest(convert_to(p_files->>(f->>'file_name'), 'UTF8'), 'sha256'), 'hex') <> f->>'sha256'
       or octet_length(convert_to(p_files->>(f->>'file_name'), 'UTF8')) <> (f->>'bytes')::int then
      raise exception 'intake_hold:file_sha256_or_bytes_vs_manifest:%', f->>'file_name'; end if;
    if f->>'role' = 'PROPOSAL' then pname := f->>'file_name'; ptext := p_files->>pname; psha := f->>'sha256';
    else rname := f->>'file_name'; rtext := p_files->>rname; rsha := f->>'sha256'; end if;
  end loop;
  if psha is distinct from exp->>'proposal' or rsha is distinct from exp->>'reader' then raise exception 'intake_hold:file_sha256_vs_founder_order'; end if;

  -- bản cha: đúng bản Registry đang hiệu lực (mới nhất chưa bị thay)
  select * into prev from lib_registry_exports e where e.approval_status <> 'superseded' order by e.version desc limit 1;
  if prev.version is distinct from (m->'predecessor'->>'registry_version')::int or prev.sha256 is distinct from m->'predecessor'->>'sha256'
     or prev.bytes is distinct from (m->'predecessor'->>'bytes')::int or prev.sha256 is distinct from exp->>'predecessor_sha256'
     or (exp ? 'predecessor_export_id' and prev.export_id is distinct from (exp->>'predecessor_export_id')::int)
     or (m->>'target_registry_version')::int <> prev.version + 1 then
    raise exception 'intake_hold:predecessor_mismatch:v%/%', prev.version, prev.sha256; end if;

  p := ptext::jsonb;
  if p->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL' or p->>'proposal_id' <> pkg or p->'predecessor'->>'sha256' <> prev.sha256
     or (p->>'target_registry_version')::int <> prev.version + 1 or coalesce((p->'policy'->>'activate_on_import')::boolean, true)
     or coalesce((p->'policy'->>'approved')::boolean, true) or p->'changed_metric_ids' <> m->'changed_metric_ids' or p->'new_metric_ids' <> m->'new_metric_ids'
     or jsonb_array_length(coalesce(p->'observations', '[]'::jsonb)) <> 0 then raise exception 'intake_hold:proposal_header'; end if;
  if jsonb_array_length(p->'metrics') <> jsonb_array_length(p->'changed_metric_ids') + jsonb_array_length(p->'new_metric_ids')
     or (select count(distinct x->>'metric_id') from jsonb_array_elements(p->'metrics') x) <> jsonb_array_length(p->'metrics')
     or exists (select 1 from jsonb_array_elements(p->'metrics') x where not (p->'changed_metric_ids' ? (x->>'metric_id') or p->'new_metric_ids' ? (x->>'metric_id'))) then
    raise exception 'intake_hold:metric_list'; end if;
  if exists (select 1 from jsonb_array_elements_text(p->'proposed_active_ids') a where not (p->'changed_metric_ids' ? a)) then raise exception 'intake_hold:proposed_active_not_in_changed'; end if;

  select * into ex from lib_registry_proposals where proposal_id = pkg;
  if found then
    if ex.proposal_sha256 = psha and ex.manifest_sha256 = msha then return jsonb_build_object('status', 'no_op', 'proposal_id', pkg); end if;
    raise exception 'intake_hold:same_package_different_hash';
  end if;
  if exists (select 1 from lib_registry_proposals where target_version = prev.version + 1 and status in ('received', 'built')) then
    raise exception 'intake_hold:another_open_proposal_for_target'; end if;

  insert into lib_registry_proposals (proposal_id, proposal_sha256, manifest_sha256, source_file_name, parent_version, parent_sha256, target_version,
    body_text, body, manifest, activate_ids, held, rules_added, status, authorized_by, reader_text, reader_sha256, intake)
  values (pkg, psha, msha, pname, prev.version, prev.sha256, prev.version + 1, ptext, p, m,
    array(select jsonb_array_elements_text(p->'proposed_active_ids')),
    coalesce((select jsonb_agg(jsonb_build_object('metric_id', h, 'reason', 'unchanged_hold')) from jsonb_array_elements_text(p->'unchanged_hold') h), '[]'::jsonb),
    '{}', 'received', coalesce(exp->'authorized_by', '{}'::jsonb), rtext, rsha, '{}'::jsonb);

  for mt in select * from jsonb_array_elements(p->'metrics') loop
    k := mt->>'metric_id'; tr := mt->'typed_rule'; act := coalesce(tr->>'action', mt->>'review_action');
    select x into cls from jsonb_array_elements(p->'classification') x where x->>'metric_id' = k limit 1;
    select d.status into dstatus from lib_metric_defs d where d.metric_id = k;
    cur := lib_registry_rule_typed(k);
    diff := '{}';
    if cur is not null then
      select coalesce(array_agg(kk order by kk), '{}') into diff from unnest(keys) kk where (tr->kk) is distinct from (cur->kk);
    end if;
    if p->'new_metric_ids' ? k then
      if dstatus is not null or cur is not null or exists (select 1 from lib_metric_aliases a where a.target_metric_id = k) then reasons := reasons || format('new_id_exists:%s', k); end if;
      if act <> 'PROPOSE_NEW_DRAFT' or coalesce(mt->>'proposed_status', '') <> 'draft' or not coalesce((mt->>'new_code')::boolean, false) then reasons := reasons || format('new_not_draft:%s', k); end if;
    else
      if dstatus is null or cur is null then reasons := reasons || format('changed_id_missing:%s', k);
      elsif (tr->>'parent_rule_version')::int is distinct from (cur->>'rule_version')::int then reasons := reasons || format('parent_rule_version:%s', k);
      elsif act = 'APPEND_DEBT_TYPE_ONLY' then
        if diff <> array['dimensions'] or (tr->'dimensions') #- '{required,debt_type,allowed}' <> (cur->'dimensions') #- '{required,debt_type,allowed}'
           or not (tr->'dimensions'->'required'->'debt_type'->'allowed') @> (cur->'dimensions'->'required'->'debt_type'->'allowed')
           or (tr->'dimensions'->'required'->'debt_type'->'allowed'->0) <> (cur->'dimensions'->'required'->'debt_type'->'allowed'->0) then
          reasons := reasons || format('append_scope_exceeded:%s', k); end if;
        if dstatus <> 'active' then reasons := reasons || format('debt_metric_not_active:%s', k); end if;
      elsif act = 'GUIDANCE_ONLY' then
        if cardinality(diff) > 0 then reasons := reasons || format('guidance_changes_rule:%s', k); end if;
        if dstatus <> 'active' then reasons := reasons || format('guidance_metric_not_active:%s', k); end if;
      elsif act = 'PROPOSE_ACTIVE_AFTER_APPROVAL' then
        if cardinality(diff) > 0 then reasons := reasons || format('activation_changes_rule:%s', k); end if;
        if dstatus <> 'draft' or not (p->'proposed_active_ids' ? k) then reasons := reasons || format('activation_not_draft_or_not_listed:%s', k); end if;
      else reasons := reasons || format('unknown_action:%s:%s', k, act);
      end if;
    end if;
    insert into lib_registry_proposal_items (proposal_id, metric_id, grp, review_action, new_code, proposed_status, name_vi, unit, definition, reason,
      current_status, current_rule_version, current_rule, proposed_rule, rule_diff)
    values (pkg, k, cls->>'group', act, coalesce((mt->>'new_code')::boolean, false), mt->>'proposed_status', mt->>'name_vi', mt->>'unit',
      case when jsonb_typeof(mt->'definition') = 'string' then mt->>'definition' else (mt->'definition')::text end, cls->>'reason',
      dstatus, (cur->>'rule_version')::int, cur, tr - 'action' - 'parent_rule_version', to_jsonb(diff));
    n_items := n_items + 1;
  end loop;
  if cardinality(reasons) > 0 then raise exception 'intake_hold:%', array_to_string(reasons, ','); end if;

  ids := array(select metric_id from lib_registry_proposal_items where proposal_id = pkg and current_status = 'active');
  update lib_registry_proposals set intake = jsonb_build_object('received_at', now(), 'checks', jsonb_build_object(
      'manifest_sha256', msha, 'proposal_sha256', psha, 'reader_sha256', rsha, 'sha_vs_manifest', true, 'sha_vs_founder_order', true,
      'predecessor', jsonb_build_object('export_id', prev.export_id, 'version', prev.version, 'sha256', prev.sha256, 'bytes', prev.bytes, 'approval_status', prev.approval_status),
      'metric_status_field_ignored', true, 'items', n_items, 'active_now', to_jsonb(ids),
      'changed', p->'changed_metric_ids', 'new', p->'new_metric_ids', 'proposed_active', p->'proposed_active_ids'),
      'source', jsonb_build_object('folder', p_meta->>'folder', 'files', (select jsonb_agg(x - 'owner') from jsonb_array_elements(coalesce(p_meta->'files', '[]'::jsonb)) x)))
   where proposal_id = pkg;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', pkg, 'proposal_intake', null, null, jsonb_build_object('proposal_sha256', psha, 'manifest_sha256', msha, 'reader_sha256', rsha,
    'parent_version', prev.version, 'items', n_items, 'status', 'received', 'authorized_by', exp->'authorized_by'));
  return jsonb_build_object('status', 'received', 'proposal_id', pkg, 'items', n_items, 'proposal_sha256', psha, 'manifest_sha256', msha, 'reader_sha256', rsha);
end $f$;

create or replace function lib_registry_proposal_item_decide(p_proposal text, p_metric text, p_decision text, p_actor uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = invstock, public as $f$
declare pr lib_registry_proposals; it lib_registry_proposal_items; r text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform lib_write_batch_founder(p_actor);
  if p_decision not in ('approved', 'rejected', 'pending') then raise exception 'invalid_decision' using errcode = 'P0001'; end if;
  if p_decision <> 'approved' and r is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into pr from lib_registry_proposals where proposal_id = p_proposal;
  if not found then raise exception 'proposal_not_found' using errcode = 'P0001'; end if;
  if pr.status <> 'received' then raise exception 'proposal_not_open' using errcode = 'P0001'; end if;
  select * into it from lib_registry_proposal_items where proposal_id = p_proposal and metric_id = p_metric for update;
  if not found then raise exception 'item_not_found' using errcode = 'P0001'; end if;
  update lib_registry_proposal_items set decision = p_decision, decided_by = case when p_decision = 'pending' then null else p_actor end,
    decided_at = case when p_decision = 'pending' then null else now() end, decision_reason = r
   where proposal_id = p_proposal and metric_id = p_metric;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal_item', p_proposal || ':' || p_metric, 'proposal_item_decide', p_actor,
    jsonb_build_object('decision', it.decision, 'decided_at', it.decided_at, 'reason', it.decision_reason),
    jsonb_build_object('decision', p_decision, 'reason', r, 'proposal_sha256', pr.proposal_sha256, 'note', 'recorded_only_no_registry_change'));
  return jsonb_build_object('proposal_id', p_proposal, 'metric_id', p_metric, 'decision', p_decision, 'recorded_only', true);
end $f$;

create or replace function lib_registry_proposal_list() returns jsonb
language sql stable security definer set search_path = invstock, public as $f$
  select coalesce(jsonb_agg(jsonb_build_object(
    'proposal_id', p.proposal_id, 'status', p.status, 'parent_version', p.parent_version, 'parent_sha256', p.parent_sha256, 'target_version', p.target_version,
    'proposal_sha256', p.proposal_sha256, 'manifest_sha256', p.manifest_sha256, 'reader_sha256', p.reader_sha256, 'source_file_name', p.source_file_name,
    'created_at', p.created_at, 'activate_ids', to_jsonb(p.activate_ids), 'held', p.held, 'checks', p.intake->'checks', 'simulation', p.simulation,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', i.metric_id, 'grp', i.grp, 'review_action', i.review_action, 'new_code', i.new_code,
        'proposed_status', i.proposed_status, 'name_vi', i.name_vi, 'unit', i.unit, 'definition', i.definition, 'reason', i.reason,
        'status_at_intake', i.current_status, 'status_now', (select d.status from lib_metric_defs d where d.metric_id = i.metric_id),
        'current_rule', i.current_rule, 'proposed_rule', i.proposed_rule, 'rule_diff', i.rule_diff,
        'decision', i.decision, 'decided_at', i.decided_at, 'decision_reason', i.decision_reason)
        order by case i.review_action when 'APPEND_DEBT_TYPE_ONLY' then 1 when 'GUIDANCE_ONLY' then 2 when 'PROPOSE_ACTIVE_AFTER_APPROVAL' then 3 else 4 end, i.metric_id), '[]'::jsonb)
      from lib_registry_proposal_items i where i.proposal_id = p.proposal_id)) order by p.created_at desc), '[]'::jsonb)
  from lib_registry_proposals p where exists (select 1 from lib_registry_proposal_items i where i.proposal_id = p.proposal_id)
$f$;

create or replace function run_registry_proposal_pull(p_package text, p_expected jsonb) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  if k is null then raise exception 'cron_key_missing'; end if;
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/lib-intel-drive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'registry_proposal_pull', 'package_id', p_package, 'expected', p_expected), timeout_milliseconds := 120000) into rid;
  return rid;
end $f$;

revoke all on function lib_registry_rule_typed(text) from public, anon, authenticated;
revoke all on function lib_registry_proposal_intake(jsonb, jsonb) from public, anon, authenticated;
revoke all on function lib_registry_proposal_item_decide(text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function lib_registry_proposal_list() from public, anon, authenticated;
revoke all on function run_registry_proposal_pull(text, jsonb) from public, anon, authenticated;
grant execute on function lib_registry_rule_typed(text), lib_registry_proposal_intake(jsonb, jsonb), lib_registry_proposal_item_decide(text, text, text, uuid, text),
  lib_registry_proposal_list() to service_role;

-- Bất biến: migration này không đổi định nghĩa, trạng thái mã hay quy tắc nhập.
do $chk$
begin
  if (select md5(string_agg(metric_id||':'||status||':'||definition_version, ',' order by metric_id)) from lib_metric_defs) <> 'd9d33cf61d4946a176c3300023f7919c'
     or (select md5(string_agg(metric_id||':'||rule_version||':'||status||':'||dimensions::text||':'||array_to_string(scope_allowed,'|')||':'||array_to_string(allowed_period_types,'|')||':'||array_to_string(allowed_nature,'|')||':'||sign, ',' order by metric_id, rule_version)) from lib_metric_rules) <> 'a33726d6103c5feec2e1cbc665e1d47b'
  then raise exception 'reg_54: định nghĩa hoặc quy tắc khác ảnh chụp trước khi chạy, dừng'; end if;
end $chk$;
