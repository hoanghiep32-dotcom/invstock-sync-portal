-- Hoàn tác 20261222_reg_19_mbb_fs_q3_stage.sql: xóa đúng 39 dòng stage do lô MBB_FS_Q3_2026_HOSE_v001 thêm,
-- trả W1 về 29. Dòng sổ tài liệu giữ lại (trạng thái về 'extracted'). Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int;
begin
  delete from lib_observations_stage where stage_batch = 'MBB_FS_Q3_2026_HOSE_v001' and created_by = 'stage:MBB_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 39 then raise exception 'reg_19_down: xóa % dòng, dự kiến 39, dừng', n; end if;
  update lib_fs_documents set status = 'extracted' where stage_batch_key = 'MBB_FS_Q3_2026_HOSE_v001';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if md5(d) <> '5ba0955f9973fc1aa960b60f07fe9e09' then raise exception 'reg_19_down: w1 khác bản dự kiến, dừng'; end if;
  d := replace(d, $a$and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')) = 68,$a$, $b$and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')) = 29,$b$);
  if md5(d) <> 'f5deef1874a16a132f377c3a6b25eb3c' then raise exception 'reg_19_down: w1 sau khi thay không đúng, dừng'; end if;
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'MBB_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 29));
end $do$;
