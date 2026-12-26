-- Hoàn tác intel_09: chạy lại intel_ingest_v2 trong 20261224_intel_08_flat_packages.sql, rồi:
drop function if exists invstock.intel_cutoff_date(text);
drop function if exists invstock.intel_cutoff_at(text);
alter table invstock.intel_runs drop column if exists cutoff_at, drop column if exists cutoff_raw;
insert into invstock.intel_audit (action, actor, detail) values ('cutoff_iso_13d_removed', null, jsonb_build_object('executed_by', 'intel_09_down'));
