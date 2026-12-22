-- Hoàn tác intel_03: tắt lịch (nếu có), bỏ hàm và hai bảng thu tin (chỉ chứa tin máy thu, không phải dữ liệu Research).
do $$ begin if exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily') then perform cron.unschedule('invstock-intel-collect-daily'); end if; end $$;
drop function if exists invstock.intel_collect_daily_enabled();
drop function if exists invstock.intel_collect_set_daily(boolean, uuid, text);
drop function if exists invstock.run_intel_collect(int);
drop table if exists invstock.intel_disclosures;
drop table if exists invstock.intel_collect_runs;
