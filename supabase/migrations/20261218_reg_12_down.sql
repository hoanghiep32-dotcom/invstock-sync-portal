-- Rollback reg_12: gỡ vùng thử DB17 (dữ liệu thử, phạm vi, hàm). Không đụng lib_observations, staging, Registry.
set search_path = invstock, public;
drop function if exists invstock.lib_registry_trial_selftest(text);
drop function if exists invstock.lib_registry_trial_rollback(text, text);
drop function if exists invstock.lib_registry_trial_readback(text);
drop function if exists invstock.lib_registry_trial_execute(text, text);
drop function if exists invstock.lib_registry_trial_preview(text, text);
drop function if exists invstock.lib_registry_trial_check(text, jsonb);
drop table if exists lib_observations_trial;
drop table if exists lib_registry_trial_scopes;
drop function if exists invstock.lib_registry_trial_scope_guard();
delete from lib_registry_log where object = 'batch' and action in ('trial_execute', 'trial_rollback');
delete from lib_registry_log where object = 'test' and object_id like 'TRIAL_DB17%';
delete from lib_registry_receipts where receipt_key like 'RECEIPT_TRIAL_%';
