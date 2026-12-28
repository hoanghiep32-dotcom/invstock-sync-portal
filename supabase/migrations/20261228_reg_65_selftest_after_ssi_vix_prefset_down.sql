-- Hoàn tác reg_65: B35-07 về 333 dòng / md5 5859f973… (chỉ khớp lại khi hai lô SSI/VIX và hai danh sách ưu tiên cũng đã hoàn tác).
set search_path = invstock, public;
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  d := replace(d, '(select count(*) from lib_observations) = 383', '(select count(*) from lib_observations) = 333');
  execute replace(d, '280ef513723d69bd5355ae2d7ca689fe', '5859f973717b9be590b01adc033ad266');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_ssi_vix_prefset_rollback', null, null, jsonb_build_object('obs', 333, 'obs_md5', '5859f973717b9be590b01adc033ad266'));
end $$;
