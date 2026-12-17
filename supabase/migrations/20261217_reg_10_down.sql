-- Rollback reg_10 (+ reg_11): xóa dữ liệu staging/rà soát/fixture/alias đề xuất/quy tắc BANK35 do reg_10 tạo; khôi phục validator reg_08,
-- bản xuất reg_04, khóa chuỗi không có period_start. KHÔNG đụng lib_observations, DB17 gốc, bản xuất đã phát hành (bất biến).
-- SINH TỰ ĐỘNG bởi scripts/registry/gen_reg10_down.py.
set search_path = invstock, public, extensions;
drop function if exists invstock.lib_registry_b35_selftest();
delete from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001';
drop table if exists lib_registry_projections;
drop table if exists lib_registry_row_reviews;
drop table if exists lib_registry_reference_fixtures;
drop function if exists invstock.lib_registry_run_reference_suite(text);
drop function if exists invstock.lib_registry_fixture_obs(jsonb, text);
drop function if exists invstock.lib_registry_project_stage_row(text, integer, jsonb, uuid, text, text, text, text);
delete from lib_metric_aliases where source_system = 'research_package' and ticker = 'MBB' and legacy_key = 'CORP_SHARES_OUTSTANDING' and batch_key = 'BANK35_v001'
  and not exists (select 1 from lib_observations o where o.alias_id = lib_metric_aliases.alias_id);
delete from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json';
delete from lib_registry_log where (object = 'rule' and action = 'bank35_rule_v1_staged')
  or (object = 'batch' and action in ('stage_projection', 'stage_corp_w1_source_series'))
  or (object = 'test' and object_id like 'B35%');
delete from lib_registry_receipts where batch_key = 'BANK35_HANDOFF_v001';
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
create or replace function invstock.lib_registry_w1_selftest()
returns jsonb language plpgsql set search_path = invstock, public, extensions as $fn$
declare
  out jsonb := '[]'::jsonb; r jsonb; t0 timestamptz := clock_timestamp();
  base_obs bigint; base_obs_md5 text; base_active int; base_alias_md5 text;
  ok boolean; n int; x jsonb; y jsonb; z jsonb; uid uuid := '00000000-0000-0000-0000-000000000001';
  rows jsonb; aid uuid;
  src text := 'MBB BCTC hợp nhất Q3/2026 (fixture Research W1)';
  w1dims jsonb := '{"measurement_basis":"AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER"}';
begin
  select count(*), md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text, ',' order by obs_id)) into base_obs, base_obs_md5 from lib_observations;
  select count(*) into base_active from lib_metric_defs where status = 'active';
  select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) into base_alias_md5 from lib_metric_aliases;

  -- DB01 Q3 và 9T cùng ngày kết thúc
  begin
    rows := jsonb_build_array(
      jsonb_build_object('source_obs_id','T01-Q3','ticker','MBB','metric_id','CORP_NPAT_PARENT','period_type','Q','period_start','2026-07-01','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',8039.497,'unit','tỷ VND','nature','REPORTED','source_locator',src),
      jsonb_build_object('source_obs_id','T01-9T','ticker','MBB','metric_id','CORP_NPAT_PARENT','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',23784.072,'unit','tỷ VND','nature','REPORTED','source_locator',src));
    x := lib_registry_stage_batch('T01', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
    select count(distinct (period_type, period_start)) into n from lib_observations_stage where stage_batch = 'T01';
    y := jsonb_build_object('q', lib_registry_validate_obs(rows->0)->>'status', 'ytd', lib_registry_validate_obs(rows->1)->>'status',
         'q_wrong_start', lib_registry_validate_obs(jsonb_set(rows->0, '{period_start}', '"2026-01-01"'))->'errors');
    ok := n = 2 and y->>'q' = 'valid' and y->>'ytd' = 'valid' and y->'q_wrong_start' ? 'q_start_mismatch';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB01','pass',ok,'expected','2 khóa chuỗi riêng, ngày bắt đầu đúng, không va chạm','actual',jsonb_build_object('distinct_series',n,'stage',x,'validation',y))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB01','pass',false,'error',sqlerrm);
  end;

  -- DB02 POINT có ngày bắt đầu
  begin
    x := lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src));
    begin
      insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, stage_batch) values ('MBB','CORP_ASSETS','POINT','2026-01-01','2026-09-30','consolidated',1837857,'tỷ VND','T02');
      y := '"inserted"';
    exception when check_violation then y := to_jsonb('rejected_by_constraint:' || sqlerrm);
    end;
    select count(*) into n from lib_observations_stage where stage_batch = 'T02';
    ok := x->>'status' = 'reject' and n = 0 and y::text like '%obs_period_start_rule%';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB02','pass',ok,'expected','từ chối, không ghi','actual',jsonb_build_object('validator',x,'insert',y,'rows_written',n))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB02','pass',false,'error',sqlerrm);
  end;

  -- DB03 Hai nguồn đã xác minh cùng ngày công bố
  begin
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, source_vintage, status, source_locator, reviewed_by, reviewed_at, is_preferred, source_disclosed_on, stage_batch)
      values ('MBB','CORP_PBT','Q','2026-07-01','2026-09-30','consolidated',10330,'tỷ VND','BCTC_HN_Q3_2026','verified',src,uid,now(),true,'2026-10-30','T03');
    begin
      insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, source_vintage, status, source_locator, reviewed_by, reviewed_at, is_preferred, source_disclosed_on, stage_batch)
        values ('MBB','CORP_PBT','Q','2026-07-01','2026-09-30','consolidated',10330,'tỷ VND','BCTC_RIENG_Q3_2026','verified','nguồn thứ hai (fixture)',uid,now(),true,'2026-10-30','T03');
      y := '"second_preferred_inserted"';
    exception when unique_violation then
      y := '"second_preferred_blocked"';
      insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, source_vintage, status, source_locator, reviewed_by, reviewed_at, is_preferred, source_disclosed_on, stage_batch)
        values ('MBB','CORP_PBT','Q','2026-07-01','2026-09-30','consolidated',10330,'tỷ VND','BCTC_RIENG_Q3_2026','verified','nguồn thứ hai (fixture)',uid,now(),false,'2026-10-30','T03');
    end;
    select jsonb_build_object('rows', count(*), 'preferred', count(*) filter (where is_preferred)) into x from lib_observations_stage where stage_batch = 'T03';
    ok := (x->>'rows')::int = 2 and (x->>'preferred')::int = 1 and y = '"second_preferred_blocked"';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB03','pass',ok,'expected','2 danh tính nguồn, tối đa 1 ưu tiên','actual',x || jsonb_build_object('second_preferred',y))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB03','pass',false,'error',sqlerrm);
  end;

  -- DB04 Không có số đủ điều kiện (chỉ candidate)
  begin
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, source_vintage, status, is_preferred, stage_batch) values
      ('MBB','CORP_CFO','YTD','2026-01-01','2026-09-30','consolidated',1,'tỷ VND','A','candidate',true,'T04'),
      ('MBB','CORP_CFO','YTD','2026-01-01','2026-09-30','consolidated',2,'tỷ VND','B','candidate',true,'T04');
    select jsonb_build_object('rows', count(*), 'preferred', count(*) filter (where is_preferred)) into x from lib_observations_stage where stage_batch = 'T04';
    ok := (x->>'rows')::int = 2 and (x->>'preferred')::int = 0;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB04','pass',ok,'expected','0 ưu tiên, giữ các candidate','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB04','pass',false,'error',sqlerrm);
  end;

  -- DB05 Bản điều chỉnh (restatement) công bố sau
  begin
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, source_vintage, status, source_locator, reviewed_by, reviewed_at, is_preferred, source_disclosed_on, stage_batch) values
      ('MBB','CORP_NPAT_TOTAL','FY','2025-01-01','2025-12-31','consolidated',100,'tỷ VND','ORIGINAL','verified',src,uid,now(),false,'2026-03-30','T05'),
      ('MBB','CORP_NPAT_TOTAL','FY','2025-01-01','2025-12-31','consolidated',110,'tỷ VND','RESTATED_2027','verified',src,uid,now(),true,'2027-03-30','T05');
    x := jsonb_build_object('as_of_2026_12_31', lib_obs_as_of('lib_observations_stage','MBB','CORP_NPAT_TOTAL','FY','2025-12-31','2026-12-31')->>'value',
                            'as_of_2027_04_01', lib_obs_as_of('lib_observations_stage','MBB','CORP_NPAT_TOTAL','FY','2025-12-31','2027-04-01')->>'value',
                            'rows', (select count(*) from lib_observations_stage where stage_batch = 'T05'));
    ok := (x->>'as_of_2026_12_31')::numeric = 100 and (x->>'as_of_2027_04_01')::numeric = 110 and (x->>'rows')::int = 2;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB05','pass',ok,'expected','giữ cả 2 bản; truy vấn as-of đúng theo ngày công bố','actual',x,
      'rule','as-of: bản công bố mới nhất <= ngày hỏi; cùng ngày thì ưu tiên verified, rồi bản tạo sau')::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB05','pass',false,'error',sqlerrm);
  end;

  -- DB06 Nạp lặp cùng gói, rồi cùng ID khác nội dung
  begin
    rows := jsonb_build_array(jsonb_build_object('source_obs_id','T06-A','ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src));
    x := lib_registry_stage_batch('T06', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
    y := lib_registry_stage_batch('T06', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
    rows := jsonb_set(rows, '{0,value}', '1837858');
    begin
      z := lib_registry_stage_batch('T06', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
    exception when sqlstate 'P0001' then z := to_jsonb(sqlerrm);
    end;
    select count(*) into n from lib_observations_stage where source_obs_id = 'T06-A';
    ok := (x->>'inserted')::int = 1 and (y->>'inserted')::int = 0 and (y->>'idempotent')::int = 1 and z::text like '%replay_conflict%' and n = 1
          and (select value from lib_observations_stage where source_obs_id = 'T06-A') = 1837857;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB06','pass',ok,'expected','lần 2 idempotent; khác nội dung thì xung đột; không trùng/không đổi','actual',jsonb_build_object('first',x,'replay',y,'changed',z,'rows',n))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB06','pass',false,'error',sqlerrm);
  end;

  -- DB07 Mã lạ + kiểm tra hằng ngày + kết luận phụ thuộc
  begin
    x := lib_registry_classify('MBB', jsonb_build_object('check_status','COMPLETE',
      'observations', jsonb_build_array(jsonb_build_object('metric_key','MBB-UNKNOWN-TEST','value',1), jsonb_build_object('metric_key','MBB-daf0617bbdb4','value',14.6)),
      'conclusions', jsonb_build_array(jsonb_build_object('id','C1','depends_on',jsonb_build_array('MBB-UNKNOWN-TEST')), jsonb_build_object('id','C2','depends_on',jsonb_build_array('MBB-daf0617bbdb4')), jsonb_build_object('id','C3','depends_on','[]'::jsonb))));
    ok := x->>'check_status' = 'COMPLETE' and x->'unmapped' ? 'MBB-UNKNOWN-TEST' and x->'held' ? 'MBB-daf0617bbdb4'
          and x->'conclusions' @> '[{"id":"C1","state":"held"},{"id":"C2","state":"held"},{"id":"C3","state":"ok"}]';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB07','pass',ok,'expected','mã lạ vào hàng chờ; check_status giữ nguyên; kết luận phụ thuộc bị giữ','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB07','pass',false,'error',sqlerrm);
  end;

  -- DB08 Dự phóng/mô hình hoặc null giả làm số thực tế
  begin
    select alias_id into aid from lib_metric_aliases where action = 'MODEL_ONLY' order by alias_id limit 1;
    x := jsonb_build_object(
      'forecast', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_REVENUE_NET','period_type','FY','period_start','2026-01-01','period_end','2026-12-31','scope','consolidated','dims',w1dims,'value',1,'unit','tỷ VND','nature','FORECAST','source_locator',src)),
      'null_no_reason', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',null,'unit','tỷ VND','nature','REPORTED','source_locator',src)),
      'null_with_reason', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',null,'missing_reason','Chưa công bố','unit','tỷ VND','nature','REPORTED','source_locator',src)),
      'model_alias_gate', lib_registry_import_gate(aid, null, true));
    ok := x->'forecast'->>'status' = 'reject' and x->'null_no_reason'->>'status' = 'reject' and x->'null_with_reason'->'holds' ? 'gap_not_actual'
          and (x->'model_alias_gate'->>'allowed')::boolean = false;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB08','pass',ok,'expected','không nhập như số thực tế; giữ lý do thiếu','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB08','pass',false,'error',sqlerrm);
  end;

  -- DB09 10 ánh xạ bị chặn + bảng chân trị của cổng + 35 mã đang dùng không đổi
  begin
    select jsonb_agg(jsonb_build_object('legacy_key', a.legacy_key, 'target', a.target_metric_id, 'mapping_eligible', a.import_allowed,
             'gate', lib_registry_import_gate(a.alias_id, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','value',1,'nature','REPORTED','source_locator',src), true)) order by a.legacy_key)
      into x from lib_metric_aliases a
      where a.ticker = 'MBB' and a.status <> 'retired' and a.legacy_key in ('MBB-2248a8f48ad1','MBB-2bbcdb7f934d','MBB-75a53cccc87e','MBB-7b877bcbfa3f','MBB-a0dbdc6cc3bf','MBB-b6e1e8b8dc2c','MBB-ba0e553b9381','MBB-daf0617bbdb4','MBB-f5c8da553712','MBB-f75a48f8d1ca');
    -- bảng chân trị: dựng một ánh xạ thử tới CORP_ASSETS (tạm active trong khối này, sẽ hoàn tác)
    update lib_metric_defs set status = 'active' where metric_id = 'CORP_ASSETS';
    insert into lib_metric_aliases (source_system, ticker, legacy_key, action, target_metric_id, status, note) values ('research_package','MBB','SELFTEST-GATE','REUSE_EXISTING','CORP_ASSETS','accepted','selftest') returning alias_id into aid;
    y := jsonb_build_object(
      'all_true_simulated', lib_registry_import_gate(aid, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src), true),
      'no_release', lib_registry_import_gate(aid, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src), false),
      'obs_invalid', lib_registry_import_gate(aid, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','triệu VND','nature','REPORTED','source_locator',src), true));
    update lib_metric_aliases set status = 'proposed' where alias_id = aid;
    y := y || jsonb_build_object('alias_not_accepted', lib_registry_import_gate(aid, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src), true));
    update lib_metric_aliases set status = 'accepted' where alias_id = aid;
    update lib_metric_defs set status = 'draft' where metric_id = 'CORP_ASSETS';
    y := y || jsonb_build_object('metric_draft', lib_registry_import_gate(aid, jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857,'unit','tỷ VND','nature','REPORTED','source_locator',src), true));
    ok := jsonb_array_length(x) = 10 and not exists (select 1 from jsonb_array_elements(x) e where (e->'gate'->>'allowed')::boolean or not (e->'gate'->'reasons' ? 'metric_status:draft'))
          and (y->'all_true_simulated'->>'allowed')::boolean and not (y->'no_release'->>'allowed')::boolean and not (y->'obs_invalid'->>'allowed')::boolean
          and not (y->'alias_not_accepted'->>'allowed')::boolean and not (y->'metric_draft'->>'allowed')::boolean;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB09','pass',ok,'expected','0 ghi cho 10 ánh xạ draft; cổng chỉ mở khi đủ 4 điều kiện','actual',jsonb_build_object('blocked_aliases',x,'truth_table',y))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB09','pass',false,'error',sqlerrm);
  end;

  -- DB10 Gói sai hash / schema / quyền → từ chối cả gói, không ghi lẻ
  begin
    rows := jsonb_build_array(
      jsonb_build_object('source_obs_id','T10-A','ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_end','2026-09-30','scope','consolidated','value',1,'unit','tỷ VND'),
      jsonb_build_object('source_obs_id','T10-B','ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_start','2026-01-01','period_end','2026-06-30','scope','consolidated','value',1,'unit','tỷ VND'));
    x := '{}'::jsonb;
    begin perform lib_registry_stage_batch('T10', rows, repeat('0',64), true); x := x || '{"hash":"accepted"}'; exception when sqlstate 'P0001' then x := x || jsonb_build_object('hash', sqlerrm); end;
    begin perform lib_registry_stage_batch('T10', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), false); x := x || '{"acl":"accepted"}'; exception when sqlstate 'P0001' then x := x || jsonb_build_object('acl', sqlerrm); end;
    begin perform lib_registry_stage_batch('T10', '[{"ticker":"MBB"}]'::jsonb, encode(digest(convert_to('[{"ticker": "MBB"}]','UTF8'),'sha256'),'hex'), true); x := x || '{"schema":"accepted"}'; exception when sqlstate 'P0001' then x := x || jsonb_build_object('schema', sqlerrm); end;
    begin perform lib_registry_stage_batch('T10', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true); x := x || '{"row2_invalid":"accepted"}'; exception when others then x := x || jsonb_build_object('row2_invalid', sqlerrm); end;
    select count(*) into n from lib_observations_stage where stage_batch = 'T10';
    ok := n = 0 and x->>'hash' like '%hash_mismatch%' and x->>'acl' like '%acl%' and x->>'schema' like '%schema%' and x->>'row2_invalid' like '%obs_period_start_rule%';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB10','pass',ok,'expected','từ chối cả gói, không ghi một phần','actual',x || jsonb_build_object('rows_written',n))::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB10','pass',false,'error',sqlerrm);
  end;

  -- DB11 Nhóm và thành viên, loại sở hữu chưa rõ
  begin
    x := jsonb_build_object(
      'both_holder_and_group', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_OWN_STAKE','period_type','POINT','period_end','2026-09-30','scope','issuer','dims',jsonb_build_object('stake_type','CAPITAL','stake_basis','DIRECT','share_class','ORDINARY','holder_id','ENT_VIETTEL','holder_group_id','ENT_MBB_TOP4_HOLDERS'),'value',14,'unit','%','nature','REPORTED','source_locator',src))->>'status',
      'group_as_holder_id', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_OWN_STAKE','period_type','POINT','period_end','2026-09-30','scope','issuer','dims',jsonb_build_object('stake_type','CAPITAL','stake_basis','DIRECT','share_class','ORDINARY','holder_id','ENT_MBB_TOP4_HOLDERS'),'value',40,'unit','%','nature','REPORTED','source_locator',src))->'holds',
      'unknown_basis', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_OWN_STAKE','period_type','POINT','period_end','2026-09-30','scope','issuer','dims',jsonb_build_object('stake_type','CAPITAL','stake_basis','UNKNOWN','share_class','ORDINARY','holder_id','ENT_SCIC'),'value',9,'unit','%','nature','REPORTED','source_locator',src))->>'status');
    insert into lib_observations_stage (ticker, metric_id, period_type, period_end, scope, dims, value, unit, stage_batch) values
      ('MBB','CORP_OWN_STAKE','POINT','2026-09-30','issuer','{"holder_id":"ENT_VIETTEL","stake_basis":"DIRECT"}',14.0,'%','T11'),
      ('MBB','CORP_OWN_STAKE','POINT','2026-09-30','issuer','{"holder_id":"ENT_SCIC","stake_basis":"DIRECT"}',9.0,'%','T11'),
      ('MBB','CORP_OWN_STAKE','POINT','2026-09-30','issuer','{"holder_group_id":"ENT_MBB_TOP4_HOLDERS","stake_basis":"DIRECT"}',40.0,'%','T11'),
      ('MBB','CORP_OWN_STAKE','POINT','2026-09-30','issuer','{"holder_id":"ENT_SAIGON_NEWPORT","stake_basis":"UNKNOWN"}',7.0,'%','T11');
    y := lib_registry_stake_total('lib_observations_stage','MBB','2026-09-30','DIRECT');
    ok := x->>'both_holder_and_group' = 'reject' and x->'group_as_holder_id' ? 'entity_unresolved:ENT_MBB_TOP4_HOLDERS' and x->>'unknown_basis' = 'hold'
          and (y->>'holders_total')::numeric = 23 and (y->>'groups_excluded')::int = 1 and (y->>'unknown_basis_held')::int = 1;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB11','pass',ok,'expected','không cộng nhóm với thành viên; loại sở hữu chưa rõ bị giữ','actual',jsonb_build_object('validation',x,'stake_total',y),'note','số sở hữu là giá trị giả lập')::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB11','pass',false,'error',sqlerrm);
  end;

  -- DB12 FPT cùng kỳ: phạm vi công bố vs so sánh được
  begin
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, dims, value, unit, source_vintage, stage_batch) values
      ('FPT','CORP_REVENUE_NET','YTD','2026-01-01','2026-09-30','consolidated','{"measurement_basis":"AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER"}',100,'tỷ VND','BCTC_Q3_2026','T12'),
      ('FPT','CORP_REVENUE_NET','YTD','2026-01-01','2026-09-30','consolidated','{"measurement_basis":"AS_REPORTED","consolidation_basis":"COMPARABLE_PERIMETER"}',95,'tỷ VND','BCTC_Q3_2026','T12');
    select jsonb_build_object('rows', count(*), 'distinct_dims', count(distinct dims_key)) into x from lib_observations_stage where stage_batch = 'T12';
    y := jsonb_build_object(
      'reported', lib_registry_validate_obs(jsonb_build_object('ticker','FPT','metric_id','CORP_REVENUE_NET','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',100,'unit','tỷ VND','nature','REPORTED','source_locator','fixture'))->>'status',
      'comparable', lib_registry_validate_obs(jsonb_build_object('ticker','FPT','metric_id','CORP_REVENUE_NET','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims','{"measurement_basis":"AS_REPORTED","consolidation_basis":"COMPARABLE_PERIMETER"}'::jsonb,'value',95,'unit','tỷ VND','nature','REPORTED','source_locator','fixture'))->>'status');
    ok := (x->>'rows')::int = 2 and (x->>'distinct_dims')::int = 2 and y->>'reported' = 'valid' and y->>'comparable' = 'reject';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB12','pass',ok,'expected','tách cơ sở phạm vi; không ghi đè; W1 chỉ nhận phạm vi công bố','actual',x || y)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB12','pass',false,'error',sqlerrm);
  end;

  -- DB13 Đơn vị/dấu lẫn lộn, CAPEX sai phạm vi
  begin
    x := jsonb_build_object(
      'trieu_to_ty', lib_registry_convert(7877179, 'triệu VND', 'tỷ VND'), 'cp_to_ty', lib_registry_convert(100, 'cp', 'tỷ VND'),
      'cp_to_trieu_cp', lib_registry_convert(200000000, 'cp', 'triệu cp'), 'fraction_to_pct', lib_registry_convert(0.32, 'fraction', '%'), 'pct_identity', lib_registry_convert(32, '%', '%'),
      'raw_unit_not_converted', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_ASSETS','period_type','POINT','period_end','2026-09-30','scope','consolidated','dims',w1dims,'value',1837857000,'unit','triệu VND','nature','REPORTED','source_locator',src))->>'status',
      'capex_negative_raw', lib_registry_validate_obs(jsonb_build_object('ticker','FPT','metric_id','CORP_CAPEX_CASH','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims','{"asset_class":"PPE_AND_INTANGIBLES","measurement_basis":"CASH_PAID"}'::jsonb,'value',-500,'unit','tỷ VND','nature','REPORTED','source_locator','fixture'))->'holds',
      'capex_wrong_scope', lib_registry_validate_obs(jsonb_build_object('ticker','FPT','metric_id','CORP_CAPEX_CASH','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','consolidated','dims','{"asset_class":"ACQUISITIONS","measurement_basis":"CASH_PAID"}'::jsonb,'value',500,'unit','tỷ VND','nature','REPORTED','source_locator','fixture'))->>'status');
    ok := (x->>'trieu_to_ty')::numeric = 7877.179 and x->'cp_to_ty' = 'null'::jsonb and (x->>'cp_to_trieu_cp')::numeric = 200 and (x->>'fraction_to_pct')::numeric = 32
          and (x->>'pct_identity')::numeric = 32 and x->>'raw_unit_not_converted' = 'reject' and x->'capex_negative_raw' ? 'raw_outflow_sign_needs_verified_flip' and x->>'capex_wrong_scope' = 'reject';
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB13','pass',ok,'expected','chỉ đổi tường minh; giữ khi lệch; không đổi dấu/đơn vị hai lần','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB13','pass',false,'error',sqlerrm);
  end;

  -- DB14 Migration/rollback: chạy ngoài hàm (giao dịch tự hoàn tác); ở đây chỉ đọc lại bằng chứng đã ghi
  out := out || jsonb_build_object('id','DB14','pass', (select (after->>'pass')::boolean from lib_registry_log where object = 'test' and object_id = 'DB14' order by at desc limit 1),
    'expected','đếm/nguồn thô/lineage không đổi; rollback có đọc lại','actual',(select after from lib_registry_log where object = 'test' and object_id = 'DB14' order by at desc limit 1));

  -- DB15 Công thức có đầu vào 0 / chưa biết / khác phạm vi
  begin
    x := jsonb_build_object(
      'zero', lib_registry_eval_formula('BANK_BVPS_PARENT', '{"BANK_EQUITY":{"value":164141.608,"scope":"consolidated"},"BANK_NCI":{"value":7124.845,"scope":"consolidated"},"CORP_SHARES_OUTSTANDING":{"value":0,"scope":"consolidated"}}'),
      'unknown', lib_registry_eval_formula('BANK_BVPS_PARENT', '{"BANK_EQUITY":{"value":164141.608,"scope":"consolidated"},"BANK_NCI":{"value":null,"scope":"consolidated"}}'),
      'scope_mismatch', lib_registry_eval_formula('BANK_BVPS_PARENT', '{"BANK_EQUITY":{"value":164141.608,"scope":"consolidated"},"BANK_NCI":{"value":7124.845,"scope":"consolidated"},"CORP_SHARES_OUTSTANDING":{"value":10068749885,"scope":"issuer"}}'),
      'exec_enabled_count', (select count(*) from lib_metric_defs where formula_exec_allowed));
    ok := not (x->'zero'->>'computed')::boolean and x->'zero'->'reasons' ? 'input_zero:CORP_SHARES_OUTSTANDING' and x->'unknown'->'reasons' ? 'input_unknown:BANK_NCI'
          and x->'scope_mismatch'->'reasons' ? 'inputs_scope_mismatch' and (x->>'exec_enabled_count')::int = 0;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB15','pass',ok,'expected','không tính; báo lý do; tự động tính vẫn tắt','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB15','pass',false,'error',sqlerrm);
  end;

  -- DB16 Bản xuất: đúng byte/hash/phiên bản/duyệt; không mã mới nào active
  begin
    select to_jsonb(e) into x from lib_registry_build_export(now(), null) e;
    select jsonb_build_object('sha_recomputed_ok', encode(digest(convert_to(body_text,'UTF8'),'sha256'),'hex') = sha256, 'bytes_ok', octet_length(convert_to(body_text,'UTF8')) = bytes,
             'approval_status', approval_status, 'version', version) into y from lib_registry_exports where version = (x->>'version')::int;
    ok := (y->>'sha_recomputed_ok')::boolean and (y->>'bytes_ok')::boolean and y->>'approval_status' = 'for_acceptance'
          and (select count(*) from lib_metric_defs where status = 'active') = 35;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','DB16','pass',ok,'expected','hash khớp từng byte; chờ nghiệm thu; không mã mới active trước Founder','actual',y || jsonb_build_object('active_metrics',(select count(*) from lib_metric_defs where status='active')),'note','bản thử trong hàm bị hoàn tác; bản thật v002 xuất riêng')::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; when others then out := out || jsonb_build_object('id','DB16','pass',false,'error',sqlerrm);
  end;

  -- R02B quy tắc v2: bản chất ↔ cơ sở đo, dòng dõi CALCULATED (không bao giờ tự tính)
  begin
    rows := jsonb_build_object('ticker','MBB','metric_id','BANK_CIR','period_type','Q','period_start','2026-07-01','period_end','2026-09-30','scope','consolidated','value',26.172,'unit','%','source_locator',src);
    x := jsonb_build_object(
      'cir_calc_with_lineage', lib_registry_validate_obs(rows || '{"nature":"CALCULATED","dims":{"measurement_basis":"CALCULATED_MATCHED"},"lineage":{"inputs":{"OPEX_million":-5520053,"TOI_million":21091443},"method":"100*abs(OPEX)/TOI"}}'::jsonb)->>'status',
      'cir_calc_no_lineage', lib_registry_validate_obs(rows || '{"nature":"CALCULATED","dims":{"measurement_basis":"CALCULATED_MATCHED"}}'::jsonb)->'holds',
      'cir_reported_as_reported', lib_registry_validate_obs(rows || '{"nature":"REPORTED","dims":{"measurement_basis":"AS_REPORTED"}}'::jsonb)->>'status',
      'cir_reported_calc_basis', lib_registry_validate_obs(rows || '{"nature":"REPORTED","dims":{"measurement_basis":"CALCULATED_MATCHED"}}'::jsonb)->'errors',
      'bvps_reported', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','BANK_BVPS_PARENT','period_type','POINT','period_end','2026-09-30','scope','consolidated','value',15594.46,'unit','VND/cp','source_locator',src,'nature','REPORTED','dims','{"measurement_basis":"CALCULATED_PARENT_EQUITY"}'::jsonb))->'errors',
      'rule_versions', (select jsonb_object_agg(metric_id || '_v' || rule_version, status) from lib_metric_rules where metric_id in ('BANK_CIR','BANK_BVPS_PARENT')),
      'formula_exec_enabled', (select count(*) from lib_metric_defs where formula_review->>'execution_allowed' = 'true'));
    ok := x->>'cir_calc_with_lineage' = 'valid' and x->'cir_calc_no_lineage' ? 'calculated_lineage_missing' and x->>'cir_reported_as_reported' = 'valid'
          and x->'cir_reported_calc_basis' ? 'nature_basis_mismatch:REPORTED/CALCULATED_MATCHED' and x->'bvps_reported' ? 'nature_not_allowed:REPORTED'
          and x->'rule_versions'->>'BANK_CIR_v1' = 'retired' and (x->>'formula_exec_enabled')::int = 0;
    raise exception using errcode = 'P0099', message = jsonb_build_object('id','R02B','pass',ok,'expected','BVPS chỉ CALCULATED; CIR REPORTED↔AS_REPORTED, CALCULATED↔CALCULATED_MATCHED + dòng dõi; v1 retired; không tự tính','actual',x)::text;
  exception when sqlstate 'P0099' then out := out || sqlerrm::jsonb; end;

  -- DB17 đường nhận gói thật (làn _SANDBOX của bộ quét): gói, biên nhận đã lên Cloud 2, nạp lặp/xung đột (bằng chứng log test DB17_REPLAY)
  out := out || (select jsonb_build_object('id','DB17',
    'pass', p.package_id is not null and (p.counts->>'received_rows')::int = jsonb_array_length(p.rows_outcome) and (p.counts->>'stage_rows_for_package')::int = (p.counts->>'received_rows')::int
            and (p.counts->>'production_writes')::int = 0 and (p.counts->>'new_active_codes')::int = 0 and (p.counts->>'preferred_changes')::int = 0
            and (p.counts->>'gate_open')::int = 0 and rc.drive_file_id is not null
            and coalesce((lg.after->>'pass')::boolean, false),
    'expected','nhận đủ dòng, đọc lại staging khớp, 0 ghi production, 0 mã active mới, 0 đổi ưu tiên; nạp lặp idempotent; cùng khóa khác byte bị từ chối; biên nhận khớp manifest',
    'actual', jsonb_build_object('delivery_key', p.delivery_key, 'zip_sha256', p.zip_sha256, 'manifest_sha256', p.manifest_sha256, 'counts', p.counts,
      'routes', (select jsonb_object_agg(ro->>'source_obs_id', ro->>'route') from jsonb_array_elements(p.rows_outcome) ro),
      'receipt_key', p.receipt_key, 'receipt_drive_file_id', rc.drive_file_id, 'replay_conflict_evidence', lg.after,
      'stage_rows_readback', (select count(*) from lib_observations_stage s where s.stage_batch = p.delivery_key)))
    from (select 1) one
    left join lib_registry_stage_packages p on true
    left join lib_registry_receipts rc on rc.receipt_key = p.receipt_key
    left join lateral (select after from lib_registry_log where object = 'test' and object_id = 'DB17_REPLAY' order by log_id desc limit 1) lg on true
    order by p.package_id desc nulls last limit 1);

  out := out || jsonb_build_object('id','INVARIANTS','pass',
      (select count(*) from lib_observations) = base_obs
      and (select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text, ',' order by obs_id)) from lib_observations) = base_obs_md5
      and (select count(*) from lib_metric_defs where status = 'active') = base_active
      and (select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) from lib_metric_aliases) = base_alias_md5
      and (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages)) = 0,
    'actual', jsonb_build_object('lib_observations', base_obs, 'active_metrics', base_active, 'stage_rows_left', (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages)), 'sandbox_stage_rows', (select count(*) from lib_observations_stage where stage_batch in (select delivery_key from lib_registry_stage_packages)),
      'ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
  return jsonb_build_object('kind','INVSTOCK_REGISTRY_W1_DB_TEST_RESULTS','run_at',now(),'results',out,
    'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out));
end $fn$;
revoke all on function invstock.lib_registry_w1_selftest() from public, anon, authenticated;
grant execute on function invstock.lib_registry_w1_selftest() to service_role;

drop index if exists invstock.lib_observations_source_key;
drop index if exists invstock.lib_observations_preferred_key;
create unique index lib_observations_source_key on invstock.lib_observations (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_preferred_key on invstock.lib_observations (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;
drop index if exists invstock.lib_observations_stage_source_key;
drop index if exists invstock.lib_observations_stage_preferred_key;
create unique index lib_observations_stage_ticker_metric_id_period_type_period__idx on invstock.lib_observations_stage (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_stage_ticker_metric_id_period_type_period_idx1 on invstock.lib_observations_stage (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;
alter table lib_metric_rules drop column if exists hold_only, drop column if exists limits, drop column if exists disposition, drop column if exists formula_reference_only;
