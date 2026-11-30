# Bài viết (/bai-viet)

Mục bài viết dạng tạp chí, dùng cho bài chuyển từ WordPress (kinhtetaichinh.vn) và bài viết mới.
Khác **Bài đọc** (Research Narrative): bài viết không gắn với snapshot hay chuyên đề, sửa được, có chuyên mục, thẻ và ảnh.

## Triển khai (một lần)
1. Chạy `supabase/migrations/20261130_art_01_lib_articles.sql` (3 bảng `invstock.lib_articles`, `lib_article_categories`, `lib_article_revisions` + bucket Storage công khai `lib-articles`). Chỉ thêm, không sửa bảng cũ.
2. Deploy Edge Function `lib-articles` (`verify_jwt = false`, giống `lib-narratives`; hàm tự kiểm tra admin). File: `supabase/functions/lib-articles/index.ts` + `_shared/common.ts`.
3. Admin › Bài viết › chọn thư mục bản lưu › Tạo chuyên mục › chọn bài › Tải lên › Xuất bản.

## Định dạng một bài (mẫu để viết bài mới)
```
ten-thu-muc-bai/
  bai-viet.md
  anh/00-anh-dai-dien.jpg   ← ảnh đại diện
  anh/01-....jpg            ← ảnh theo thứ tự trong bài
```
`bai-viet.md` mở đầu bằng front matter YAML: `title`, `date`, `categories`, `tags`, `excerpt`, `featured_image`, tùy chọn `tickers` (mã cổ phiếu, liên kết sang hồ sơ), `author`, `library_slug` (đặt đường dẫn riêng).
Thân bài là Markdown: tiêu đề `##`, danh sách, bảng, ảnh `![mô tả](anh/01-ten.jpg)` (dòng in nghiêng ngay dưới là chú thích), link YouTube đứng riêng một dòng hiện thành video.
Admin có nút **Tải file mẫu bai-viet.md**.

## Khi nhập từ WordPress
- Đường dẫn mới theo tiêu đề tiếng Việt (nhiều bài cũ còn slug tiếng Anh của bài mẫu); link cũ `kinhtetaichinh.vn/<slug>/` trong bài được đổi sang `/bai-viet/<slug mới>` nếu bài đích cũng được nhập.
- Dòng JavaScript/CSS của plugin Spice Blocks bị lẫn vào nội dung được bỏ khi nhập.
- Ảnh trên 2,5 MB được thu về cạnh dài 2.400 px trước khi tải lên.
- Bài gần như không có chữ tiếng Việt được đánh dấu "bài mẫu?" và không chọn sẵn.
- Nhập lại cùng bài: cập nhật nội dung (ghi lịch sử), giữ trạng thái xuất bản. Đường dẫn khóa sau lần xuất bản đầu.
