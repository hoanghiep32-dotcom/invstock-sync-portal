-- Hàm tự kiểm BANK35 (B35-01..B35-08 của BANK35_REFERENCE_TESTS_v001.core_required) + CORP W1 + 122 fixture + hồi quy W1.
-- Các ca có ghi đều chạy trong khối con kết thúc bằng raise (P0099) để HOÀN TÁC; chỉ trả kết quả.
create or replace function invstock.lib_registry_b35_selftest()
returns jsonb language plpgsql set search_path = invstock, public, extensions as $fn$
declare
  out jsonb := '[]'::jsonb; base jsonb; x jsonb; y jsonb; ok boolean; n int; m int; t0 timestamptz := clock_timestamp();
  d2 jsonb := '{"measurement_basis":"AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER"}';
  src text := 'tự kiểm B35 (không phải bằng chứng nguồn)';
  q3 jsonb; pt jsonb; fx jsonb; w1 jsonb; lb jsonb := '{"loan_book_basis":"CUSTOMER_PLUS_MARGIN_ADVANCES","loan_book_definition":"MBB note: cho vay KH + ứng trước MBS"}';
  rs jsonb := '{"regulatory_scope":"REGULATORY_CONSOLIDATED","regulatory_method":"TT41 hợp nhất"}';
  function_v text;
begin
  select after into base from lib_registry_log where object = 'test' and object_id = 'B35_BASELINE' order by log_id limit 1;
  q3 := jsonb_build_object('ticker','MBB','period_type','Q','period_start','2026-07-01','period_end','2026-09-30','scope','consolidated','unit','tỷ VND','nature','REPORTED','source_locator',src,'dims',d2);
  pt := jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','unit','tỷ VND','nature','REPORTED','source_locator',src,'dims',d2);

  -- B35-01: 35 quy tắc kiểu hóa duy nhất cho đúng 35 mã active, staging, 1 hold_only; 35 active không đổi; không tự chạy công thức
  out := out || jsonb_build_object('id','B35-01','pass',
      (select count(distinct metric_id) from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json' and status = 'staging' and rule_version = 1) = 35
      and not exists (select 1 from lib_metric_defs d where d.status = 'active' and not exists (select 1 from lib_metric_rules r where r.metric_id = d.metric_id and r.status <> 'retired'))
      and (select count(*) from lib_metric_rules where hold_only and status <> 'retired') = 1
      and exists (select 1 from lib_metric_rules where metric_id = 'BANK_CAR_CURRENT' and hold_only)
      and (select count(*) from lib_metric_defs where status = 'active') = (base->>'active_metrics')::int
      and (select count(*) from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json' and source_sha256 <> 'a729857a9decfed0b43ed1d34f319d935395e93ae6e10dda04fe1fad8fd7f572') = 0,
    'actual', jsonb_build_object('bank35_rules', (select count(*) from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json'),
      'by_disposition', (select jsonb_object_agg(disposition, cnt) from (select disposition, count(*) cnt from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json' group by 1) z),
      'active_metrics', (select count(*) from lib_metric_defs where status = 'active'), 'active_without_rule',
      (select count(*) from lib_metric_defs d where d.status = 'active' and not exists (select 1 from lib_metric_rules r where r.metric_id = d.metric_id and r.status <> 'retired')),
      'formula_reference_only_rules', (select count(*) from lib_metric_rules where formula_reference_only is not null),
      'formula_exec', 'validator không gọi lib_registry_eval_formula; công thức chỉ lưu tham chiếu'),
    'expected', '35 quy tắc staging, 1 hold_only (CAR_CURRENT), 35 active không đổi, hash nguồn khớp');

  -- B35-02: DB17 gốc giữ nguyên → HOLD (thiếu dims); 5 bản chiếu hợp lệ cấu trúc; cổng đóng; hash dòng gốc không đổi
  select count(*) filter (where raw_validation->>'status' = 'hold' and raw_validation->'holds' ? 'dim_missing_or_unknown:measurement_basis'),
         count(*) filter (where validation->>'status' = 'valid' and not coalesce((gate->>'allowed')::boolean, false))
    into n, m from lib_registry_projections p join lib_observations_stage s on s.obs_id = p.stage_obs_id
   where p.source_obs_id like 'MBB-20261217-DB17-%' and s.metric_id like 'BANK_%' and p.raw_content_sha256 = s.content_sha256 and s.dims = '{}'::jsonb;
  out := out || jsonb_build_object('id','B35-02','pass', n = 5 and m = 5
      and (select md5(coalesce(string_agg(source_obs_id || content_sha256 || dims::text, ',' order by source_obs_id), '')) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01') = base->>'db17_stage_md5'
      and (select count(*) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01') = 7
      and not exists (select 1 from lib_registry_projections where coalesce((gate->>'allowed')::boolean, false)),
    'actual', (select jsonb_agg(jsonb_build_object('source_obs_id', p.source_obs_id, 'metric_id', s.metric_id, 'raw', p.raw_validation->>'status', 'raw_holds', p.raw_validation->'holds',
        'projection_v', p.projection_version, 'projected', p.validation->>'status', 'gate_reasons', p.gate->'reasons', 'raw_sha_unchanged', p.raw_content_sha256 = s.content_sha256) order by p.source_obs_id)
      from lib_registry_projections p join lib_observations_stage s on s.obs_id = p.stage_obs_id),
    'expected', 'gốc 5 HOLD thiếu dims; chiếu 5 valid; cổng đóng; 7 dòng gốc DB17 không đổi');

  -- B35-03: từ chối loan book/phạm vi pháp lý/cơ sở EPS/đơn vị EPS sai; Q-YTD lẫn; POINT có start; TTM chưa kiểm lịch → HOLD
  x := jsonb_build_object(
    'loan_book_mismatch', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_CUSTOMER_LOANS','value',1,'dims', d2 || '{"loan_book_basis":"CUSTOMER_PLUS_MARGIN_ADVANCES"}')),
    'regulatory_scope_wrong', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_CAR_CONSOL','value',12,'unit','%','dims', d2 || '{"regulatory_scope":"BANK_ONLY","regulatory_method":"x"}')),
    'eps_diluted', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_EPS','value',900,'unit','VND','dims', d2 || '{"eps_basis":"DILUTED","share_adjustment_basis":"bình quân gia quyền theo TM"}')),
    'eps_unit_vnd_per_share', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_EPS','value',900,'unit','VND/cp','dims', d2 || '{"eps_basis":"BASIC_AS_REPORTED","share_adjustment_basis":"bình quân gia quyền theo TM"}')),
    'q_with_ytd_start', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_NII','value',1,'period_start','2026-01-01')),
    'ytd_with_q_start', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_NII','value',1,'period_type','YTD')),
    'point_with_start', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_ASSETS','value',1,'period_start','2026-01-01')),
    'ttm_calendar_unchecked', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','BANK_ROE_TTM','period_type','TTM','period_start','2025-10-01','period_end','2026-09-30','scope','consolidated','unit','%','value',20,'nature','REPORTED','source_locator',src,
        'dims', '{"measurement_basis":"THIRD_PARTY_AS_REPORTED","consolidation_basis":"AS_REPORTED_PERIMETER","roe_method":"x","equity_basis":"x","profit_basis":"x","provider_id":"x"}'::jsonb)),
    'source_missing', lib_registry_validate_obs(q3 - 'source_locator' || jsonb_build_object('metric_id','BANK_NII','value',1)));
  out := out || jsonb_build_object('id','B35-03','pass',
      x->'loan_book_mismatch'->>'status' = 'reject' and x->'regulatory_scope_wrong'->>'status' = 'reject' and x->'eps_diluted'->>'status' = 'reject'
      and x->'eps_unit_vnd_per_share'->>'status' = 'reject' and x->'q_with_ytd_start'->>'status' = 'reject' and x->'ytd_with_q_start'->>'status' = 'reject'
      and x->'point_with_start'->>'status' = 'reject' and x->'ttm_calendar_unchecked'->>'status' = 'hold' and x->'source_missing'->>'status' = 'hold',
    'actual', (select jsonb_object_agg(k, jsonb_build_object('status', v->>'status', 'errors', v->'errors', 'holds', v->'holds')) from jsonb_each(x) e(k, v)),
    'expected', '7 reject, TTM chưa kiểm lịch HOLD, thiếu nguồn HOLD');

  -- B35-04: giới hạn; CAR_CURRENT luôn HOLD; đầu vào chưa biết / mẫu số 0 → HOLD; không tự tính
  y := jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','consolidated','unit','%','nature','CALCULATED','source_locator',src,
         'dims', d2 - 'measurement_basis' || '{"measurement_basis":"CALCULATED_MATCHED"}' || lb,
         'lineage', '{"inputs":{"BANK_GROUP3_AMT":{"value":1},"BANK_LOANS_RESEARCH":{"value":100}},"method":"tỷ lệ theo nguồn"}'::jsonb);
  x := jsonb_build_object(
    'casa_101', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_CASA','value',101,'unit','%','dims', d2 || '{"deposit_basis":"NARROW_CUSTOMER_DEMAND_DEPOSITS"}')),
    'npl_101', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_NPL_RESEARCH','value',101)),
    'ldr_129_6', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_LDR_PROXY','value',129.6)),
    'coverage_180', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_COVERAGE_RESEARCH','value',180)),
    'car_current_full', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_CAR_CURRENT','value',12,'unit','%','dims', d2 || rs)),
    'npl_input_unknown', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_NPL_RESEARCH','value',1,'lineage','{"inputs":{"BANK_GROUP3_AMT":{"value":null},"BANK_LOANS_RESEARCH":{"value":100}},"method":"x"}'::jsonb)),
    'npl_zero_denominator', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_NPL_RESEARCH','value',1,'lineage','{"inputs":{"BANK_GROUP3_AMT":{"value":1}},"method":"x","denominator":0}'::jsonb)),
    'npl_value_not_recomputed', lib_registry_validate_obs(y || jsonb_build_object('metric_id','BANK_NPL_RESEARCH','value',77)));
  out := out || jsonb_build_object('id','B35-04','pass',
      x->'casa_101'->>'status' = 'reject' and x->'npl_101'->>'status' = 'reject' and x->'ldr_129_6'->>'status' = 'valid' and x->'coverage_180'->>'status' = 'valid'
      and x->'car_current_full'->>'status' = 'hold' and x->'car_current_full'->'holds' ? 'legacy_lookup_only_no_new_data'
      and x->'npl_input_unknown'->>'status' = 'hold' and x->'npl_zero_denominator'->>'status' = 'hold' and x->'npl_value_not_recomputed'->>'status' = 'valid',
    'actual', (select jsonb_object_agg(k, jsonb_build_object('status', v->>'status', 'errors', v->'errors', 'holds', v->'holds')) from jsonb_each(x) e(k, v)),
    'expected', 'CASA/NPL >100 reject; LDR/coverage >100 valid; CAR_CURRENT HOLD; input null/mẫu 0 HOLD; giá trị không bị tính lại (chỉ kiểm cấu trúc)');

  -- B35-05: dấu: giữ nguyên số âm hợp lệ; chi phí âm (hoàn nhập) → HOLD, không lấy trị tuyệt đối
  x := jsonb_build_object(
    'equity_negative', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_EQUITY','value',-100)),
    'nii_negative', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_NII','value',-5)),
    'opex_negative', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_OPEX','value',-5,'dims', d2 || '{"expense_basis":"NET_OPERATING_EXPENSE_POSITIVE"}')),
    'provision_negative', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_PROVISION_EXP','value',-5,'dims', d2 || '{"expense_basis":"NET_CREDIT_PROVISION_EXPENSE_POSITIVE"}')),
    'provision_positive', lib_registry_validate_obs(q3 || jsonb_build_object('metric_id','BANK_PROVISION_EXP','value',5241.29,'dims', d2 || '{"expense_basis":"NET_CREDIT_PROVISION_EXPENSE_POSITIVE"}')),
    'assets_negative', lib_registry_validate_obs(pt || jsonb_build_object('metric_id','BANK_ASSETS','value',-1)));
  out := out || jsonb_build_object('id','B35-05','pass',
      x->'equity_negative'->>'status' = 'valid' and x->'nii_negative'->>'status' = 'valid' and x->'opex_negative'->>'status' = 'hold'
      and x->'provision_negative'->>'status' = 'hold' and x->'provision_positive'->>'status' = 'valid' and x->'assets_negative'->>'status' = 'reject',
    'actual', (select jsonb_object_agg(k, jsonb_build_object('status', v->>'status', 'errors', v->'errors', 'holds', v->'holds')) from jsonb_each(x) e(k, v)),
    'expected', 'SIGNED giữ âm; chi phí âm HOLD; tài sản âm reject');

  -- B35-06: 31 alias MBB giữ nguyên; alias số CP do Core cấp, proposed, cổng đóng; bản phát hành vẫn for_acceptance
  select count(*) into n from lib_registry_row_reviews rv join lib_metric_aliases a on a.alias_id = rv.alias_id
   where rv.review_batch = 'BANK35_MBB_ALIAS_REVIEW_v001' and a.status = 'accepted' and a.import_allowed;
  x := lib_registry_import_gate((select alias_id from lib_metric_aliases where source_system = 'research_package' and ticker = 'MBB' and legacy_key = 'CORP_SHARES_OUTSTANDING' and alias_version = 1),
        jsonb_build_object('ticker','MBB','period_type','POINT','period_end','2026-09-30','scope','issuer','value',10068749885,'unit','cp','nature','REPORTED','source_locator',src,
                           'dims','{"measurement_basis":"AS_REPORTED","share_class":"ORDINARY"}'::jsonb), true);
  y := jsonb_build_object(
    'weighted_avg_as_shares', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_SHARES_OUTSTANDING','period_type','YTD','period_start','2026-01-01','period_end','2026-09-30','scope','issuer','value',9280953191,'unit','cp','nature','REPORTED','source_locator',src,
                           'dims','{"measurement_basis":"AS_REPORTED","share_class":"ORDINARY"}'::jsonb)),
    'weighted_avg_dim', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_SHARES_OUTSTANDING','period_type','POINT','period_end','2026-09-30','scope','issuer','value',9280953191,'unit','cp','nature','REPORTED','source_locator',src,
                           'dims','{"measurement_basis":"AS_REPORTED","share_class":"ORDINARY","share_basis":"WEIGHTED_AVERAGE_FOR_EPS"}'::jsonb)),
    'ending_2025', lib_registry_validate_obs(jsonb_build_object('ticker','MBB','metric_id','CORP_SHARES_OUTSTANDING','period_type','POINT','period_end','2025-12-31','scope','issuer','value',8054999909,'unit','cp','nature','REPORTED','source_locator',src,
                           'dims','{"measurement_basis":"AS_REPORTED","share_class":"ORDINARY"}'::jsonb)));
  out := out || jsonb_build_object('id','B35-06','pass',
      n = 31 and (select count(*) from lib_metric_aliases where import_allowed) = (base->>'mapping_eligible')::int
      and (select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) from lib_metric_aliases where coalesce(batch_key,'') <> 'BANK35_v001') = base->>'alias_md5'
      and not coalesce((x->>'allowed')::boolean, true) and x->'reasons' ? 'alias_status:proposed' and x->'reasons' ? 'metric_status:draft'
      and y->'weighted_avg_as_shares'->>'status' = 'reject' and y->'weighted_avg_dim'->>'status' = 'reject' and y->'ending_2025'->>'status' = 'valid'
      and (select count(*) from lib_registry_exports where approval_status = 'approved') = 0,
    'actual', jsonb_build_object('mbb_aliases_eligible_unchanged', n, 'mapping_eligible_total', (select count(*) from lib_metric_aliases where import_allowed),
      'shares_alias_gate_even_with_simulated_release', x->'reasons', 'shares_checks', (select jsonb_object_agg(k, jsonb_build_object('status', v->>'status', 'errors', v->'errors')) from jsonb_each(y) e(k, v)),
      'approved_exports', (select count(*) from lib_registry_exports where approval_status = 'approved')),
    'expected', '31 alias giữ eligible; alias số CP proposed, cổng đóng kể cả mô phỏng bản duyệt; bình quân gia quyền bị từ chối; chưa bản nào approved');

  -- B35-07: 64 quan sát / 20 ưu tiên / 44 không cờ không đổi; khóa chuỗi gồm period_start; thử âm (hoàn tác)
  out := out || jsonb_build_object('id','B35-07','pass',
      (select count(*) from lib_observations) = (base->>'lib_observations')::int
      and (select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), '')) from lib_observations) = base->>'obs_md5'
      and (select count(*) from lib_observations where is_preferred) = (base->>'preferred')::int
      and (select count(*) from lib_registry_log where action = 'unprefer_unverified') = (base->>'unprefer_log')::int
      and (select count(*) from pg_indexes where schemaname = 'invstock' and tablename in ('lib_observations','lib_observations_stage') and indexdef like 'CREATE UNIQUE INDEX%dims_key%' and indexdef like '%period_start%') = 4
      and (select count(*) from pg_indexes where schemaname = 'invstock' and tablename in ('lib_observations','lib_observations_stage') and indexdef like 'CREATE UNIQUE INDEX%dims_key%' and indexdef not like '%period_start%') = 0,
    'actual', jsonb_build_object('lib_observations', (select count(*) from lib_observations), 'preferred', (select count(*) from lib_observations where is_preferred),
      'candidates_without_flag', (select count(*) from lib_observations where not is_preferred), 'unprefer_log', (select count(*) from lib_registry_log where action = 'unprefer_unverified'),
      'series_keys', (select jsonb_agg(indexname order by indexname) from pg_indexes where schemaname = 'invstock' and tablename in ('lib_observations','lib_observations_stage') and indexdef like '%period_start%' and indexdef like 'CREATE UNIQUE%'),
      'collisions_if_start_dropped', (select count(*) from (select 1 from lib_observations where status <> 'rejected' group by ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage having count(distinct coalesce(period_start,'0001-01-01')) > 1) z)),
    'expected', 'baseline = sau; 4 khóa duy nhất có period_start');
  begin
    insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, stage_batch, source_vintage)
      values ('ZZZ','BANK_NII','FY','2025-10-01','2026-09-30','consolidated',1,'tỷ VND','B35-07','t'), ('ZZZ','BANK_NII','FY','2026-01-01','2026-09-30','consolidated',2,'tỷ VND','B35-07','t');
    ok := true;
    begin
      insert into lib_observations_stage (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, stage_batch, source_vintage)
        values ('ZZZ','BANK_NII','FY','2026-01-01','2026-09-30','consolidated',3,'tỷ VND','B35-07','t');
      ok := false;
    exception when unique_violation then null; end;
    raise exception using errcode = 'P0099', message = jsonb_build_object('diff_start_coexist', true, 'same_start_rejected', ok)::text;
  exception when sqlstate 'P0099' then
    x := sqlerrm::jsonb;
    out := jsonb_set(out, array[(jsonb_array_length(out) - 1)::text], out->(jsonb_array_length(out) - 1) || jsonb_build_object('negative_test', x,
      'pass', (out->(jsonb_array_length(out) - 1)->>'pass')::boolean and (x->>'same_start_rejected')::boolean));
  when others then
    out := jsonb_set(out, array[(jsonb_array_length(out) - 1)::text], out->(jsonb_array_length(out) - 1) || jsonb_build_object('negative_test', sqlerrm, 'pass', false));
  end;

  -- B35-08: đường đọc Factbook (verified + ưu tiên) không đổi; 64 obs, 35 active, 7 dòng DB17 giữ; rollback (bằng chứng log REG10_ROLLBACK)
  out := out || (select jsonb_build_object('id','B35-08','pass',
      (select count(*) from lib_observations where status = 'verified') = (select count(*) from lib_observations where is_preferred) + (select count(*) from lib_observations where status = 'verified' and not is_preferred)
      and (select count(*) from lib_observations where is_preferred) = (base->>'preferred')::int
      and (select count(*) from lib_metric_defs where status = 'active') = (base->>'active_metrics')::int
      and (select count(*) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01') = 7
      and coalesce((lg.after->>'pass')::boolean, false),
    'actual', jsonb_build_object('factbook_verified', (select count(*) from lib_observations where status = 'verified'), 'active_metrics', (select count(*) from lib_metric_defs where status = 'active'),
      'db17_stage_rows', (select count(*) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01'), 'rollback_evidence', lg.after),
    'expected', 'Factbook đọc verified như trước; rollback down→up trong giao dịch hoàn tác giữ 64/35/7')
    from (select 1) d left join lateral (select after from lib_registry_log where object = 'test' and object_id = 'REG10_ROLLBACK' order by log_id desc limit 1) lg on true);

  -- CORP W1: 66 vị trí khớp nguồn → chuỗi nguồn; trùng nguồn không thành 2 quan sát; HOLD giữ nguyên; cổng đóng
  out := out || jsonb_build_object('id','CORP-W1','pass',
      (select count(*) from lib_registry_row_reviews where review_batch = 'CORP_W1_REVIEW_v001') = 167
      and (select count(*) from lib_registry_row_reviews where review_batch = 'CORP_W1_REVIEW_v001' and research_disposition like 'SOURCE_MATCH%') = 66
      and (select count(*) from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001')
          = (select count(distinct stage_source_obs_id) from lib_registry_row_reviews where review_batch = 'CORP_W1_REVIEW_v001' and stage_source_obs_id is not null)
      and not exists (select 1 from lib_registry_row_reviews where coalesce((gate->>'allowed')::boolean, false))
      and not exists (select 1 from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001' and (is_preferred or status <> 'candidate')),
    'actual', jsonb_build_object('decisions', (select jsonb_object_agg(core_decision, cnt) from (select core_decision, count(*) cnt from lib_registry_row_reviews where review_batch = 'CORP_W1_REVIEW_v001' group by 1) z),
      'stage_rows', (select count(*) from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001'),
      'by_ticker', (select jsonb_object_agg(ticker, cnt) from (select ticker, count(*) cnt from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001' group by 1) z)),
    'expected', '167 alias rà; 66 vị trí; mỗi chuỗi nguồn 1 dòng staging; cổng đóng; không cờ ưu tiên');

  -- Fixture tham chiếu Research + hồi quy W1
  fx := lib_registry_run_reference_suite('BANK35_v001');
  out := out || jsonb_build_object('id','FIXTURES_122','pass', (fx->>'passed')::int = 122 and (fx->>'total')::int = 122,
    'actual', jsonb_build_object('total', fx->'total', 'passed', fx->'passed', 'failed_ids', (select coalesce(jsonb_agg(f->>'id'), '[]'::jsonb) from jsonb_array_elements(fx->'results') f where not (f->>'pass')::boolean)),
    'expected', '122/122 khớp expected của Research (STRUCTURE_PASS_NOT_APPROVED = valid, không phải duyệt)');
  w1 := lib_registry_w1_selftest();
  out := out || jsonb_build_object('id','W1_REGRESSION','pass', (w1->>'passed')::int = (w1->>'total')::int,
    'actual', jsonb_build_object('passed', w1->'passed', 'total', w1->'total', 'failed', (select coalesce(jsonb_agg(c->>'id'), '[]'::jsonb) from jsonb_array_elements(w1->'results') c where not coalesce((c->>'pass')::boolean, false))),
    'expected', '19/19 như v003');

  return jsonb_build_object('kind','INVSTOCK_REGISTRY_BANK35_DB_TEST_RESULTS','run_at', now(), 'ms', round(extract(epoch from clock_timestamp() - t0) * 1000),
    'baseline', base, 'results', out, 'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out),
    'fixture_results', fx->'results');
end $fn$;
revoke all on function invstock.lib_registry_b35_selftest() from public, anon, authenticated;
grant execute on function invstock.lib_registry_b35_selftest() to service_role;
