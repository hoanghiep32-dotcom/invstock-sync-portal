-- Hoàn tác reg_41: chỉ khi đề xuất đổi ưu tiên BANK_LOANS_RESEARCH TCB còn ở trạng thái 'proposed' (chưa duyệt). Xóa đề xuất đó,
-- trả B35-07 về 214 dòng / md5 ebc61102… (chỉ đúng khi lô TCB scope cũng đã được rút lại).
set search_path = invstock, public;
do $do$
declare d text; n int; md_new text;
begin
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
              where o.source_vintage = 'BATCH:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and c.status <> 'proposed') then
    raise exception 'reg_41_down: đề xuất đổi ưu tiên đã được xử lý, dừng'; end if;
  delete from lib_preference_changes c using lib_observations o
   where o.obs_id = c.to_obs and o.source_vintage = 'BATCH:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and c.status = 'proposed';
  select after->>'obs_md5' into md_new from lib_registry_log where object = 'test' and action = 'selftest_after_tcb_scope_batch' order by log_id desc limit 1;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, md_new, ''))) / 32;
  if md_new is null or n <> 1 then raise exception 'reg_41_down: không thấy mốc md5 B35-07'; end if;
  d := replace(d, '(select count(*) from lib_observations) = 223', '(select count(*) from lib_observations) = 214');
  d := replace(d, md_new, 'ebc611029b51c4c61860881b3f7c8019');
  execute d;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_tcb_scope_batch_rollback', null, jsonb_build_object('obs', 223, 'obs_md5', md_new), jsonb_build_object('obs', 214, 'obs_md5', 'ebc611029b51c4c61860881b3f7c8019'));
end $do$;
