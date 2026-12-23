-- reg_31 down: trả B35-07/B35-08 về hằng số reg_28.
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if position('d800775b69729f297af107b6b73ee9b1' in d) = 0 then return; end if;
  d := replace(d, 'd800775b69729f297af107b6b73ee9b1', '7758b8c88eaf1e79ea9d06f7e56fdd20');
  d := replace(d, $b$((base->>'preferred')::int + (select count(*) from lib_preference_changes where set_key is not null and status = 'applied'))$b$, $a$(base->>'preferred')::int$a$);
  execute d;
end $$;
