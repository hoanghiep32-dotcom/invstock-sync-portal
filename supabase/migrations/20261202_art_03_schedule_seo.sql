-- InvStock — Bài viết đợt 3 (2026-12-02): hẹn giờ xuất bản và thông tin chia sẻ / Google cho từng bài.
-- Chỉ THÊM: 5 cột vào lib_articles, 1 hàm, 1 lịch chạy pg_cron. Không đổi dữ liệu bài viết.
--
--   * scheduled_at: giờ hẹn xuất bản. Bài nháp hoặc đã gỡ có giờ hẹn sẽ tự xuất bản khi tới giờ (kiểm tra mỗi 5 phút).
--   * seo_title, seo_description: tiêu đề và mô tả riêng cho Google và khi chia sẻ link (trống = dùng tiêu đề, tóm tắt bài).
--   * share_image: ảnh khi chia sẻ link lên Facebook, Zalo (trống = dùng ảnh đại diện).
--   * noindex: không cho Google đưa bài vào kết quả tìm kiếm, không đưa vào sitemap.

begin;

alter table invstock.lib_articles
  add column if not exists scheduled_at    timestamptz,
  add column if not exists seo_title       text check (seo_title is null or length(seo_title) <= 200),
  add column if not exists seo_description text check (seo_description is null or length(seo_description) <= 400),
  add column if not exists share_image     text check (share_image is null or length(share_image) <= 600),
  add column if not exists noindex         boolean not null default false;

create index if not exists lib_articles_scheduled on invstock.lib_articles (scheduled_at) where scheduled_at is not null;

-- Xuất bản các bài đã tới giờ hẹn. Trả số bài vừa xuất bản.
create or replace function invstock.lib_articles_publish_due()
returns integer
language plpgsql
security definer
set search_path = invstock, pg_temp
as $$
declare n integer;
begin
  update invstock.lib_articles
     set status = 'published',
         published_at = scheduled_at,
         first_published_at = coalesce(first_published_at, scheduled_at),
         unpublished_at = null,
         unpublish_reason = null,
         scheduled_at = null
   where scheduled_at is not null and scheduled_at <= now() and status <> 'published';
  get diagnostics n = row_count;
  -- Bài đã xuất bản tay trước giờ hẹn: bỏ giờ hẹn thừa.
  update invstock.lib_articles set scheduled_at = null where scheduled_at is not null and status = 'published';
  return n;
end $$;

revoke all on function invstock.lib_articles_publish_due() from public, anon, authenticated;
grant execute on function invstock.lib_articles_publish_due() to service_role;

commit;

create extension if not exists pg_cron;
select cron.schedule('invstock-lib-articles-publish-due', '*/5 * * * *', 'select invstock.lib_articles_publish_due()');

-- Kiểm tra sau khi chạy:
-- select jobname, schedule, active from cron.job where jobname = 'invstock-lib-articles-publish-due';
-- select invstock.lib_articles_publish_due();   -- 0 khi chưa có bài hẹn giờ
