-- Hoàn tác reg_62: chỉ khi lô VIX_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 25 dòng stage, trả doc 13 về 'fetched', W1 về 307.
-- Thu hồi xác minh ENT_VIX bằng phiên bản mới (bảng xác minh chỉ ghi thêm) và đặt thực thể về retired. Số trang doc 13 giữ (ghi một lần, khớp SHA).
-- Kho chính không bị chạm.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 332,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'VIX_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_62_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  if exists (select 1 from lib_observations where ticker = 'VIX') then raise exception 'reg_62_down: kho chính đã có dòng VIX, dừng'; end if;
  delete from lib_write_batches where batch_key = 'VIX_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'VIX_FS_Q3_2026_HOSE_v001' and created_by = 'stage:VIX_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 25 then raise exception 'reg_62_down: xóa % dòng, dự kiến 25, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 13;
  perform lib_entity_verification_revoke('ENT_VIX', 'hoàn tác reg_62', '{"by":"reg_62_down"}'::jsonb);
  update lib_entities set status = 'retired', fiscal_year_end = null, updated_at = now() where entity_id = 'ENT_VIX';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_62_down: không thấy mốc W1 332, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 307,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'VIX_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 307, 'entity', 'ENT_VIX retired, unverified'));
end $do$;
