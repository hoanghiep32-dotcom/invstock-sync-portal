-- intel_03 (22/12/2026, lệnh Founder mục B7–B10): bộ thu tin công bố chạy trên máy chủ (Edge Function intel-collect).
-- Chỉ admin xem (RLS bật, không policy; hàm dùng service role). Không công khai, không phát hành cho thành viên.
-- Mức P0–P3 trong bảng là GỢI Ý CỦA MÁY theo luật từ khóa (suggested_by), không phải kết luận của Research.
-- Lịch chạy hằng ngày KHÔNG được tạo ở đây: chỉ Founder bật bằng nút trong Admin (intel_collect_set_daily).
create table if not exists invstock.intel_collect_runs (
  run_id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text not null check (trigger in ('manual', 'cron')),
  actor uuid,
  window_from date not null,
  window_to date not null,
  tickers text[] not null,
  status text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  sources jsonb not null default '[]'::jsonb,
  items_seen int not null default 0,
  items_new int not null default 0,
  report_file text,
  error text
);
create table if not exists invstock.intel_disclosures (
  disclosure_id bigint generated always as identity primary key,
  ticker text not null,
  source text not null,
  source_item_id text,
  title text not null,
  published_at timestamptz not null,
  url text not null,
  category text not null,
  priority_suggested text not null check (priority_suggested in ('P0', 'P1', 'P2', 'P3')),
  rule_hit text,
  suggested_by text not null default 'machine_rule_v1',
  first_run_id bigint references invstock.intel_collect_runs(run_id),
  fetched_at timestamptz not null default now(),
  unique (source, url)
);
create index if not exists intel_disclosures_pub on invstock.intel_disclosures (published_at desc);
create index if not exists intel_disclosures_ticker on invstock.intel_disclosures (ticker, published_at desc);
alter table invstock.intel_collect_runs enable row level security;
alter table invstock.intel_disclosures enable row level security;
revoke all on invstock.intel_collect_runs, invstock.intel_disclosures from anon, authenticated;

-- Gọi Edge Function bằng khóa cron sẵn có (vault: intel_scan_cron_key, service_key_hashes: intel_scan_cron).
create or replace function invstock.run_intel_collect(p_days int default 2)
returns bigint language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/intel-collect',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'run', 'days', greatest(1, least(p_days, 14))),
    timeout_milliseconds := 150000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_intel_collect(int) from public, anon, authenticated;
grant execute on function invstock.run_intel_collect(int) to service_role;

-- Bật/tắt chạy hằng ngày (18:30 giờ Việt Nam, T2–T6): chỉ Founder, có lý do, ghi intel_audit.
create or replace function invstock.intel_collect_set_daily(p_on boolean, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare was boolean;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  was := exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily');
  if p_on and not was then
    perform cron.schedule('invstock-intel-collect-daily', '30 11 * * 1-5', 'select invstock.run_intel_collect(2)');
  elsif not p_on and was then
    perform cron.unschedule('invstock-intel-collect-daily');
  end if;
  insert into invstock.intel_audit (action, actor, detail)
  values (case when p_on then 'collect_daily_on' else 'collect_daily_off' end, p_actor,
          jsonb_build_object('reason', p_reason, 'before', was, 'after', p_on, 'cron', '30 11 * * 1-5 (18:30 giờ VN)'));
  return jsonb_build_object('daily', p_on, 'was', was);
end $$;
revoke all on function invstock.intel_collect_set_daily(boolean, uuid, text) from public, anon, authenticated;
grant execute on function invstock.intel_collect_set_daily(boolean, uuid, text) to service_role;

create or replace function invstock.intel_collect_daily_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from cron.job where jobname = 'invstock-intel-collect-daily') $$;
revoke all on function invstock.intel_collect_daily_enabled() from public, anon, authenticated;
grant execute on function invstock.intel_collect_daily_enabled() to service_role;

-- Edge Function dùng service role: cấp quyền rõ (mặc định của schema không cấp cho bảng mới).
grant select, insert, update on invstock.intel_collect_runs, invstock.intel_disclosures to service_role;
grant select on invstock.lib_founders to service_role;
