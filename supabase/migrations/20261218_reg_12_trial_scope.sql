-- Thử DB17 theo phạm vi hẹp do Founder duyệt (18/12): vùng thử riêng chỉ Admin, khóa phạm vi phía máy chủ theo SHA-256.
-- KHÔNG đổi lib_registry_import_gate, KHÔNG duyệt Registry, KHÔNG ghi lib_observations, KHÔNG đổi cờ ưu tiên, KHÔNG phát hành.
-- Nội dung tệp phạm vi (có link nguồn Cloud 1) chỉ nạp vào DB bằng lệnh riêng, không lưu trong repo công khai.
-- Rollback: 20261218_reg_12_down.sql.
set search_path = invstock, public, extensions;

-- 1) Phạm vi thử đã duyệt (bytes nguyên văn + hash; trigger kiểm hash, không sửa được nội dung)
create table if not exists lib_registry_trial_scopes (
  scope_key text primary key,
  scope_sha256 text not null,
  scope_text text not null,
  registry_version integer not null,
  registry_sha256 text not null,
  approval jsonb not null,
  status text not null default 'approved' check (status in ('approved','executed','rolled_back','revoked')),
  max_executions integer not null default 1,
  executions integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table lib_registry_trial_scopes enable row level security;
revoke all on lib_registry_trial_scopes from anon, authenticated;
grant all on lib_registry_trial_scopes to service_role;

create or replace function invstock.lib_registry_trial_scope_guard() returns trigger language plpgsql set search_path = invstock, public, extensions as $$
begin
  if encode(digest(convert_to(new.scope_text,'UTF8'),'sha256'),'hex') <> new.scope_sha256 then raise exception 'trial_scope: sha256 mismatch' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (new.scope_text <> old.scope_text or new.scope_sha256 <> old.scope_sha256 or new.registry_sha256 <> old.registry_sha256
                           or new.registry_version <> old.registry_version or new.approval <> old.approval or new.max_executions <> old.max_executions) then
    raise exception 'trial_scope: immutable fields' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists lib_registry_trial_scope_guard on lib_registry_trial_scopes;
create trigger lib_registry_trial_scope_guard before insert or update on lib_registry_trial_scopes for each row execute function invstock.lib_registry_trial_scope_guard();

-- 2) Vùng thử riêng (tên bảng khác, không API thành viên nào đọc; chỉ service_role)
create table if not exists lib_observations_trial (
  trial_obs_id uuid primary key default gen_random_uuid(),
  trial_scope_key text not null references lib_registry_trial_scopes(scope_key),
  source_obs_id text not null,
  stage_obs_id uuid not null references lib_observations_stage(obs_id),
  projection_id bigint not null references lib_registry_projections(projection_id),
  projection_version integer not null,
  alias_id uuid not null references lib_metric_aliases(alias_id),
  alias_version integer not null,
  rule_version integer not null,
  ticker text not null, exchange text not null,
  metric_id text not null references lib_metric_defs(metric_id),
  definition_version text not null,
  period_type text not null, period_start date, period_end date not null,
  scope text not null, value numeric not null, unit text not null, dims jsonb not null, dims_key text generated always as (dims::text) stored,
  nature text not null, source_locator text not null, source_vintage text not null, source_disclosed_on date,
  status text not null default 'candidate' check (status = 'candidate'),
  is_preferred boolean not null default false check (not is_preferred),
  raw_content_sha256 text not null, raw_row_sha256_canonical text not null, row_digest text not null,
  validation jsonb not null,
  executed_at timestamptz not null default now(),
  unique (trial_scope_key, source_obs_id),
  check ((period_type = 'POINT') = (period_start is null))
);
create unique index if not exists lib_observations_trial_series_key on lib_observations_trial
  (trial_scope_key, ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version, dims_key, source_vintage);
alter table lib_observations_trial enable row level security;
revoke all on lib_observations_trial from anon, authenticated;
grant all on lib_observations_trial to service_role;

-- 3) Kiểm phạm vi phía máy chủ: so từng dòng với bytes đã duyệt VÀ với trạng thái DB hiện tại. Không ghi.
create or replace function invstock.lib_registry_trial_check(p_scope_key text, p_rows jsonb)
returns jsonb language plpgsql stable set search_path = invstock, public, extensions as $$
declare
  sc lib_registry_trial_scopes; sj jsonb; reasons text[] := '{}'; per jsonb := '[]'::jsonb; r jsonb; ar jsonb; rr text[];
  s lib_observations_stage; p lib_registry_projections; a lib_metric_aliases; d lib_metric_defs; rv integer; v jsonb; ex lib_registry_exports;
  pk lib_registry_stage_packages; e lib_entities; n_allowed int; overlap jsonb := '[]'::jsonb; prior int; prior_same int;
begin
  select * into sc from lib_registry_trial_scopes where scope_key = p_scope_key;
  if not found then return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('scope_not_found')); end if;
  if encode(digest(convert_to(sc.scope_text,'UTF8'),'sha256'),'hex') <> sc.scope_sha256 then reasons := array_append(reasons, 'scope_sha256_mismatch'); end if;
  if sc.status not in ('approved','executed') then reasons := array_append(reasons, 'scope_status:' || sc.status); end if;
  sj := sc.scope_text::jsonb;
  if coalesce((sj->>'production_import_allowed')::boolean, true) or coalesce((sj->>'publication_allowed')::boolean, true) then reasons := array_append(reasons, 'scope_flags_not_closed'); end if;
  if sj->>'mode' is distinct from 'ONE_ADMIN_ONLY_ISOLATED_DB17_TRIAL' then reasons := array_append(reasons, 'scope_mode'); end if;
  select * into ex from lib_registry_exports where version = sc.registry_version;
  if not found or ex.sha256 <> sc.registry_sha256 or sj->>'registry_sha256' <> sc.registry_sha256 then reasons := array_append(reasons, 'registry_version_or_sha_mismatch'); end if;
  if ex.approval_status is distinct from 'for_acceptance' then reasons := array_append(reasons, 'registry_approval_status_changed:' || coalesce(ex.approval_status,'null')); end if;
  select * into pk from lib_registry_stage_packages where delivery_key = sj->>'delivery_key';
  if not found or pk.zip_sha256 <> sj->>'source_package_sha256'
     or encode(digest(convert_to(pk.raw_files->>'update.json','UTF8'),'sha256'),'hex') <> sj->>'source_update_sha256' then
    reasons := array_append(reasons, 'source_package_or_update_sha_mismatch');
  end if;
  select * into e from lib_entities where entity_id = sj->>'issuer';
  if not found or e.ticker <> 'MBB' or coalesce(e.exchange,'') <> sj->>'exchange' then reasons := array_append(reasons, 'issuer_or_exchange_mismatch'); end if;

  -- tập dòng: đúng bằng tập đã duyệt (thứ tự không quan trọng), không thiếu, không thừa, không trùng
  n_allowed := jsonb_array_length(sj->'rows');
  if jsonb_typeof(p_rows) is distinct from 'array' then return jsonb_build_object('ok', false, 'reasons', to_jsonb(array_append(reasons, 'rows_not_array'))); end if;
  if jsonb_array_length(p_rows) <> n_allowed then reasons := array_append(reasons, format('row_count:%s≠%s', jsonb_array_length(p_rows), n_allowed)); end if;
  if (select count(distinct x->>'source_obs_id') from jsonb_array_elements(p_rows) x) <> jsonb_array_length(p_rows) then reasons := array_append(reasons, 'duplicate_row'); end if;
  for ar in select * from jsonb_array_elements(sj->'rows') loop
    if not exists (select 1 from jsonb_array_elements(p_rows) x where x->>'source_obs_id' = ar->>'source_obs_id') then reasons := array_append(reasons, 'row_missing:' || (ar->>'source_obs_id')); end if;
  end loop;

  for r in select * from jsonb_array_elements(p_rows) loop
    rr := '{}'; ar := null;
    select x into ar from jsonb_array_elements(sj->'rows') x where x->>'source_obs_id' = r->>'source_obs_id';
    if ar is null then rr := array_append(rr, 'row_not_in_approved_scope');
    elsif ar <> r then rr := array_append(rr, 'row_differs_from_approved_bytes:' || (select string_agg(k, ',' order by k) from (select k from jsonb_object_keys(ar || r) k where ar->k is distinct from r->k) z));
    end if;
    -- đối chiếu DB (dùng giá trị của dòng gửi lên; mọi lệch đều chặn)
    select * into s from lib_observations_stage where obs_id = nullif(r->>'stage_obs_id','')::uuid;
    if not found or s.source_obs_id is distinct from r->>'source_obs_id' or s.stage_batch is distinct from sj->>'delivery_key' or s.content_sha256 is distinct from r->>'raw_content_sha256' then
      rr := array_append(rr, 'stage_row_mismatch'); end if;
    select * into p from lib_registry_projections where projection_id = nullif(r->>'projection_id','')::bigint;
    if not found or p.stage_obs_id is distinct from s.obs_id or p.projection_version is distinct from (r->>'projection_version')::int
       or p.projected_obs is distinct from r->'projected_obs' or p.raw_row_sha256_canonical is distinct from r->>'raw_row_sha256_canonical'
       or p.raw_content_sha256 is distinct from r->>'raw_content_sha256' then
      rr := array_append(rr, 'projection_mismatch'); end if;
    select * into a from lib_metric_aliases where alias_id = nullif(r->>'alias_id','')::uuid;
    if not found or a.alias_version is distinct from (r->>'alias_version')::int or a.legacy_key is distinct from r->>'legacy_key' or a.ticker <> 'MBB'
       or a.status <> 'accepted' or not coalesce(a.import_allowed, false) or a.target_metric_id is distinct from r->'projected_obs'->>'metric_id' then
      rr := array_append(rr, 'alias_mismatch'); end if;
    select * into d from lib_metric_defs where metric_id = r->'projected_obs'->>'metric_id';
    if not found or d.status <> 'active' or not (sj->'metric_ids' ? d.metric_id) then rr := array_append(rr, 'metric_not_in_scope_or_not_active'); end if;
    if coalesce(r->>'definition_version','') <> '1' then rr := array_append(rr, 'definition_version'); end if;
    select max(rule_version) into rv from lib_metric_rules where metric_id = d.metric_id and status <> 'retired';
    if rv is distinct from (r->>'rule_version')::int then rr := array_append(rr, 'rule_version_changed'); end if;
    if r->'projected_obs'->>'ticker' <> 'MBB' then rr := array_append(rr, 'ticker_not_in_scope'); end if;
    if r->'projected_obs'->>'period_type' not in ('Q','YTD') then rr := array_append(rr, 'period_type_not_in_scope'); end if;
    if (r->'projected_obs'->>'value')::numeric * 1000 is distinct from (r->>'source_million_vnd')::numeric then rr := array_append(rr, 'value_not_equal_source_million_div_1000'); end if;
    v := lib_registry_validate_obs(r->'projected_obs');
    if v->>'status' <> 'valid' then rr := array_append(rr, 'validation_' || (v->>'status')); end if;
    if r->'projected_obs' ? 'calendar_checked' then rr := array_append(rr, 'self_declared_calendar_not_allowed'); end if;
    -- chống trùng: chỉ báo trùng kinh tế với kho cũ (không ghi kho cũ, không đổi ưu tiên)
    overlap := overlap || coalesce((select jsonb_agg(jsonb_build_object('source_obs_id', r->>'source_obs_id', 'legacy_obs_id', o.obs_id, 'legacy_value', o.value, 'legacy_status', o.status,
                 'legacy_preferred', o.is_preferred, 'trial_value', (r->'projected_obs'->>'value')::numeric, 'value_equal', o.value = (r->'projected_obs'->>'value')::numeric))
               from lib_observations o where o.ticker = 'MBB' and o.metric_id = r->'projected_obs'->>'metric_id' and o.period_type = r->'projected_obs'->>'period_type'
                 and o.period_end = (r->'projected_obs'->>'period_end')::date and coalesce(o.period_start,'0001-01-01') = coalesce((r->'projected_obs'->>'period_start')::date,'0001-01-01')
                 and o.scope = r->'projected_obs'->>'scope' and o.status <> 'rejected'), '[]'::jsonb);
    per := per || jsonb_build_object('source_obs_id', r->>'source_obs_id', 'metric_id', r->'projected_obs'->>'metric_id', 'period_type', r->'projected_obs'->>'period_type',
      'value', r->'projected_obs'->'value', 'ok', cardinality(rr) = 0, 'reasons', to_jsonb(rr), 'validation', v);
    if cardinality(rr) > 0 then reasons := array_append(reasons, (r->>'source_obs_id') || ':' || array_to_string(rr, '|')); end if;
  end loop;

  select count(*), count(*) filter (where t.row_digest = encode(digest(convert_to(x::text,'UTF8'),'sha256'),'hex'))
    into prior, prior_same
    from lib_observations_trial t left join jsonb_array_elements(p_rows) x on x->>'source_obs_id' = t.source_obs_id where t.trial_scope_key = p_scope_key;
  return jsonb_build_object('ok', cardinality(reasons) = 0, 'reasons', to_jsonb(reasons), 'rows', per, 'legacy_overlap', overlap,
    'already_executed_rows', prior, 'already_executed_identical', prior > 0 and prior = prior_same and prior = jsonb_array_length(p_rows),
    'scope_sha256', sc.scope_sha256, 'registry', jsonb_build_object('version', sc.registry_version, 'sha256', sc.registry_sha256, 'approval_status', ex.approval_status));
end $$;

-- 4) Xem trước (không ghi): phải trình đúng bytes đã duyệt
create or replace function invstock.lib_registry_trial_preview(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql stable set search_path = invstock, public, extensions as $$
declare sc lib_registry_trial_scopes;
begin
  select * into sc from lib_registry_trial_scopes where scope_key = p_scope_key;
  if not found then return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('scope_not_found')); end if;
  if encode(digest(convert_to(p_scope_text,'UTF8'),'sha256'),'hex') <> sc.scope_sha256 then
    return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('presented_scope_sha256_not_approved'), 'presented_sha256', encode(digest(convert_to(p_scope_text,'UTF8'),'sha256'),'hex'));
  end if;
  return lib_registry_trial_check(p_scope_key, p_scope_text::jsonb->'rows') || jsonb_build_object('mode', 'preview_no_write');
end $$;

-- 5) Thực thi một lần: chỉ ghi lib_observations_trial; gửi lại giống hệt = không có tác dụng; mọi bảng chính được canh trước/sau
create or replace function invstock.lib_registry_trial_execute(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare sc lib_registry_trial_scopes; chk jsonb; r jsonb; before jsonb; after jsonb; rk text; n int := 0; sj jsonb; extra_before jsonb; extra_after jsonb;
begin
  select * into sc from lib_registry_trial_scopes where scope_key = p_scope_key for update;
  if not found then raise exception 'trial_reject: scope_not_found' using errcode = 'P0001'; end if;
  chk := lib_registry_trial_preview(p_scope_key, p_scope_text);
  if coalesce((chk->>'already_executed_identical')::boolean, false) and sc.status = 'executed' then
    return jsonb_build_object('status', 'idempotent_noop', 'scope_key', p_scope_key, 'writes', 0);
  end if;
  if not coalesce((chk->>'ok')::boolean, false) then raise exception 'trial_reject: %', chk->'reasons' using errcode = 'P0001'; end if;
  if sc.status <> 'approved' or sc.executions >= sc.max_executions then raise exception 'trial_reject: scope_already_used:%/%', sc.status, sc.executions using errcode = 'P0001'; end if;
  sj := p_scope_text::jsonb;
  before := lib_registry_guard_snapshot();
  extra_before := jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'approved_exports', (select count(*) from lib_registry_exports where approval_status = 'approved'),
    'rules_md5', (select md5(string_agg(metric_id || rule_version || status, ',' order by metric_id, rule_version)) from lib_metric_rules));
  for r in select * from jsonb_array_elements(sj->'rows') loop
    insert into lib_observations_trial (trial_scope_key, source_obs_id, stage_obs_id, projection_id, projection_version, alias_id, alias_version, rule_version, ticker, exchange,
      metric_id, definition_version, period_type, period_start, period_end, scope, value, unit, dims, nature, source_locator, source_vintage, source_disclosed_on,
      raw_content_sha256, raw_row_sha256_canonical, row_digest, validation)
    values (p_scope_key, r->>'source_obs_id', (r->>'stage_obs_id')::uuid, (r->>'projection_id')::bigint, (r->>'projection_version')::int, (r->>'alias_id')::uuid,
      (r->>'alias_version')::int, (r->>'rule_version')::int, 'MBB', sj->>'exchange', r->'projected_obs'->>'metric_id', r->>'definition_version',
      r->'projected_obs'->>'period_type', (r->'projected_obs'->>'period_start')::date, (r->'projected_obs'->>'period_end')::date, r->'projected_obs'->>'scope',
      (r->'projected_obs'->>'value')::numeric, r->'projected_obs'->>'unit', r->'projected_obs'->'dims', r->'projected_obs'->>'nature', r->'projected_obs'->>'source_locator',
      sj->>'delivery_key', nullif(sj->'source_pdf'->>'disclosed_on','')::date, r->>'raw_content_sha256', r->>'raw_row_sha256_canonical',
      encode(digest(convert_to(r::text,'UTF8'),'sha256'),'hex'), (select x->'validation' from jsonb_array_elements(chk->'rows') x where x->>'source_obs_id' = r->>'source_obs_id'));
    n := n + 1;
  end loop;
  after := lib_registry_guard_snapshot();
  extra_after := jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'approved_exports', (select count(*) from lib_registry_exports where approval_status = 'approved'),
    'rules_md5', (select md5(string_agg(metric_id || rule_version || status, ',' order by metric_id, rule_version)) from lib_metric_rules));
  if after <> before or extra_after <> extra_before then raise exception 'trial_reject: guard_violation' using errcode = 'P0001'; end if;
  update lib_registry_trial_scopes set status = 'executed', executions = executions + 1 where scope_key = p_scope_key;
  rk := 'RECEIPT_TRIAL_' || p_scope_key || '_' || to_char(now() at time zone 'UTC', 'YYYYMMDD"T"HH24MI"Z"') || '_ACCEPTED';
  insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_file_id, source_sha256, status, registry_version, counts, reasons, body)
  values (rk, p_scope_key, p_scope_key || '.json', null, sc.scope_sha256, 'accepted', sc.registry_version,
    jsonb_build_object('trial_rows_written', n, 'production_writes', 0, 'preferred_changes', 0, 'registry_approved', 0, 'member_release', 0),
    jsonb_build_array('Chỉ ghi vùng thử Admin lib_observations_trial; Registry v' || sc.registry_version || ' giữ for_acceptance.'),
    jsonb_build_object('kind', 'INVSTOCK_TRIAL_SCOPE_RECEIPT', 'receipt_key', rk, 'received_by', 'Core', 'status', 'accepted', 'scope_key', p_scope_key,
      'scope_sha256', sc.scope_sha256, 'registry_version', sc.registry_version, 'registry_sha256', sc.registry_sha256, 'approval', sc.approval,
      'rows', chk->'rows', 'legacy_overlap', chk->'legacy_overlap', 'before', before || extra_before, 'after', after || extra_after,
      'policy', jsonb_build_array('Không ghi lib_observations; không đổi cờ ưu tiên; không duyệt Registry; không phát hành thành viên.',
                                  'Gửi lại giống hệt không có tác dụng; phạm vi chỉ dùng một lần.', 'Hoàn tác: lib_registry_trial_rollback.')));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_scope_key, 'trial_execute', null, before || extra_before, jsonb_build_object('after', after || extra_after, 'rows', n, 'receipt_key', rk));
  return jsonb_build_object('status', 'executed', 'scope_key', p_scope_key, 'writes', n, 'receipt_key', rk, 'rows', chk->'rows', 'legacy_overlap', chk->'legacy_overlap');
end $$;

-- 6) Đọc lại (Admin/service_role) và hoàn tác
create or replace function invstock.lib_registry_trial_readback(p_scope_key text)
returns jsonb language sql stable set search_path = invstock, public as $$
  select jsonb_build_object('scope_key', p_scope_key, 'status', (select status from lib_registry_trial_scopes where scope_key = p_scope_key),
    'rows', coalesce(jsonb_agg(jsonb_build_object('source_obs_id', source_obs_id, 'metric_id', metric_id, 'period_type', period_type, 'period_start', period_start,
      'period_end', period_end, 'value', value, 'unit', unit, 'dims', dims, 'nature', nature, 'status', status, 'is_preferred', is_preferred, 'row_digest', row_digest,
      'validation_status', validation->>'status') order by source_obs_id), '[]'::jsonb))
  from lib_observations_trial where trial_scope_key = p_scope_key;
$$;

create or replace function invstock.lib_registry_trial_rollback(p_scope_key text, p_reason text)
returns jsonb language plpgsql security definer set search_path = invstock, public as $$
declare n int; before jsonb := lib_registry_guard_snapshot();
begin
  if coalesce(btrim(p_reason),'') = '' then raise exception 'trial_rollback: reason required' using errcode = 'P0001'; end if;
  delete from lib_observations_trial where trial_scope_key = p_scope_key;
  get diagnostics n = row_count;
  update lib_registry_trial_scopes set status = 'rolled_back' where scope_key = p_scope_key and status = 'executed';
  if lib_registry_guard_snapshot() <> before then raise exception 'trial_rollback: guard_violation' using errcode = 'P0001'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', p_scope_key, 'trial_rollback', null, before, jsonb_build_object('rows_deleted', n, 'reason', p_reason));
  return jsonb_build_object('status', 'rolled_back', 'rows_deleted', n);
end $$;

revoke all on function invstock.lib_registry_trial_check(text, jsonb) from public, anon, authenticated;
revoke all on function invstock.lib_registry_trial_preview(text, text) from public, anon, authenticated;
revoke all on function invstock.lib_registry_trial_execute(text, text) from public, anon, authenticated;
revoke all on function invstock.lib_registry_trial_readback(text) from public, anon, authenticated;
revoke all on function invstock.lib_registry_trial_rollback(text, text) from public, anon, authenticated;
grant execute on function invstock.lib_registry_trial_check(text, jsonb) to service_role;
grant execute on function invstock.lib_registry_trial_preview(text, text) to service_role;
grant execute on function invstock.lib_registry_trial_execute(text, text) to service_role;
grant execute on function invstock.lib_registry_trial_readback(text) to service_role;
grant execute on function invstock.lib_registry_trial_rollback(text, text) to service_role;

-- 7) Tự kiểm phạm vi phía máy chủ: 25 ca của DB17_SCOPE_TESTS_v001 + ca thực thi (chạy trong khối con rồi hoàn tác)
create or replace function invstock.lib_registry_trial_selftest(p_scope_key text)
returns jsonb language plpgsql set search_path = invstock, public, extensions as $fn$
declare sc lib_registry_trial_scopes; sj jsonb; rows jsonb; r0 jsonb; out jsonb := '[]'::jsonb; c record; got jsonb; x jsonb; y jsonb; t text;
begin
  select * into sc from lib_registry_trial_scopes where scope_key = p_scope_key;
  sj := sc.scope_text::jsonb; rows := sj->'rows'; r0 := rows->0;
  for c in select * from (values
    ('exact', rows, true),
    ('reordered five', (select jsonb_agg(q order by q->>'source_obs_id' desc) from jsonb_array_elements(rows) q), true),
    ('omitted projection', rows - 4, false),
    ('extra projection', rows || jsonb_set(r0, '{source_obs_id}', '"MBB-20261217-DB17-REAL-SOURCE-STAGING-01-06"'), false),
    ('duplicate instead of YTD', jsonb_set(rows, '{1}', r0), false),
    ('metric_id=BANK_CIR', jsonb_set(rows, '{0,projected_obs,metric_id}', '"BANK_CIR"'), false),
    ('metric_id=CORP_SHARES_OUTSTANDING', jsonb_set(rows, '{0,projected_obs,metric_id}', '"CORP_SHARES_OUTSTANDING"'), false),
    ('metric_id=BANK_ASSETS', jsonb_set(rows, '{0,projected_obs,metric_id}', '"BANK_ASSETS"'), false),
    ('ticker=PNJ', jsonb_set(rows, '{0,projected_obs,ticker}', '"PNJ"'), false),
    ('value=8039', jsonb_set(rows, '{0,projected_obs,value}', '8039'), false),
    ('period_type=TTM', jsonb_set(rows, '{0,projected_obs,period_type}', '"TTM"'), false),
    ('period_start=2026-01-01', jsonb_set(rows, '{0,projected_obs,period_start}', '"2026-01-01"'), false),
    ('dims={}', jsonb_set(rows, '{0,projected_obs,dims}', '{}'), false),
    ('unit=triệu VND', jsonb_set(rows, '{0,projected_obs,unit}', '"triệu VND"'), false),
    ('scope=separate', jsonb_set(rows, '{0,projected_obs,scope}', '"separate"'), false),
    ('nature=CALCULATED', jsonb_set(rows, '{0,projected_obs,nature}', '"CALCULATED"'), false),
    ('different projection_version', jsonb_set(rows, '{0,projection_version}', '2'), false),
    ('different alias_id', jsonb_set(rows, '{0,alias_id}', rows->1->'alias_id'), false),
    ('different raw_content_sha256', jsonb_set(rows, '{0,raw_content_sha256}', to_jsonb(repeat('0', 64))), false),
    ('different source_obs_id', jsonb_set(rows, '{0,source_obs_id}', '"MBB-20261217-DB17-REAL-SOURCE-STAGING-01-99"'), false),
    ('different projection_id', jsonb_set(rows, '{0,projection_id}', '999999'), false),
    ('self-declared calendar', jsonb_set(rows, '{0,projected_obs,calendar_checked}', 'true'), false)
  ) v(name, rws, expect) loop
    got := lib_registry_trial_check(p_scope_key, c.rws);
    out := out || jsonb_build_object('case', c.name, 'expected_exact_scope', c.expect, 'actual', (got->>'ok')::boolean,
      'pass', (got->>'ok')::boolean = c.expect, 'reasons', got->'reasons');
  end loop;
  -- ca cấp tệp phạm vi: sửa cờ/hash trong tệp → hash khác bytes đã duyệt → từ chối
  for c in select * from (values
    ('different production_import_allowed', jsonb_set(sj, '{production_import_allowed}', 'true')),
    ('different publication_allowed', jsonb_set(sj, '{publication_allowed}', 'true')),
    ('different registry_sha256', jsonb_set(sj, '{registry_sha256}', to_jsonb(repeat('0', 64)))),
    ('different source_package_sha256', jsonb_set(sj, '{source_package_sha256}', to_jsonb(repeat('0', 64))))
  ) v(name, sjx) loop
    got := lib_registry_trial_preview(p_scope_key, c.sjx::text);
    out := out || jsonb_build_object('case', c.name, 'expected_exact_scope', false, 'actual', (got->>'ok')::boolean, 'pass', not (got->>'ok')::boolean, 'reasons', got->'reasons');
  end loop;
  -- thực thi, gửi lại, sửa DB rồi thử lại, hoàn tác (tất cả hoàn tác ở cuối khối)
  if sc.status = 'approved' then
    begin
      x := jsonb_build_object('execute', lib_registry_trial_execute(p_scope_key, sc.scope_text) - 'rows' - 'legacy_overlap');
      x := x || jsonb_build_object('replay', lib_registry_trial_execute(p_scope_key, sc.scope_text));
      begin perform lib_registry_trial_execute(p_scope_key, sc.scope_text || ' '); x := x || '{"modified_bytes_after_execute":"accepted"}';
      exception when others then x := x || jsonb_build_object('modified_bytes_after_execute', 'rejected: ' || left(sqlerrm, 120)); end;
      x := x || jsonb_build_object('readback_rows', jsonb_array_length(lib_registry_trial_readback(p_scope_key)->'rows'),
        'production_untouched', (select count(*) from lib_observations) || '/' || (select count(*) from lib_observations where is_preferred));
      x := x || jsonb_build_object('rollback', lib_registry_trial_rollback(p_scope_key, 'selftest'));
      x := x || jsonb_build_object('rows_after_rollback', (select count(*) from lib_observations_trial where trial_scope_key = p_scope_key),
        'scope_status_after_rollback', (select status from lib_registry_trial_scopes where scope_key = p_scope_key));
      raise exception using errcode = 'P0099', message = x::text;
    exception when sqlstate 'P0099' then x := sqlerrm::jsonb; end;
    begin
      update lib_observations_stage set content_sha256 = repeat('f', 64) where obs_id = (r0->>'stage_obs_id')::uuid;
      begin perform lib_registry_trial_execute(p_scope_key, sc.scope_text); y := '{"tampered_stage_row":"accepted"}';
      exception when sqlstate 'P0001' then y := jsonb_build_object('tampered_stage_row', 'rejected: ' || left(sqlerrm, 160)); end;
      raise exception using errcode = 'P0099', message = y::text;
    exception when sqlstate 'P0099' then y := sqlerrm::jsonb; end;
    out := out || jsonb_build_object('case', 'execute → replay → modified → readback → rollback (hoàn tác)', 'actual', x,
      'pass', x->'execute'->>'status' = 'executed' and (x->'execute'->>'writes')::int = 5 and x->'replay'->>'status' = 'idempotent_noop'
              and x->>'modified_bytes_after_execute' like 'rejected%' and (x->>'readback_rows')::int = 5 and x->'rollback'->>'status' = 'rolled_back' and (x->>'rows_after_rollback')::int = 0);
    out := out || jsonb_build_object('case', 'stage row tampered after approval', 'actual', y, 'pass', y->>'tampered_stage_row' like 'rejected%');
  end if;
  return jsonb_build_object('kind', 'INVSTOCK_TRIAL_SCOPE_SELFTEST', 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'run_at', now(),
    'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out), 'cases', out);
end $fn$;
revoke all on function invstock.lib_registry_trial_selftest(text) from public, anon, authenticated;
grant execute on function invstock.lib_registry_trial_selftest(text) to service_role;
