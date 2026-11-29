-- InvStock: giá đóng cửa hằng ngày từ API công khai KHÔNG CHÍNH THỨC (VNDirect, Vietcap, DNSE).
-- Chỉ THÊM 3 nhà cung cấp vào invstock.market_data_providers và trỏ lịch eod_daily_prices sang nguồn chính.
-- Không tạo bảng mới: dùng bảng có sẵn daily_price_bars, market_data_ingestion_runs, market_data_quality_checks.
-- Không đụng dữ liệu bài, chấm điểm hay xuất bản. Edge Function market-prices ghi bằng service role.
-- licensing_status = 'pending_review': chưa có thỏa thuận dữ liệu bằng văn bản; chỉ dùng để tham khảo, ghi rõ nguồn.
-- Chạy trong SQL Editor. Chạy lại nhiều lần không sao.
begin;

insert into invstock.market_data_providers
  (provider_key, display_name, provider_type, market_coverage, data_capabilities, api_base_url, credential_secret_name, licensing_status, is_active, notes)
values
  ('vndirect_public', 'VNDirect finfo (công khai, không chính thức)', 'broker', array['HOSE','HNX','UPCOM'], array['daily_prices'],
   'https://api-finfo.vndirect.com.vn/v4/stock_prices', null, 'pending_review', true,
   'Nguồn chính. Giá theo nghìn đồng, có cả giá gốc và giá điều chỉnh quyền. API công khai của website, không có cam kết hay giấy phép bằng văn bản.'),
  ('vietcap_public', 'Vietcap trading chart (công khai, không chính thức)', 'broker', array['HOSE','HNX','UPCOM'], array['daily_prices'],
   'https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', null, 'pending_review', true,
   'Đối chiếu và dự phòng. Giá theo đồng, đã điều chỉnh quyền. API công khai của website, không có cam kết hay giấy phép bằng văn bản.'),
  ('dnse_public', 'DNSE Entrade chart (công khai, không chính thức)', 'broker', array['HOSE','HNX','UPCOM'], array['daily_prices'],
   'https://services.entrade.com.vn/chart-api/v2/ohlcs/stock', null, 'pending_review', true,
   'Dự phòng cuối. Giá theo nghìn đồng, đã điều chỉnh quyền. API công khai của website, không có cam kết hay giấy phép bằng văn bản.')
on conflict (provider_key) do update set
  display_name = excluded.display_name, api_base_url = excluded.api_base_url, data_capabilities = excluded.data_capabilities,
  licensing_status = excluded.licensing_status, is_active = excluded.is_active, notes = excluded.notes, updated_at = now();

-- Lịch: 18:00 giờ Việt Nam (11:00 UTC), thứ Hai đến thứ Sáu. Lịch thật do Vercel Cron gọi (/api/cron-prices).
update invstock.market_data_ingestion_schedules
set provider_key = 'vndirect_public', local_run_time = '18:00', cron_expression_utc = '0 11 * * 1-5', is_enabled = true,
    notes = 'Vercel Cron gọi /api/cron-prices → Edge Function market-prices (action sync, 10 phiên gần nhất). Nguồn không chính thức.',
    updated_at = now()
where schedule_key = 'eod_daily_prices';

-- Kiểm tra: 3 nguồn mới đang bật, lịch eod_daily_prices trỏ vndirect_public.
select p.provider_key, p.is_active, p.licensing_status,
  (select provider_key from invstock.market_data_ingestion_schedules where schedule_key = 'eod_daily_prices') as lich_eod
from invstock.market_data_providers p
where p.provider_key in ('vndirect_public', 'vietcap_public', 'dnse_public')
order by p.provider_key;

commit;
