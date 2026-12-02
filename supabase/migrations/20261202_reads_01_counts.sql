-- S1: tự đếm lượt đọc theo bài viết và theo mã. Không cookie, không IP, không định danh người đọc:
-- mỗi lần mở trang chỉ cộng 1 vào ô (ngày, loại, khóa). Trình duyệt tự bỏ lần mở lại trong cùng một tab.
create table if not exists invstock.lib_read_counts (
  day date not null,
  kind text not null check (kind in ('article', 'ticker')),
  key text not null,
  n integer not null default 0,
  primary key (day, kind, key)
);
alter table invstock.lib_read_counts enable row level security;
revoke all on invstock.lib_read_counts from anon, authenticated;

-- Gọi từ trang công khai qua /rest/v1/rpc/invstock_count_read (schema public luôn mở cho API).
-- Chỉ nhận khóa đúng dạng; bài viết phải đang đăng. Ngày tính theo giờ Việt Nam.
create or replace function public.invstock_count_read(p_kind text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare k text := lower(trim(coalesce(p_key, '')));
begin
  if p_kind = 'ticker' then
    k := upper(k);
    if k !~ '^[A-Z][A-Z0-9]{2,4}$' then return; end if;
  elsif p_kind = 'article' then
    if k !~ '^[a-z0-9][a-z0-9-]{0,159}$' then return; end if;
    if not exists (select 1 from invstock.lib_articles a where a.slug = k and a.status = 'published') then return; end if;
  else
    return;
  end if;
  insert into invstock.lib_read_counts (day, kind, key, n)
  values ((now() at time zone 'Asia/Ho_Chi_Minh')::date, p_kind, k, 1)
  on conflict (day, kind, key) do update set n = invstock.lib_read_counts.n + 1;
end $$;
revoke all on function public.invstock_count_read(text, text) from public;
grant execute on function public.invstock_count_read(text, text) to anon, authenticated;
