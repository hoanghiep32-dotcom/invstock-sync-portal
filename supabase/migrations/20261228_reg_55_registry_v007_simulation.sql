-- reg_55 (28/12/2026, lệnh Founder 20 mục 2): ghi kết quả MÔ PHỎNG v007 vào đề xuất đã nhận (cột simulation) và kiểm bất biến.
-- Mô phỏng chạy trong một khối con BEGIN … EXCEPTION: nối 3 giá trị debt_type vào hai quy tắc nợ, bật thử BANK_CIR/BANK_PROVISION_USED,
-- điền thử debt_type và share_adjustment_basis theo tệp .md đề xuất, chạy lại lib_registry_validate_obs trên 12 dòng HOLD + 6 dòng ngân hàng,
-- rồi RAISE để Postgres hoàn tác toàn bộ thay đổi thử. Chỉ ghi một cột: lib_registry_proposals.simulation. Không ghi Registry thật,
-- không ghi stage, không ghi observations. Cùng nội dung với scripts/registry/sim_v007_sandbox.sql.
-- Quay lại: 20261228_reg_55_registry_v007_simulation_down.sql.
set search_path = invstock, public, extensions;
do $s$
declare
  pid constant text := 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';
  enum4 constant jsonb := '["BORROWINGS_INCL_FINANCE_LEASE","BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE","BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE","BORROWINGS_COMPOSITION_UNVERIFIED"]';
  fill constant jsonb := jsonb_build_object(
    'NVL_FS_Q3_2026_HOSE_v001-21', jsonb_build_object('debt_type','BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE'),
    'NVL_FS_Q3_2026_HOSE_v001-22', jsonb_build_object('debt_type','BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE'),
    'MSN_FS_Q3_2026_HOSE_v001-21', jsonb_build_object('debt_type','BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE'),
    'MSN_FS_Q3_2026_HOSE_v001-22', jsonb_build_object('debt_type','BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE'),
    'HPG_FS_Q3_2026_HOSE_v001-19', jsonb_build_object('debt_type','BORROWINGS_COMPOSITION_UNVERIFIED'),
    'HPG_FS_Q3_2026_HOSE_v001-20', jsonb_build_object('debt_type','BORROWINGS_COMPOSITION_UNVERIFIED'),
    'NVL_FS_Q3_2026_HOSE_v001-11', jsonb_build_object('share_adjustment_basis','REPORTED_Q_DENOMINATOR_YTD_ONLY | NVL HN Q3/2026 | PDF 13 dòng 70, TM29(a) tr.80 chỉ 9T, TM26(b) tr.74–75 phát hành tăng vốn từ vốn chủ và thay đổi vốn | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.'),
    'FPT_FS_Q3_2026_HOSE_v001-11', jsonb_build_object('share_adjustment_basis','REPORTED_Q_DENOMINATOR_YTD_ONLY | FPT HN Q3/2026 | PDF 7 dòng 70, TM27 tr.46 chỉ 9T, cổ tức cổ phiếu 21/09/2026, hồi tố kỳ so sánh 9T2025 | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.'),
    'MSN_FS_Q3_2026_HOSE_v001-11', jsonb_build_object('share_adjustment_basis','REPORTED_Q_DENOMINATOR_YTD_ONLY | MSN HN Q3/2026 | PDF 12 dòng 70, TM31 tr.69 chỉ 9T, ảnh hưởng phát hành thu tiền theo TM24 tr.65–66 | Chưa công bố mẫu số và mức điều chỉnh riêng quý. Chỉ hiển thị nguyên số công bố sau duyệt.'));
  expect constant jsonb := '{"NVL_FS_Q3_2026_HOSE_v001-11":"pass","NVL_FS_Q3_2026_HOSE_v001-12":"skip","NVL_FS_Q3_2026_HOSE_v001-21":"pass","NVL_FS_Q3_2026_HOSE_v001-22":"pass",
    "FPT_FS_Q3_2026_HOSE_v001-11":"pass","HPG_FS_Q3_2026_HOSE_v001-19":"hold","HPG_FS_Q3_2026_HOSE_v001-20":"hold","MSN_FS_Q3_2026_HOSE_v001-11":"pass",
    "MSN_FS_Q3_2026_HOSE_v001-21":"pass","MSN_FS_Q3_2026_HOSE_v001-22":"pass","PNJ_FS_Q3_2026_HOSE_v002-11":"hold","PNJ_FS_Q3_2026_HOSE_v002-12":"hold",
    "MBB_FS_Q3_2026_HOSE_v001-36":"pass","MBB_FS_Q3_2026_HOSE_v001-38":"pass","MBB_FS_Q3_2026_HOSE_v001-39":"pass","TCB_FS_Q3_2026_HOSE_v001-29":"pass",
    "TCB_FS_Q3_2026_HOSE_v001-31":"pass","TCB_FS_Q3_2026_HOSE_v001-32":"pass"}';
  pr lib_registry_proposals; reg jsonb := lib_write_batch_registry(); scope_ids jsonb; raw jsonb; rows jsonb; other_before text; other_after text; n_bad int;
begin
  select * into pr from lib_registry_proposals where proposal_id = pid;
  if not found or pr.status <> 'received' or pr.proposal_sha256 <> '51ea464cb1b6f71dd252d75d9d73582bd86942f6cf03045179e58acac8553729'
     or pr.manifest_sha256 <> '489c4cb82183c6261dd78ac8071960dd52b83fa9875db3304251be7496923fc2' then raise exception 'reg_55: đề xuất v007 chưa nhận đúng mã băm, dừng'; end if;
  -- đúng phạm vi khai báo trong đề xuất (đã kiểm ở intake; kiểm lại trước khi mô phỏng)
  if (select proposed_rule->'dimensions'->'required'->'debt_type'->'allowed' from lib_registry_proposal_items where proposal_id = pid and metric_id = 'CORP_SHORT_TERM_BORROWINGS') <> enum4
     or (select proposed_rule->'dimensions'->'required'->'debt_type'->'allowed' from lib_registry_proposal_items where proposal_id = pid and metric_id = 'CORP_BORROWINGS_TOTAL') <> enum4
     or pr.activate_ids <> array['BANK_CIR','BANK_PROVISION_USED'] then raise exception 'reg_55: phạm vi đề xuất khác dự kiến, dừng'; end if;

  begin
    select md5(string_agg(metric_id||rule_version||dimensions::text||status, ',' order by metric_id, rule_version)) into other_before
      from lib_metric_rules where metric_id not in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';
    create temp table _sim_before on commit drop as
      select source_obs_id, lib_registry_validate_obs(to_jsonb(st) - 'obs_id') v from lib_observations_stage st
       where source_obs_id in (select jsonb_object_keys(expect));
    update lib_metric_rules set dimensions = jsonb_set(dimensions, '{required,debt_type,allowed}', enum4)
     where metric_id in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';
    update lib_metric_defs set status = 'active' where metric_id in ('BANK_CIR','BANK_PROVISION_USED') and status = 'draft';
    scope_ids := coalesce(reg->'metrics', '[]'::jsonb) || to_jsonb(pr.activate_ids);
    select md5(string_agg(metric_id||rule_version||dimensions::text||status, ',' order by metric_id, rule_version)) into other_after
      from lib_metric_rules where metric_id not in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';
    select jsonb_agg(jsonb_build_object('id', st.source_obs_id, 'metric', st.metric_id, 'pt', st.period_type, 'value', st.value,
        'before_holds', b.v->'holds', 'in_scope_now', coalesce(reg->'metrics' ? st.metric_id, false), 'filled', coalesce(fill->st.source_obs_id, '{}'::jsonb),
        'after', lib_registry_validate_obs((to_jsonb(st) - 'obs_id') || jsonb_build_object('dims', st.dims || coalesce(fill->st.source_obs_id, '{}'::jsonb))) - 'warnings',
        'in_scope_v007', scope_ids ? st.metric_id) order by st.source_obs_id) into raw
      from lib_observations_stage st join _sim_before b using (source_obs_id);
    raise exception using errcode = 'P0098', message = jsonb_build_object('raw', raw, 'other_rules_unchanged', other_before = other_after)::text;
  exception when sqlstate 'P0098' then raw := sqlerrm::jsonb;
  end;

  select jsonb_agg(r || jsonb_build_object('result', res, 'expected', expect->>(r->>'id'), 'note', note) order by r->>'id') into rows
  from (select x r,
      case when x->>'id' = 'NVL_FS_Q3_2026_HOSE_v001-12' then 'skip'
           when x->>'id' like 'HPG_%' then 'hold'
           when x->'after'->>'status' = 'valid' and (x->>'in_scope_v007')::boolean then 'pass' else 'hold' end res,
      case when x->>'id' = 'NVL_FS_Q3_2026_HOSE_v001-12' then 'EPS 9T NVL đã vào kho chính qua lô EPS_SUPPLEMENT_Q3_2026_v001; dòng này bỏ qua.'
           when x->>'id' like 'HPG_%' then 'Bộ kiểm máy cho qua khi điền BORROWINGS_COMPOSITION_UNVERIFIED (' || (x->'after'->>'status') || '), nhưng điều kiện v006 của dòng 321 (văn bản, máy chưa kiểm) cấm điền khi chưa rõ phạm vi thuê → vẫn HOLD.'
           when x->>'id' like 'PNJ_%' then 'Không có mẫu share_adjustment_basis cho PNJ trong đề xuất → ' || coalesce(x->'after'->'holds'->>0, '')
           when x->>'id' ~ '^(MBB|TCB)_' then 'Bộ kiểm đã qua từ trước; v007 đưa chỉ tiêu vào phạm vi nhập.'
           when (x->'filled') ? 'share_adjustment_basis' then 'Điền share_adjustment_basis theo mẫu REPORTED_Q_DENOMINATOR_YTD_ONLY của tệp .md.'
           else 'Điền debt_type ' || (x->'filled'->>'debt_type') || '.' end note
    from jsonb_array_elements(raw->'raw') x) z;
  select count(*) into n_bad from jsonb_array_elements(rows) r where r->>'result' <> r->>'expected';
  if jsonb_array_length(rows) <> 18 or not (raw->>'other_rules_unchanged')::boolean then raise exception 'reg_55: mô phỏng thiếu dòng hoặc đụng quy tắc khác'; end if;

  update lib_registry_proposals set simulation = jsonb_build_object('run_at', now(), 'method', 'savepoint_rollback', 'registry_version_now', reg->'version',
      'rows', rows, 'mismatch_vs_founder_expectation', n_bad, 'other_rules_unchanged', true,
      'notes', jsonb_build_array(
        'HPG-19/20: chỉ thêm enum không vô hiệu được điều kiện v006; nhưng điều kiện đó là văn bản, bộ kiểm máy không đọc. Nếu áp v007, nên thêm chốt máy giữ HOLD cho BORROWINGS_COMPOSITION_UNVERIFIED (cần Founder duyệt riêng).',
        'Dòng ngân hàng (MBB 36/38/39, TCB 29/31/32) thuộc lô đã áp; muốn đưa vào kho chính sau khi duyệt v007 cần một lô mới.',
        'Dòng NVL/FPT/MSN thuộc lô đã áp; điền debt_type / share_adjustment_basis rồi đưa vào kho chính cũng cần lô bổ sung mới sau khi duyệt.',
        'BROKER_: 25 mã không trùng mã, quy tắc, ánh xạ nào; tạo thử nháp trong vùng thử được. Kho chưa có nhóm ngành chứng khoán (sector), cần thêm khi áp. BROKER_ASSETS, BROKER_EQUITY trùng tên hiển thị với BANK_ASSETS, BANK_EQUITY (khác mã).'))
   where proposal_id = pid;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', pid, 'proposal_simulation', null, null, jsonb_build_object('rows', 18, 'mismatch_vs_founder_expectation', n_bad));
end $s$;

-- Bất biến sau mô phỏng
do $chk$
begin
  if (select md5(string_agg(metric_id||':'||status||':'||definition_version, ',' order by metric_id)) from lib_metric_defs) <> 'd9d33cf61d4946a176c3300023f7919c'
     or (select md5(string_agg(metric_id||':'||rule_version||':'||status||':'||dimensions::text||':'||array_to_string(scope_allowed,'|')||':'||array_to_string(allowed_period_types,'|')||':'||array_to_string(allowed_nature,'|')||':'||sign, ',' order by metric_id, rule_version)) from lib_metric_rules) <> 'a33726d6103c5feec2e1cbc665e1d47b'
     or (select count(*) from lib_observations) <> 320 or (select count(*) from lib_observations where is_preferred) <> 179
     or (select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) from lib_observations) <> 'a1b2128e0fdfee92b006238aadc340ad'
     or (select count(*) from lib_registry_exports where version = 7) <> 0
     or (lib_registry_b35_selftest()->>'passed')::int <> 11 or (lib_registry_w1_selftest()->>'passed')::int <> 19
  then raise exception 'reg_55: bất biến sau mô phỏng không giữ, dừng'; end if;
end $chk$;
