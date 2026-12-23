-- reg_23 down: trả B35-07 về hằng số trước (124 dòng, md5 7e7d20ea…).
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if position('25765bb5bfc78a63525f13b8b14ce1c5' in d) = 0 then return; end if;
  d := replace(replace(d, '(select count(*) from lib_observations) = 160', '(select count(*) from lib_observations) = 124'), '25765bb5bfc78a63525f13b8b14ce1c5', '7e7d20eabfd6a5ea80cfda95fc7efceb');
  execute d;
end $$;
