-- Hoàn tác reg_39: B35-07 md5 về 874d13b7… (chỉ khớp khi danh sách ưu tiên PNJ cũng đã hoàn tác).
set search_path = invstock, public;
do $$ declare d text; begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  execute replace(d, 'ebc611029b51c4c61860881b3f7c8019', '874d13b777aab8ce4e15a20533caed50');
end $$;
