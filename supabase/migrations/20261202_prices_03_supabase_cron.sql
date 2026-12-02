-- InvStock: lịch cập nhật giá chạy ngay trong Supabase (pg_cron + pg_net), thay cho Vercel Cron.
-- Khóa của lịch được TẠO NGẪU NHIÊN trong cơ sở dữ liệu, cất trong Supabase Vault, và chỉ lưu bản băm SHA-256 ở
-- invstock.service_key_hashes để Edge Function market-prices kiểm tra. Khóa không đi qua repo, Vercel hay bất kỳ ai.
-- Lịch: 18:00 giờ Việt Nam (11:00 UTC), thứ Hai đến thứ Sáu, lấy 10 phiên gần nhất.
-- Cần migration 20261202_prices_02_flows_ssi_cronkey.sql chạy trước. Chạy lại nhiều lần không sao.
create extension if not exists pg_net;
create extension if not exists pg_cron;

do $$
declare k text;
begin
  if not exists (select 1 from vault.secrets where name = 'market_prices_cron_key') then
    k := encode(extensions.gen_random_bytes(32), 'hex');
    perform vault.create_secret(k, 'market_prices_cron_key', 'Khóa lịch cập nhật giá (market-prices). Tạo tự động.');
  end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'market_prices_cron_key';
  insert into invstock.service_key_hashes (name, sha256) values ('market_prices_cron', encode(extensions.digest(k, 'sha256'), 'hex'))
  on conflict (name) do update set sha256 = excluded.sha256, updated_at = now();
end $$;

-- Gọi Edge Function market-prices (action sync). Trả về id yêu cầu của pg_net; kết quả xem ở net._http_response.
create or replace function invstock.run_market_prices_sync(p_days int default 10) returns bigint
language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'market_prices_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/market-prices',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'sync', 'days', greatest(1, least(p_days, 500))),
    timeout_milliseconds := 120000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_market_prices_sync(int) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'invstock_market_prices_eod';
select cron.schedule('invstock_market_prices_eod', '0 11 * * 1-5', $$select invstock.run_market_prices_sync(10)$$);

update invstock.market_data_ingestion_schedules
set notes = 'Supabase pg_cron (invstock_market_prices_eod) gọi Edge Function market-prices lúc 18:00 giờ VN, thứ Hai–thứ Sáu, 10 phiên gần nhất.',
    updated_at = now()
where schedule_key = 'eod_daily_prices';
