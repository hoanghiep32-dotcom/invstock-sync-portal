-- InvStock: chỉ số VN-Index, VN30 cuối ngày và giao dịch tự doanh theo mã.
-- 1) Bảng invstock.market_index_bars: điểm chỉ số theo ngày. Nguồn chính VNDirect, đối chiếu Vietcap.
--    is_verified = true khi điểm đóng cửa hai nguồn trùng nhau đến 2 chữ số thập phân. Trang công khai chỉ hiện dòng đã khớp.
-- 2) Tự doanh lưu vào bảng có sẵn invstock.daily_investor_flows (investor = 'proprietary'), mỗi nguồn một dòng:
--    vndirect_public và cafef_public (CafeF lấy từ số liệu sở công bố). Chỉ admin xem.
-- Chạy lại nhiều lần không sao.
begin;

create table if not exists invstock.market_index_bars (
  index_code text not null check (index_code ~ '^[A-Z0-9]{2,12}$'),
  trade_date date not null,
  open numeric, high numeric, low numeric,
  close numeric not null check (close > 0),
  volume numeric, value_traded numeric,
  provider_key text not null references invstock.market_data_providers(provider_key),
  reference_close numeric,
  reference_provider text,
  is_verified boolean not null default false,
  raw_data jsonb not null default '{}'::jsonb,
  ingestion_run_id uuid references invstock.market_data_ingestion_runs(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (index_code, trade_date)
);
alter table invstock.market_index_bars enable row level security;
revoke all on invstock.market_index_bars from anon, authenticated;
grant all on invstock.market_index_bars to service_role;

insert into invstock.market_data_providers
  (provider_key, display_name, provider_type, market_coverage, data_capabilities, api_base_url, credential_secret_name, licensing_status, is_active, notes)
values
  ('cafef_public', 'CafeF (công khai, không chính thức)', 'aggregator', array['HOSE','HNX','UPCOM'], array['proprietary_flows'],
   'https://cafef.vn/du-lieu/Ajax/PageNew/DataHistory', null, 'pending_review', true,
   'Dùng để đối chiếu số liệu tự doanh với VNDirect. API không chính thức, không có hợp đồng dữ liệu. Chỉ hiện trong admin.')
on conflict (provider_key) do update set
  display_name = excluded.display_name, api_base_url = excluded.api_base_url, data_capabilities = excluded.data_capabilities,
  notes = excluded.notes, updated_at = now();

update invstock.market_data_providers
set data_capabilities = (select array_agg(distinct c) from unnest(coalesce(data_capabilities, '{}') || array['index_prices','proprietary_flows']) c),
    updated_at = now()
where provider_key = 'vndirect_public';

update invstock.market_data_providers
set data_capabilities = (select array_agg(distinct c) from unnest(coalesce(data_capabilities, '{}') || array['index_prices']) c),
    updated_at = now()
where provider_key = 'vietcap_public';

commit;
