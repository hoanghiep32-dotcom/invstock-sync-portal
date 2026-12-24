-- Hoàn tác reg_44: trả mốc md5 B35-07 về 6fc02f39… (chỉ đúng khi đề xuất #169 cũng đã được hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if strpos(d, 'f5e4df7c5b616b4af3bd7afb069019cf') = 0 then raise exception 'reg_44_down: không thấy mốc'; end if;
  execute replace(d, 'f5e4df7c5b616b4af3bd7afb069019cf', '6fc02f39a4d5a6553fb6b34d67761b31');
end $do$;
