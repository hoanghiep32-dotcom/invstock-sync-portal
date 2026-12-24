-- Hoàn tác intel_06 (chỉ dùng khi chưa có gói THESIS/DAILY thật; dữ liệu sandbox xóa theo run_id trước).
do $$ begin
  if exists (select 1 from cron.job where jobname = 'invstock-intel-daily-sheet') then perform cron.unschedule('invstock-intel-daily-sheet'); end if;
  if exists (select 1 from invstock.intel_runs where package_type is not null and not sandbox) then raise exception 'intel_06_down: đã có gói THESIS/DAILY thật, không hoàn tác'; end if;
end $$;
delete from invstock.intel_events where event_key like 'SANDBOX-%';
delete from invstock.intel_runs where package_type is not null and sandbox;
drop function if exists invstock.intel_daily_missing(timestamptz);
drop function if exists invstock.intel_sheet_daily_enabled();
drop function if exists invstock.intel_sheet_set_daily(boolean, uuid, text);
drop function if exists invstock.run_intel_daily_sheet(boolean);
drop table if exists invstock.intel_daily_sheets;
drop function if exists invstock.intel_ingest_v2(jsonb, text, text, text, jsonb, text, uuid, boolean);
drop index if exists invstock.intel_runs_type_ticker_cutoff;
drop index if exists invstock.intel_event_impacts_one_per_hyp;
alter table invstock.intel_event_impacts add constraint intel_event_impacts_event_id_ticker_run_id_key unique (event_id, ticker, run_id);
alter table invstock.intel_settings drop column if exists daily_tickers, drop column if exists daily_expected_time, drop column if exists daily_grace_minutes;
alter table invstock.intel_runs drop column if exists package_type;
alter table invstock.intel_watch drop column if exists observed_value, drop column if exists period, drop column if exists breached;
alter table invstock.intel_hypotheses drop column if exists reason, drop column if exists update_kind;
alter table invstock.intel_event_impacts drop column if exists hyp_key, drop column if exists mechanism, drop column if exists confidence;
alter table invstock.intel_events drop column if exists published_at, drop column if exists source_tier;
delete from invstock.intel_profiles p where p.ticker = 'TCB' and not exists (select 1 from invstock.intel_runs r where r.ticker = 'TCB');
insert into invstock.intel_audit (action, actor, detail) values ('daily_machine_removed', null, jsonb_build_object('executed_by', 'intel_06_down'));
