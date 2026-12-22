-- intel_04 (22/12/2026, lệnh Founder bước 2 mục 5, 7): run_intel_collect thêm p_manual để lượt chạy tay ghi đúng là chạy tay;
-- mặc định lùi 5 ngày (hàm intel-collect luôn lùi ít nhất 4 ngày trước ngày chạy).
drop function if exists invstock.run_intel_collect(int);
create or replace function invstock.run_intel_collect(p_days int default 5, p_manual boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/intel-collect',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'run', 'days', greatest(1, least(p_days, 14)), 'trigger', case when p_manual then 'manual' else 'cron' end),
    timeout_milliseconds := 150000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_intel_collect(int, boolean) from public, anon, authenticated;
grant execute on function invstock.run_intel_collect(int, boolean) to service_role;
-- Lịch hằng ngày (chỉ Founder bật) gọi run_intel_collect(5).
create or replace function invstock.intel_collect_set_daily(p_on boolean, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare was boolean;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  was := exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily');
  if p_on and not was then
    perform cron.schedule('invstock-intel-collect-daily', '30 11 * * *', 'select invstock.run_intel_collect(5)');
  elsif not p_on and was then
    perform cron.unschedule('invstock-intel-collect-daily');
  end if;
  insert into invstock.intel_audit (action, actor, detail)
  values (case when p_on then 'collect_daily_on' else 'collect_daily_off' end, p_actor,
          jsonb_build_object('reason', p_reason, 'before', was, 'after', p_on, 'cron', '30 11 * * * (18:30 giờ VN, mọi ngày; mỗi lượt lùi 5 ngày)'));
  return jsonb_build_object('daily', p_on, 'was', was);
end $$;
revoke all on function invstock.intel_collect_set_daily(boolean, uuid, text) from public, anon, authenticated;
grant execute on function invstock.intel_collect_set_daily(boolean, uuid, text) to service_role;
