-- Hoàn tác reg_52: chỉ khi ba danh sách PREFSET HPG/MSN/EPS chưa áp. Xóa các đề xuất, doc 10/11 về staged,
-- B35-07 về 272 dòng / md5 15b35171… (chỉ khớp lại khi ba lô cũng đã hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
  sk constant text[] := array['PREFSET:HPG_FS_Q3_2026_HOSE_v001','PREFSET:MSN_FS_Q3_2026_HOSE_v001','PREFSET:EPS_SUPPLEMENT_Q3_2026_v001'];
begin
  if exists (select 1 from lib_preference_changes where set_key = any(sk) and status <> 'proposed') then
    raise exception 'reg_52_down: danh sách đã áp hoặc đã hoàn tác, dừng'; end if;
  delete from lib_preference_changes where set_key = any(sk) and status = 'proposed';
  update lib_fs_documents set status = 'staged' where doc_id in (10, 11) and status = 'applied';
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  d := replace(d, '(select count(*) from lib_observations) = 320', '(select count(*) from lib_observations) = 272');
  d := replace(d, '7fbac00786226f3f21ae50b8325eebef', '15b351719f0682403a8bc3e0c1a9b3c2');
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_hpg_msn_eps_batches_rollback', null, null, jsonb_build_object('obs', 272));
end $do$;
