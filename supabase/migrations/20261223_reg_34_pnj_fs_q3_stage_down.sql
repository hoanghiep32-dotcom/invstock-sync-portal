-- Hoàn tác reg_34: chỉ khi lô PNJ_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 26 dòng stage,
-- trả doc 7 về 'fetched', W1 về 100. Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 126,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then
    raise exception 'reg_34_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'PNJ_FS_Q3_2026_HOSE_v001' and created_by = 'stage:PNJ_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 26 then raise exception 'reg_34_down: xóa % dòng, dự kiến 26, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 7;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_34_down: không thấy mốc W1 126, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 100,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'PNJ_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 100));
end $do$;
