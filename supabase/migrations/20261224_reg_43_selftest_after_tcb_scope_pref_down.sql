-- Hoàn tác reg_43: trả mốc md5 B35-07 về 828e3562… (chỉ đúng khi hai lần đổi ưu tiên cũng đã được hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if strpos(d, 'f5e4df7c5b616b4af3bd7afb069019cf') = 0 then raise exception 'reg_43_down: không thấy mốc'; end if;
  execute replace(d, 'f5e4df7c5b616b4af3bd7afb069019cf', '828e35623092843bd66de8344463c147');
end $do$;
