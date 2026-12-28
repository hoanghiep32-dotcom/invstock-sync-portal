-- reg_58 (28/12/2026, lệnh Founder 22, tin cmsg_016tfZrLx9ezjKtULUQ4yNeu138iHMPCT3UtC6supDfyJS): lô bổ sung V007_SUPPLEMENT_Q3_2026_v001, 13 dòng theo Registry v007.
-- Dòng dựng từ dòng stage gốc (lô đã áp), không đọc lại BCTC: giữ nguyên giá trị, đơn vị, kỳ, phạm vi, locator, lineage, ngày công bố và fs_doc_id của lô gốc;
-- chỉ điền trường còn thiếu: debt_type (NVL-21/22: BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE; MSN-21/22: BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE),
-- share_adjustment_basis (NVL-11, FPT-11, MSN-11: đúng hướng dẫn effective lưu ở lệnh 21). MBB-36/38/39, TCB-29/31/32 (BANK_CIR Q/YTD, BANK_PROVISION_USED YTD) như stage.
-- Dừng cả lô nếu một dòng khác dòng gốc ở trường nào ngoài trường được điền, nếu một dòng không hợp lệ, hoặc nếu trùng chuỗi trong kho chính.
-- Đăng ký lô (mã băm bản 2) để Founder duyệt và áp trong Admin. Không duyệt, không áp, không đổi dòng ưu tiên. W1: 269 -> 282.
-- Quay lại: 20261228_reg_58_v007_supplement_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows jsonb; map jsonb; cnt int; res jsonb; reg jsonb; v jsonb; d text; bad jsonb; tests jsonb; r jsonb; o jsonb; s_new lib_observations_stage; s_old lib_observations_stage;
  anchor text := $a$and action = 'stage_corp_w1_source_series')) = 269,$a$;
begin
  if (select approval_status from lib_registry_exports where version = 7 and approval_status <> 'superseded') <> 'approved'
     or (select sha256 from lib_registry_exports where version = 7 and approval_status = 'approved') <> '908609778a5675d038eded91f907c6d2dd91267a4606f732aeee2f90d4cc3bd0'
     or (select count(*) from lib_metric_defs where status = 'active') <> 57
     or (select status from lib_metric_rules where metric_id = 'CORP_SHORT_TERM_BORROWINGS' and rule_version = 2) <> 'staging'
     or (select status from lib_metric_rules where metric_id = 'CORP_BORROWINGS_TOTAL' and rule_version = 2) <> 'staging'
     or exists (select 1 from lib_metric_rules where metric_id in ('CORP_SHORT_TERM_BORROWINGS', 'CORP_BORROWINGS_TOTAL') and rule_version = 1 and status <> 'retired')
  then raise exception 'reg_58: điều kiện lệnh 22 mục 0 chưa đúng (v007 duyệt, 57 active, quy tắc nợ v2), dừng'; end if;
  if exists (select 1 from lib_write_batches where batch_key = 'V007_SUPPLEMENT_Q3_2026_v001') then raise exception 'reg_58: lô đã có, dừng'; end if;

  -- dựng 13 dòng từ stage gốc
  with m(n, src, fill) as (values
 (1,'NVL_FS_Q3_2026_HOSE_v001-21','{"debt_type":"BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE"}'::jsonb),
 (2,'NVL_FS_Q3_2026_HOSE_v001-22','{"debt_type":"BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE"}'),
 (3,'MSN_FS_Q3_2026_HOSE_v001-21','{"debt_type":"BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE"}'),
 (4,'MSN_FS_Q3_2026_HOSE_v001-22','{"debt_type":"BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE"}'),
 (5,'NVL_FS_Q3_2026_HOSE_v001-11', null), (6,'FPT_FS_Q3_2026_HOSE_v001-11', null), (7,'MSN_FS_Q3_2026_HOSE_v001-11', null),
 (8,'MBB_FS_Q3_2026_HOSE_v001-36','{}'),(9,'MBB_FS_Q3_2026_HOSE_v001-38','{}'),(10,'MBB_FS_Q3_2026_HOSE_v001-39','{}'),
 (11,'TCB_FS_Q3_2026_HOSE_v001-29','{}'),(12,'TCB_FS_Q3_2026_HOSE_v001-31','{}'),(13,'TCB_FS_Q3_2026_HOSE_v001-32','{}'))
select count(*), jsonb_agg(jsonb_strip_nulls(jsonb_build_object('source_obs_id', format('V007_SUPPLEMENT_Q3_2026_v001-%s', lpad(m.n::text,2,'0')), 'source_vintage', 'V007_SUPPLEMENT_Q3_2026_v001',
  'ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end, 'scope', s.scope,
  'definition_version', s.definition_version, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason,
  'dims', s.dims || coalesce(m.fill, jsonb_build_object('share_adjustment_basis', (select g.guidance_text from lib_metric_fill_guidance g where g.metric_id = 'CORP_EPS_BASIC' and g.ticker = s.ticker and g.period_label = 'Q3/2026' and g.status = 'effective'))),
  'nature', s.nature, 'origin', s.origin, 'status', s.status, 'source_locator', s.source_locator, 'source_disclosed_on', s.source_disclosed_on, 'lineage', s.lineage, 'fs_doc_id', b.fs_doc_id)) order by m.n),
  jsonb_agg(jsonb_build_object('n', m.n, 'from', m.src, 'to', format('V007_SUPPLEMENT_Q3_2026_v001-%s', lpad(m.n::text,2,'0'))) order by m.n)
  into cnt, rows, map
from m join lib_observations_stage s on s.source_obs_id = m.src join lib_write_batches b on b.batch_key = s.stage_batch and b.status = 'applied';
  if cnt <> 13 then raise exception 'reg_58: chỉ tìm thấy % dòng gốc, dừng', cnt; end if;
  if encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex') <> '67eab39349d5d2fc6dacb69f331310d0cc9f72bc2c3d6b5551566d9b9e37dd71' then
    raise exception 'reg_58: 13 dòng dựng ra khác bản đã kiểm lúc viết lệnh, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' = 'NVL' and e->>'metric_id' = 'CORP_EPS_BASIC' and e->>'period_type' = 'YTD') then
    raise exception 'reg_58: NVL-12 không được vào lô'; end if;

  -- bộ kiểm v007: 13/13 hợp lệ
  select jsonb_agg(jsonb_build_object('id', e->>'source_obs_id', 'v', lib_registry_validate_obs(e))) into v from jsonb_array_elements(rows) e;
  if exists (select 1 from jsonb_array_elements(v) x where x->'v'->>'status' <> 'valid') then raise exception 'reg_58: có dòng không hợp lệ: %', v; end if;

  -- không trùng chuỗi trong kho chính (mã, chỉ tiêu, kỳ, phạm vi, dims)
  if exists (select 1 from jsonb_array_elements(rows) e join lib_observations o on o.ticker = e->>'ticker' and o.metric_id = e->>'metric_id' and o.period_type = e->>'period_type'
             and o.period_end = (e->>'period_end')::date and o.scope = e->>'scope') then raise exception 'reg_58: trùng chuỗi với kho chính, dừng'; end if;

  -- ca HOLD giữ nguyên
  select * into s_old from lib_observations_stage where source_obs_id = 'HPG_FS_Q3_2026_HOSE_v001-19';
  o := to_jsonb(s_old); o := o || jsonb_build_object('dims', (o->'dims') || '{"debt_type":"BORROWINGS_COMPOSITION_UNVERIFIED"}');
  tests := jsonb_build_object('HPG-19', lib_registry_validate_obs(o));
  select * into s_old from lib_observations_stage where source_obs_id = 'HPG_FS_Q3_2026_HOSE_v001-20';
  o := to_jsonb(s_old); o := o || jsonb_build_object('dims', (o->'dims') || '{"debt_type":"BORROWINGS_COMPOSITION_UNVERIFIED"}');
  tests := tests || jsonb_build_object('HPG-20', lib_registry_validate_obs(o),
    'PNJ-v002-11', lib_registry_validate_obs((select to_jsonb(s) from lib_observations_stage s where source_obs_id = 'PNJ_FS_Q3_2026_HOSE_v002-11')),
    'PNJ-v002-12', lib_registry_validate_obs((select to_jsonb(s) from lib_observations_stage s where source_obs_id = 'PNJ_FS_Q3_2026_HOSE_v002-12')));
  if exists (select 1 from jsonb_each(tests) t where t.value->>'status' <> 'hold')
     or not (tests->'HPG-19'->'holds' ? 'dim_value_held_until_founder_exception:debt_type=BORROWINGS_COMPOSITION_UNVERIFIED')
     or not (tests->'HPG-20'->'holds' ? 'dim_value_held_until_founder_exception:debt_type=BORROWINGS_COMPOSITION_UNVERIFIED') then
    raise exception 'reg_58: ca HOLD không giữ: %', tests; end if;

  res := lib_registry_stage_batch('V007_SUPPLEMENT_Q3_2026_v001', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int <> 13 then raise exception 'reg_58: stage không đủ 13 dòng: %', res; end if;

  -- so từng dòng mới với dòng gốc: chỉ khác ở định danh và trường được điền
  for r in select * from jsonb_array_elements(map) loop
    select * into s_new from lib_observations_stage where source_obs_id = r->>'to';
    select * into s_old from lib_observations_stage where source_obs_id = r->>'from';
    bad := (select jsonb_object_agg(k, jsonb_build_array(to_jsonb(s_old)->k, to_jsonb(s_new)->k)) from jsonb_object_keys(to_jsonb(s_new)) k
            where k not in ('obs_id', 'created_at', 'created_by', 'stage_batch', 'source_obs_id', 'source_vintage', 'content_sha256', 'dims', 'dims_key', 'fs_doc_id')
              and to_jsonb(s_old)->k is distinct from to_jsonb(s_new)->k);
    if bad is not null then raise exception 'reg_58: % khác % ở %', r->>'to', r->>'from', bad; end if;
    if not (s_new.dims @> s_old.dims) or (select count(*) from jsonb_object_keys(s_new.dims)) - (select count(*) from jsonb_object_keys(s_old.dims)) not in (0, 1)
       or exists (select 1 from jsonb_object_keys(s_new.dims) k where not (s_old.dims ? k) and k not in ('debt_type', 'share_adjustment_basis')) then
      raise exception 'reg_58: dims của % không chỉ thêm trường được phép', r->>'to'; end if;
    if s_new.fs_doc_id is distinct from (select fs_doc_id from lib_write_batches where batch_key = s_old.stage_batch) then raise exception 'reg_58: fs_doc_id % sai', r->>'to'; end if;
  end loop;

  reg := lib_write_batch_register('V007_SUPPLEMENT_Q3_2026_v001', 'Lô bổ sung lệnh 22 theo Registry v007: 13 dòng từ stage NVL/MSN/FPT/MBB/TCB Q3/2026, chỉ điền debt_type hoặc share_adjustment_basis; fs_doc_id theo từng dòng (8, 11, 9, 3, 6)', null);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_58: không thấy đúng một mốc W1 269, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 282,$b$);

  if (lib_registry_w1_selftest()->>'passed')::int <> 19 or (lib_registry_b35_selftest()->>'passed')::int <> 11 then
    raise exception 'reg_58: W1 % / B35 %', lib_registry_w1_selftest()->>'passed', lib_registry_b35_selftest()->>'passed'; end if;
  if (select count(*) from lib_observations) <> 320 or (select count(*) from lib_observations where is_preferred) <> 179
     or (select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) from lib_observations) <> 'a1b2128e0fdfee92b006238aadc340ad'
  then raise exception 'reg_58: kho chính bị đổi'; end if;

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'V007_SUPPLEMENT_Q3_2026_v001', 'stage_v007_supplement', null, jsonb_build_object('w1_stage_outside_registered', 269),
    jsonb_build_object('w1_stage_outside_registered', 282, 'rows_sha256', '67eab39349d5d2fc6dacb69f331310d0cc9f72bc2c3d6b5551566d9b9e37dd71', 'map', map, 'validate', v,
      'hold_cases', tests, 'stage_result', res, 'register', reg, 'nvl_12_excluded', true, 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeu138iHMPCT3UtC6supDfyJS'));
end $do$;
