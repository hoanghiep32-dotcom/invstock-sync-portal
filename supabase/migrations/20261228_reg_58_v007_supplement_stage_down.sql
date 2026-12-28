-- Quay lại reg_58 (chỉ khi lô chưa được duyệt hay áp): bỏ lô đã đăng ký và 13 dòng stage, mốc W1 282 -> 269.
set search_path = invstock, public, extensions;
do $down$
declare d text; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 282,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'V007_SUPPLEMENT_Q3_2026_v001' and status <> 'staged') then
    raise exception 'reg_58 down: lô đã được duyệt hoặc áp, không quay lại tự động'; end if;
  delete from lib_write_batches where batch_key = 'V007_SUPPLEMENT_Q3_2026_v001';
  delete from lib_observations_stage where stage_batch = 'V007_SUPPLEMENT_Q3_2026_v001';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if position(anchor in d) > 0 then execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 269,$b$); end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', 'V007_SUPPLEMENT_Q3_2026_v001', 'reg_58_down', null, null, null);
end $down$;
