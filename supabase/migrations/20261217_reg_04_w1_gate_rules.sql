-- Metric Registry W1 (17/12/2026): theo hồ sơ Research REGISTRY_W1 (R01–R04). Chỉ thêm; không đổi 35 mã BANK đang dùng,
-- không ghi số mới vào lib_observations. Hoàn tác: 20261217_reg_04_w1_gate_rules_down.sql.
--
-- R01  Tách "ánh xạ hợp lệ về nghĩa" (lib_metric_aliases.import_allowed, đổi tên hiển thị thành mapping_eligible trong bản xuất)
--      khỏi "được nhập thật" (hàm lib_registry_import_gate):
--      bản phát hành Registry đã duyệt AND mã active trong bản đó AND ánh xạ accepted AND quan sát hợp lệ theo quy tắc.
-- R02  Quy tắc kiểu hóa cho từng mã (lib_metric_rules) + validator lib_registry_validate_obs + đổi đơn vị tường minh.
-- R03  Entity: trạng thái xác minh, loại đối tượng mở rộng, bảng phương án phát hành (plan_id).
-- R04  Bảng staging lib_observations_stage (cùng cấu trúc, cùng ràng buộc) cho kiểm thử; hàm nạp lô có kiểm hash/schema/quyền,
--      nạp lặp idempotent; truy vấn as-of theo vintage; hàm tự kiểm 17 ca (lib_registry_w1_selftest), mọi ghi đều hoàn tác.

set search_path = invstock, public;

-- ---------- Quan sát: scope 'issuer', nguồn ưu tiên chỉ cho số đã xác minh, danh tính nguồn ----------
alter table lib_observations drop constraint if exists lib_observations_scope_check;
alter table lib_observations add constraint lib_observations_scope_check check (scope = any (array[
  'consolidated','separate','issuer','research_loan_book','regulatory_consolidated_tbc','proxy','unknown']));
alter table lib_observations
  add column if not exists source_obs_id text,
  add column if not exists content_sha256 text,
  add column if not exists source_disclosed_on date;
create unique index if not exists lib_observations_source_obs_id on lib_observations (source_obs_id) where source_obs_id is not null;

-- Số chưa xác minh không được là nguồn ưu tiên. 44 số MBB đang chờ duyệt có is_preferred=true từ lúc seed → đặt false, ghi log.
with upd as (
  update lib_observations set is_preferred = false where is_preferred and status <> 'verified'
  returning obs_id, status
)
insert into lib_registry_log (object, object_id, action, actor, before, after)
select 'observation', obs_id::text, 'unprefer_unverified', null, jsonb_build_object('is_preferred', true), jsonb_build_object('is_preferred', false, 'status', status) from upd;
alter table lib_observations drop constraint if exists obs_preferred_needs_verified;
alter table lib_observations add constraint obs_preferred_needs_verified check (not is_preferred or status = 'verified');

-- Khi một số rời trạng thái verified (mở lại / từ chối) thì tự bỏ cờ ưu tiên, để luồng duyệt Factbook hiện có không bị chặn.
create or replace function invstock.lib_obs_unprefer_on_unverify() returns trigger language plpgsql as $$
begin
  if new.status <> 'verified' and new.is_preferred then new.is_preferred := false; end if;
  return new;
end $$;
drop trigger if exists lib_obs_unprefer_on_unverify on lib_observations;
create trigger lib_obs_unprefer_on_unverify before insert or update on lib_observations
  for each row execute function invstock.lib_obs_unprefer_on_unverify();

-- Bảng staging: cùng cột, mặc định, ràng buộc kiểm tra và chỉ mục duy nhất với bảng thật. Không bao giờ hiển thị cho thành viên.
create table if not exists lib_observations_stage (like lib_observations including all);
alter table lib_observations_stage add column if not exists stage_batch text;
drop trigger if exists lib_obs_unprefer_on_unverify on lib_observations_stage;
create trigger lib_obs_unprefer_on_unverify before insert or update on lib_observations_stage
  for each row execute function invstock.lib_obs_unprefer_on_unverify();

-- ---------- Danh mục: quy tắc kiểu hóa + rà soát công thức ----------
alter table lib_metric_defs add column if not exists formula_review jsonb;
create table if not exists lib_metric_rules (
  metric_id text not null references lib_metric_defs(metric_id),
  rule_version integer not null default 1,
  cohort text not null,
  status text not null default 'staging' check (status in ('staging','approved','retired')),
  scope_allowed text[] not null,
  allowed_period_types text[] not null,
  excluded_periods jsonb not null default '[]'::jsonb,
  dimensions jsonb not null,
  unit text not null,
  currency text,
  scale_to_base numeric,
  sign text not null check (sign in ('SIGNED','NONNEGATIVE','NONNEGATIVE_INTEGER','POSITIVE_MAGNITUDE','PERCENT_0_100')),
  allowed_nature text[] not null default array['REPORTED'],
  definition_constraint text,
  source_rule text,
  condition text,
  source_file text, source_sha256 text,
  created_at timestamptz not null default now(),
  primary key (metric_id, rule_version)
);

-- ---------- Entity: xác minh, loại mở rộng, phương án phát hành ----------
alter table lib_entities add column if not exists verification text not null default 'unverified' check (verification in ('unverified','source_checked'));
alter table lib_entities add column if not exists evidence text;
alter table lib_entities drop constraint if exists lib_entities_kind_check;
alter table lib_entities add constraint lib_entities_kind_check check (kind = any (array[
  'company','state_holder','group','fund','project','instrument','program','cohort','other']));
create table if not exists lib_corporate_plans (
  plan_id text primary key check (plan_id ~ '^PLAN_[A-Z0-9_]{2,80}$'),
  ticker text not null,
  title text not null,
  approved_by_body text,
  approved_on date,
  source text,
  status text not null default 'draft' check (status in ('draft','verified','retired')),
  created_at timestamptz not null default now()
);

-- ---------- Hộp gửi Cloud 2 cho tài liệu ngoài bản xuất (manifest, báo cáo kiểm thử, phản hồi) ----------
create table if not exists lib_registry_outbox (
  outbox_id bigserial primary key,
  folder text not null check (folder in ('interface','receipts')),
  file_name text not null,
  mime text not null default 'application/json',
  body_text text not null,
  sha256 text not null,
  bytes integer not null,
  drive_file_id text, uploaded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (folder, file_name)
);
alter table lib_registry_exports add column if not exists manifest jsonb;

alter table lib_metric_rules enable row level security;
alter table lib_corporate_plans enable row level security;
alter table lib_registry_outbox enable row level security;
alter table lib_observations_stage enable row level security;
revoke all on lib_metric_rules, lib_corporate_plans, lib_registry_outbox, lib_observations_stage from anon, authenticated;
grant all on lib_metric_rules, lib_corporate_plans, lib_registry_outbox, lib_observations_stage to service_role;
grant usage, select on sequence lib_registry_outbox_outbox_id_seq to service_role;

alter table lib_registry_log drop constraint if exists lib_registry_log_object_check;
alter table lib_registry_log add constraint lib_registry_log_object_check check (object = any (array[
  'metric','alias','entity','export','observation','relation','entity_relation','receipt','batch','rule','plan','test']));

-- ---------- Đổi đơn vị tường minh (null = không đổi được, phải giữ) ----------
create or replace function invstock.lib_registry_convert(p_value numeric, p_from text, p_to text)
returns numeric language plpgsql immutable as $$
declare f numeric; t numeric; fg text; tg text;
begin
  if p_value is null then return null; end if;
  if p_from = p_to then return p_value; end if;
  select s, g into f, fg from (values ('VND',1::numeric,'money_vnd'),('nghìn VND',1e3,'money_vnd'),('triệu VND',1e6,'money_vnd'),('tỷ VND',1e9,'money_vnd'),('tỷ đồng',1e9,'money_vnd'),
    ('cp',1,'shares'),('nghìn cp',1e3,'shares'),('triệu cp',1e6,'shares'),('fraction',100,'pct'),('%',1,'pct')) x(u, s, g) where u = p_from;
  select s, g into t, tg from (values ('VND',1::numeric,'money_vnd'),('nghìn VND',1e3,'money_vnd'),('triệu VND',1e6,'money_vnd'),('tỷ VND',1e9,'money_vnd'),('tỷ đồng',1e9,'money_vnd'),
    ('cp',1,'shares'),('nghìn cp',1e3,'shares'),('triệu cp',1e6,'shares'),('fraction',100,'pct'),('%',1,'pct')) x(u, s, g) where u = p_to;
  if f is null or t is null or fg <> tg then return null; end if;
  return p_value * f / t;
end $$;

-- ---------- Validator một quan sát theo quy tắc kiểu hóa ----------
-- p_obs: { ticker, metric_id, period_type, period_start, period_end, scope, dims{}, value, unit, nature, missing_reason, source_locator }
-- Kết quả: { status: valid | hold | reject, errors[], holds[], warnings[], rule_version }
create or replace function invstock.lib_registry_validate_obs(p_obs jsonb)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare
  r lib_metric_rules; e lib_entities; errs text[] := '{}'; holds text[] := '{}'; warns text[] := '{}';
  mid text := p_obs->>'metric_id'; pt text := p_obs->>'period_type';
  ps date := nullif(p_obs->>'period_start','')::date; pe date := nullif(p_obs->>'period_end','')::date;
  v numeric := case when jsonb_typeof(p_obs->'value') = 'number' then (p_obs->>'value')::numeric end;
  dims jsonb := coalesce(p_obs->'dims', '{}'::jsonb); k text; spec jsonb; dv text; xor_n int;
begin
  select * into r from lib_metric_rules where metric_id = mid and status <> 'retired' order by rule_version desc limit 1;
  if not found then return jsonb_build_object('status','hold','errors','[]'::jsonb,'holds',jsonb_build_array('no_typed_rule_for_metric'),'warnings','[]'::jsonb); end if;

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
      if e.verification <> 'source_checked' then warns := array_append(warns, 'issuer_fiscal_calendar_not_source_checked'); end if;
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

  -- chiều (dims)
  for k, spec in select * from jsonb_each(coalesce(r.dimensions->'required','{}'::jsonb)) loop
    dv := dims->>k;
    if dv is null or dv = '' or upper(dv) = 'UNKNOWN' then holds := array_append(holds, format('dim_missing_or_unknown:%s', k)); continue; end if;
    if spec->>'type' = 'enum' and not (spec->'allowed' ? dv) then errs := array_append(errs, format('dim_value_not_allowed:%s=%s', k, dv)); end if;
    if spec->>'type' = 'resolved_entity_id' and not exists (select 1 from lib_entities where entity_id = dv and kind <> 'group') then holds := array_append(holds, format('entity_unresolved:%s', dv)); end if;
    if spec->>'type' = 'resolved_plan_id' and not exists (select 1 from lib_corporate_plans where plan_id = dv and status <> 'retired') then holds := array_append(holds, format('plan_unresolved:%s', dv)); end if;
  end loop;
  for k, spec in select * from jsonb_each(coalesce(r.dimensions->'optional','{}'::jsonb)) loop
    dv := dims->>k;
    if dv is null then continue; end if;
    if upper(dv) = 'UNKNOWN' then holds := array_append(holds, format('dim_unknown:%s', k)); continue; end if;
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

  -- giá trị, đơn vị, dấu, bản chất, nguồn
  if v is null then
    if coalesce(btrim(p_obs->>'missing_reason'),'') = '' then errs := array_append(errs, 'null_value_without_reason');
    else holds := array_append(holds, 'gap_not_actual'); end if;
  else
    if coalesce(p_obs->>'unit','') <> r.unit then errs := array_append(errs, format('unit_mismatch:%s→%s (đổi tường minh bằng lib_registry_convert trước)', p_obs->>'unit', r.unit)); end if;
    if r.sign in ('NONNEGATIVE','NONNEGATIVE_INTEGER') and v < 0 then errs := array_append(errs, 'sign_negative_not_allowed'); end if;
    if r.sign = 'NONNEGATIVE_INTEGER' and v <> trunc(v) then errs := array_append(errs, 'not_integer'); end if;
    if r.sign = 'POSITIVE_MAGNITUDE' and v < 0 then holds := array_append(holds, 'raw_outflow_sign_needs_verified_flip'); end if;
    if r.sign = 'PERCENT_0_100' and (v < 0 or v > 100) then errs := array_append(errs, 'percent_out_of_range'); end if;
  end if;
  if not (coalesce(p_obs->>'nature','') = any (r.allowed_nature)) then errs := array_append(errs, format('nature_not_allowed:%s', coalesce(p_obs->>'nature','null'))); end if;
  if coalesce(btrim(p_obs->>'source_locator'),'') = '' then holds := array_append(holds, 'source_locator_missing'); end if;

  return jsonb_build_object('status', case when cardinality(errs) > 0 then 'reject' when cardinality(holds) > 0 then 'hold' else 'valid' end,
    'errors', to_jsonb(errs), 'holds', to_jsonb(holds), 'warnings', to_jsonb(warns), 'rule_version', r.rule_version);
end $$;

-- ---------- Cổng nhập (R01) ----------
-- Bốn điều kiện AND. p_simulate_release chỉ dùng trong kiểm thử staging; kết quả có simulated=true và không bao giờ được ghi bảng thật.
create or replace function invstock.lib_registry_import_gate(p_alias uuid, p_obs jsonb default null, p_simulate_release boolean default false)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare a lib_metric_aliases; d lib_metric_defs; rel boolean; val jsonb; reasons text[] := '{}';
begin
  select * into a from lib_metric_aliases where alias_id = p_alias;
  if not found then return jsonb_build_object('allowed', false, 'reasons', jsonb_build_array('alias_not_found')); end if;
  if a.status <> 'accepted' then reasons := array_append(reasons, format('alias_status:%s', a.status)); end if;
  if not coalesce(a.import_allowed, false) then reasons := array_append(reasons, format('mapping_not_eligible:%s', a.action)); end if;
  select * into d from lib_metric_defs where metric_id = a.target_metric_id;
  if not found then reasons := array_append(reasons, 'target_missing');
  elsif d.status <> 'active' then reasons := array_append(reasons, format('metric_status:%s', d.status)); end if;
  select exists (select 1 from lib_registry_exports e, jsonb_array_elements(e.body->'metrics') m
                 where e.approval_status = 'approved' and m->>'metric_id' = a.target_metric_id and m->>'status' = 'active') into rel;
  if not rel and not p_simulate_release then reasons := array_append(reasons, 'no_approved_release_with_metric_active'); end if;
  if p_obs is null then reasons := array_append(reasons, 'observation_not_validated');
  else
    val := lib_registry_validate_obs(p_obs || jsonb_build_object('metric_id', a.target_metric_id));
    if val->>'status' <> 'valid' then reasons := array_append(reasons, format('observation_%s', val->>'status')); end if;
  end if;
  return jsonb_build_object('allowed', cardinality(reasons) = 0, 'simulated', p_simulate_release and not rel, 'reasons', to_jsonb(reasons), 'validation', val);
end $$;

-- Hiệu lực nhập theo ánh xạ (không xét quan sát): dùng cho bản xuất và giao diện.
create or replace view invstock.lib_metric_aliases_effective with (security_invoker = true) as
select a.alias_id, a.ticker, a.source_system, a.legacy_key, a.alias_version, a.status, a.action, a.target_metric_id,
       coalesce(a.import_allowed, false) as mapping_eligible, d.status as metric_status,
       exists (select 1 from lib_registry_exports e, jsonb_array_elements(e.body->'metrics') m
               where e.approval_status = 'approved' and m->>'metric_id' = a.target_metric_id and m->>'status' = 'active') as in_approved_release,
       (coalesce(a.import_allowed, false) and a.status = 'accepted' and d.status = 'active'
        and exists (select 1 from lib_registry_exports e, jsonb_array_elements(e.body->'metrics') m
                    where e.approval_status = 'approved' and m->>'metric_id' = a.target_metric_id and m->>'status' = 'active')) as effective_import_without_obs
from lib_metric_aliases a left join lib_metric_defs d on d.metric_id = a.target_metric_id
where a.status <> 'retired';
revoke all on invstock.lib_metric_aliases_effective from anon, authenticated;
grant select on invstock.lib_metric_aliases_effective to service_role;

-- ---------- Nạp lô vào staging (R04: hash/schema/quyền, nguyên lô hoặc không gì cả, nạp lặp idempotent) ----------
-- p_rows: mảng quan sát; p_declared_sha: sha256 của p_rows::text do bên giao khai báo.
create or replace function invstock.lib_registry_stage_batch(p_batch text, p_rows jsonb, p_declared_sha text, p_acl_ok boolean)
returns jsonb language plpgsql set search_path = invstock, public, extensions as $$
declare actual text := encode(digest(convert_to(p_rows::text,'UTF8'),'sha256'),'hex'); o jsonb; ex lib_observations_stage; h text; n_new int := 0; n_same int := 0;
begin
  if not p_acl_ok then raise exception 'stage_reject: acl' using errcode = 'P0001'; end if;
  if p_declared_sha is distinct from actual then raise exception 'stage_reject: package_hash_mismatch' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'stage_reject: schema_rows_not_array' using errcode = 'P0001'; end if;
  for o in select * from jsonb_array_elements(p_rows) loop
    if coalesce(o->>'source_obs_id','') = '' or o->>'ticker' is null or o->>'metric_id' is null or o->>'period_type' is null or o->>'period_end' is null or o->>'scope' is null then
      raise exception 'stage_reject: schema_missing_field in %', left(o::text, 200) using errcode = 'P0001';
    end if;
    h := encode(digest(convert_to((o - 'is_preferred')::text,'UTF8'),'sha256'),'hex');
    select * into ex from lib_observations_stage where source_obs_id = o->>'source_obs_id';
    if found then
      if ex.content_sha256 = h then n_same := n_same + 1; continue; end if;
      raise exception 'stage_reject: replay_conflict %', o->>'source_obs_id' using errcode = 'P0001';
    end if;
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, definition_version, value, unit, missing_reason,
      dims, source_vintage, is_preferred, origin, nature, status, source_locator, source_obs_id, content_sha256, source_disclosed_on, stage_batch, created_by)
    values (o->>'ticker', o->>'metric_id', o->>'period_type', nullif(o->>'period_start','')::date, (o->>'period_end')::date, o->>'scope', coalesce(o->>'definition_version','1'),
      case when jsonb_typeof(o->'value') = 'number' then (o->>'value')::numeric end, o->>'unit', o->>'missing_reason',
      coalesce(o->'dims','{}'::jsonb), coalesce(o->>'source_vintage','v1'), coalesce((o->>'is_preferred')::boolean, false),
      coalesce(o->>'origin','issuer'), coalesce(o->>'nature','REPORTED'), coalesce(o->>'status','candidate'), o->>'source_locator', o->>'source_obs_id', h,
      nullif(o->>'source_disclosed_on','')::date, p_batch, 'stage:' || p_batch);
    n_new := n_new + 1;
  end loop;
  return jsonb_build_object('status','accepted','sha256',actual,'inserted',n_new,'idempotent',n_same);
end $$;

-- Truy vấn as-of: bản (vintage) mới nhất đã công bố tới ngày p_as_of, không chọn bản công bố sau đó.
create or replace function invstock.lib_obs_as_of(p_table text, p_ticker text, p_metric text, p_period_type text, p_period_end date, p_as_of date, p_dims_key text default '{}')
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare res jsonb;
begin
  if p_table not in ('lib_observations','lib_observations_stage') then raise exception 'bad table'; end if;
  execute format('select to_jsonb(o) from %I o where ticker=$1 and metric_id=$2 and period_type=$3 and period_end=$4 and dims_key=$6
                  and status <> ''rejected'' and source_disclosed_on is not null and source_disclosed_on <= $5
                  order by source_disclosed_on desc, (status = ''verified'') desc, created_at desc limit 1', p_table)
    into res using p_ticker, p_metric, p_period_type, p_period_end, p_as_of, p_dims_key;
  return res;
end $$;

-- Phân loại mã trong một gói (bản SQL của hàng "Chờ ánh xạ"): mã lạ → queue, trạng thái kiểm tra hằng ngày giữ nguyên,
-- kết luận phụ thuộc mã chưa ánh xạ/đang giữ → held.
create or replace function invstock.lib_registry_classify(p_ticker text, p_package jsonb)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare mapped text[] := '{}'; held text[] := '{}'; unmapped text[] := '{}'; k text; a lib_metric_aliases; concl jsonb := '[]'::jsonb; c jsonb;
begin
  for k in select distinct o->>'metric_key' from jsonb_array_elements(coalesce(p_package->'observations','[]'::jsonb)) o where coalesce(o->>'metric_key','') <> '' loop
    select * into a from lib_metric_aliases where ticker = p_ticker and legacy_key = k and status <> 'retired' order by alias_version desc limit 1;
    if not found then unmapped := unmapped || k;
    elsif (lib_registry_import_gate(a.alias_id, null, false)->'reasons') - 'observation_not_validated' = '[]'::jsonb then mapped := mapped || k;
    else held := held || k; end if;
  end loop;
  for c in select * from jsonb_array_elements(coalesce(p_package->'conclusions','[]'::jsonb)) loop
    concl := concl || jsonb_build_object('id', c->>'id', 'state',
      case when exists (select 1 from jsonb_array_elements_text(coalesce(c->'depends_on','[]'::jsonb)) dep where dep = any (unmapped) or dep = any (held)) then 'held' else 'ok' end);
  end loop;
  return jsonb_build_object('check_status', p_package->>'check_status', 'mapped', to_jsonb(mapped), 'held', to_jsonb(held), 'unmapped', to_jsonb(unmapped), 'conclusions', concl);
end $$;

-- Tổng sở hữu theo cổ đông: không cộng nhóm với thành viên (nhóm chỉ là tổng hợp phân tích).
create or replace function invstock.lib_registry_stake_total(p_table text, p_ticker text, p_as_of date, p_basis text default 'DIRECT')
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare res jsonb;
begin
  if p_table not in ('lib_observations','lib_observations_stage') then raise exception 'bad table'; end if;
  execute format($q$
    select jsonb_build_object('basis', $3,
      'holders_total', coalesce(sum(value) filter (where dims ? 'holder_id' and upper(coalesce(dims->>'stake_basis','UNKNOWN')) = $3), 0),
      'holders_counted', count(*) filter (where dims ? 'holder_id' and upper(coalesce(dims->>'stake_basis','UNKNOWN')) = $3),
      'groups_excluded', count(*) filter (where dims ? 'holder_group_id'),
      'unknown_basis_held', count(*) filter (where upper(coalesce(dims->>'stake_basis','UNKNOWN')) = 'UNKNOWN'))
    from %I where ticker = $1 and metric_id = 'CORP_OWN_STAKE' and period_end = $2 and status <> 'rejected'$q$, p_table)
    into res using p_ticker, p_as_of, upper(p_basis);
  return res;
end $$;

-- Công thức: không bao giờ tự tính khi execution tắt; vẫn báo lý do đầu vào (0, thiếu, khác phạm vi).
create or replace function invstock.lib_registry_eval_formula(p_metric text, p_inputs jsonb)
returns jsonb language plpgsql stable set search_path = invstock, public as $$
declare d lib_metric_defs; reasons text[] := '{}'; k text; v jsonb; scopes text[];
begin
  select * into d from lib_metric_defs where metric_id = p_metric;
  if not found or d.formula_expr is null then return jsonb_build_object('computed', false, 'reasons', jsonb_build_array('no_formula')); end if;
  if not d.formula_exec_allowed then reasons := array_append(reasons, 'execution_disabled'); end if;
  for k, v in select * from jsonb_each(coalesce(p_inputs,'{}'::jsonb)) loop
    if v->'value' is null or jsonb_typeof(v->'value') <> 'number' then reasons := array_append(reasons, format('input_unknown:%s', k));
    elsif (v->>'value')::numeric = 0 then reasons := array_append(reasons, format('input_zero:%s', k)); end if;
    scopes := array_append(scopes, coalesce(v->>'scope','unknown'));
  end loop;
  if (select count(distinct s) from unnest(scopes) s) > 1 then reasons := array_append(reasons, 'inputs_scope_mismatch'); end if;
  return jsonb_build_object('computed', false, 'value', null, 'reasons', to_jsonb(reasons));
end $$;

revoke all on function invstock.lib_registry_convert(numeric, text, text), invstock.lib_registry_validate_obs(jsonb),
  invstock.lib_registry_import_gate(uuid, jsonb, boolean), invstock.lib_registry_stage_batch(text, jsonb, text, boolean),
  invstock.lib_obs_as_of(text, text, text, text, date, date, text), invstock.lib_registry_classify(text, jsonb),
  invstock.lib_registry_stake_total(text, text, date, text), invstock.lib_registry_eval_formula(text, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_registry_convert(numeric, text, text), invstock.lib_registry_validate_obs(jsonb),
  invstock.lib_registry_import_gate(uuid, jsonb, boolean), invstock.lib_registry_stage_batch(text, jsonb, text, boolean),
  invstock.lib_obs_as_of(text, text, text, text, date, date, text), invstock.lib_registry_classify(text, jsonb),
  invstock.lib_registry_stake_total(text, text, date, text), invstock.lib_registry_eval_formula(text, jsonb) to service_role;

-- ---------- Bản xuất v2: tách mapping_eligible / effective_import, kèm quy tắc, rà soát công thức, manifest + diff ----------
create or replace function invstock.lib_registry_build_export(p_effective_at timestamptz default now(), p_actor uuid default null)
returns table (export_id bigint, version integer, sha256 text, bytes integer, file_name text)
language plpgsql security definer set search_path = invstock, public, extensions as $$
#variable_conflict use_column
declare v integer; b jsonb; t text; h text; fn text; eid bigint; prev lib_registry_exports; man jsonb; diff jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('lib_registry_export'));
  select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e;
  select * into prev from lib_registry_exports e where e.version = v - 1;
  b := jsonb_build_object(
    'kind', 'INVSTOCK_METRIC_REGISTRY',
    'registry_version', v,
    'effective_at', p_effective_at,
    'approval_status', 'for_acceptance',
    'issued_by', 'Core',
    'predecessor', case when prev.version is null then null else jsonb_build_object('version', prev.version, 'sha256', prev.sha256, 'bytes', prev.bytes) end,
    'rules', jsonb_build_array(
      'Chỉ mã status=active trong một bản Registry đã được Founder duyệt mới được nhập; draft/hold chỉ để nghiệm thu và góp ý.',
      'Nhập thật (effective import) = bản phát hành đã duyệt AND mã active AND ánh xạ accepted AND quan sát hợp lệ theo quy tắc kiểu hóa (lib_registry_import_gate). mapping_eligible chỉ là đánh giá về nghĩa của ánh xạ.',
      'Ánh xạ có version; đổi ánh xạ = version mới, không ghi đè. Gói gốc và hash không bị sửa.',
      'Kỳ Q/FY/YTD/TTM có period_start và period_end; POINT/EVENT không có period_start. Không suy năm tài chính: lấy từ lib_entities.fiscal_year_end; TTM hoãn ở W1.',
      'Nhiều nguồn cùng kỳ được giữ song song; nguồn ưu tiên chỉ là số đã xác minh, tối đa một, có thể không có.',
      'null ≠ 0; null phải có lý do. UNKNOWN ≠ ALL; ALL không cộng với các phần. Ánh xạ không nâng trạng thái xác minh. Công thức không tự chạy (formula_exec_allowed=false).'),
    'counts', jsonb_build_object(
      'metrics', (select count(*) from lib_metric_defs),
      'metrics_by_status', (select jsonb_object_agg(s, n) from (select status s, count(*) n from lib_metric_defs group by 1) x),
      'typed_rules', (select count(*) from lib_metric_rules where status <> 'retired'),
      'relations', (select count(*) from lib_metric_relations where status <> 'retired'),
      'entities', (select count(*) from lib_entities),
      'entity_relations', (select count(*) from lib_entity_relations where status <> 'retired'),
      'aliases', (select count(*) from lib_metric_aliases where status <> 'retired'),
      'aliases_mapping_eligible', (select count(*) from lib_metric_aliases where status <> 'retired' and import_allowed),
      'aliases_effective_import', (select count(*) from lib_metric_aliases_effective where effective_import_without_obs)),
    'metrics', (select coalesce(jsonb_agg(to_jsonb(d) - 'updated_at' order by d.metric_id), '[]'::jsonb) from lib_metric_defs d),
    'typed_rules', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' order by r.metric_id, r.rule_version), '[]'::jsonb) from lib_metric_rules r where r.status <> 'retired'),
    'relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' - 'decided_by' order by r.rel_id), '[]'::jsonb) from lib_metric_relations r where r.status <> 'retired'),
    'entities', (select coalesce(jsonb_agg(to_jsonb(e) - 'created_at' - 'updated_at' order by e.entity_id), '[]'::jsonb) from lib_entities e),
    'entity_relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' order by r.rel_id), '[]'::jsonb) from lib_entity_relations r where r.status <> 'retired'),
    'corporate_plans', (select coalesce(jsonb_agg(to_jsonb(p) - 'created_at' order by p.plan_id), '[]'::jsonb) from lib_corporate_plans p),
    'aliases', (select coalesce(jsonb_agg((to_jsonb(a) - 'created_at' - 'decided_by' - 'decided_at' - 'import_allowed')
                  || jsonb_build_object('mapping_eligible', coalesce(a.import_allowed, false), 'effective_import', coalesce(ef.effective_import_without_obs, false),
                                        'effective_import_rule', 'release_approved AND metric_active AND alias_accepted AND observation_valid')
                  order by a.ticker, a.source_system, a.legacy_key, a.alias_version), '[]'::jsonb)
                from lib_metric_aliases a left join lib_metric_aliases_effective ef on ef.alias_id = a.alias_id where a.status <> 'retired'),
    'receipts', (select coalesce(jsonb_agg(jsonb_build_object('receipt_key', r.receipt_key, 'batch_key', r.batch_key, 'source_file_name', r.source_file_name,
                  'source_sha256', r.source_sha256, 'status', r.status) order by r.receipt_id), '[]'::jsonb) from lib_registry_receipts r)
  );
  t := b::text;
  h := encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex');
  fn := format('METRIC_REGISTRY_v%s_%s.json', lpad(v::text, 3, '0'), to_char(p_effective_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'));
  if prev.version is not null then
    select jsonb_build_object(
      'metrics_added', (select coalesce(jsonb_agg(n->>'metric_id' order by n->>'metric_id'), '[]'::jsonb) from jsonb_array_elements(b->'metrics') n
                        where not exists (select 1 from jsonb_array_elements(prev.body->'metrics') o where o->>'metric_id' = n->>'metric_id')),
      'metrics_status_changed', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', n->>'metric_id', 'from', o->>'status', 'to', n->>'status')), '[]'::jsonb)
                        from jsonb_array_elements(b->'metrics') n join jsonb_array_elements(prev.body->'metrics') o on o->>'metric_id' = n->>'metric_id' where o->>'status' <> n->>'status'),
      'metrics_changed', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', n->>'metric_id', 'fields',
                          (select jsonb_agg(k order by k) from jsonb_object_keys(n) k where n->k is distinct from o->k))) , '[]'::jsonb)
                        from jsonb_array_elements(b->'metrics') n join jsonb_array_elements(prev.body->'metrics') o on o->>'metric_id' = n->>'metric_id' where n <> o),
      'entities_added', (select coalesce(jsonb_agg(n->>'entity_id'), '[]'::jsonb) from jsonb_array_elements(b->'entities') n
                        where not exists (select 1 from jsonb_array_elements(prev.body->'entities') o where o->>'entity_id' = n->>'entity_id')),
      'aliases_total_prev', jsonb_array_length(prev.body->'aliases'), 'aliases_total', jsonb_array_length(b->'aliases'),
      'alias_field_renamed', 'import_allowed → mapping_eligible; thêm effective_import',
      'typed_rules_added', jsonb_array_length(coalesce(b->'typed_rules','[]'::jsonb)) - jsonb_array_length(coalesce(prev.body->'typed_rules','[]'::jsonb)))
    into diff;
  end if;
  man := jsonb_build_object('kind', 'INVSTOCK_METRIC_REGISTRY_RELEASE_MANIFEST', 'registry_version', v, 'file_name', fn, 'sha256', h,
    'bytes', octet_length(convert_to(t, 'UTF8')), 'effective_at', p_effective_at, 'approval_status', 'for_acceptance',
    'predecessor', b->'predecessor', 'export_origin', 'invstock.lib_registry_build_export (database, body::text, sha256 trên đúng chuỗi)',
    'activation', 'Không mã mới nào active. Founder duyệt một phiên bản cụ thể sau khi Research và Core nghiệm thu.',
    'counts', b->'counts', 'diff', diff);
  insert into lib_registry_exports (version, sha256, bytes, body, body_text, created_by, effective_at, approval_status, file_name, manifest)
  values (v, h, octet_length(convert_to(t, 'UTF8')), b, t, p_actor, p_effective_at, 'for_acceptance', fn, man)
  returning lib_registry_exports.export_id into eid;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', v::text, 'export', p_actor, null, jsonb_build_object('sha256', h, 'file_name', fn, 'effective_at', p_effective_at));
  return query select eid, v, h, octet_length(convert_to(t, 'UTF8')), fn;
end $$;
revoke all on function invstock.lib_registry_build_export(timestamptz, uuid) from public, anon, authenticated;
grant execute on function invstock.lib_registry_build_export(timestamptz, uuid) to service_role;
