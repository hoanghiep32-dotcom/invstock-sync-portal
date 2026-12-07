-- Lịch admin (tháng/tuần): nhắc nhở tự thêm + nguồn lịch iCal (ICS) cho Google Calendar / Apple Calendar.
-- Nội dung hẹn giờ (bài đọc, bài viết) và sự kiện quyền được đọc thẳng từ bảng gốc, không chép vào đây.
-- Chỉ hàm lib-calendar (service_role) đọc ghi; người dùng không chạm trực tiếp.

create table if not exists invstock.lib_calendar_reminders (
  reminder_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  note text check (note is null or char_length(note) <= 4000),
  ticker text check (ticker is null or ticker ~ '^[A-Z0-9]{2,10}$'),
  starts_at timestamptz not null,
  -- Cả ngày: starts_at là 00:00 giờ Việt Nam của ngày đó.
  all_day boolean not null default false,
  duration_min integer not null default 30 check (duration_min between 0 and 1440),
  repeat text not null default 'none' check (repeat in ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
  repeat_until date,
  -- Báo trước bao nhiêu phút trên điện thoại (null = không báo). Nhắc cả ngày: số âm = sau 00:00 (-480 = 8 giờ sáng).
  alert_min integer check (alert_min is null or alert_min between -1440 and 20160),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lib_calendar_reminders_owner_idx on invstock.lib_calendar_reminders (owner_id, starts_at);

-- Một link lịch bí mật cho mỗi admin. Đổi link = tạo token mới, link cũ hết hiệu lực ngay.
create table if not exists invstock.lib_calendar_feeds (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique check (char_length(token) >= 32),
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz,
  fetch_count integer not null default 0,
  -- Ứng dụng nào đọc link gần nhất (Google, Apple…): để admin biết lịch đã được đăng ký.
  last_agent text
);

alter table invstock.lib_calendar_reminders enable row level security;
alter table invstock.lib_calendar_feeds enable row level security;
revoke all on invstock.lib_calendar_reminders, invstock.lib_calendar_feeds from public, anon, authenticated;
grant select, insert, update, delete on invstock.lib_calendar_reminders, invstock.lib_calendar_feeds to service_role;
