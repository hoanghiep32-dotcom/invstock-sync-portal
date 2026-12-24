-- Hoàn tác reg_37: chỉ khi lô PNJ_FS_Q3_2026_HOSE_v002 chưa duyệt/áp. Xóa bản đăng ký và đúng 27 dòng stage của lô PNJ_FS_Q3_2026_HOSE_v002, trả lô PNJ_FS_Q3_2026_HOSE_v001 về 'staged',
-- doc 7 về lô PNJ_FS_Q3_2026_HOSE_v001, W1 về 126, ràng buộc trạng thái lô như cũ. Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 153,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v002' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_37_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v002';
  delete from lib_observations_stage where stage_batch = 'PNJ_FS_Q3_2026_HOSE_v002' and created_by = 'stage:PNJ_FS_Q3_2026_HOSE_v002';
  get diagnostics n = row_count;
  if n <> 27 then raise exception 'reg_37_down: xóa % dòng, dự kiến 27, dừng', n; end if;
  update lib_write_batches set status = 'staged', superseded_by = null, superseded_at = null where batch_key = 'PNJ_FS_Q3_2026_HOSE_v001' and status = 'superseded';
  update lib_fs_documents set status = 'staged', stage_batch_key = 'PNJ_FS_Q3_2026_HOSE_v001' where doc_id = 7;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_37_down: không thấy mốc W1 153, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 126,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'PNJ_FS_Q3_2026_HOSE_v002', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 126, 'restored_batch', 'PNJ_FS_Q3_2026_HOSE_v001'));
end $do$;
alter table lib_write_batches drop constraint if exists lib_write_batches_superseded_check;
alter table lib_write_batches drop constraint if exists lib_write_batches_check;
alter table lib_write_batches add constraint lib_write_batches_check check (status = 'staged' or (approved_sha256 is not null and approved_by is not null));
alter table lib_write_batches drop constraint if exists lib_write_batches_status_check;
alter table lib_write_batches add constraint lib_write_batches_status_check check (status = any (array['staged', 'approved', 'applied', 'rolled_back']));
alter table lib_write_batches drop column if exists superseded_by, drop column if exists superseded_at;
