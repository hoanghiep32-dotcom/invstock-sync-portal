-- Quay lại reg_57. Chạy sau reg_58 down (cột fs_doc_id chỉ bỏ khi không dòng nào dùng).
set search_path = invstock, public, extensions;
do $down$
declare b record;
begin
  if exists (select 1 from lib_observations_stage where fs_doc_id is not null) then raise exception 'reg_57 down: còn dòng stage có fs_doc_id, chạy reg_58 down trước'; end if;
  for b in select def from lib_registry_fn_backup where backup_key = 'reg_57' loop execute b.def; end loop;
  create or replace function lib_write_batch_row_hash(s lib_observations_stage)
   returns text language sql immutable set search_path to 'invstock', 'public', 'extensions'
  as $f$
    select encode(digest(convert_to(jsonb_build_object(
      'ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end,
      'scope', s.scope, 'definition_version', s.definition_version, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason,
      'dims', s.dims, 'nature', s.nature, 'origin', s.origin, 'source_locator', s.source_locator, 'source_ids', to_jsonb(s.source_ids),
      'source_disclosed_on', s.source_disclosed_on, 'source_obs_id', s.source_obs_id, 'lineage', s.lineage)::text, 'UTF8'), 'sha256'), 'hex');
  $f$;
  alter table lib_observations_stage drop column if exists fs_doc_id;
  delete from lib_registry_fn_backup where backup_key = 'reg_57';
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('test', 'W1_DB09', 'reg_57_down', null, null, null);
end $down$;
