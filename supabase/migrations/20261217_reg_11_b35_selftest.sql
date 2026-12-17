-- Tự kiểm BANK35 (B35-01..08, CORP W1, 122 fixture, hồi quy W1) + sửa bất biến W1: không tính lô staging CORP W1 đã đăng ký (log stage_corp_w1_source_series).
-- Rollback: 20261217_reg_10_down.sql (khôi phục hàm W1 bản reg_09).
set search_path = invstock, public;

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
      and (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages) and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')) = 0,
    'actual', jsonb_build_object('lib_observations', base_obs, 'active_metrics', base_active, 'stage_rows_left', (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages) and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')), 'sandbox_stage_rows', (select count(*) from lib_observations_stage where stage_batch in (select delivery_key from lib_registry_stage_packages)), 'registered_stage_batches', (select count(*) from lib_observations_stage where stage_batch in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')),
      'ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
  return jsonb_build_object('kind','INVSTOCK_REGISTRY_W1_DB_TEST_RESULTS','run_at',now(),'results',out,
    'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out));
end $fn$;
revoke all on function invstock.lib_registry_w1_selftest() from public, anon, authenticated;
grant execute on function invstock.lib_registry_w1_selftest() to service_role;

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
