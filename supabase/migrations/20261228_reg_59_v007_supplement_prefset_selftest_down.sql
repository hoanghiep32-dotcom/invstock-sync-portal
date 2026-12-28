-- Hoàn tác reg_59: chỉ khi PREFSET:V007_SUPPLEMENT_Q3_2026_v001 chưa áp. Xóa đề xuất; B35-07 về 320 dòng / md5 a1b2128e… (chỉ khớp lại khi lô cũng đã hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
begin
  if exists (select 1 from lib_preference_changes where set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001' and status <> 'proposed') then
    raise exception 'reg_59_down: danh sách đã áp hoặc đã hoàn tác, dừng'; end if;
  delete from lib_preference_changes where set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001' and status = 'proposed';
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  d := replace(d, '(select count(*) from lib_observations) = 333', '(select count(*) from lib_observations) = 320');
  d := replace(d, '76192b79da15b11ad558718cda439e18', 'a1b2128e0fdfee92b006238aadc340ad');
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_v007_supplement_batch_rollback', null, null, jsonb_build_object('obs', 320));
end $do$;
