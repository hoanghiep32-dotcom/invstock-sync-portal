-- reg_56 (28/12/2026, lệnh Founder 21, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuFw3dfpzeDU8kUVj6mYgHv5).
-- Duyệt cả đề xuất REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001, áp vào Registry ở trạng thái CHỜ DUYỆT BẢN XUẤT, dựng METRIC_REGISTRY_v007.
-- 0) Ghi 30 quyết định qua lib_registry_proposal_item_decide (không sửa hàm, vẫn kiểm Founder) với lý do theo lệnh; một dòng nhật ký nói rõ ghi theo lệnh.
-- 1) Quy tắc nợ: CORP_SHORT_TERM_BORROWINGS@v2, CORP_BORROWINGS_TOTAL@v2 = v1 + nối 3 giá trị debt_type (đúng typed_rule của gói) + chốt máy
--    Founder duyệt thêm: debt_type = BORROWINGS_COMPOSITION_UNVERIFIED luôn HOLD (hold_values). Trạng thái 'proposed': bộ kiểm chưa dùng.
--    Khi Founder duyệt đúng sha256 bản v007: v2 → staging, v1 → retired (móc trong lib_registry_approve_export).
-- 2) Bộ kiểm tách thành lib_registry_validate_obs_rule(obs, rule) + vỏ lib_registry_validate_obs(obs) chọn quy tắc hiệu lực (bỏ qua retired và proposed);
--    thêm chốt hold_values. Hành vi với mọi quy tắc hiện có không đổi.
-- 3) CORP_EPS_BASIC: không đổi quy tắc; lưu hướng dẫn share_adjustment_basis (lib_metric_fill_guidance, 'proposed' → 'effective' khi duyệt bản xuất).
-- 4) BANK_CIR, BANK_PROVISION_USED: bật qua activate_ids khi Founder duyệt bản xuất (cơ chế v006). Quy tắc giữ v2 / v1.
-- 5) 25 mã BROKER_: định nghĩa draft (nhóm ngành mới 'securities') + quy tắc staging v1 theo typed_rule của gói. BROKER_ASSETS, BROKER_EQUITY có tên
--    hiển thị riêng. Draft nên không nhập được.
-- 6) Dựng bản xuất v7 (lib_registry_build_export_proposal, viết lại câu kích hoạt cho đề xuất bất kỳ). Bộ quét lib-intel-drive đẩy tệp lên
--    Cloud 2/04_SYNC_REPORTS. Không duyệt, không tạo lô, không ghi observations, không đổi dòng ưu tiên.
-- Quay lại: 20261228_reg_56_registry_v007_apply_build_down.sql.
set search_path = invstock, public, extensions;

do $pre$
begin
  if exists (select 1 from lib_registry_exports where version = 7 and approval_status <> 'superseded') then raise exception 'reg_56: đã có bản v7, dừng'; end if;
  if (select status from lib_registry_proposals where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001') is distinct from 'received'
     or (select proposal_sha256 from lib_registry_proposals where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001') <> '51ea464cb1b6f71dd252d75d9d73582bd86942f6cf03045179e58acac8553729'
  then raise exception 'reg_56: đề xuất v007 không ở trạng thái đã nhận đúng mã băm, dừng'; end if;
  if md5(pg_get_functiondef('lib_registry_validate_obs(jsonb)'::regprocedure)) <> 'c0cb9198936a6877261cdcbc020f194b'
     or md5(pg_get_functiondef('lib_registry_build_export_proposal(text,timestamptz,uuid)'::regprocedure)) <> 'd37f322223bcac9c37f132b201b6f5ad'
     or md5(pg_get_functiondef('lib_registry_approve_export(integer,text,uuid,jsonb)'::regprocedure)) <> 'a0d3dba95ecf699573acd27b124711a2'
  then raise exception 'reg_56: thân hàm khác bản đã kiểm, dừng'; end if;
end $pre$;

-- Lưu thân hàm cũ để quay lại đúng từng byte
create table if not exists lib_registry_fn_backup (backup_key text not null, fn text not null, def text not null, saved_at timestamptz not null default now(), primary key (backup_key, fn));
alter table lib_registry_fn_backup enable row level security;
revoke all on lib_registry_fn_backup from public, anon, authenticated;
insert into lib_registry_fn_backup (backup_key, fn, def)
select 'reg_56', f, pg_get_functiondef(f::regprocedure) from unnest(array['lib_registry_validate_obs(jsonb)', 'lib_registry_build_export_proposal(text,timestamptz,uuid)',
  'lib_registry_approve_export(integer,text,uuid,jsonb)']) f
on conflict do nothing;

-- 0) 30 quyết định của Founder (lệnh 21)
do $dec$
declare it record; n int := 0; founder constant uuid := '77c313b3-9326-41e3-a199-e9cc825d1022';
  reason constant text := 'Lệnh Founder 21 ngày 28/12/2026, gửi trong chat website';
begin
  for it in select metric_id from lib_registry_proposal_items where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001' order by metric_id loop
    perform lib_registry_proposal_item_decide('REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001', it.metric_id, 'approved', founder, reason);
    n := n + 1;
  end loop;
  if n <> 30 or exists (select 1 from lib_registry_proposal_items where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001' and decision <> 'approved') then
    raise exception 'reg_56: không đủ 30 quyết định'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001', 'proposal_decisions_recorded_by_order', founder, null,
    jsonb_build_object('items', n, 'decision', 'approved', 'reason', reason, 'recorded_by', 'Claude theo lệnh Founder 21 (migration reg_56), không qua nút Admin',
      'founder_message', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuFw3dfpzeDU8kUVj6mYgHv5'));
end $dec$;

-- Ràng buộc
alter table lib_metric_rules drop constraint if exists lib_metric_rules_status_check;
alter table lib_metric_rules add constraint lib_metric_rules_status_check check (status in ('staging', 'approved', 'retired', 'proposed'));
alter table lib_metric_defs drop constraint if exists lib_metric_defs_sector_check;
alter table lib_metric_defs add constraint lib_metric_defs_sector_check check (sector in ('bank', 'cross', 'market', 'real_estate', 'retail_jewelry', 'technology', 'securities'));

-- 2) Bộ kiểm
create or replace function lib_registry_validate_obs_rule(p_obs jsonb, r lib_metric_rules)
 returns jsonb language plpgsql stable set search_path to 'invstock', 'public'
as $function$
declare
  e lib_entities; errs text[] := '{}'; holds text[] := '{}'; warns text[] := '{}';
  pt text := p_obs->>'period_type';
  ps date := nullif(p_obs->>'period_start','')::date; pe date := nullif(p_obs->>'period_end','')::date;
  v numeric := case when jsonb_typeof(p_obs->'value') = 'number' then (p_obs->>'value')::numeric end;
  dims jsonb := coalesce(p_obs->'dims', '{}'::jsonb); k text; spec jsonb; dv text; xor_n int; has_expense_basis boolean := false;
begin
  if r.metric_id is null then return jsonb_build_object('status','hold','errors','[]'::jsonb,'holds',jsonb_build_array('no_typed_rule_for_metric'),'warnings','[]'::jsonb); end if;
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
        if pt = 'TTM' then holds := array_append(holds, 'ttm_needs_source_checked_fiscal_calendar');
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

  -- chiều (dims): không tự gán; thiếu/UNKNOWN/rỗng → hold; sai enum → reject; giá trị trong hold_values → hold (reg_56, lệnh Founder 21)
  for k, spec in select * from jsonb_each(coalesce(r.dimensions->'required','{}'::jsonb)) loop
    if k = 'expense_basis' then has_expense_basis := true; end if;
    dv := dims->>k;
    if dv is null or btrim(dv) = '' or upper(btrim(dv)) = 'UNKNOWN' then holds := array_append(holds, format('dim_missing_or_unknown:%s', k)); continue; end if;
    if spec->>'type' = 'enum' and not (spec->'allowed' ? dv) then errs := array_append(errs, format('dim_value_not_allowed:%s=%s', k, dv)); end if;
    if spec ? 'hold_values' and spec->'hold_values' ? dv then holds := array_append(holds, format('dim_value_held_until_founder_exception:%s=%s', k, dv)); end if;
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
    if spec ? 'hold_values' and spec->'hold_values' ? dv then holds := array_append(holds, format('dim_value_held_until_founder_exception:%s=%s', k, dv)); end if;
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
end $function$;

create or replace function lib_registry_validate_obs(p_obs jsonb)
 returns jsonb language plpgsql stable set search_path to 'invstock', 'public'
as $function$
declare r lib_metric_rules;
begin
  -- Quy tắc hiệu lực: phiên bản cao nhất không retired và không 'proposed' (quy tắc chờ Founder duyệt bản xuất chưa được dùng).
  select * into r from lib_metric_rules where metric_id = p_obs->>'metric_id' and status not in ('retired', 'proposed') order by rule_version desc limit 1;
  if not found then return jsonb_build_object('status','hold','errors','[]'::jsonb,'holds',jsonb_build_array('no_typed_rule_for_metric'),'warnings','[]'::jsonb); end if;
  return lib_registry_validate_obs_rule(p_obs, r);
end $function$;
revoke all on function lib_registry_validate_obs_rule(jsonb, lib_metric_rules) from public, anon, authenticated;
grant execute on function lib_registry_validate_obs_rule(jsonb, lib_metric_rules) to service_role;

-- 2b) Hai hàm khác chọn "quy tắc mới nhất không retired": bỏ qua cả 'proposed' (sửa đúng một cụm chữ, thân còn lại giữ nguyên)
do $pf$
declare f text; d text; d2 text;
begin
  foreach f in array array['lib_registry_import_scope()', 'lib_registry_rule_typed(text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    insert into lib_registry_fn_backup (backup_key, fn, def) values ('reg_56', f, d) on conflict do nothing;
    d2 := replace(d, 'r.status <> ''retired''', 'r.status not in (''retired'', ''proposed'')');
    if d2 = d then raise exception 'reg_56: không thấy cụm cần sửa trong %', f; end if;
    execute d2;
  end loop;
end $pf$;

-- 1) Quy tắc nợ v2 (proposed) = v1 + 3 giá trị debt_type + chốt máy
insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency,
  scale_to_base, sign, allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage,
  change_note, hold_only, limits, disposition, formula_reference_only)
select r.metric_id, 2, 'V007_PROPOSAL', 'proposed', r.scope_allowed, r.allowed_period_types, r.excluded_periods,
  jsonb_set(jsonb_set(r.dimensions, '{required,debt_type,allowed}', m->'typed_rule'->'dimensions'->'required'->'debt_type'->'allowed'),
    '{required,debt_type,hold_values}', '["BORROWINGS_COMPOSITION_UNVERIFIED"]'),
  r.unit, r.currency, r.scale_to_base, r.sign, r.allowed_nature, r.definition_constraint, r.source_rule,
  r.condition || ' Chốt máy (Founder duyệt, lệnh 21 ngày 28/12/2026): debt_type = BORROWINGS_COMPOSITION_UNVERIFIED luôn HOLD cho đến khi Founder duyệt riêng một ngoại lệ.',
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28.json', '51ea464cb1b6f71dd252d75d9d73582bd86942f6cf03045179e58acac8553729',
  r.nature_basis, r.calculated_requires_lineage,
  'Đề xuất v007 (Research 28/12/2026), Founder duyệt lệnh 21: chỉ nối 3 giá trị debt_type vào v1, thêm chốt hold_values. Chờ Founder duyệt bản xuất v7; khi duyệt v2 → staging, v1 → retired.',
  r.hold_only, r.limits, 'PROPOSED_V007_APPEND_DEBT_TYPE', r.formula_reference_only
from lib_metric_rules r
join lib_registry_proposals p on p.proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001'
cross join lateral (select x from jsonb_array_elements(p.body->'metrics') x where x->>'metric_id' = r.metric_id and x->'typed_rule'->>'action' = 'APPEND_DEBT_TYPE_ONLY') t(m)
where r.metric_id in ('CORP_SHORT_TERM_BORROWINGS', 'CORP_BORROWINGS_TOTAL') and r.rule_version = 1 and r.status = 'staging';

-- 5) 25 mã BROKER_ (draft) + quy tắc staging v1
insert into lib_metric_defs (metric_id, sector, grp, sort, is_core, name_vi, unit, flow, definition, scope_note, chart_ok, definition_version, status, kind,
  time_basis, formula_expr, formula_exec_allowed, unit_scale, currency, dimension_schema, review_status, review_note, proposal_source, proposal)
select m->>'metric_id', 'securities',
  case when m->'time_basis' = '["POINT"]'::jsonb then 'scale' else 'results' end,
  2000 + row_number() over (order by ord), false,
  case m->>'metric_id' when 'BROKER_ASSETS' then 'Tổng tài sản (công ty chứng khoán)' when 'BROKER_EQUITY' then 'Vốn chủ sở hữu (công ty chứng khoán)' else m->>'name_vi' end,
  m->>'unit', m->'time_basis' <> '["POINT"]'::jsonb, m->>'definition',
  'Phạm vi theo tổ chức phát hành: SSI hợp nhất, VIX riêng (issuer). ' || coalesce(m->>'control', ''), true, (m->>'definition_version')::int, 'draft', 'observation',
  array(select jsonb_array_elements_text(m->'time_basis')), null, false, (m->>'unit_scale')::numeric, m->>'currency', m->'typed_rule'->'dimensions',
  'PROPOSED', 'Đề xuất v007, Founder duyệt định nghĩa nháp (lệnh 21). Chưa nhập được cho tới khi có lệnh bật.',
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28.json sha256:51ea464cb1b6f71dd252d75d9d73582bd86942f6cf03045179e58acac8553729',
  jsonb_build_object('source', m->'source', 'transformation', m->'transformation', 'missing_policy', m->'missing_policy', 'classification', m->'classification', 'review_action', m->'review_action')
from lib_registry_proposals p, jsonb_array_elements(p.body->'metrics') with ordinality t(m, ord)
where p.proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001' and p.body->'new_metric_ids' ? (m->>'metric_id');

insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency,
  scale_to_base, sign, allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage,
  change_note, hold_only, limits, disposition)
select m->>'metric_id', 1, 'V007_BROKER_PROPOSAL', 'staging', array(select jsonb_array_elements_text(m->'typed_rule'->'scope_allowed')),
  array(select jsonb_array_elements_text(m->'typed_rule'->'allowed_period_types')), coalesce(m->'typed_rule'->'excluded_periods', '[]'::jsonb),
  m->'typed_rule'->'dimensions', m->>'unit', m->>'currency', (m->>'unit_scale')::numeric, m->'typed_rule'->>'sign',
  array(select jsonb_array_elements_text(m->'typed_rule'->'allowed_nature')), m->>'definition',
  format('%s dòng %s (%s), phép đổi %s', m->'source'->>'form', m->'source'->'line_codes'->>0, m->'source'->>'line_name_vi', m->>'transformation'),
  coalesce(m->>'control', ''), 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28.json', '51ea464cb1b6f71dd252d75d9d73582bd86942f6cf03045179e58acac8553729',
  m->'typed_rule'->'nature_basis', coalesce((m->'typed_rule'->>'calculated_requires_lineage')::boolean, false),
  'Đề xuất v007 (Research 28/12/2026), Founder duyệt lệnh 21: mã mới dạng nháp, quy tắc staging. Không nhập được khi mã còn draft.',
  false, '{}'::jsonb, 'PROPOSED_V007_NEW_DRAFT'
from lib_registry_proposals p, jsonb_array_elements(p.body->'metrics') m
where p.proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001' and p.body->'new_metric_ids' ? (m->>'metric_id');

-- 3) Hướng dẫn điền share_adjustment_basis cho CORP_EPS_BASIC (không đổi quy tắc)
create table if not exists lib_metric_fill_guidance (
  guidance_id bigserial primary key,
  metric_id text not null references lib_metric_defs (metric_id),
  dim_key text not null,
  ticker text,
  period_label text,
  basis_code text,
  guidance_text text not null,
  proposal_id text references lib_registry_proposals (proposal_id),
  status text not null default 'proposed' check (status in ('proposed', 'effective', 'retired')),
  effective_export_version int,
  created_at timestamptz not null default now(),
  unique (metric_id, dim_key, ticker, period_label, proposal_id)
);
alter table lib_metric_fill_guidance enable row level security;
revoke all on lib_metric_fill_guidance from public, anon, authenticated;
grant select on lib_metric_fill_guidance to service_role;
insert into lib_metric_fill_guidance (metric_id, dim_key, ticker, period_label, basis_code, guidance_text, proposal_id) values
 ('CORP_EPS_BASIC', 'share_adjustment_basis', null, null, 'REPORTED_Q_DENOMINATOR_YTD_ONLY',
  (select body->'controls'->>'EPS' from lib_registry_proposals where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001'),
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001'),
 ('CORP_EPS_BASIC', 'share_adjustment_basis', 'NVL', 'Q3/2026', 'REPORTED_Q_DENOMINATOR_YTD_ONLY',
  'REPORTED_Q_DENOMINATOR_YTD_ONLY | NVL HN Q3/2026 | PDF 13 dòng 70, TM29(a) tr.80 chỉ 9T, TM26(b) tr.74–75 phát hành tăng vốn từ vốn chủ và thay đổi vốn | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.',
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001'),
 ('CORP_EPS_BASIC', 'share_adjustment_basis', 'FPT', 'Q3/2026', 'REPORTED_Q_DENOMINATOR_YTD_ONLY',
  'REPORTED_Q_DENOMINATOR_YTD_ONLY | FPT HN Q3/2026 | PDF 7 dòng 70, TM27 tr.46 chỉ 9T, cổ tức cổ phiếu 21/09/2026, hồi tố kỳ so sánh 9T2025 | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.',
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001'),
 ('CORP_EPS_BASIC', 'share_adjustment_basis', 'MSN', 'Q3/2026', 'REPORTED_Q_DENOMINATOR_YTD_ONLY',
  'REPORTED_Q_DENOMINATOR_YTD_ONLY | MSN HN Q3/2026 | PDF 12 dòng 70, TM31 tr.69 chỉ 9T, ảnh hưởng phát hành thu tiền theo TM24 tr.65–66 | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.',
  'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001')
on conflict do nothing;

-- Đề xuất: quy tắc thêm (để móc duyệt chuyển proposed → staging)
update lib_registry_proposals set rules_added = array['CORP_SHORT_TERM_BORROWINGS@v2', 'CORP_BORROWINGS_TOTAL@v2']
  || array(select x->>'metric_id' || '@v1' from jsonb_array_elements(body->'metrics') x where body->'new_metric_ids' ? (x->>'metric_id') order by x->>'metric_id')
 where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';

-- 6a) Dựng bản xuất theo đề xuất: câu kích hoạt và khối proposal chung cho mọi đề xuất (v006 viết cứng "mã CORP")
create or replace function lib_registry_build_export_proposal(p_proposal text, p_effective_at timestamp with time zone, p_actor uuid)
 returns table(export_id bigint, version integer, sha256 text, bytes integer, file_name text)
 language plpgsql security definer set search_path to 'invstock', 'public', 'extensions'
as $function$
declare pr lib_registry_proposals; r record; b jsonb; sc jsonb; add jsonb; t text; h text; n int; man jsonb; act text; pblock jsonb; pending jsonb; guide jsonb; dec jsonb;
begin
  select * into pr from lib_registry_proposals where proposal_id = p_proposal for update;
  if not found then raise exception 'proposal_not_found'; end if;
  if pr.status <> 'received' then raise exception 'proposal_not_received:%', pr.status; end if;
  if (select max(e.version) from lib_registry_exports e where e.approval_status <> 'superseded') <> pr.parent_version then raise exception 'parent_not_latest'; end if;
  if (select e.sha256 from lib_registry_exports e where e.version = pr.parent_version and e.approval_status = 'approved') is distinct from pr.parent_sha256 then
    raise exception 'parent_sha_or_approval_mismatch'; end if;
  if exists (select 1 from lib_metric_defs d where d.metric_id = any (pr.activate_ids) and d.status <> 'draft') then raise exception 'activate_ids_not_draft'; end if;
  if exists (select 1 from unnest(pr.activate_ids) m where not exists (select 1 from lib_metric_rules x where x.metric_id = m and x.status not in ('retired', 'proposed'))) then
    raise exception 'activate_ids_without_rule'; end if;
  -- đề xuất duyệt từng mã (reg_54): mọi mã phải được Founder duyệt
  if exists (select 1 from lib_registry_proposal_items i where i.proposal_id = pr.proposal_id and i.decision <> 'approved') then raise exception 'proposal_items_not_all_approved'; end if;
  if exists (select 1 from unnest(pr.rules_added) ra where not exists (select 1 from lib_metric_rules x where x.metric_id || '@v' || x.rule_version = ra and x.status in ('proposed', 'staging'))) then
    raise exception 'rules_added_missing'; end if;

  select * into r from lib_registry_build_export_scoped(p_effective_at, p_actor) x limit 1;
  if r.version <> pr.target_version then raise exception 'target_version_mismatch:%', r.version; end if;
  select e.body, e.manifest into b, man from lib_registry_exports e where e.export_id = r.export_id;
  sc := b->'import_scope';
  select jsonb_agg(jsonb_build_object('metric_id', d.metric_id, 'sector', d.sector, 'name_vi', d.name_vi,
           'rule', (select x.metric_id || '@v' || x.rule_version from lib_metric_rules x where x.metric_id = d.metric_id and x.status not in ('retired', 'proposed') order by x.rule_version desc limit 1),
           'rule_status', (select x.status from lib_metric_rules x where x.metric_id = d.metric_id and x.status not in ('retired', 'proposed') order by x.rule_version desc limit 1),
           'hold_only', coalesce((select x.hold_only from lib_metric_rules x where x.metric_id = d.metric_id and x.status not in ('retired', 'proposed') order by x.rule_version desc limit 1), false),
           'via_proposal', pr.proposal_id, 'status_in_defs', d.status, 'becomes_active_on_approval', true) order by d.metric_id)
    into add from lib_metric_defs d where d.metric_id = any (pr.activate_ids);
  sc := jsonb_set(sc, '{importable}', (select jsonb_agg(x order by x->>'metric_id') from jsonb_array_elements((sc->'importable') || coalesce(add, '[]'::jsonb)) x));
  sc := jsonb_set(sc, '{not_importable,draft}', (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_array_elements_text(sc->'not_importable'->'draft') x where not (x = any (pr.activate_ids))));
  sc := jsonb_set(sc, '{counts}', (sc->'counts') || jsonb_build_object(
          'importable', (sc->'counts'->>'importable')::int + cardinality(pr.activate_ids),
          'draft', (sc->'counts'->>'draft')::int - cardinality(pr.activate_ids),
          'importable_active_now', (sc->'counts'->>'importable')::int,
          'importable_on_approval_via_proposal', cardinality(pr.activate_ids)));
  -- quy tắc 'proposed' trở thành quy tắc kiểm khi duyệt: ghi đúng mã@phiên bản sẽ dùng trong importable
  select coalesce(jsonb_agg(jsonb_build_object('rule', x.metric_id || '@v' || x.rule_version, 'replaces',
           (select string_agg(o.metric_id || '@v' || o.rule_version, ', ') from lib_metric_rules o where o.metric_id = x.metric_id and o.rule_version < x.rule_version and o.status not in ('retired', 'proposed')),
           'change_note', x.change_note) order by x.metric_id), '[]'::jsonb)
    into pending from lib_metric_rules x where x.metric_id || '@v' || x.rule_version = any (pr.rules_added) and x.status = 'proposed';
  sc := jsonb_set(sc, '{importable}', (select jsonb_agg(case when exists (select 1 from jsonb_array_elements(pending) pp where split_part(pp->>'rule', '@', 1) = i->>'metric_id')
          then i || jsonb_build_object('rule', (select pp->>'rule' from jsonb_array_elements(pending) pp where split_part(pp->>'rule', '@', 1) = i->>'metric_id'),
                                       'rule_status', 'staging_on_approval', 'rule_before_approval', i->>'rule')
          else i end order by i->>'metric_id') from jsonb_array_elements(sc->'importable') i));
  sc := sc || jsonb_build_object('rule', 'Chỉ mã trong importable được nhập khi bản này được Founder duyệt; mỗi quan sát vẫn phải qua quy tắc kiểm ghi kèm (metric_id@rule_version). Mã có via_proposal đang draft và chỉ đổi sang active khi Founder duyệt đúng sha256 bản này. Quy tắc rule_status = staging_on_approval chỉ thay quy tắc cũ khi Founder duyệt đúng sha256 bản này. Mã trong not_importable giữ nguyên trạng thái, chưa nhập được.');
  select coalesce(jsonb_agg(jsonb_build_object('metric_id', g.metric_id, 'dim_key', g.dim_key, 'ticker', g.ticker, 'period_label', g.period_label, 'basis_code', g.basis_code, 'text', g.guidance_text) order by g.guidance_id), '[]'::jsonb)
    into guide from lib_metric_fill_guidance g where g.proposal_id = pr.proposal_id and g.status = 'proposed';
  select jsonb_build_object('items', count(*), 'approved', count(*) filter (where i.decision = 'approved'), 'reason', max(i.decision_reason), 'decided_at', max(i.decided_at))
    into dec from lib_registry_proposal_items i where i.proposal_id = pr.proposal_id;
  pblock := jsonb_build_object('proposal_id', pr.proposal_id, 'source_file_name', pr.source_file_name, 'proposal_sha256', pr.proposal_sha256,
    'manifest_sha256', pr.manifest_sha256, 'parent', jsonb_build_object('version', pr.parent_version, 'sha256', pr.parent_sha256),
    'activate_on_founder_approval', to_jsonb(pr.activate_ids), 'held_draft', pr.held, 'rules_added', to_jsonb(pr.rules_added),
    'rules_switch_on_approval', pending, 'fill_guidance_on_approval', guide, 'founder_item_decisions', dec,
    'unchanged', jsonb_build_array('aliases', 'relations', 'entities', 'observations', 'preferred', 'FV', 'MOS', 'scorecard', 'Risk Gate'),
    'formula_exec_allowed', false, 'authorized_by', pr.authorized_by);
  act := format('Bản này giữ %s mã active hiện có, bật thêm %s mã (%s) theo đề xuất %s khi Founder duyệt đúng sha256 trong Admin; %s quy tắc mới (%s) thay quy tắc cũ khi duyệt; %s hướng dẫn điền có hiệu lực khi duyệt. Giữ nháp, chưa bật: %s. Công thức không chạy. %s mã draft khác và %s mã hold chưa nhập được.',
    sc->'counts'->>'importable_active_now', cardinality(pr.activate_ids), coalesce(array_to_string(pr.activate_ids, ', '), ''), pr.proposal_id,
    jsonb_array_length(pending), coalesce((select string_agg(pp->>'rule', ', ') from jsonb_array_elements(pending) pp), 'không'), jsonb_array_length(guide),
    coalesce((select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), 'không mã nào'),
    sc->'counts'->>'draft', sc->'counts'->>'hold');
  b := b || jsonb_build_object('import_scope', sc, 'activation', act, 'proposal', pblock);
  t := b::text; h := encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'); n := octet_length(convert_to(t, 'UTF8'));
  man := man || jsonb_build_object('sha256', h, 'bytes', n, 'activation', act, 'import_scope_summary', sc->'counts', 'proposal', pblock,
    'diff', coalesce(man->'diff', '{}'::jsonb) || jsonb_build_object('import_scope', jsonb_build_object('added', false,
      'importable_added_on_approval', to_jsonb(pr.activate_ids), 'held_draft', pr.held, 'rules_switch_on_approval', pending)));
  delete from lib_registry_outbox o where o.file_name = regexp_replace(r.file_name, '\.json$', '') || '_RELEASE_MANIFEST.json' and o.uploaded_at is null;
  update lib_registry_exports e set body = b, body_text = t, sha256 = h, bytes = n, manifest = man where e.export_id = r.export_id;
  update lib_registry_log l set after = l.after || jsonb_build_object('sha256', h, 'import_scope', sc->'counts', 'built_by', 'lib_registry_build_export_proposal', 'proposal', pr.proposal_id)
   where l.object = 'export' and l.object_id = r.version::text and l.action = 'export' and l.after->>'file_name' = r.file_name;
  update lib_registry_proposals set status = 'built', export_version = r.version where proposal_id = pr.proposal_id;
  return query select r.export_id, r.version, h, n, r.file_name;
end $function$;

-- 6b) Móc duyệt: thêm bước chuyển quy tắc 'proposed' → staging (quy tắc cũ cùng mã → retired) và hướng dẫn điền → effective
create or replace function lib_registry_approve_export(p_version integer, p_sha256 text, p_actor uuid, p_shown jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare e record; latest int; pr record; n int := 0; nr int := 0; ng int := 0; rr record;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  select max(x.version) into latest from invstock.lib_registry_exports x where x.approval_status <> 'superseded';
  if p_version is distinct from latest then raise exception 'not_latest'; end if;
  select * into e from invstock.lib_registry_exports x where x.version = p_version and x.approval_status <> 'superseded' for update;
  if not found then raise exception 'export_not_found'; end if;
  if e.approval_status <> 'for_acceptance' then raise exception 'export_not_pending'; end if;
  if p_sha256 is distinct from e.sha256 then raise exception 'sha256_mismatch'; end if;
  if e.body_text is null or encode(extensions.digest(convert_to(e.body_text, 'UTF8'), 'sha256'), 'hex') <> e.sha256 then raise exception 'stored_text_sha_mismatch'; end if;
  update invstock.lib_registry_exports x set approval_status = 'approved', approved_by = p_actor, approved_at = now() where x.export_id = e.export_id;
  select * into pr from invstock.lib_registry_proposals p where p.export_version = p_version and p.status = 'built' for update;
  if found then
    if (e.body->'proposal'->>'proposal_sha256') is distinct from pr.proposal_sha256 then raise exception 'proposal_block_mismatch'; end if;
    update invstock.lib_metric_defs d set status = 'active', updated_at = now() where d.metric_id = any (pr.activate_ids) and d.status = 'draft';
    get diagnostics n = row_count;
    if n <> cardinality(pr.activate_ids) then raise exception 'proposal_activation_count:%/%', n, cardinality(pr.activate_ids); end if;
    -- reg_56: quy tắc chờ duyệt ghi trong bản xuất (rules_switch_on_approval) mới có hiệu lực
    for rr in select x.metric_id, x.rule_version from invstock.lib_metric_rules x
              where x.metric_id || '@v' || x.rule_version = any (pr.rules_added) and x.status = 'proposed' loop
      if not exists (select 1 from jsonb_array_elements(coalesce(e.body->'proposal'->'rules_switch_on_approval', '[]'::jsonb)) s where s->>'rule' = rr.metric_id || '@v' || rr.rule_version) then
        raise exception 'proposed_rule_not_in_export:%@v%', rr.metric_id, rr.rule_version; end if;
      update invstock.lib_metric_rules x set status = 'retired' where x.metric_id = rr.metric_id and x.rule_version < rr.rule_version and x.status not in ('retired', 'proposed');
      update invstock.lib_metric_rules x set status = 'staging' where x.metric_id = rr.metric_id and x.rule_version = rr.rule_version;
      nr := nr + 1;
    end loop;
    update invstock.lib_metric_fill_guidance g set status = 'effective', effective_export_version = p_version where g.proposal_id = pr.proposal_id and g.status = 'proposed';
    get diagnostics ng = row_count;
    update invstock.lib_registry_proposals p set status = 'approved', approved_at = now() where p.proposal_id = pr.proposal_id;
    insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
    values ('metric', pr.proposal_id, 'activate_via_proposal', p_actor, jsonb_build_object('status', 'draft', 'metrics', to_jsonb(pr.activate_ids)),
            jsonb_build_object('status', 'active', 'export_version', p_version, 'sha256', e.sha256, 'held_draft', pr.held, 'rules_switched', nr, 'guidance_effective', ng));
  end if;
  insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', p_version::text, 'approve', p_actor, jsonb_build_object('approval_status', 'for_acceptance'),
          jsonb_build_object('approval_status', 'approved', 'sha256', e.sha256, 'file_name', e.file_name, 'shown_to_founder', p_shown, 'activated_via_proposal', n, 'rules_switched', nr));
  return jsonb_build_object('version', p_version, 'sha256', e.sha256, 'approval_status', 'approved', 'activated', n, 'rules_switched', nr, 'guidance_effective', ng);
end $function$;
revoke all on function lib_registry_build_export_proposal(text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function lib_registry_approve_export(integer, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function lib_registry_build_export_proposal(text, timestamptz, uuid), lib_registry_approve_export(integer, text, uuid, jsonb) to service_role;

-- Phép tự kiểm v007 (chạy được trước và sau khi duyệt bản xuất)
create or replace function lib_registry_v007_selftest() returns jsonb
language plpgsql stable set search_path to 'invstock', 'public' as $function$
declare out jsonb := '[]'; r2a lib_metric_rules; r2b lib_metric_rules; o jsonb; v jsonb; approved boolean;
  fill_hpg constant jsonb := '{"debt_type":"BORROWINGS_COMPOSITION_UNVERIFIED"}';
begin
  approved := exists (select 1 from lib_registry_proposals where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001' and status = 'approved');
  select * into r2a from lib_metric_rules where metric_id = 'CORP_SHORT_TERM_BORROWINGS' and rule_version = 2;
  select * into r2b from lib_metric_rules where metric_id = 'CORP_BORROWINGS_TOTAL' and rule_version = 2;
  -- V7-01/02: HPG-19, HPG-20 điền BORROWINGS_COMPOSITION_UNVERIFIED → HOLD theo chốt máy (quy tắc v2)
  select to_jsonb(s) - 'obs_id' into o from lib_observations_stage s where source_obs_id = 'HPG_FS_Q3_2026_HOSE_v001-19';
  v := lib_registry_validate_obs_rule(o || jsonb_build_object('dims', (o->'dims') || fill_hpg), r2a);
  out := out || jsonb_build_object('id', 'V7-01', 'pass', v->>'status' = 'hold' and v->'holds' ? 'dim_value_held_until_founder_exception:debt_type=BORROWINGS_COMPOSITION_UNVERIFIED', 'actual', v);
  select to_jsonb(s) - 'obs_id' into o from lib_observations_stage s where source_obs_id = 'HPG_FS_Q3_2026_HOSE_v001-20';
  v := lib_registry_validate_obs_rule(o || jsonb_build_object('dims', (o->'dims') || fill_hpg), r2b);
  out := out || jsonb_build_object('id', 'V7-02', 'pass', v->>'status' = 'hold' and v->'holds' ? 'dim_value_held_until_founder_exception:debt_type=BORROWINGS_COMPOSITION_UNVERIFIED', 'actual', v);
  -- V7-03: chốt cũng giữ HOLD qua bộ kiểm hiệu lực sau khi duyệt; trước khi duyệt v1 còn hiệu lực nên giá trị này bị từ chối (ngoài enum v1)
  select to_jsonb(s) - 'obs_id' into o from lib_observations_stage s where source_obs_id = 'HPG_FS_Q3_2026_HOSE_v001-19';
  v := lib_registry_validate_obs(o || jsonb_build_object('dims', (o->'dims') || fill_hpg));
  out := out || jsonb_build_object('id', 'V7-03', 'pass', case when approved then v->>'status' = 'hold' else v->>'status' = 'reject' end, 'actual', v, 'registry_v007_approved', approved);
  -- V7-04/05: NVL-21, MSN-22 với giá trị mới → hợp lệ theo v2
  select to_jsonb(s) - 'obs_id' into o from lib_observations_stage s where source_obs_id = 'NVL_FS_Q3_2026_HOSE_v001-21';
  v := lib_registry_validate_obs_rule(o || jsonb_build_object('dims', (o->'dims') || '{"debt_type":"BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE"}'), r2a);
  out := out || jsonb_build_object('id', 'V7-04', 'pass', v->>'status' = 'valid', 'actual', v);
  select to_jsonb(s) - 'obs_id' into o from lib_observations_stage s where source_obs_id = 'MSN_FS_Q3_2026_HOSE_v001-22';
  v := lib_registry_validate_obs_rule(o || jsonb_build_object('dims', (o->'dims') || '{"debt_type":"BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE"}'), r2b);
  out := out || jsonb_build_object('id', 'V7-05', 'pass', v->>'status' = 'valid', 'actual', v);
  -- V7-06: v2 chỉ khác v1 ở debt_type (allowed nối thêm, hold_values) và ghi chú
  out := out || jsonb_build_object('id', 'V7-06', 'pass', (select bool_and(
      (n.dimensions #- '{required,debt_type}') = (o1.dimensions #- '{required,debt_type}')
      and (n.dimensions->'required'->'debt_type'->'allowed') @> (o1.dimensions->'required'->'debt_type'->'allowed')
      and jsonb_array_length(n.dimensions->'required'->'debt_type'->'allowed') = 4
      and (n.dimensions->'required'->'debt_type'->'hold_values') = '["BORROWINGS_COMPOSITION_UNVERIFIED"]'::jsonb
      and n.scope_allowed = o1.scope_allowed and n.allowed_period_types = o1.allowed_period_types and n.allowed_nature = o1.allowed_nature and n.sign = o1.sign
      and n.unit = o1.unit and n.nature_basis is not distinct from o1.nature_basis and n.calculated_requires_lineage is not distinct from o1.calculated_requires_lineage)
    from lib_metric_rules n join lib_metric_rules o1 on o1.metric_id = n.metric_id and o1.rule_version = 1
    where n.metric_id in ('CORP_SHORT_TERM_BORROWINGS', 'CORP_BORROWINGS_TOTAL') and n.rule_version = 2), 'actual', null);
  -- V7-07: 25 mã BROKER_ là draft, có quy tắc staging, nhóm securities
  out := out || jsonb_build_object('id', 'V7-07', 'pass', (select count(*) from lib_metric_defs d where d.metric_id like 'BROKER\_%' and d.status = 'draft' and d.sector = 'securities'
      and exists (select 1 from lib_metric_rules x where x.metric_id = d.metric_id and x.rule_version = 1 and x.status = 'staging')) = 25, 'actual', null);
  -- V7-08: tên hiển thị BROKER_ASSETS / BROKER_EQUITY khác BANK_ASSETS / BANK_EQUITY
  out := out || jsonb_build_object('id', 'V7-08', 'pass', not exists (select 1 from lib_metric_defs a join lib_metric_defs b on lower(a.name_vi) = lower(b.name_vi) and a.metric_id < b.metric_id
      where a.metric_id like 'BROKER\_%' or b.metric_id like 'BROKER\_%'), 'actual', null);
  -- V7-09: ba mã CORP vẫn active; BANK_CIR/BANK_PROVISION_USED draft trước duyệt, active sau duyệt
  out := out || jsonb_build_object('id', 'V7-09', 'pass', (select count(*) from lib_metric_defs where metric_id in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL','CORP_EPS_BASIC') and status = 'active') = 3
      and (select count(*) from lib_metric_defs where metric_id in ('BANK_CIR','BANK_PROVISION_USED') and status = case when approved then 'active' else 'draft' end) = 2, 'actual', null);
  -- V7-10: quy tắc hiệu lực của hai mã nợ: v1 trước duyệt, v2 sau duyệt; EPS v1 không đổi
  out := out || jsonb_build_object('id', 'V7-10', 'pass',
      (select rule_version from lib_metric_rules where metric_id = 'CORP_SHORT_TERM_BORROWINGS' and status not in ('retired','proposed') order by rule_version desc limit 1) = case when approved then 2 else 1 end
      and (select rule_version from lib_metric_rules where metric_id = 'CORP_BORROWINGS_TOTAL' and status not in ('retired','proposed') order by rule_version desc limit 1) = case when approved then 2 else 1 end
      and (select count(*) from lib_metric_rules where metric_id = 'CORP_EPS_BASIC' and status <> 'retired') = 1, 'actual', null);
  return jsonb_build_object('passed', (select count(*) from jsonb_array_elements(out) x where (x->>'pass')::boolean), 'total', jsonb_array_length(out), 'cases', out);
end $function$;
revoke all on function lib_registry_v007_selftest() from public, anon, authenticated;
grant execute on function lib_registry_v007_selftest() to service_role;

-- 6c) Dựng bản xuất v7
do $build$
declare r record; t jsonb;
begin
  t := lib_registry_v007_selftest();
  if (t->>'passed')::int <> (t->>'total')::int then raise exception 'reg_56: tự kiểm v007 trước dựng không đạt: %', t; end if;
  select * into r from lib_registry_build_export_proposal('REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001', now(), null) x limit 1;
  if r.version <> 7 then raise exception 'reg_56: bản dựng không phải v7'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'V007_SELFTEST', 'selftest_before_export_v7', null, null, t || jsonb_build_object('export', to_jsonb(r)));
end $build$;

-- 3) Bất biến
do $chk$
declare ex lib_registry_exports;
begin
  select * into ex from lib_registry_exports where version = 7 and approval_status <> 'superseded';
  if ex.approval_status <> 'for_acceptance' or ex.body->'predecessor'->>'sha256' <> 'ed89c3699a6338ff152db3cfcc2c5637434ddcf44359c6efdb385401121e13b4'
     or (ex.body->'predecessor'->>'version')::int <> 6 or encode(digest(convert_to(ex.body_text, 'UTF8'), 'sha256'), 'hex') <> ex.sha256 then
    raise exception 'reg_56: bản v7 sai bản cha hoặc mã băm'; end if;
  if (select count(*) from lib_metric_defs where status = 'active') <> 55
     or (select count(*) from lib_observations) <> 320 or (select count(*) from lib_observations where is_preferred) <> 179
     or (select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) from lib_observations) <> 'a1b2128e0fdfee92b006238aadc340ad'
     or (lib_registry_b35_selftest()->>'passed')::int <> 11 or (lib_registry_w1_selftest()->>'passed')::int <> 19
  then raise exception 'reg_56: bất biến không giữ (active %, B35 %, W1 %)', (select count(*) from lib_metric_defs where status = 'active'),
         lib_registry_b35_selftest()->>'passed', lib_registry_w1_selftest()->>'passed'; end if;
  -- 53 mã active khác: định nghĩa và quy tắc hiệu lực không đổi so với ảnh chụp trước lệnh (đã chụp ở reg_54)
  if (select md5(string_agg(metric_id||':'||status||':'||definition_version, ',' order by metric_id)) from lib_metric_defs where metric_id not like 'BROKER\_%') <> 'd9d33cf61d4946a176c3300023f7919c'
     or (select md5(string_agg(metric_id||':'||rule_version||':'||status||':'||dimensions::text||':'||array_to_string(scope_allowed,'|')||':'||array_to_string(allowed_period_types,'|')||':'||array_to_string(allowed_nature,'|')||':'||sign, ',' order by metric_id, rule_version))
         from lib_metric_rules where metric_id not like 'BROKER\_%' and not (metric_id in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and rule_version = 2)) <> 'a33726d6103c5feec2e1cbc665e1d47b'
     or (select md5(string_agg(to_jsonb(r)::text, ',' order by metric_id, rule_version)) from lib_metric_rules r
         where cohort not in ('V007_PROPOSAL', 'V007_BROKER_PROPOSAL')) <> '3389a97b501cc82c181f9daeda093986'
  then raise exception 'reg_56: định nghĩa hoặc quy tắc hiện có bị đổi'; end if;
end $chk$;
