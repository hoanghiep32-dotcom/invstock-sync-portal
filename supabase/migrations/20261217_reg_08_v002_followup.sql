-- Registry v002 → phản hồi Research (17/12): (1) quy tắc BVPS/CIR phiên bản 2 (bản chất ↔ cơ sở đo, dòng dõi CALCULATED),
-- (2) làn nhận gói thử nghiệm _SANDBOX (chỉ ghi lib_observations_stage, có biên nhận, nạp lặp idempotent, cùng khóa khác byte = xung đột),
-- (3) sửa mô tả cohort 167 ánh xạ W1 theo mã thực tế. Không ghi lib_observations, không đổi status mã. Rollback: 20261217_reg_08_down.sql.
set search_path = invstock, public, extensions;

-- 1) Quy tắc có phiên bản: thêm cột, v2 thay v1 (v1 chuyển retired, không xóa)
alter table lib_metric_rules
  add column if not exists nature_basis jsonb,
  add column if not exists calculated_requires_lineage boolean not null default false,
  add column if not exists change_note text;

insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency, scale_to_base, sign,
  allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage, change_note)
select metric_id, 2, cohort, 'staging', scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency, scale_to_base, sign,
  case metric_id when 'BANK_BVPS_PARENT' then array['CALCULATED'] else array['REPORTED','CALCULATED'] end,
  definition_constraint, source_rule, condition, 'METRIC_REGISTRY_v002_RESEARCH_REVIEW_DB17_v001.json', null,
  case metric_id when 'BANK_BVPS_PARENT' then '{"CALCULATED": ["CALCULATED_PARENT_EQUITY"]}'::jsonb
                 else '{"REPORTED": ["AS_REPORTED"], "CALCULATED": ["CALCULATED_MATCHED"]}'::jsonb end,
  true,
  case metric_id when 'BANK_BVPS_PARENT' then 'R02-B: BVPS chỉ CALCULATED (vốn mẹ / cổ phiếu phổ thông lưu hành cùng ngày), cần dòng dõi đầu vào có nguồn; không tự tính.'
                 else 'R02-B: CIR REPORTED ↔ AS_REPORTED, CALCULATED ↔ CALCULATED_MATCHED; CALCULATED cần dòng dõi đầu vào có nguồn; không tự tính.' end
from lib_metric_rules where metric_id in ('BANK_BVPS_PARENT','BANK_CIR') and rule_version = 1
on conflict (metric_id, rule_version) do nothing;
update lib_metric_rules set status = 'retired' where metric_id in ('BANK_BVPS_PARENT','BANK_CIR') and rule_version = 1 and status <> 'retired';
insert into lib_registry_log (object, object_id, action, actor, before, after)
select 'rule', metric_id, 'rule_v2_supersedes_v1', null, jsonb_build_object('rule_version', 1, 'allowed_nature', array['REPORTED']),
       jsonb_build_object('rule_version', 2, 'allowed_nature', allowed_nature, 'nature_basis', nature_basis, 'calculated_requires_lineage', true)
from lib_metric_rules r where metric_id in ('BANK_BVPS_PARENT','BANK_CIR') and rule_version = 2
  and not exists (select 1 from lib_registry_log l where l.object = 'rule' and l.object_id = r.metric_id and l.action = 'rule_v2_supersedes_v1');

-- 2) Validator: thêm kiểm bản chất ↔ cơ sở đo và dòng dõi (phần còn lại giữ nguyên reg_04)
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
  -- (reg_08) bản chất ↔ cơ sở đo; số CALCULATED phải có dòng dõi đầu vào có nguồn. Không bao giờ tự tính.
  if r.nature_basis is not null and r.nature_basis ? coalesce(p_obs->>'nature','') then
    if not (r.nature_basis->(p_obs->>'nature') ? coalesce(dims->>'measurement_basis','')) then
      errs := array_append(errs, format('nature_basis_mismatch:%s/%s', p_obs->>'nature', coalesce(dims->>'measurement_basis','null')));
    end if;
  end if;
  if coalesce(p_obs->>'nature','') = 'CALCULATED' and coalesce(r.calculated_requires_lineage, false) then
    if jsonb_typeof(p_obs->'lineage') <> 'object' or jsonb_typeof(p_obs->'lineage'->'inputs') <> 'object'
       or (select count(*) from jsonb_object_keys(p_obs->'lineage'->'inputs')) = 0 or coalesce(btrim(p_obs->'lineage'->>'method'),'') = '' then
      holds := array_append(holds, 'calculated_lineage_missing');
    end if;
  end if;

  return jsonb_build_object('status', case when cardinality(errs) > 0 then 'reject' when cardinality(holds) > 0 then 'hold' else 'valid' end,
    'errors', to_jsonb(errs), 'holds', to_jsonb(holds), 'warnings', to_jsonb(warns), 'rule_version', r.rule_version);
end $$;

-- 3) Làn nhận gói thử nghiệm (_SANDBOX): cùng validator + cổng + nạp staging; KHÔNG bao giờ ghi lib_observations.
create table if not exists lib_registry_stage_packages (
  package_id bigserial primary key,
  delivery_key text not null unique,
  kind text not null,
  ticker text,
  folder text not null,
  zip_name text not null,
  drive_file_id text,
  drive_md5 text,
  zip_sha256 text not null,
  manifest_sha256 text not null,
  files jsonb not null,
  raw_files jsonb not null,
  rows_outcome jsonb not null,
  counts jsonb not null,
  before_after jsonb not null,
  receipt_key text,
  replays integer not null default 0,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table lib_registry_stage_packages enable row level security;
revoke all on lib_registry_stage_packages from anon, authenticated;
grant all on lib_registry_stage_packages to service_role;
grant usage, select on sequence lib_registry_stage_packages_package_id_seq to service_role;

-- Ảnh chụp các bảng không được đổi (dùng cho before/after của mỗi gói)
create or replace function invstock.lib_registry_guard_snapshot() returns jsonb
language sql stable set search_path = invstock, public as $$
  select jsonb_build_object(
    'lib_observations', (select count(*) from lib_observations),
    'lib_observations_md5', (select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text, ',' order by obs_id)) from lib_observations),
    'preferred', (select count(*) from lib_observations where is_preferred),
    'active_metrics', (select count(*) from lib_metric_defs where status = 'active'),
    'aliases_md5', (select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) from lib_metric_aliases),
    'intel_runs', (select count(*) from intel_runs),
    'intel_runs_published', (select count(*) from intel_runs where state = 'published'));
$$;

-- p_meta: {folder, zip_name, zip_sha256, drive_file_id, drive_md5}; p_files: {tên file: nội dung text} gồm READY.json, manifest.json và mọi file manifest liệt kê.
-- p_acl_ok: bộ quét xác nhận file nằm đúng thư mục allowlist (_SANDBOX) và đúng mẫu tên.
create or replace function invstock.lib_registry_stage_package(p_meta jsonb, p_files jsonb, p_acl_ok boolean)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare
  ready jsonb; man jsonb; upd jsonb; f jsonb; t text; h text; man_sha text; dk text; ex lib_registry_stage_packages;
  o jsonb; m jsonb; rows jsonb := '[]'::jsonb; outc jsonb := '[]'::jsonb; a lib_metric_aliases; val jsonb; gate jsonb; route text;
  st jsonb; before jsonb := lib_registry_guard_snapshot(); after jsonb; cnt jsonb; rk text; files_ck jsonb := '[]'::jsonb; d lib_metric_defs;
begin
  if not p_acl_ok or p_meta->>'folder' is distinct from '_SANDBOX' then raise exception 'stage_reject: acl' using errcode = 'P0001'; end if;
  if not (p_files ? 'READY.json' and p_files ? 'manifest.json') then raise exception 'stage_reject: ready_or_manifest_missing' using errcode = 'P0001'; end if;
  begin ready := (p_files->>'READY.json')::jsonb; man := (p_files->>'manifest.json')::jsonb;
  exception when others then raise exception 'stage_reject: json_invalid' using errcode = 'P0001'; end;
  man_sha := encode(digest(convert_to(p_files->>'manifest.json','UTF8'),'sha256'),'hex');
  if ready->>'manifest_sha256' is distinct from man_sha then raise exception 'stage_reject: manifest_hash_mismatch' using errcode = 'P0001'; end if;
  dk := ready->>'delivery_key';
  if dk is null or dk is distinct from man->>'delivery_key' then raise exception 'stage_reject: delivery_key_mismatch' using errcode = 'P0001'; end if;
  -- chỉ nhận loại "không được nhập" ở làn này; không đổi kind để vượt rào
  if ready->>'kind' is distinct from 'REAL_DATA_STAGING_TEST_NOT_IMPORTABLE' or man->>'kind' is distinct from ready->>'kind' then raise exception 'stage_reject: kind_not_allowed_in_sandbox_lane:%', ready->>'kind' using errcode = 'P0001'; end if;
  if coalesce((ready->>'production_import_allowed')::boolean, true) or coalesce((man->>'production_import_allowed')::boolean, true)
     or coalesce((man->>'publish_allowed')::boolean, true) or coalesce(man->>'intended_visibility','') <> 'SANDBOX_ONLY' then
    raise exception 'stage_reject: sandbox_flags_required' using errcode = 'P0001';
  end if;
  -- từng file trong manifest: phải có, đúng số byte và sha256; không chấp nhận file thừa
  for f in select * from jsonb_array_elements(coalesce(man->'files','[]'::jsonb)) loop
    t := p_files->>(f->>'relative_path');
    if t is null then raise exception 'stage_reject: file_missing:%', f->>'relative_path' using errcode = 'P0001'; end if;
    h := encode(digest(convert_to(t,'UTF8'),'sha256'),'hex');
    if h <> f->>'sha256' or octet_length(convert_to(t,'UTF8')) <> (f->>'bytes')::int then raise exception 'stage_reject: file_hash_mismatch:%', f->>'relative_path' using errcode = 'P0001'; end if;
    files_ck := files_ck || jsonb_build_object('relative_path', f->>'relative_path', 'bytes', (f->>'bytes')::int, 'sha256', h, 'check', 'MATCH');
  end loop;
  if exists (select 1 from jsonb_object_keys(p_files) k where k not in ('READY.json','manifest.json')
             and not exists (select 1 from jsonb_array_elements(man->'files') x where x->>'relative_path' = k)) then
    raise exception 'stage_reject: file_not_in_manifest' using errcode = 'P0001';
  end if;
  upd := (p_files->>'update.json')::jsonb;
  if upd->>'delivery_key' is distinct from dk or jsonb_typeof(upd->'observations') <> 'array' then raise exception 'stage_reject: update_schema' using errcode = 'P0001'; end if;

  -- nạp lặp: cùng khóa + cùng manifest = idempotent; cùng khóa khác manifest = xung đột
  select * into ex from lib_registry_stage_packages where delivery_key = dk;
  if found and ex.manifest_sha256 <> man_sha then raise exception 'stage_reject: delivery_key_conflict:%', dk using errcode = 'P0001'; end if;

  -- ánh xạ từng dòng: package → dạng chuẩn staging (không đổi giá trị/đơn vị; dims = dimensions; dòng dõi CALCULATED giữ nguyên)
  for o in select * from jsonb_array_elements(upd->'observations') loop
    m := jsonb_build_object('source_obs_id', o->>'source_obs_id', 'ticker', o->>'ticker', 'metric_id', o->>'metric_id', 'period_type', o->>'period_type',
      'period_start', o->>'period_start', 'period_end', o->>'period_end', 'scope', o->>'scope', 'definition_version', coalesce(o->>'definition_version','1'),
      'value', o->'value', 'unit', o->>'unit', 'missing_reason', o->>'null_reason', 'dims', coalesce(o->'dimensions','{}'::jsonb), 'nature', o->>'nature',
      'source_locator', o->>'source_locator', 'source_vintage', dk, 'origin', 'issuer', 'status', 'candidate', 'is_preferred', false,
      'lineage', case when o ? 'raw_inputs' then jsonb_build_object('inputs', o->'raw_inputs', 'method', o->>'method', 'source_refs', o->'source_refs') end);
    rows := rows || m;
    a := null; d := null;
    if nullif(o->>'alias_id','') is not null then select * into a from lib_metric_aliases where alias_id = (o->>'alias_id')::uuid; end if;
    select * into d from lib_metric_defs where metric_id = o->>'metric_id';
    val := lib_registry_validate_obs(m);
    if a.alias_id is null then
      gate := jsonb_build_object('allowed', false, 'reasons', jsonb_build_array(case when nullif(o->>'alias_id','') is null then 'alias_missing' else 'alias_not_found' end));
      route := 'HELD_UNMAPPED';
    elsif a.target_metric_id is distinct from o->>'metric_id' or a.ticker is distinct from o->>'ticker' or a.legacy_key is distinct from o->>'legacy_key' then
      gate := jsonb_build_object('allowed', false, 'reasons', jsonb_build_array('alias_target_or_key_mismatch'));
      route := 'HELD_MAPPING_CONFLICT';
    else
      gate := lib_registry_import_gate(a.alias_id, m, false);
      route := case when coalesce((gate->>'allowed')::boolean, false) then 'STAGED_GATE_OPEN_NOT_IMPORTED'
                    when d.status = 'active' then 'STAGED_ACTIVE_CANDIDATE_GATE_CLOSED' else 'STAGED_DRAFT_HOLD' end;
    end if;
    outc := outc || jsonb_build_object('source_obs_id', o->>'source_obs_id', 'metric_id', o->>'metric_id', 'metric_status', d.status, 'period_type', o->>'period_type',
      'period_start', o->>'period_start', 'period_end', o->>'period_end', 'value', o->'value', 'unit', o->>'unit', 'nature', o->>'nature',
      'alias_id', o->>'alias_id', 'alias_status', a.status, 'mapping_eligible', coalesce(a.import_allowed, false), 'expected_route', o->>'expected_route',
      'route', route, 'validation', val, 'gate', gate, 'production_write', false);
  end loop;

  -- nạp staging (nguyên lô hoặc không gì; idempotent theo source_obs_id + hash nội dung)
  st := lib_registry_stage_batch(dk, rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  after := lib_registry_guard_snapshot();
  if after - 'intel_runs' - 'intel_runs_published' <> before - 'intel_runs' - 'intel_runs_published' or after->'intel_runs_published' <> before->'intel_runs_published' then
    raise exception 'stage_reject: guard_violation' using errcode = 'P0001';
  end if;
  cnt := jsonb_build_object('received_rows', jsonb_array_length(rows), 'staged_inserted', st->'inserted', 'staged_idempotent', st->'idempotent',
    'stage_rows_for_package', (select count(*) from lib_observations_stage where stage_batch = dk),
    'active_candidates', (select count(*) from jsonb_array_elements(outc) x where x->>'route' = 'STAGED_ACTIVE_CANDIDATE_GATE_CLOSED'),
    'draft_hold', (select count(*) from jsonb_array_elements(outc) x where x->>'route' = 'STAGED_DRAFT_HOLD'),
    'held_unmapped', (select count(*) from jsonb_array_elements(outc) x where x->>'route' in ('HELD_UNMAPPED','HELD_MAPPING_CONFLICT')),
    'gate_open', (select count(*) from jsonb_array_elements(outc) x where x->>'route' = 'STAGED_GATE_OPEN_NOT_IMPORTED'),
    'production_writes', 0, 'new_active_codes', (after->>'active_metrics')::int - (before->>'active_metrics')::int,
    'preferred_changes', (after->>'preferred')::int - (before->>'preferred')::int, 'intel_runs_created', (after->>'intel_runs')::int - (before->>'intel_runs')::int);

  if ex.package_id is not null then
    update lib_registry_stage_packages set replays = replays + 1, last_seen_at = now() where package_id = ex.package_id;
    return jsonb_build_object('status', 'replay_idempotent', 'delivery_key', dk, 'counts', cnt, 'stage', st, 'receipt_key', ex.receipt_key);
  end if;

  rk := 'RECEIPT_STAGE_' || regexp_replace(dk, '[^A-Za-z0-9_-]', '_', 'g') || '_' || to_char(now() at time zone 'UTC', 'YYYYMMDD"T"HH24MI"Z"') || '_HELD';
  insert into lib_registry_stage_packages (delivery_key, kind, ticker, folder, zip_name, drive_file_id, drive_md5, zip_sha256, manifest_sha256, files, raw_files, rows_outcome, counts, before_after, receipt_key)
  values (dk, ready->>'kind', man->>'ticker', p_meta->>'folder', p_meta->>'zip_name', p_meta->>'drive_file_id', p_meta->>'drive_md5', p_meta->>'zip_sha256', man_sha,
          files_ck, p_files, outc, cnt, jsonb_build_object('before', before, 'after', after), rk);
  insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_file_id, source_sha256, status, registry_version, counts, reasons, body)
  values (rk, dk, p_meta->>'zip_name', p_meta->>'drive_file_id', p_meta->>'zip_sha256', 'held',
          (select max(version) from lib_registry_exports), cnt,
          jsonb_build_array('Làn _SANDBOX chỉ ghi staging; không mã nào đủ cổng nhập (chưa có phiên bản Registry được duyệt).'),
          jsonb_build_object('kind', 'INVSTOCK_STAGE_PACKAGE_RECEIPT', 'receipt_key', rk, 'received_by', 'Core', 'status', 'held',
            'delivery_key', dk, 'package_kind', ready->>'kind', 'zip_name', p_meta->>'zip_name', 'zip_sha256', p_meta->>'zip_sha256',
            'manifest_sha256', man_sha, 'manifest_check', 'MATCH', 'files', files_ck, 'counts', cnt, 'rows', outc,
            'before_after', jsonb_build_object('before', before, 'after', after),
            'policy', jsonb_build_array('Chỉ ghi lib_observations_stage (source_vintage = delivery_key); 0 ghi lib_observations.',
                                        'Không đổi cờ ưu tiên, trạng thái mã, lịch chạy, daily check hay xuất bản.',
                                        'Nạp lặp cùng bytes không tạo dòng; cùng khóa khác bytes bị từ chối.')));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', dk, 'stage_package', null, before, jsonb_build_object('after', after, 'counts', cnt, 'receipt_key', rk));
  return jsonb_build_object('status', 'staged_held', 'delivery_key', dk, 'counts', cnt, 'stage', st, 'receipt_key', rk);
end $$;
revoke all on function invstock.lib_registry_stage_package(jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function invstock.lib_registry_stage_package(jsonb, jsonb, boolean) to service_role;
revoke all on function invstock.lib_registry_guard_snapshot() from public, anon, authenticated;
grant execute on function invstock.lib_registry_guard_snapshot() to service_role;

-- 4) Cohort 167 ánh xạ W1: ghi mã thực tế (Research: PNJ 85, FPT 53, NVL 29, MBB 0); không đổi quyền
update lib_metric_aliases set meta = meta || jsonb_build_object('w1_candidate_cohort', ticker || '_W1_CORP_REVIEW')
where meta ? 'w1_candidate_review_only' and not (meta ? 'w1_candidate_cohort');
