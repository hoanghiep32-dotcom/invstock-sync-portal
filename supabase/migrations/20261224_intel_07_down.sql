-- Hoàn tác intel_07: chạy lại phần định nghĩa intel_ingest_v2, run_intel_daily_sheet, intel_sheet_set_daily, intel_sheet_daily_enabled,
-- intel_daily_missing trong 20261224_intel_06_daily_machine.sql (lịch tờ dữ liệu vẫn không bật), rồi bỏ cột mới:
drop function if exists invstock.intel_comparison_review(jsonb);
drop function if exists invstock.intel_metric_status(text[]);
drop index if exists invstock.intel_watch_ticker_key;
alter table invstock.intel_watch drop column if exists watch_key, drop column if exists hyp_key, drop column if exists origin, drop column if exists metric_ids,
  drop column if exists input_metric_ids, drop column if exists comparison, drop column if exists review_date_origin, drop column if exists source_refs,
  drop column if exists full_path, drop column if exists full_original, drop column if exists needs_review, drop column if exists review_reasons,
  drop column if exists registry_status, drop column if exists breached_basis;
alter table invstock.intel_hypotheses drop column if exists mechanism, drop column if exists evidence_needed, drop column if exists evidence_note;
alter table invstock.intel_collect_runs drop column if exists prices;
insert into invstock.intel_audit (action, actor, detail) values ('daily_frame_v2_removed', null, jsonb_build_object('executed_by', 'intel_07_down'));
