-- reg_28 down: trả B35-07 về hằng số trước (160 dòng, md5 25765bb5…).
do $$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if position('7758b8c88eaf1e79ea9d06f7e56fdd20' in d) = 0 then return; end if;
  d := replace(replace(d, '(select count(*) from lib_observations) = 189', '(select count(*) from lib_observations) = 160'), '7758b8c88eaf1e79ea9d06f7e56fdd20', '25765bb5bfc78a63525f13b8b14ce1c5');
  execute d;
end $$;
