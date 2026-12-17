-- Hàm tự kiểm W1 bản 2 (thay reg_06): DB17 đọc bằng chứng làn _SANDBOX (gói thật, biên nhận, nạp lặp, xung đột); thêm ca R02B (quy tắc BVPS/CIR v2);
-- bất biến chỉ đếm dòng staging không thuộc gói _SANDBOX đã nhận. Các ca khác giữ nguyên reg_06.
-- Hàm tự kiểm W1: chạy các ca DB01–DB17 của REGISTRY_W1_TEST_FIXTURES_v001 trên database thật.
-- Mỗi ca chạy trong khối con và luôn kết thúc bằng raise để HOÀN TÁC mọi ghi; chỉ kết quả (actual/expected/readback) được trả về.
-- Ca DB14 (migration + rollback) và DB17 (bộ quét Cloud 2) chạy ngoài hàm này; hàm chỉ đọc lại bằng chứng.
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
      and (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages)) = 0,
    'actual', jsonb_build_object('lib_observations', base_obs, 'active_metrics', base_active, 'stage_rows_left', (select count(*) from lib_observations_stage where stage_batch not in (select delivery_key from lib_registry_stage_packages)), 'sandbox_stage_rows', (select count(*) from lib_observations_stage where stage_batch in (select delivery_key from lib_registry_stage_packages)),
      'ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
  return jsonb_build_object('kind','INVSTOCK_REGISTRY_W1_DB_TEST_RESULTS','run_at',now(),'results',out,
    'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out));
end $fn$;
revoke all on function invstock.lib_registry_w1_selftest() from public, anon, authenticated;
grant execute on function invstock.lib_registry_w1_selftest() to service_role;
