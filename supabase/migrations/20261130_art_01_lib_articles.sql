-- InvStock — Bài viết (2026-11-30): bài viết dạng tạp chí, chuyển từ WordPress (kinhtetaichinh.vn) hoặc viết mới.
-- Khác Bài đọc (lib_narratives): bài viết KHÔNG gắn với snapshot hay chuyên đề, sửa được, có chuyên mục, thẻ và ảnh.
-- Chỉ THÊM: 3 bảng + 1 bucket Storage + 1 trigger. Không đụng bảng nghiên cứu, Note, Narrative hay giá.
--
-- Nguyên tắc:
--   * Đường dẫn công khai: /bai-viet/<slug>. Slug duy nhất, không đổi sau khi đã xuất bản (giữ link cũ).
--   * Mỗi lần lưu nội dung ghi thêm một dòng vào lib_article_revisions (lịch sử, không xóa).
--   * Trạng thái: draft → published ⇄ unpublished. Chỉ xóa được bài chưa từng xuất bản.
--   * Ảnh nằm trong bucket công khai 'lib-articles' tại <slug>/<tên file>. Ảnh của bài 'members' vẫn mở được
--     nếu có đúng địa chỉ (không liệt kê được); đừng đưa ảnh nhạy cảm vào bài.
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-articles) đọc/ghi.

begin;

create table invstock.lib_article_categories (
  slug        text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (length(btrim(name)) > 0),
  parent_slug text references invstock.lib_article_categories(slug) on update cascade on delete set null,
  description text,
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order  integer not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table invstock.lib_articles (
  article_id      uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  title           text not null check (length(btrim(title)) > 0),
  excerpt         text,
  body_md         text not null check (length(body_md) between 1 and 600000),
  body_sha256     text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  cover_image     text,                      -- địa chỉ công khai của ảnh đại diện
  cover_alt       text,
  images          jsonb not null default '[]'::jsonb,   -- [{n, file, url, alt}] theo thứ tự trong bài
  categories      text[] not null default '{}',
  tags            text[] not null default '{}',
  tickers         text[] not null default '{}',         -- mã cổ phiếu nhắc tới (liên kết sang hồ sơ)
  author          text,
  kind            text not null default 'post' check (kind in ('post','page')),
  visibility      text not null default 'public' check (visibility in ('public','members')),
  status          text not null default 'draft' check (status in ('draft','published','unpublished')),
  featured        boolean not null default false,
  words           integer,
  reading_minutes integer,
  written_at      timestamptz,               -- ngày đăng gốc (WordPress) hoặc ngày viết
  source          jsonb not null default '{}'::jsonb,   -- {system:'wordpress', wp_id, original_url, folder}
  uploaded_by     uuid,
  uploaded_at     timestamptz not null default now(),
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  published_by    uuid,
  published_at    timestamptz,
  first_published_at timestamptz,
  unpublished_at  timestamptz,
  unpublish_reason text
);
create index lib_articles_list on invstock.lib_articles (status, visibility, written_at desc);
create index lib_articles_categories on invstock.lib_articles using gin (categories);
create index lib_articles_tags on invstock.lib_articles using gin (tags);
create index lib_articles_tickers on invstock.lib_articles using gin (tickers);
create unique index lib_articles_wp_id on invstock.lib_articles ((source->>'wp_id')) where source ? 'wp_id';

create table invstock.lib_article_revisions (
  revision_id  bigint generated always as identity primary key,
  article_id   uuid not null references invstock.lib_articles(article_id) on delete cascade,
  title        text not null,
  body_md      text not null,
  body_sha256  text not null,
  meta         jsonb not null default '{}'::jsonb,
  saved_by     uuid,
  saved_at     timestamptz not null default now()
);
create index lib_article_revisions_article on invstock.lib_article_revisions (article_id, saved_at desc);

-- Slug không đổi sau lần xuất bản đầu tiên; bài đã từng xuất bản thì không xóa được (chỉ gỡ xuống).
create function invstock_private.lib_articles_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    if old.first_published_at is not null then raise exception 'article_was_published_cannot_delete'; end if;
    return old;
  end if;
  if old.first_published_at is not null and new.slug <> old.slug then raise exception 'slug_locked_after_publish'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger lib_articles_guard before update or delete on invstock.lib_articles
  for each row execute function invstock_private.lib_articles_guard();

alter table invstock.lib_article_categories enable row level security;
alter table invstock.lib_articles enable row level security;
alter table invstock.lib_article_revisions enable row level security;
revoke all on invstock.lib_article_categories, invstock.lib_articles, invstock.lib_article_revisions from anon, authenticated;
grant select, insert, update, delete on invstock.lib_article_categories, invstock.lib_articles, invstock.lib_article_revisions to service_role;
grant usage on sequence invstock.lib_article_revisions_revision_id_seq to service_role;

comment on table invstock.lib_articles is 'Bài viết dạng tạp chí (/bai-viet). Chỉ Edge Function lib-articles (service role) đọc/ghi.';
comment on table invstock.lib_article_categories is 'Chuyên mục của bài viết. Chỉ Edge Function lib-articles đọc/ghi.';
comment on table invstock.lib_article_revisions is 'Lịch sử mỗi lần lưu nội dung bài viết.';

-- Kho ảnh công khai cho bài viết (tối đa 10 MB mỗi file, chỉ ảnh và PDF). Ghi qua Edge Function.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lib-articles', 'lib-articles', true, 10485760,
  array['image/jpeg','image/png','image/webp','image/gif','image/avif','image/svg+xml','application/pdf'])
on conflict (id) do nothing;

commit;

-- Kiểm tra sau khi chạy:
-- select count(*) from invstock.lib_articles;                       -- 0
-- select id, public from storage.buckets where id = 'lib-articles'; -- lib-articles | true
