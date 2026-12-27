-- Hoàn tác reg_48: B35-07 md5 về 3fd398f9… (chỉ khớp lại khi hai danh sách ưu tiên NVL/FPT cũng đã hoàn tác).
set search_path = invstock, public;
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  execute replace(d, '15b351719f0682403a8bc3e0c1a9b3c2', '3fd398f943f1ad26a4b30b71f67d71c8');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_nvl_fpt_prefset_rollback', null, null, jsonb_build_object('obs_md5', '3fd398f943f1ad26a4b30b71f67d71c8'));
end $$;
