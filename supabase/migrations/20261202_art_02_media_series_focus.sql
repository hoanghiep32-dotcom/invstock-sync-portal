-- InvStock — Bài viết đợt 2 (2026-12-02): thư viện ảnh, loạt bài, điểm lấy nét ảnh đại diện.
-- Chỉ THÊM: 1 cột vào lib_articles + 2 bảng. Không đổi dữ liệu bài viết.
--
--   * lib_articles.cover_focus: điểm lấy nét của ảnh đại diện, dạng "50% 30%" (ngang, dọc). Thẻ bài cắt ảnh quanh điểm này.
--   * lib_article_media: mỗi ảnh gốc trong bucket 'lib-articles' một dòng; alt, chú thích, nguồn mặc định để dùng lại;
--     variants = bản WebP rộng 800 và 1600 px do trình duyệt tạo khi tải lên ({"800": "<đường dẫn>", "1600": "…"}),
--     nằm trong thư mục con _v/ cạnh ảnh gốc. Trang đọc chọn bản vừa màn hình.
--   * lib_article_series: loạt bài; items là danh sách theo thứ tự, mỗi mục {"slug": "…"} (bài có thật)
--     hoặc {"title": "…"} (bài dự kiến, chưa viết). Một bài chỉ thuộc một loạt (Edge Function giữ quy tắc này).
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-articles) đọc/ghi.

begin;

alter table invstock.lib_articles
  add column if not exists cover_focus text check (cover_focus is null or cover_focus ~ '^\d{1,3}% \d{1,3}%$');

create table invstock.lib_article_media (
  media_id     uuid primary key default gen_random_uuid(),
  path         text not null unique check (length(path) between 3 and 400),   -- <thư mục>/<tên file> trong bucket lib-articles
  content_type text,
  bytes        integer,
  width        integer,
  height       integer,
  alt          text,
  caption      text,
  credit       text,
  variants     jsonb not null default '{}'::jsonb,
  uploaded_by  uuid,
  uploaded_at  timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index lib_article_media_uploaded on invstock.lib_article_media (uploaded_at desc);

create table invstock.lib_article_series (
  slug        text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title       text not null check (length(btrim(title)) > 0),
  description text,
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  sort_order  integer not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table invstock.lib_article_media enable row level security;
alter table invstock.lib_article_series enable row level security;
revoke all on invstock.lib_article_media, invstock.lib_article_series from anon, authenticated;
grant select, insert, update, delete on invstock.lib_article_media, invstock.lib_article_series to service_role;

comment on table invstock.lib_article_media is 'Thư viện ảnh của Bài viết (ảnh gốc trong bucket lib-articles + bản nhỏ). Chỉ Edge Function lib-articles đọc/ghi.';
comment on table invstock.lib_article_series is 'Loạt bài viết (vd Kinh tế Nhật Bản 1945–2026). Chỉ Edge Function lib-articles đọc/ghi.';

-- Ảnh đã tải lên trước đây (bỏ qua bản nhỏ trong _v/).
insert into invstock.lib_article_media (path, content_type, bytes, uploaded_at)
select o.name, o.metadata->>'mimetype', nullif(o.metadata->>'size', '')::integer, o.created_at
from storage.objects o
where o.bucket_id = 'lib-articles' and o.name !~ '(^|/)_v/' and o.name !~ '(^|/)\.'
on conflict (path) do nothing;

commit;

-- Kiểm tra sau khi chạy:
-- select count(*) from invstock.lib_article_media;   -- 106 lúc chạy (2026-12-02)
-- select count(*) from invstock.lib_article_series;  -- 0
