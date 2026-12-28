-- Hoàn tác reg_60: B35-07 md5 về 76192b79… (chỉ khớp lại khi danh sách ưu tiên V007_SUPPLEMENT cũng đã hoàn tác).
set search_path = invstock, public;
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  execute replace(d, '5859f973717b9be590b01adc033ad266', '76192b79da15b11ad558718cda439e18');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_v007_supplement_prefset_rollback', null, null, jsonb_build_object('obs_md5', '76192b79da15b11ad558718cda439e18'));
end $$;
