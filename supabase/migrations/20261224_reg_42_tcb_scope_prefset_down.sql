-- Hoàn tác reg_42: chỉ khi mọi dòng của PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001 còn 'proposed'. Không chạm đề xuất #169.
set search_path = invstock, public;
do $do$
declare n int;
begin
  if exists (select 1 from lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and status <> 'proposed') then
    raise exception 'reg_42_down: danh sách đã được xử lý, dừng'; end if;
  delete from lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and status = 'proposed';
  get diagnostics n = row_count;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'pref_set_proposal_removed', null, jsonb_build_object('rows', n), null);
end $do$;
