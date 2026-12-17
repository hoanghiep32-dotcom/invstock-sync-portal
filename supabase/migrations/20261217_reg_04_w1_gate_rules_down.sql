-- Hoàn tác 20261217_reg_04_w1_gate_rules.sql (+ dữ liệu reg_05, hàm tự kiểm reg_06, trigger manifest reg_07). Không chạy tự động; đã thử trong giao dịch (ca DB14).
set search_path = invstock, public;
-- (reg_07) trigger xếp manifest
drop trigger if exists lib_registry_exports_queue_manifest on invstock.lib_registry_exports;
drop function if exists invstock.lib_registry_queue_manifest();
drop function if exists invstock.lib_registry_w1_selftest();
drop view if exists invstock.lib_metric_aliases_effective;
drop function if exists invstock.lib_registry_convert(numeric, text, text), invstock.lib_registry_validate_obs(jsonb),
  invstock.lib_registry_import_gate(uuid, jsonb, boolean), invstock.lib_registry_stage_batch(text, jsonb, text, boolean),
  invstock.lib_obs_as_of(text, text, text, text, date, date, text), invstock.lib_registry_classify(text, jsonb),
  invstock.lib_registry_stake_total(text, text, date, text), invstock.lib_registry_eval_formula(text, jsonb);
drop trigger if exists lib_obs_unprefer_on_unverify on lib_observations;
drop table if exists lib_observations_stage, lib_metric_rules, lib_corporate_plans, lib_registry_outbox;
drop function if exists invstock.lib_obs_unprefer_on_unverify();
alter table lib_observations drop constraint if exists obs_preferred_needs_verified;
update lib_observations o set is_preferred = true from lib_registry_log l
  where l.object = 'observation' and l.action = 'unprefer_unverified' and l.object_id = o.obs_id::text and o.status <> 'rejected';
delete from lib_registry_log where object = 'observation' and action = 'unprefer_unverified';
drop index if exists lib_observations_source_obs_id;
alter table lib_observations drop column if exists source_obs_id, drop column if exists content_sha256, drop column if exists source_disclosed_on;
alter table lib_observations drop constraint if exists lib_observations_scope_check;
alter table lib_observations add constraint lib_observations_scope_check check (scope = any (array['consolidated','separate','research_loan_book','regulatory_consolidated_tbc','proxy','unknown']));
-- Định nghĩa: trả dimension_schema/unit cũ từ log reg_05
update lib_metric_defs d set dimension_schema = l.before->'dimension_schema', unit = l.before->>'unit', unit_scale = (l.before->>'unit_scale')::numeric
  from lib_registry_log l where l.object = 'rule' and l.action = 'w1_typed_dims' and l.object_id = d.metric_id;
delete from lib_registry_log where object = 'rule' and action = 'w1_typed_dims';
alter table lib_metric_defs drop column if exists formula_review;
update lib_metric_aliases set meta = meta - 'w1_candidate_review_only' where meta ? 'w1_candidate_review_only';
delete from lib_entities where entity_id in ('ENT_FOX','ENT_FRT','ENT_SYNNEX_FPT') and source = 'core_w1_2026-12-17';
alter table lib_entities drop column if exists verification, drop column if exists evidence;
alter table lib_entities drop constraint if exists lib_entities_kind_check;
alter table lib_entities add constraint lib_entities_kind_check check (kind = any (array['company','state_holder','group','fund','other']));
alter table lib_registry_exports drop column if exists manifest;
delete from lib_registry_receipts where batch_key = 'REGISTRY_W1_v001';
-- Nhật ký loại rule/plan/test chỉ có từ W1 (vd. bằng chứng DB14) bị xóa cùng khi hoàn tác toàn bộ
delete from lib_registry_log where object in ('rule','plan','test');
alter table lib_registry_log drop constraint if exists lib_registry_log_object_check;
alter table lib_registry_log add constraint lib_registry_log_object_check check (object = any (array['metric','alias','entity','export','observation','relation','entity_relation','receipt','batch']));
