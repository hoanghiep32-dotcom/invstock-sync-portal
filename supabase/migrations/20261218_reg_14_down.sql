-- Hoàn tác reg_14. Chặn nếu còn dòng chuẩn hóa hay stage của phạm vi chưa hoàn tác (phải gọi lib_registry_norm_rollback / lib_registry_stage_scope_rollback trước).
set search_path = invstock, public, extensions;
do $$ begin
  if exists (select 1 from lib_observations where source_vintage like 'NORM:%') then raise exception 'reg_14_down: normalized rows exist; run lib_registry_norm_rollback first'; end if;
  if to_regclass('invstock.lib_registry_norm_scopes') is not null and exists (select 1 from lib_registry_norm_scopes where kind = 'STAGE' and status = 'executed') then
    raise exception 'reg_14_down: executed stage scope exists; run lib_registry_stage_scope_rollback first'; end if;
end $$;
drop trigger if exists lib_obs_norm_guard on lib_observations;
drop function if exists invstock.lib_registry_norm_selftest(text);
drop function if exists invstock.lib_registry_stage_scope_selftest(text);
drop function if exists invstock.lib_registry_stage_scope_rollback(text, text);
drop function if exists invstock.lib_registry_stage_scope_execute(text, text);
drop function if exists invstock.lib_registry_stage_scope_check(text, text);
drop function if exists invstock.lib_registry_norm_rollback(text, text);
drop function if exists invstock.lib_registry_norm_readback(text);
drop function if exists invstock.lib_registry_norm_execute(text, text);
drop function if exists invstock.lib_registry_norm_preview(text, text);
drop function if exists invstock.lib_registry_norm_check(text, text);
drop function if exists invstock.lib_registry_norm_snapshot();
drop table if exists lib_observation_relations;
drop function if exists invstock.lib_observation_relations_guard();
drop table if exists lib_registry_norm_scopes;
drop function if exists invstock.lib_registry_norm_scope_guard();
drop function if exists invstock.lib_obs_norm_guard();
delete from lib_registry_log where object = 'test' and object_id = 'REG14_APPLY';
