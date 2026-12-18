-- Sửa ca tự kiểm B35-03 "TTM chưa kiểm lịch": trước đây dùng cứng MBB (giả định MBB chưa kiểm nguồn).
-- Sau khi ENT_MBB được xác minh, ca này dùng một pháp nhân còn unverified. Chỉ đổi dữ liệu thử của selftest, không đổi validator.
-- Rollback: 20261218_reg_13b_down.sql (khôi phục nguyên văn từ lib_registry_fn_backups).
set search_path = invstock, public, extensions;
insert into lib_registry_fn_backups (backup_key, fn_signature, definition, definition_sha256)
select 'reg_13b_b35_selftest_before', 'invstock.lib_registry_b35_selftest()', d, encode(digest(convert_to(d,'UTF8'),'sha256'),'hex')
from (select pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure) d) x
on conflict (backup_key) do nothing;
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure);
  n := replace(d, $a$'ttm_calendar_unchecked', lib_registry_validate_obs(jsonb_build_object('ticker','MBB',$a$,
    $b$'ttm_calendar_unchecked', lib_registry_validate_obs(jsonb_build_object('ticker',(select ticker from lib_entities where kind = 'company' and verification = 'unverified' and fiscal_year_end = '12-31' and ticker is not null order by entity_id limit 1),'calendar_checked',true,$b$);
  if n = d then raise exception 'reg_13b: pattern not found' using errcode = 'P0001'; end if;
  execute n;
end $do$;
