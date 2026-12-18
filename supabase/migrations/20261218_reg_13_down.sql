-- Hoàn tác reg_13: khôi phục nguyên văn validator trước reg_13, đưa pháp nhân đã xác minh qua reg_13 về unverified, xoá hàm/bảng mới.
set search_path = invstock, public, extensions;
do $do$
declare d text; s text;
begin
  select definition, definition_sha256 into d, s from lib_registry_fn_backups where backup_key = 'reg_13_validate_obs_before';
  if d is null then raise exception 'reg_13_down: backup missing' using errcode = 'P0001'; end if;
  if encode(digest(convert_to(d,'UTF8'),'sha256'),'hex') <> s then raise exception 'reg_13_down: backup sha mismatch' using errcode = 'P0001'; end if;
  execute d;
end $do$;
update lib_entities e set verification = 'unverified', evidence = null, updated_at = now()
where exists (select 1 from lib_entity_verifications v where v.entity_id = e.entity_id) and e.verification = 'source_checked';
drop function if exists invstock.lib_registry_ttm_selftest(), invstock.lib_registry_trial_revalidate(text),
  invstock.lib_entity_verification_revoke(text, text, jsonb), invstock.lib_entity_verify(text, jsonb, jsonb, text, text, jsonb, jsonb);
drop table if exists lib_entity_verifications;
drop function if exists invstock.lib_entity_verifications_append_only();
delete from lib_registry_log where (object = 'entity' and action in ('verify_source_checked','verify_revoked')) or (object = 'test' and object_id like 'REG13_%');
drop table if exists lib_registry_fn_backups;
