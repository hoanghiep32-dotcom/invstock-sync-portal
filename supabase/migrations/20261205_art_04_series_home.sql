-- InvStock — Loạt bài trên trang chủ (2026-12-05).
-- Chỉ THÊM 1 cột: lib_article_series.home_featured. Loạt nào bật cột này thì hiện ở mục "Loạt bài viết về …" trên trang chủ
-- (nhiều loạt thì người đọc chuyển qua lại bằng nút tên loạt). Các bài của loạt đó không lặp lại ở "Thư viện bài viết" phía trên.
-- Admin bật/tắt trong Admin > Bài viết > Loạt bài (ô "Hiện trên trang chủ").

begin;

alter table invstock.lib_article_series
  add column if not exists home_featured boolean not null default false;

comment on column invstock.lib_article_series.home_featured is 'true = hiện loạt này trên trang chủ (mục Loạt bài viết về …). Đặt trong Admin > Bài viết > Loạt bài.';

-- Hiện có một loạt (Kinh tế Nhật Bản): bật sẵn.
update invstock.lib_article_series set home_featured = true where slug = 'kinh-te-nhat-ban';

commit;

-- Kiểm tra: select slug, home_featured from invstock.lib_article_series;
