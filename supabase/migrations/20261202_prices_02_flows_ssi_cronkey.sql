-- InvStock: dữ liệu cuối ngày mở rộng (khối ngoại, tự doanh) + nguồn SSI FastConnect (TẮT, chờ có tài khoản) + khóa lịch chạy.
-- 1) Bảng invstock.daily_investor_flows: mua/bán theo nhóm nhà đầu tư (foreign = khối ngoại, proprietary = tự doanh) theo mã và ngày.
--    Chỉ Edge Function (service role) đọc/ghi. Chưa hiện trên trang công khai.
-- 2) Nhà cung cấp ssi_fastconnect: is_active = false. Hàm market-prices chỉ gọi SSI khi CẢ provider được bật
--    VÀ có secret SSI_FC_CONSUMER_ID, SSI_FC_CONSUMER_SECRET trên Supabase. Không có khóa nào trong repo.
-- 3) Bảng invstock.service_key_hashes + hàm invstock.service_key_ok(name, key): Edge Function kiểm tra khóa của lịch chạy
--    bằng SHA-256, nên không cần nhập secret riêng trên Supabase. Giá trị băm được thêm ngoài repo.
-- Chạy lại nhiều lần không sao.
begin;

create table if not exists invstock.daily_investor_flows (
  ticker text not null,
  trade_date date not null,
  investor text not null check (investor in ('foreign', 'proprietary')),
  provider_key text not null,
  buy_volume numeric, buy_value numeric, sell_volume numeric, sell_value numeric,
  net_volume numeric, net_value numeric,
  extra jsonb not null default '{}'::jsonb,
  ingestion_run_id uuid,
  updated_at timestamptz not null default now(),
  primary key (ticker, trade_date, investor, provider_key)
);
alter table invstock.daily_investor_flows enable row level security;
revoke all on invstock.daily_investor_flows from anon, authenticated;
grant all on invstock.daily_investor_flows to service_role;

insert into invstock.market_data_providers
  (provider_key, display_name, provider_type, market_coverage, data_capabilities, api_base_url, credential_secret_name, licensing_status, is_active, notes)
values
  ('ssi_fastconnect', 'SSI FastConnect Data', 'broker', array['HOSE','HNX','UPCOM'], array['daily_prices','foreign_flows'],
   'https://fc-data.ssi.com.vn/api/v2/Market', 'SSI_FC_CONSUMER_ID,SSI_FC_CONSUMER_SECRET', 'pending_review', false,
   'API chính thức của SSI, cần tài khoản SSI và đăng ký FastConnect Data. Đang TẮT: bật khi đã có khóa và SSI đồng ý cho hiển thị.')
on conflict (provider_key) do update set
  display_name = excluded.display_name, api_base_url = excluded.api_base_url, data_capabilities = excluded.data_capabilities,
  credential_secret_name = excluded.credential_secret_name, notes = excluded.notes, updated_at = now();

create table if not exists invstock.service_key_hashes (
  name text primary key,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
alter table invstock.service_key_hashes enable row level security;
revoke all on invstock.service_key_hashes from anon, authenticated;

create or replace function invstock.service_key_ok(p_name text, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_key) >= 32 and exists (
    select 1 from invstock.service_key_hashes h
    where h.name = p_name and h.sha256 = encode(extensions.digest(p_key, 'sha256'), 'hex')), false)
$$;
revoke all on function invstock.service_key_ok(text, text) from public, anon, authenticated;
grant execute on function invstock.service_key_ok(text, text) to service_role;

commit;
