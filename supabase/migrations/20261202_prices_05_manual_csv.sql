-- InvStock: nguồn "nhập tay" cho giá đóng cửa (G4). Dùng khi cả VNDirect, Vietcap và DNSE cùng lỗi.
-- Chỉ THÊM một nhà cung cấp; không tạo bảng mới. Edge Function market-prices (action import_csv) ghi bằng service role,
-- chỉ thêm phiên còn trống (không ghi đè giá đã lấy tự động), is_verified = false.
-- Trang công khai chỉ đọc nguồn vndirect_public đã khớp Vietcap, nên giá nhập tay không hiện cho người đọc;
-- lần lấy giá tự động sau đó sẽ ghi đè phiên nhập tay bằng giá của nguồn chính. Chạy lại nhiều lần không sao.
insert into invstock.market_data_providers
  (provider_key, display_name, provider_type, market_coverage, data_capabilities, api_base_url, credential_secret_name, licensing_status, is_active, notes)
values
  ('manual_csv', 'Nhập tay từ file CSV', 'manual', array['HOSE','HNX','UPCOM'], array['daily_prices'], null, null, 'approved', true,
   'Admin tự nhập giá đóng cửa bằng file CSV khi các nguồn tự động cùng lỗi. Không hiện trên trang công khai; nguồn chính ghi đè khi chạy lại.')
on conflict (provider_key) do update set
  display_name = excluded.display_name, provider_type = excluded.provider_type, notes = excluded.notes, updated_at = now();
