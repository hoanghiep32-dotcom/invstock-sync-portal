-- Hoàn tác reg_64: chỉ khi hai danh sách chưa áp. Xóa các dòng đề xuất PREFSET:SSI_/VIX_FS_Q3_2026_HOSE_v001 còn ở trạng thái proposed. Kho chính không bị chạm.
set search_path = invstock, public;
do $do$
begin
  if exists (select 1 from lib_preference_changes where set_key in ('PREFSET:SSI_FS_Q3_2026_HOSE_v001', 'PREFSET:VIX_FS_Q3_2026_HOSE_v001') and status <> 'proposed') then
    raise exception 'reg_64_down: danh sách đã áp hoặc đã xử lý, dừng'; end if;
  delete from lib_preference_changes where set_key in ('PREFSET:SSI_FS_Q3_2026_HOSE_v001', 'PREFSET:VIX_FS_Q3_2026_HOSE_v001') and status = 'proposed';
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'OBS_CHECK_ORDER25', 'reg_64_down', null, null, jsonb_build_object('note', 'bỏ hai danh sách ưu tiên SSI/VIX chưa áp'));
end $do$;
