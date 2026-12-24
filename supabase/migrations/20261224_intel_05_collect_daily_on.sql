-- intel_05 (24/12/2026, lệnh Founder bước 12 "bật thu tin công bố hằng ngày", Founder duyệt trong lệnh).
-- 1. run_intel_collect gửi mode "since_last_success": cửa sổ từ lần chạy thành công trước đến hôm nay (Edge Function intel-collect v5).
-- 2. Lịch hằng ngày: chỉ ngày làm việc (thứ Hai–thứ Sáu) lúc 18:30 giờ VN = 11:30 UTC, tên cron invstock-intel-collect-daily.
-- 3. Bật lịch ngay trong migration này (Founder đã duyệt), ghi intel_audit.
-- 4. Không đụng 5 lịch cũ intel_schedules (vẫn tạm dừng), không đổi intel_settings (chế độ đăng, kill switch).
-- Tắt nhanh: nút "Tắt chạy hằng ngày (Founder)" ở Admin › Intelligence › Bản tin ngày,
--            hoặc SQL: select cron.unschedule('invstock-intel-collect-daily');
create or replace function invstock.run_intel_collect(p_days int default 5, p_manual boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/intel-collect',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'run', 'days', greatest(1, least(p_days, 14)), 'mode', 'since_last_success',
                               'trigger', case when p_manual then 'manual' else 'cron' end),
    timeout_milliseconds := 150000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_intel_collect(int, boolean) from public, anon, authenticated;
grant execute on function invstock.run_intel_collect(int, boolean) to service_role;

create or replace function invstock.intel_collect_set_daily(p_on boolean, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare was boolean;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  was := exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily');
  if p_on and not was then
    perform cron.schedule('invstock-intel-collect-daily', '30 11 * * 1-5', 'select invstock.run_intel_collect(5)');
  elsif not p_on and was then
    perform cron.unschedule('invstock-intel-collect-daily');
  end if;
  insert into invstock.intel_audit (action, actor, detail)
  values (case when p_on then 'collect_daily_on' else 'collect_daily_off' end, p_actor,
          jsonb_build_object('reason', p_reason, 'before', was, 'after', p_on, 'cron', '30 11 * * 1-5 (18:30 giờ VN, thứ Hai–thứ Sáu; cửa sổ từ lần chạy thành công trước)'));
  return jsonb_build_object('daily', p_on, 'was', was);
end $$;
revoke all on function invstock.intel_collect_set_daily(boolean, uuid, text) from public, anon, authenticated;
grant execute on function invstock.intel_collect_set_daily(boolean, uuid, text) to service_role;

do $$
declare was boolean; paused int; settings_before jsonb;
begin
  select count(*) into paused from invstock.intel_schedules where active = false;
  if paused <> 5 or exists (select 1 from invstock.intel_schedules where active) then raise exception 'intel_05: 5 lịch cũ phải đang tạm dừng (thấy % tạm dừng)', paused; end if;
  was := exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily');
  if not was then
    perform cron.schedule('invstock-intel-collect-daily', '30 11 * * 1-5', 'select invstock.run_intel_collect(5)');
  end if;
  insert into invstock.intel_audit (action, actor, detail)
  values ('collect_daily_on', null, jsonb_build_object(
    'reason', 'Lệnh Founder bước 12 ngày 24/12/2026: bật Intelligence hằng ngày (Founder duyệt trong lệnh)',
    'executed_by', 'migration intel_05', 'before', was, 'after', true,
    'cron', '30 11 * * 1-5 (18:30 giờ VN, thứ Hai–thứ Sáu)',
    'tickers', jsonb_build_array('FPT','KOS','MBB','NVL','PNJ','SSI','TCB','VIX'),
    'old_schedules_paused', paused));
end $$;
