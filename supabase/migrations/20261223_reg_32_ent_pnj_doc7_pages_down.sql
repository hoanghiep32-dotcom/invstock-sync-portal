-- Hoàn tác reg_32: thu hồi xác minh ENT_PNJ bằng phiên bản mới (bảng xác minh chỉ ghi thêm). Thực thể đã có từ trước nên giữ nguyên
-- năm tài chính và trạng thái. Số trang doc 7 giữ (ghi một lần, khớp SHA).
set search_path = invstock, public, extensions;
do $do$ begin
  perform lib_entity_verification_revoke('ENT_PNJ', 'hoàn tác reg_32', '{"by":"reg_32_down"}'::jsonb);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('entity', 'ENT_PNJ', 'reg_32_rollback', null, null, jsonb_build_object('verification', (select verification from lib_entities where entity_id = 'ENT_PNJ')));
end $do$;
