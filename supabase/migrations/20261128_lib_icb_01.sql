-- InvStock đợt 2 giao diện: phân ngành ICB (cấp 1 Industry, cấp 2 Supersector).
-- Chỉ THÊM: bảng invstock.lib_icb và cột securities.icb_code (có thể để trống). Không sửa dữ liệu bài, không đụng xuất bản.
-- Cột sector/industry cũ giữ nguyên. Edge Function public-research-library v8 đọc icb_code nếu có; giao diện vẫn chạy khi chưa có.
-- Chạy trong SQL Editor. Chạy thử trước: bọc trong begin; ... rollback; rồi xem kết quả câu select cuối.
begin;

create table if not exists invstock.lib_icb (
  code       text primary key check (code ~ '^[0-9]{2}([0-9]{2})?$'),
  level      smallint not null check (level in (1, 2)),
  parent     text references invstock.lib_icb(code),
  name_vi    text not null,
  name_en    text not null,
  sort_order smallint not null default 0,
  constraint lib_icb_parent_level check ((level = 1 and parent is null) or (level = 2 and parent is not null and left(code, 2) = parent))
);
alter table invstock.lib_icb enable row level security;
-- Bảng tra cứu công khai: ai cũng đọc được, chỉ service role ghi.
drop policy if exists lib_icb_read on invstock.lib_icb;
create policy lib_icb_read on invstock.lib_icb for select using (true);

insert into invstock.lib_icb (code, level, parent, name_vi, name_en, sort_order) values
  ('10', 1, null, 'Công nghệ', 'Technology', 10),
  ('15', 1, null, 'Viễn thông', 'Telecommunications', 15),
  ('20', 1, null, 'Y tế', 'Health Care', 20),
  ('30', 1, null, 'Tài chính', 'Financials', 30),
  ('35', 1, null, 'Bất động sản', 'Real Estate', 35),
  ('40', 1, null, 'Tiêu dùng không thiết yếu', 'Consumer Discretionary', 40),
  ('45', 1, null, 'Tiêu dùng thiết yếu', 'Consumer Staples', 45),
  ('50', 1, null, 'Công nghiệp', 'Industrials', 50),
  ('55', 1, null, 'Nguyên vật liệu', 'Basic Materials', 55),
  ('60', 1, null, 'Năng lượng', 'Energy', 60),
  ('65', 1, null, 'Tiện ích', 'Utilities', 65),
  ('1010', 2, '10', 'Công nghệ', 'Technology', 1010),
  ('1510', 2, '15', 'Viễn thông', 'Telecommunications', 1510),
  ('2010', 2, '20', 'Y tế', 'Health Care', 2010),
  ('3010', 2, '30', 'Ngân hàng', 'Banks', 3010),
  ('3020', 2, '30', 'Dịch vụ tài chính', 'Financial Services', 3020),
  ('3030', 2, '30', 'Bảo hiểm', 'Insurance', 3030),
  ('3510', 2, '35', 'Bất động sản', 'Real Estate', 3510),
  ('4010', 2, '40', 'Ô tô và phụ tùng', 'Automobiles and Parts', 4010),
  ('4020', 2, '40', 'Sản phẩm và dịch vụ tiêu dùng', 'Consumer Products and Services', 4020),
  ('4030', 2, '40', 'Truyền thông', 'Media', 4030),
  ('4040', 2, '40', 'Bán lẻ', 'Retail', 4040),
  ('4050', 2, '40', 'Du lịch và giải trí', 'Travel and Leisure', 4050),
  ('4510', 2, '45', 'Thực phẩm, đồ uống và thuốc lá', 'Food, Beverage and Tobacco', 4510),
  ('4520', 2, '45', 'Chăm sóc cá nhân, dược phẩm và tạp hóa', 'Personal Care, Drug and Grocery Stores', 4520),
  ('5010', 2, '50', 'Xây dựng và vật liệu', 'Construction and Materials', 5010),
  ('5020', 2, '50', 'Hàng hóa và dịch vụ công nghiệp', 'Industrial Goods and Services', 5020),
  ('5510', 2, '55', 'Tài nguyên cơ bản', 'Basic Resources', 5510),
  ('5520', 2, '55', 'Hóa chất', 'Chemicals', 5520),
  ('6010', 2, '60', 'Năng lượng', 'Energy', 6010),
  ('6510', 2, '65', 'Tiện ích', 'Utilities', 6510)
on conflict (code) do update set name_vi = excluded.name_vi, name_en = excluded.name_en, parent = excluded.parent, level = excluded.level, sort_order = excluded.sort_order;

-- Mỗi mã gắn vào một Supersector (cấp 2). Để trống nghĩa là chưa phân ngành.
alter table invstock.securities add column if not exists icb_code text references invstock.lib_icb(code);
alter table invstock.securities drop constraint if exists securities_icb_level2;
alter table invstock.securities add constraint securities_icb_level2 check (icb_code is null or icb_code ~ '^[0-9]{4}$');

-- Gắn ngành cho các mã hiện có (chỉ ghi khi đang trống, không đè giá trị đã chỉnh tay).
update invstock.securities s set icb_code = m.code from (values
  ('FPT', '1010'), ('HPG', '5510'), ('KOS', '3510'), ('MBB', '3010'), ('NVL', '3510'),
  ('PNJ', '4040'), ('SSI', '3020'), ('TCB', '3010'), ('VIX', '3020')
) as m(ticker, code) where s.ticker = m.ticker and s.icb_code is null;

-- Kiểm tra: mọi mã đều có ngành, đúng tên.
select s.ticker, s.exchange, s.icb_code, i.name_vi as supersector, p.name_vi as industry
from invstock.securities s left join invstock.lib_icb i on i.code = s.icb_code left join invstock.lib_icb p on p.code = i.parent
order by s.ticker;

commit;
