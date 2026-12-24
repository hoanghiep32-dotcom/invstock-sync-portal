-- Hoàn tác intel_08: chạy lại intel_ingest_v2 và intel_daily_missing trong 20261224_intel_07_daily_frame_v2.sql, rồi:
drop function if exists invstock.intel_thesis_activate(uuid, uuid, text);
drop function if exists invstock.intel_ingest_flat(jsonb, jsonb, jsonb, text, text, text, text, jsonb, boolean);
alter table invstock.intel_watch alter column full_original type text using full_original::text;
drop index if exists invstock.intel_runs_one_active_baseline;
drop index if exists invstock.intel_runs_package_id_key;
alter table invstock.intel_runs drop constraint if exists intel_baseline_thesis_only;
alter table invstock.intel_runs drop column if exists package_id, drop column if exists manifest, drop column if exists review_status, drop column if exists provisional,
  drop column if exists baseline_state, drop column if exists activated_at, drop column if exists activated_by, drop column if exists activation_reason;
alter table invstock.intel_settings drop column if exists daily_expected_by_ticker;
-- Chỉ khi chưa có biên nhận no_op / hold:
alter table invstock.intel_receipts drop constraint if exists intel_receipts_status_check;
alter table invstock.intel_receipts add constraint intel_receipts_status_check check (status in ('accepted', 'duplicate', 'rejected', 'error'));
alter table invstock.intel_receipts drop column if exists package_id, drop column if exists package_type, drop column if exists detail;
insert into invstock.intel_audit (action, actor, detail) values ('flat_packages_13c_removed', null, jsonb_build_object('executed_by', 'intel_08_down'));
