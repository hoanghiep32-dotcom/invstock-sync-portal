-- Hoàn tác reg_61: chỉ khi lô SSI_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 25 dòng stage, trả doc 12 về 'fetched', W1 về 282.
-- Thu hồi xác minh ENT_SSI bằng phiên bản mới (bảng xác minh chỉ ghi thêm) và đặt thực thể về retired. Số trang doc 12 giữ (ghi một lần, khớp SHA).
-- Kho chính không bị chạm. Chạy reg_62_down trước (mốc W1 nối tiếp).
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 307,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'SSI_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_61_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  if exists (select 1 from lib_observations where ticker = 'SSI') then raise exception 'reg_61_down: kho chính đã có dòng SSI, dừng'; end if;
  delete from lib_write_batches where batch_key = 'SSI_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'SSI_FS_Q3_2026_HOSE_v001' and created_by = 'stage:SSI_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 25 then raise exception 'reg_61_down: xóa % dòng, dự kiến 25, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 12;
  perform lib_entity_verification_revoke('ENT_SSI', 'hoàn tác reg_61', '{"by":"reg_61_down"}'::jsonb);
  update lib_entities set status = 'retired', fiscal_year_end = null, updated_at = now() where entity_id = 'ENT_SSI';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_61_down: không thấy mốc W1 307, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 282,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'SSI_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 282, 'entity', 'ENT_SSI retired, unverified'));
end $do$;
