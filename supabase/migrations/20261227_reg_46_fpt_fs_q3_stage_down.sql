-- Hoàn tác reg_46: chỉ khi lô FPT_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 27 dòng stage, trả doc 9 về 'fetched',
-- W1 về 189. Thu hồi xác minh ENT_FPT bằng phiên bản mới (như reg_32_down). Số trang doc 9 giữ (ghi một lần, khớp SHA). Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 216,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'FPT_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_46_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'FPT_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'FPT_FS_Q3_2026_HOSE_v001' and created_by = 'stage:FPT_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 27 then raise exception 'reg_46_down: xóa % dòng, dự kiến 27, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 9;
  perform lib_entity_verification_revoke('ENT_FPT', 'hoàn tác reg_46', '{"by":"reg_46_down"}'::jsonb);
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_46_down: không thấy mốc W1 216, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 189,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'FPT_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 189, 'entity', 'ENT_FPT unverified'));
end $do$;
