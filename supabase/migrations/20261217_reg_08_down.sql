-- Hoàn tác 20261217_reg_08_v002_followup.sql. Validator trở về bản reg_04 bằng cách chạy lại phần validator của reg_04.
set search_path = invstock, public;
-- validator bản reg_04 (không đọc cột nature_basis)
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

-- hàm tự kiểm bản 2 (reg_09) đọc bảng gói: bỏ đi; chạy lại reg_06 nếu cần hàm tự kiểm bản 1
drop function if exists invstock.lib_registry_w1_selftest();
drop function if exists invstock.lib_registry_stage_package(jsonb, jsonb, boolean), invstock.lib_registry_guard_snapshot();
delete from lib_observations_stage where stage_batch in (select delivery_key from lib_registry_stage_packages);
delete from lib_registry_receipts where receipt_key in (select receipt_key from lib_registry_stage_packages where receipt_key is not null);
delete from lib_registry_log where object = 'batch' and action = 'stage_package';
drop table if exists lib_registry_stage_packages;
delete from lib_metric_rules where metric_id in ('BANK_BVPS_PARENT','BANK_CIR') and rule_version = 2;
update lib_metric_rules set status = 'staging' where metric_id in ('BANK_BVPS_PARENT','BANK_CIR') and rule_version = 1;
delete from lib_registry_log where object = 'rule' and action = 'rule_v2_supersedes_v1';
alter table lib_metric_rules drop column if exists nature_basis, drop column if exists calculated_requires_lineage, drop column if exists change_note;
update lib_metric_aliases set meta = meta - 'w1_candidate_cohort' where meta ? 'w1_candidate_cohort';
