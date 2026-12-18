set search_path = invstock, public, extensions;
do $do$
declare d text; s text;
begin
  select definition, definition_sha256 into d, s from lib_registry_fn_backups where backup_key = 'reg_13b_b35_selftest_before';
  if d is null or encode(digest(convert_to(d,'UTF8'),'sha256'),'hex') <> s then raise exception 'reg_13b_down: backup missing or sha mismatch' using errcode = 'P0001'; end if;
  execute d;
  delete from lib_registry_fn_backups where backup_key = 'reg_13b_b35_selftest_before';
end $do$;
