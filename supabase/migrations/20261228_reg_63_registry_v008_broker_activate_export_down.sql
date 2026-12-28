-- Hoàn tác reg_63: chỉ khi v8 chưa duyệt. Xóa bản xuất v8 for_acceptance và mục outbox chưa đẩy, xóa đề xuất lệnh 24, trả V7-07 và W1 DB09 về bản trước (lib_registry_fn_backup 'reg_63').
-- Tệp đã đẩy lên Cloud 2 (nếu có) giữ nguyên theo quy ước Cloud 2 (không xóa, không ghi đè).
set search_path = invstock, public, extensions;
do $do$
declare pid constant text := 'REGISTRY_v008_FOUNDER_ORDER24_BROKER_ACTIVATE_v001'; fdef text;
begin
  if exists (select 1 from lib_registry_exports where version = 8 and approval_status = 'approved') then raise exception 'reg_63_down: v8 đã duyệt, dừng'; end if;
  delete from lib_registry_outbox where file_name like 'METRIC_REGISTRY_v008_%' and uploaded_at is null;
  delete from lib_registry_exports where version = 8 and approval_status = 'for_acceptance';
  delete from lib_registry_proposals where proposal_id = pid and status in ('received', 'built');
  select b.def into fdef from lib_registry_fn_backup b where b.backup_key = 'reg_63' and b.fn = 'lib_registry_v007_selftest()';
  if fdef is null then raise exception 'reg_63_down: thiếu bản lưu V7-07, dừng'; end if;
  execute fdef;
  select b.def into fdef from lib_registry_fn_backup b where b.backup_key = 'reg_63' and b.fn = 'lib_registry_w1_selftest()';
  if fdef is null then raise exception 'reg_63_down: thiếu bản lưu W1, dừng'; end if;
  execute fdef;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', pid, 'reg_63_down', null, null, jsonb_build_object('note', 'Quay lại reg_63: bỏ bản v8 chưa duyệt và đề xuất lệnh 24'));
end $do$;
