-- Hoàn tác reg_38: chỉ khi danh sách PREFSET:PNJ_FS_Q3_2026_HOSE_v002 chưa áp. Xóa các đề xuất của danh sách, doc 7 về staged,
-- B35-07 về 189 dòng / md5 d800775b… (lưu ý: chỉ khớp lại khi lô PNJ cũng đã hoàn tác).
set search_path = invstock, public;
do $do$
declare d text;
begin
  if exists (select 1 from lib_preference_changes where set_key = 'PREFSET:PNJ_FS_Q3_2026_HOSE_v002' and status <> 'proposed') then
    raise exception 'reg_38_down: danh sách đã áp hoặc đã hoàn tác, dừng'; end if;
  delete from lib_preference_changes where set_key = 'PREFSET:PNJ_FS_Q3_2026_HOSE_v002' and status = 'proposed';
  update lib_fs_documents set status = 'staged' where doc_id = 7 and status = 'applied';
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  d := replace(d, '(select count(*) from lib_observations) = 214', '(select count(*) from lib_observations) = 189');
  d := replace(d, '874d13b777aab8ce4e15a20533caed50', 'd800775b69729f297af107b6b73ee9b1');
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_pnj_batch_rollback', null, null, jsonb_build_object('obs', 189));
end $do$;
