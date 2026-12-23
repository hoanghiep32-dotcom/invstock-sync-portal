-- Hoàn tác reg_27: thu hồi xác minh ENT_TCB bằng phiên bản mới (bảng xác minh chỉ ghi thêm), đặt thực thể về inactive,
-- trả ngày công bố doc 6 về giá trị cũ. Không xóa dòng nào.
set search_path = invstock, public, extensions;
do $do$ begin
  perform lib_entity_verification_revoke('ENT_TCB', 'hoàn tác reg_27', '{"by":"reg_27_down"}'::jsonb);
  update lib_entities set status = 'inactive', updated_at = now() where entity_id = 'ENT_TCB';
  update lib_fs_documents set disclosed_on = '2026-07-01' where doc_id = 6 and disclosed_on = '2026-10-20';
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('entity', 'ENT_TCB', 'reg_27_rollback', null, null, jsonb_build_object('status', 'inactive', 'doc6_disclosed_on', '2026-07-01'));
end $do$;
