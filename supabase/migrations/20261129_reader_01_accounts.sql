-- InvStock đợt 3: tài khoản người đọc.
-- Chỉ THÊM: bảng invstock.reader_members (ai được xem nội dung 'members') và invstock.reader_prefs (bộ lọc đã lưu).
-- Danh sách theo dõi dùng lại bảng có sẵn invstock.user_watchlists / user_watchlist_items (đã có RLS theo owner_id).
-- Không sửa dữ liệu bài, không đụng xuất bản. Admin (research_reviewers đang hoạt động) vẫn xem được 'members' như trước.
-- Cả hai bảng chỉ được đọc/ghi qua Edge Function (service role); RLS bật và không mở policy nào cho client.
-- Chạy trong SQL Editor. Chạy lại nhiều lần không sao.
begin;

create table if not exists invstock.reader_members (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  is_active   boolean not null default true,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  note        text check (note is null or length(note) <= 200),
  updated_at  timestamptz not null default now()
);
alter table invstock.reader_members enable row level security;
comment on table invstock.reader_members is 'Người đọc được admin duyệt để xem nội dung visibility=members. Chỉ Edge Function (service role) đọc/ghi.';

create table if not exists invstock.reader_prefs (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  saved_filters jsonb not null default '[]'::jsonb check (jsonb_typeof(saved_filters) = 'array' and pg_column_size(saved_filters) <= 16000),
  updated_at    timestamptz not null default now()
);
alter table invstock.reader_prefs enable row level security;
comment on table invstock.reader_prefs is 'Tùy chọn của người đọc (bộ lọc đã lưu). Chỉ Edge Function (service role) đọc/ghi.';

-- Kiểm tra: hai bảng mới, RLS bật, chưa có thành viên nào.
select c.relname as bang, c.relrowsecurity as rls_bat,
  (select count(*) from invstock.reader_members) as so_thanh_vien
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'invstock' and c.relname in ('reader_members', 'reader_prefs');

commit;
