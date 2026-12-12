-- Cài đặt chung của website (khóa – giá trị JSON). Khóa đầu tiên: 'home_theme' = giao diện trang chủ theo mùa.
-- value: { version, default: '<mẫu>|don-gian', pin: { design, until? } | null, occasions: { <dịp>: { enabled, design, before, after } } }
-- Chỉ hàm lib-site (service_role) đọc ghi; trang công khai đọc qua GET ?action=home_theme.
create table if not exists invstock.site_settings (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table invstock.site_settings enable row level security;
revoke all on invstock.site_settings from anon, authenticated;
grant all on invstock.site_settings to service_role;

insert into invstock.site_settings (key, value)
values ('home_theme', '{"version":1,"default":"van-hoa-viet","pin":null,"occasions":{}}'::jsonb)
on conflict (key) do nothing;
