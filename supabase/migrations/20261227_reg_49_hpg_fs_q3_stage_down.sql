-- Hoàn tác reg_49: chỉ khi lô HPG_FS_Q3_2026_HOSE_v001 chưa duyệt/áp. Xóa bản đăng ký lô và đúng 25 dòng stage, trả doc 10 về 'fetched', W1 về 216.
-- Thu hồi xác minh ENT_HPG bằng phiên bản mới (bảng xác minh chỉ ghi thêm) và đặt thực thể về retired (như reg_27_down). Số trang doc 10 giữ (ghi một lần, khớp SHA).
-- Kho chính không bị chạm. Chạy theo thứ tự ngược: reg_51_down, reg_50_down rồi reg_49_down (mốc W1 nối tiếp).
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 241,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'HPG_FS_Q3_2026_HOSE_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_49_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  if exists (select 1 from lib_observations where ticker = 'HPG') then raise exception 'reg_49_down: kho chính đã có dòng HPG, dừng'; end if;
  delete from lib_write_batches where batch_key = 'HPG_FS_Q3_2026_HOSE_v001';
  delete from lib_observations_stage where stage_batch = 'HPG_FS_Q3_2026_HOSE_v001' and created_by = 'stage:HPG_FS_Q3_2026_HOSE_v001';
  get diagnostics n = row_count;
  if n <> 25 then raise exception 'reg_49_down: xóa % dòng, dự kiến 25, dừng', n; end if;
  update lib_fs_documents set status = 'fetched', stage_batch_key = null where doc_id = 10;
  perform lib_entity_verification_revoke('ENT_HPG', 'hoàn tác reg_49', '{"by":"reg_49_down"}'::jsonb);
  update lib_entities set status = 'retired', fiscal_year_end = null, updated_at = now() where entity_id = 'ENT_HPG';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_49_down: không thấy mốc W1 241, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 216,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'HPG_FS_Q3_2026_HOSE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 216, 'entity', 'ENT_HPG retired, unverified'));
end $do$;
