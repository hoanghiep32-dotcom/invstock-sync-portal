-- Hoàn tác reg_51: chỉ khi lô EPS_SUPPLEMENT_Q3_2026_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 1 dòng stage, W1 về 268. Doc 8 và kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 269,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'EPS_SUPPLEMENT_Q3_2026_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_51_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'EPS_SUPPLEMENT_Q3_2026_v001';
  delete from lib_observations_stage where stage_batch = 'EPS_SUPPLEMENT_Q3_2026_v001' and created_by = 'stage:EPS_SUPPLEMENT_Q3_2026_v001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'reg_51_down: xóa % dòng, dự kiến 1, dừng', n; end if;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_51_down: không thấy mốc W1 269, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 268,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'EPS_SUPPLEMENT_Q3_2026_v001', 'stage_eps_supplement_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 268));
end $do$;
