-- Lệnh 20 (28/12/2026): mô phỏng Registry v007 như thể đã duyệt, trong VÙNG THỬ.
-- Toàn bộ chạy trong một khối DO và kết thúc bằng RAISE EXCEPTION mang kết quả JSON → giao dịch quay lại, không ghi gì
-- (không đổi lib_metric_rules, lib_metric_defs, stage, kho chính). Chạy: dán vào SQL editor / execute_sql; đọc thông báo lỗi.
do $sim$
declare
  enum4 constant jsonb := '["BORROWINGS_INCL_FINANCE_LEASE","BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE","BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE","BORROWINGS_COMPOSITION_UNVERIFIED"]';
  -- giá trị điền thử theo mục 2 và 4 của tệp .md đề xuất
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
  ids constant text[] := array['NVL_FS_Q3_2026_HOSE_v001-11','NVL_FS_Q3_2026_HOSE_v001-12','NVL_FS_Q3_2026_HOSE_v001-21','NVL_FS_Q3_2026_HOSE_v001-22',
    'FPT_FS_Q3_2026_HOSE_v001-11','HPG_FS_Q3_2026_HOSE_v001-19','HPG_FS_Q3_2026_HOSE_v001-20','MSN_FS_Q3_2026_HOSE_v001-11','MSN_FS_Q3_2026_HOSE_v001-21',
    'MSN_FS_Q3_2026_HOSE_v001-22','PNJ_FS_Q3_2026_HOSE_v002-11','PNJ_FS_Q3_2026_HOSE_v002-12',
    'MBB_FS_Q3_2026_HOSE_v001-36','MBB_FS_Q3_2026_HOSE_v001-38','MBB_FS_Q3_2026_HOSE_v001-39','TCB_FS_Q3_2026_HOSE_v001-29','TCB_FS_Q3_2026_HOSE_v001-31','TCB_FS_Q3_2026_HOSE_v001-32'];
  other_before text; other_after text; reg jsonb := invstock.lib_write_batch_registry(); scope_ids jsonb; before_rows jsonb; after_rows jsonb; res jsonb;
begin
  set local search_path = invstock, public, extensions;
  select md5(string_agg(metric_id||rule_version||dimensions::text||status, ',' order by metric_id, rule_version)) into other_before
    from lib_metric_rules where metric_id not in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';
  select jsonb_agg(jsonb_build_object('id', source_obs_id, 'v', lib_registry_validate_obs(to_jsonb(st) - 'obs_id')) order by source_obs_id) into before_rows
    from lib_observations_stage st where source_obs_id = any (ids);

  -- v007 như thể đã duyệt (chỉ trong giao dịch này)
  update lib_metric_rules set dimensions = jsonb_set(dimensions, '{required,debt_type,allowed}', enum4)
   where metric_id in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';
  update lib_metric_defs set status = 'active' where metric_id in ('BANK_CIR','BANK_PROVISION_USED');
  scope_ids := coalesce(reg->'metrics', '[]'::jsonb) || '["BANK_CIR","BANK_PROVISION_USED"]'::jsonb;

  select md5(string_agg(metric_id||rule_version||dimensions::text||status, ',' order by metric_id, rule_version)) into other_after
    from lib_metric_rules where metric_id not in ('CORP_SHORT_TERM_BORROWINGS','CORP_BORROWINGS_TOTAL') and status <> 'retired';

  select jsonb_agg(jsonb_build_object('id', source_obs_id, 'metric', metric_id, 'pt', period_type, 'value', value,
      'filled', coalesce(fill->source_obs_id, '{}'::jsonb),
      'v', lib_registry_validate_obs((to_jsonb(st) - 'obs_id') || jsonb_build_object('dims', st.dims || coalesce(fill->source_obs_id, '{}'::jsonb))),
      'in_scope', scope_ids ? metric_id) order by source_obs_id) into after_rows
    from lib_observations_stage st where source_obs_id = any (ids);

  res := jsonb_build_object('other_rules_unchanged', other_before = other_after, 'registry_version_now', reg->'version',
    'before', before_rows, 'after', after_rows);
  raise exception 'SIM_RESULT %', res;
end $sim$;
