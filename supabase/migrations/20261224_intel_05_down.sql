-- Hoàn tác intel_05: tắt lịch hằng ngày, đưa run_intel_collect và intel_collect_set_daily về bản intel_04.
do $$ begin
  if exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily') then perform cron.unschedule('invstock-intel-collect-daily'); end if;
  insert into invstock.intel_audit (action, actor, detail) values ('collect_daily_off', null, jsonb_build_object('reason', 'hoàn tác intel_05', 'executed_by', 'intel_05_down'));
end $$;
-- Sau đó chạy lại phần định nghĩa hàm trong 20261222_intel_04_collect_manual.sql (run_intel_collect, intel_collect_set_daily).
