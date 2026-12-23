-- Hoàn tác reg_26: chỉ khi lô TCB_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 32 dòng stage,
-- trả doc 6 về 'fetched', W1 về 68. Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then
    raise exception 'reg_26_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'TCB_FS_Q3_2026_HOSE_v001' and created_by = 'stage:TCB_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 32 then raise exception 'reg_26_down: xóa % dòng, dự kiến 32, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 6;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if md5(d) <> 'ae4724eeeb4d1a457cde07d3d3fa602f' then raise exception 'reg_26_down: w1 khác bản dự kiến, dừng'; end if;
  d := replace(d, $a$and action = 'stage_corp_w1_source_series')) = 100,$a$, $b$and action = 'stage_corp_w1_source_series')) = 68,$b$);
  if md5(d) <> '5ba0955f9973fc1aa960b60f07fe9e09' then raise exception 'reg_26_down: w1 sau khi thay không đúng, dừng'; end if;
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'TCB_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 68));
end $do$;
