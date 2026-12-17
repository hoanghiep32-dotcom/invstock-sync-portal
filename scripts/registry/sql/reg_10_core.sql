-- ===== reg_10 core (viết tay) — ghép bởi scripts/registry/gen_reg10_bank35_corp_w1.py =====
set search_path = invstock, public, extensions;

-- 1) Quy tắc: thêm cột cho BANK35 (chỉ tra cứu lịch sử, giới hạn giá trị, công thức chỉ để tham chiếu)
alter table lib_metric_rules
  add column if not exists hold_only boolean not null default false,
  add column if not exists limits jsonb not null default '{}'::jsonb,
  add column if not exists disposition text,
  add column if not exists formula_reference_only text;

-- 2) Validator v3 (giữ toàn bộ kiểm tra reg_08, thêm):
--    hold_only → hold; giới hạn min/max → reject; chi phí âm có expense_basis → hold (không tự đảo dấu);
--    TTM cần lịch tài chính đã kiểm; thiếu measurement_basis → chỉ hold (không báo lệch bản chất);
--    tỷ lệ CALCULATED: đầu vào null → hold, mẫu số 0 → hold. Không bao giờ tự tính công thức.
create or replace function invstock.lib_registry_validate_obs(p_obs jsonb)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare
  r lib_metric_rules; e lib_entities; errs text[] := '{}'; holds text[] := '{}'; warns text[] := '{}';
  mid text := p_obs->>'metric_id'; pt text := p_obs->>'period_type';
  ps date := nullif(p_obs->>'period_start','')::date; pe date := nullif(p_obs->>'period_end','')::date;
  v numeric := case when jsonb_typeof(p_obs->'value') = 'number' then (p_obs->>'value')::numeric end;
  dims jsonb := coalesce(p_obs->'dims', '{}'::jsonb); k text; spec jsonb; dv text; xor_n int; has_expense_basis boolean := false;
begin
  select * into r from lib_metric_rules where metric_id = mid and status <> 'retired' order by rule_version desc limit 1;
  if not found then return jsonb_build_object('status','hold','errors','[]'::jsonb,'holds',jsonb_build_array('no_typed_rule_for_metric'),'warnings','[]'::jsonb); end if;
  if r.hold_only then holds := array_append(holds, 'legacy_lookup_only_no_new_data'); end if;

  -- phạm vi
  if coalesce(p_obs->>'scope','') in ('','unknown') then holds := array_append(holds, 'scope_unknown');
  elsif not (p_obs->>'scope' = any (r.scope_allowed)) then errs := array_append(errs, format('scope_not_allowed:%s', p_obs->>'scope')); end if;

  -- kỳ
  if pt is null or pe is null then errs := array_append(errs, 'period_missing');
  elsif not (pt = any (r.allowed_period_types)) then errs := array_append(errs, format('period_type_not_allowed:%s', pt));
  elsif pt in ('POINT','EVENT') then
    if ps is not null then errs := array_append(errs, 'point_or_event_must_not_have_start'); end if;
  else
    select * into e from lib_entities where ticker = p_obs->>'ticker' and kind = 'company' order by entity_id limit 1;
    if not found or e.fiscal_year_end is null then holds := array_append(holds, 'fiscal_calendar_unknown');
    elsif e.fiscal_year_end <> '12-31' then holds := array_append(holds, 'non_calendar_fiscal_year_not_supported_w1');
    else
      if e.verification <> 'source_checked' then
        if pt = 'TTM' and coalesce((p_obs->>'calendar_checked')::boolean, false) is not true then holds := array_append(holds, 'ttm_needs_source_checked_fiscal_calendar');
        else warns := array_append(warns, 'issuer_fiscal_calendar_not_source_checked'); end if;
      end if;
      if ps is null then errs := array_append(errs, 'flow_period_needs_start');
      elsif pe <> (date_trunc('quarter', pe) + interval '3 months - 1 day')::date then errs := array_append(errs, 'period_end_not_quarter_end');
      elsif pt = 'Q' and ps <> date_trunc('quarter', pe)::date then errs := array_append(errs, 'q_start_mismatch');
      elsif pt = 'YTD' and ps <> date_trunc('year', pe)::date then errs := array_append(errs, 'ytd_start_mismatch');
      elsif pt = 'FY' and (ps <> date_trunc('year', pe)::date or to_char(pe,'MM-DD') <> '12-31') then errs := array_append(errs, 'fy_period_mismatch');
      elsif pt = 'TTM' and ps <> (pe - interval '1 year' + interval '1 day')::date then errs := array_append(errs, 'ttm_start_mismatch');
      end if;
    end if;
  end if;
  if r.excluded_periods @> jsonb_build_array(p_obs->>'period_raw') then holds := array_append(holds, format('period_excluded:%s', p_obs->>'period_raw')); end if;

  -- chiều (dims): không tự gán; thiếu/UNKNOWN/rỗng → hold; sai enum → reject
  for k, spec in select * from jsonb_each(coalesce(r.dimensions->'required','{}'::jsonb)) loop
    if k = 'expense_basis' then has_expense_basis := true; end if;
    dv := dims->>k;
    if dv is null or btrim(dv) = '' or upper(btrim(dv)) = 'UNKNOWN' then holds := array_append(holds, format('dim_missing_or_unknown:%s', k)); continue; end if;
    if spec->>'type' = 'enum' and not (spec->'allowed' ? dv) then errs := array_append(errs, format('dim_value_not_allowed:%s=%s', k, dv)); end if;
    if spec->>'type' = 'resolved_entity_id' and not exists (select 1 from lib_entities where entity_id = dv and kind <> 'group') then holds := array_append(holds, format('entity_unresolved:%s', dv)); end if;
    if spec->>'type' = 'resolved_plan_id' and not exists (select 1 from lib_corporate_plans where plan_id = dv and status <> 'retired') then holds := array_append(holds, format('plan_unresolved:%s', dv)); end if;
    if spec->>'type' not in ('enum','resolved_entity_id','resolved_plan_id','resolved_group_id','nonempty_source_documented_text') then
      holds := array_append(holds, format('dim_type_unsupported:%s', k)); end if;
  end loop;
  for k, spec in select * from jsonb_each(coalesce(r.dimensions->'optional','{}'::jsonb)) loop
    dv := dims->>k;
    if dv is null then continue; end if;
    if upper(btrim(dv)) = 'UNKNOWN' or btrim(dv) = '' then holds := array_append(holds, format('dim_unknown:%s', k)); continue; end if;
    if spec->>'type' = 'enum' and not (spec->'allowed' ? dv) then errs := array_append(errs, format('dim_value_not_allowed:%s=%s', k, dv)); end if;
    if spec->>'type' = 'resolved_entity_id' and not exists (select 1 from lib_entities where entity_id = dv and kind <> 'group') then holds := array_append(holds, format('entity_unresolved:%s', dv)); end if;
    if spec->>'type' = 'resolved_group_id' and not exists (select 1 from lib_entities where entity_id = dv and kind = 'group') then holds := array_append(holds, format('group_unresolved:%s', dv)); end if;
  end loop;
  if coalesce((r.dimensions->>'additional_properties')::boolean, false) = false then
    for k in select jsonb_object_keys(dims) loop
      if not (coalesce(r.dimensions->'required','{}'::jsonb) ? k or coalesce(r.dimensions->'optional','{}'::jsonb) ? k) then errs := array_append(errs, format('dim_not_allowed:%s', k)); end if;
    end loop;
  end if;
  if jsonb_array_length(coalesce(r.dimensions->'xor','[]'::jsonb)) > 0 then
    select count(*) into xor_n from jsonb_array_elements_text(r.dimensions->'xor') x where dims ? x;
    if xor_n <> 1 then errs := array_append(errs, format('dims_xor_requires_exactly_one_of:%s', r.dimensions->'xor')); end if;
  end if;

  -- giá trị, đơn vị, dấu, giới hạn
  if v is null then
    if coalesce(btrim(p_obs->>'missing_reason'),'') = '' then errs := array_append(errs, 'null_value_without_reason');
    else holds := array_append(holds, 'gap_not_actual'); end if;
  else
    if coalesce(p_obs->>'unit','') <> r.unit then errs := array_append(errs, format('unit_mismatch:%s→%s (đổi tường minh bằng lib_registry_convert trước)', p_obs->>'unit', r.unit)); end if;
    if r.sign in ('NONNEGATIVE','NONNEGATIVE_INTEGER') and v < 0 then
      if has_expense_basis then holds := array_append(holds, 'negative_expense_needs_verified_sign_or_reversal');
      else errs := array_append(errs, 'sign_negative_not_allowed'); end if;
    end if;
    if r.sign = 'NONNEGATIVE_INTEGER' and v <> trunc(v) then errs := array_append(errs, 'not_integer'); end if;
    if r.sign = 'POSITIVE_MAGNITUDE' and v < 0 then holds := array_append(holds, 'raw_outflow_sign_needs_verified_flip'); end if;
    if r.sign = 'PERCENT_0_100' and (v < 0 or v > 100) then errs := array_append(errs, 'percent_out_of_range'); end if;
    if r.limits ? 'min' and v < (r.limits->>'min')::numeric then errs := array_append(errs, format('value_below_min:%s', r.limits->>'min')); end if;
    if r.limits ? 'max' and v > (r.limits->>'max')::numeric then errs := array_append(errs, format('value_above_max:%s', r.limits->>'max')); end if;
  end if;
  if not (coalesce(p_obs->>'nature','') = any (r.allowed_nature)) then errs := array_append(errs, format('nature_not_allowed:%s', coalesce(p_obs->>'nature','null'))); end if;
  if coalesce(btrim(p_obs->>'source_locator'),'') = '' then holds := array_append(holds, 'source_locator_missing'); end if;
  -- bản chất ↔ cơ sở đo (chỉ khi đã có measurement_basis; thiếu thì đã hold ở trên)
  if r.nature_basis is not null and r.nature_basis ? coalesce(p_obs->>'nature','') and coalesce(dims->>'measurement_basis','') <> '' then
    if not (r.nature_basis->(p_obs->>'nature') ? (dims->>'measurement_basis')) then
      errs := array_append(errs, format('nature_basis_mismatch:%s/%s', p_obs->>'nature', dims->>'measurement_basis'));
    end if;
  end if;
  -- CALCULATED: dòng dõi đầu vào có nguồn; đầu vào null → hold; mẫu số 0 → hold. Không tự tính.
  if coalesce(p_obs->>'nature','') = 'CALCULATED' and coalesce(r.calculated_requires_lineage, false) then
    if jsonb_typeof(p_obs->'lineage') is distinct from 'object' or jsonb_typeof(p_obs->'lineage'->'inputs') is distinct from 'object'
       or (select count(*) from jsonb_object_keys(p_obs->'lineage'->'inputs')) = 0 or coalesce(btrim(p_obs->'lineage'->>'method'),'') = '' then
      holds := array_append(holds, 'calculated_lineage_missing');
    else
      if exists (select 1 from jsonb_each(p_obs->'lineage'->'inputs') x where jsonb_typeof(x.value) = 'null'
                 or (jsonb_typeof(x.value) = 'object' and x.value ? 'value' and jsonb_typeof(x.value->'value') = 'null')) then
        holds := array_append(holds, 'calculated_input_unknown'); end if;
      if jsonb_typeof(p_obs->'lineage'->'denominator') = 'number' and (p_obs->'lineage'->>'denominator')::numeric = 0 then
        holds := array_append(holds, 'calculated_zero_denominator'); end if;
    end if;
  end if;

  return jsonb_build_object('status', case when cardinality(errs) > 0 then 'reject' when cardinality(holds) > 0 then 'hold' else 'valid' end,
    'errors', to_jsonb(errs), 'holds', to_jsonb(holds), 'warnings', to_jsonb(warns), 'rule_version', r.rule_version);
end $$;

-- 3) Khóa định danh chuỗi có period_start (Research B35-07): POINT dùng ngày giả 0001-01-01 để NULL không làm mất tính duy nhất.
drop index if exists invstock.lib_observations_source_key;
drop index if exists invstock.lib_observations_preferred_key;
create unique index lib_observations_source_key on invstock.lib_observations
  (ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_preferred_key on invstock.lib_observations
  (ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;
do $x$ declare i record; begin
  for i in select indexname from pg_indexes where schemaname = 'invstock' and tablename = 'lib_observations_stage'
             and indexdef like 'CREATE UNIQUE INDEX%dims_key%' and indexdef not like '%period_start%' loop
    execute format('drop index invstock.%I', i.indexname);
  end loop;
end $x$;
create unique index if not exists lib_observations_stage_source_key on invstock.lib_observations_stage
  (ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index if not exists lib_observations_stage_preferred_key on invstock.lib_observations_stage
  (ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'::date), period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;

-- 4) Chuẩn hóa có phiên bản gắn với dòng staging gốc (dòng gốc và gói ZIP không bị sửa)
create table if not exists lib_registry_projections (
  projection_id bigserial primary key,
  stage_obs_id uuid not null references lib_observations_stage(obs_id),
  source_obs_id text not null,
  projection_version integer not null,
  raw_content_sha256 text not null,              -- content_sha256 của dòng staging gốc tại thời điểm chiếu
  raw_row_sha256_canonical text,                 -- hash chuẩn Research (json sort_keys, không khoảng trắng) — đối chiếu ngoài DB
  dims jsonb not null,
  scope text,
  rationale text not null,
  source_file text, source_sha256 text,
  projected_obs jsonb not null,
  raw_validation jsonb not null,
  validation jsonb not null,
  gate jsonb not null,
  created_at timestamptz not null default now(),
  unique (stage_obs_id, projection_version)
);
alter table lib_registry_projections enable row level security;
revoke all on lib_registry_projections from anon, authenticated;
grant all on lib_registry_projections to service_role;

create or replace function invstock.lib_registry_project_stage_row(p_source_obs_id text, p_version integer, p_dims jsonb, p_alias uuid,
  p_rationale text, p_source_file text, p_source_sha text, p_canonical_sha text)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare s lib_observations_stage; raw jsonb; proj jsonb; rv jsonb; pv jsonb; g jsonb; ex lib_registry_projections;
begin
  select * into s from lib_observations_stage where source_obs_id = p_source_obs_id;
  if not found then raise exception 'projection_reject: stage_row_missing:%', p_source_obs_id using errcode = 'P0001'; end if;
  select * into ex from lib_registry_projections where stage_obs_id = s.obs_id and projection_version = p_version;
  if found then
    if ex.dims = p_dims then return jsonb_build_object('status','idempotent','projection_id',ex.projection_id); end if;
    raise exception 'projection_reject: version_conflict:%/%', p_source_obs_id, p_version using errcode = 'P0001';
  end if;
  raw := jsonb_build_object('ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end,
    'scope', s.scope, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason, 'dims', s.dims, 'nature', s.nature, 'source_locator', s.source_locator);
  proj := raw || jsonb_build_object('dims', p_dims);
  rv := lib_registry_validate_obs(raw);
  pv := lib_registry_validate_obs(proj);
  g := case when p_alias is null then jsonb_build_object('allowed', false, 'reasons', jsonb_build_array('alias_missing')) else lib_registry_import_gate(p_alias, proj, false) end;
  insert into lib_registry_projections (stage_obs_id, source_obs_id, projection_version, raw_content_sha256, raw_row_sha256_canonical, dims, scope, rationale,
    source_file, source_sha256, projected_obs, raw_validation, validation, gate)
  values (s.obs_id, p_source_obs_id, p_version, s.content_sha256, p_canonical_sha, p_dims, s.scope, p_rationale, p_source_file, p_source_sha, proj, rv, pv, g)
  returning projection_id into ex.projection_id;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_source_obs_id, 'stage_projection', null, jsonb_build_object('raw_validation', rv, 'raw_content_sha256', s.content_sha256),
          jsonb_build_object('projection_version', p_version, 'dims', p_dims, 'validation', pv, 'gate', g));
  return jsonb_build_object('status','created','projection_id',ex.projection_id,'raw_validation',rv,'validation',pv,'gate',g);
end $$;
revoke all on function invstock.lib_registry_project_stage_row(text, integer, jsonb, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function invstock.lib_registry_project_stage_row(text, integer, jsonb, uuid, text, text, text, text) to service_role;

-- 5) Rà soát từng dòng ánh xạ (CORP W1, MBB 31, alias số CP): quyết định Core có lý do, không đổi status alias
create table if not exists lib_registry_row_reviews (
  review_id bigserial primary key,
  review_batch text not null,
  alias_id uuid references lib_metric_aliases(alias_id),
  ticker text not null,
  legacy_key text,
  target_metric_id text,
  research_disposition text,
  core_decision text not null,
  reasons jsonb not null default '[]'::jsonb,
  source_series_key text,
  source jsonb,
  obs jsonb,
  validation jsonb,
  gate jsonb,
  stage_source_obs_id text,
  created_at timestamptz not null default now(),
  unique (review_batch, ticker, legacy_key)
);
alter table lib_registry_row_reviews enable row level security;
revoke all on lib_registry_row_reviews from anon, authenticated;
grant all on lib_registry_row_reviews to service_role;

-- 6) Bộ kiểm thử tham chiếu dùng chung (nạp fixture của Research, chạy trên validator thật)
create table if not exists lib_registry_reference_fixtures (
  suite text not null,
  fixture_id text not null,
  inputs jsonb not null,
  expected text not null,
  source_file text, source_sha256 text,
  primary key (suite, fixture_id)
);
alter table lib_registry_reference_fixtures enable row level security;
revoke all on lib_registry_reference_fixtures from anon, authenticated;
grant all on lib_registry_reference_fixtures to service_role;

-- Ánh xạ fixture (định dạng gói) → đầu vào validator. RAW_HOLD_*: dùng đúng dòng staging gốc theo source_obs_id (không chiếu).
create or replace function invstock.lib_registry_fixture_obs(i jsonb, p_id text)
returns jsonb language sql stable set search_path = invstock, public as $$
  select case when p_id like 'RAW_HOLD_%' and exists (select 1 from lib_observations_stage s where s.source_obs_id = i->>'source_obs_id') then
    (select jsonb_build_object('ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end,
       'scope', s.scope, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason, 'dims', s.dims, 'nature', s.nature, 'source_locator', s.source_locator)
     from lib_observations_stage s where s.source_obs_id = i->>'source_obs_id')
  else jsonb_build_object('ticker', coalesce(i->>'ticker','MBB'), 'metric_id', i->>'metric_id', 'period_type', i->>'period_type', 'period_start', i->'period_start',
    'period_end', i->'period_end', 'scope', i->>'scope', 'value', i->'value', 'unit', i->>'unit', 'missing_reason', i->>'null_reason',
    'dims', coalesce(i->'dimensions','{}'::jsonb), 'nature', i->>'nature', 'source_locator', i->>'source_locator', 'calendar_checked', i->'calendar_checked',
    'lineage', case when jsonb_typeof(i->'input_lineage') = 'array' then jsonb_build_object(
        'inputs', (select coalesce(jsonb_object_agg(x, jsonb_build_object('ref', x)), '{}'::jsonb) from jsonb_array_elements_text(i->'input_lineage') x),
        'method', coalesce(i->>'method', 'declared_by_fixture')) end)
  end $$;

create or replace function invstock.lib_registry_run_reference_suite(p_suite text)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare f record; o jsonb; v jsonb; got text; res jsonb := '[]'::jsonb; n int := 0; ok int := 0;
begin
  for f in select * from lib_registry_reference_fixtures where suite = p_suite order by fixture_id loop
    o := lib_registry_fixture_obs(f.inputs, f.fixture_id);
    v := lib_registry_validate_obs(o);
    got := case v->>'status' when 'valid' then 'STRUCTURE_PASS_NOT_APPROVED' when 'hold' then 'HOLD' else 'REJECT' end;
    n := n + 1; if got = f.expected then ok := ok + 1; end if;
    res := res || jsonb_build_object('id', f.fixture_id, 'expected', f.expected, 'actual', got, 'pass', got = f.expected,
      'errors', v->'errors', 'holds', v->'holds', 'warnings', v->'warnings', 'rule_version', v->'rule_version');
  end loop;
  return jsonb_build_object('suite', p_suite, 'total', n, 'passed', ok, 'failed', n - ok, 'results', res);
end $$;
revoke all on function invstock.lib_registry_run_reference_suite(text) from public, anon, authenticated;
grant execute on function invstock.lib_registry_run_reference_suite(text) to service_role;
