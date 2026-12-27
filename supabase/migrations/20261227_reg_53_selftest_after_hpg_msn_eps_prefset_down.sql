-- Hoàn tác reg_53: B35-07 md5 về 7fbac007… (chỉ khớp lại khi ba danh sách ưu tiên HPG/MSN/EPS cũng đã hoàn tác).
set search_path = invstock, public;
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  execute replace(d, 'a1b2128e0fdfee92b006238aadc340ad', '7fbac00786226f3f21ae50b8325eebef');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_hpg_msn_eps_prefset_rollback', null, null, jsonb_build_object('obs_md5', '7fbac00786226f3f21ae50b8325eebef'));
end $$;
