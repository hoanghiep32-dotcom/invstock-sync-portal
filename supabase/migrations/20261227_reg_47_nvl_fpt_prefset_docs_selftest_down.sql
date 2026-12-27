-- Hoàn tác reg_47: chỉ khi hai danh sách PREFSET NVL/FPT chưa áp. Xóa các đề xuất, doc 8/9 về staged,
-- B35-07 về 223 dòng / md5 f5e4df7c… (chỉ khớp lại khi hai lô cũng đã hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
begin
  if exists (select 1 from lib_preference_changes where set_key in ('PREFSET:NVL_FS_Q3_2026_HOSE_v001','PREFSET:FPT_FS_Q3_2026_HOSE_v001') and status <> 'proposed') then
    raise exception 'reg_47_down: danh sách đã áp hoặc đã hoàn tác, dừng'; end if;
  delete from lib_preference_changes where set_key in ('PREFSET:NVL_FS_Q3_2026_HOSE_v001','PREFSET:FPT_FS_Q3_2026_HOSE_v001') and status = 'proposed';
  update lib_fs_documents set status = 'staged' where doc_id in (8, 9) and status = 'applied';
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  d := replace(d, '(select count(*) from lib_observations) = 272', '(select count(*) from lib_observations) = 223');
  d := replace(d, '3fd398f943f1ad26a4b30b71f67d71c8', 'f5e4df7c5b616b4af3bd7afb069019cf');
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_nvl_fpt_batches_rollback', null, null, jsonb_build_object('obs', 223));
end $do$;
