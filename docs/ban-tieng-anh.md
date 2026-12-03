# Bản tiếng Anh (English edition)

Bản dịch tiếng Anh cho **Bài viết** (`/bai-viet/…`) và **Bài đọc** (Research Narrative, `/co-phieu/<MÃ>` và `/co-phieu/<MÃ>/chuyen-de/<id>`).
Không dùng API AI trả phí: bài được dịch **theo yêu cầu**, khi người dùng nhắn trong project Research Library, ví dụ “dịch bài Tốc độ lưu thông tiền tệ” hoặc “dịch bài đọc HPG”.

## Nguyên tắc

1. **Tiếng Việt là bản gốc có thẩm quyền.** Bản tiếng Anh ghi kèm SHA-256 thân bài gốc lúc dịch (`source_sha256`).
2. **Không bao giờ hiện bản dịch cho một phiên bản gốc khác.** Bản gốc đổi (hash khác) → bản dịch thành “lỗi thời” và tự ẩn khỏi trang công khai; người đọc thấy “bản tiếng Anh đang được cập nhật” và link về bản tiếng Việt.
3. **Không tự xuất bản.** Mọi bản dịch vào dạng **bản nháp**; admin đọc song song, sửa, rồi bấm Xuất bản ở Admin › Nội dung › English.
4. **Không mở rộng phạm vi.** Bản dịch không có phạm vi riêng: luôn đọc theo phạm vi và trạng thái của bản gốc (bài chỉ dành cho thành viên → bản tiếng Anh cũng vậy; bản gốc gỡ xuống → bản tiếng Anh cũng ẩn).
5. **Không đụng Framework, schema 02/07, Contract 0.1.0, validator, payload/snapshot, Note.** Bản dịch không tạo Library Revision hay Research Operation; nó nằm trong bảng riêng `invstock.lib_translations` (+ lịch sử `lib_translation_revisions`).
6. **Không dịch hay chép lại dữ liệu canonical** (định giá, scorecard, quyết định, rủi ro, bảng số liệu của snapshot). Trang tiếng Anh chỉ có văn bản bài; số liệu có cấu trúc luôn dẫn về trang tiếng Việt.

## Đường dẫn công khai

| Tiếng Việt | Tiếng Anh |
|---|---|
| `/bai-viet/<slug>` | `/en/bai-viet/<slug>` |
| `/co-phieu/HPG` (bài đọc của bản hiện hành) | `/en/co-phieu/HPG` |
| `/co-phieu/HPG/chuyen-de/<note_version_id>` | `/en/co-phieu/HPG/chuyen-de/<note_version_id>` |
| `/` | `/en` (danh sách bản tiếng Anh) |

Nút **VI | EN** trên thanh trên chuyển giữa hai bản. Trang tiếng Việt có bản dịch thì hiện thêm “Read in English →”.
Trang `/en/...` chưa có bản dịch: thông báo song ngữ “No English version yet / Chưa có bản tiếng Anh” + link bản tiếng Việt, `noindex`.
SEO: `hreflang` vi/en/x-default hai chiều, `og:locale`, `<html lang="en">`, sitemap có các trang `/en`.

## Quy trình dịch (dành cho Claude trong project)

Khi người dùng nhắn “dịch bài …”:

1. **Tìm bài gốc** (Supabase project “Stock Analysis”, schema `invstock`):
   ```sql
   -- Bài viết: theo tên hoặc slug
   select slug, title, status, body_sha256 from invstock.lib_articles where title ilike '%lưu thông tiền tệ%';
   -- Bài đọc đang xuất bản của một mã (record = bài đọc chính; note_version = bài đọc chuyên đề)
   select narrative_id, target_type, version, title, status from invstock.lib_narratives where ticker = 'HPG' and status = 'published';
   ```
   Chỉ dịch bản gốc **đang xuất bản**. Đọc toàn văn: `select title, excerpt, body_md from invstock.lib_articles where slug = '…'` hoặc `select body_md from invstock.lib_narratives where narrative_id = '…'`.
2. **Lấy bảng thuật ngữ** để dùng đúng từ tiếng Anh:
   ```sql
   select term, full_name, vi_name from invstock.lib_glossary_terms where is_published order by term;
   ```
   Dùng `full_name` (tiếng Anh) / `term` (viết tắt) cho khái niệm có `vi_name` tương ứng trong bài.
3. **Dịch** theo quy tắc ở mục dưới. Cả bài, không tóm tắt.
4. **Lưu bản nháp** (không xuất bản) bằng hàm SQL. Dùng chuỗi `$tr$…$tr$` để khỏi phải thoát dấu nháy (kiểm tra bài dịch không chứa `$tr$`):
   ```sql
   select invstock.lib_translation_save_draft(
     p_source_type => 'article',             -- hoặc 'narrative'
     p_source      => 'toc-do-luu-thong-tien-te',   -- slug bài viết, hoặc narrative_id của bài đọc
     p_title       => $tr$Velocity of money$tr$,
     p_excerpt     => $tr$…$tr$,             -- bài viết: mô tả ngắn; bài đọc: null
     p_body_md     => $tr$…toàn văn Markdown tiếng Anh…$tr$,
     p_translator  => 'claude',
     p_note        => $tr$Ghi chú cho người duyệt: thuật ngữ còn phân vân, chỗ bản gốc mơ hồ…$tr$
   );
   ```
   Hàm tự ghi `source_sha256` = hash hiện tại của bản gốc, cập nhật bản nháp đang có (nếu có) hoặc tạo phiên bản mới, và trả `translation_id`, `body_sha256`, `fresh`.
   Bài dài: một câu lệnh tối đa khoảng 1 MB là đủ cho mọi bài hiện có (bài dài nhất ~43 KB).
5. **Kiểm tra lại** rồi báo người dùng: link Admin › English để duyệt, và link trang `/en/...` sẽ hiện sau khi xuất bản.
   ```sql
   select translation_id, status, version, title, length(body_md), source_sha256 = (select body_sha256 from invstock.lib_articles where slug = '…') as fresh
   from invstock.lib_translations where article_id = (select article_id from invstock.lib_articles where slug = '…') order by version desc;
   ```

Khi bản gốc đổi sau khi đã dịch (“dịch lại bài này”): dịch lại phần đã đổi trên nền bản dịch cũ (Admin › English hiện các đoạn mới/bỏ đi), rồi gọi lại `lib_translation_save_draft` với toàn văn mới (mặc định `p_rebase => true`).
Bài đọc là bất biến: bản gốc “đổi” nghĩa là có phiên bản bài đọc mới (narrative_id mới) → dịch phiên bản mới.

## Quy tắc dịch

- **Trung thành, đầy đủ.** Dịch từng đoạn; không thêm ý, không bớt điều kiện/giả định/cảnh báo, không tóm tắt, không “làm mượt” kết luận. Giữ giọng văn phân tích, câu rõ ràng.
- **Số liệu giữ nguyên giá trị**, chỉ đổi dấu phân cách sang kiểu tiếng Anh: `21.917` → `21,917`; `16,11%` → `16.11%`; `2,45–2,76` → `2.45–2.76`; `−25,07%` → `−25.07%`. Không làm tròn lại, không đổi đơn vị, không quy đổi tiền tệ.
  Admin › English tự so **giá trị** mọi con số giữa hai bản và báo số còn thiếu.
- **Đơn vị:** `tỷ đồng` → `VND bn`; `triệu đồng` → `VND m`; `nghìn đồng` → `VND '000`; `đồng/cp`, `đ/cp` → `VND/share`; `triệu tấn` → `million tonnes`; `tấn` → `tonne`; `đ` sau giá → `VND`.
- **Mã, ký hiệu, tên riêng giữ nguyên:** mã cổ phiếu (HPG, HPA…), `R1/R2`, tên module/khóa (`financial_forensics`), mã trạng thái (WATCH, RESTRICTED, READY, PUBLISHED), tên file, UUID, SHA-256, tên công ty (có thể thêm tên tiếng Anh trong ngoặc lần đầu: “Hòa Phát Group (HPG)”).
- **Kỳ:** `9 tháng 2026`/`9T2026` → `9M2026`; `Q3/2026` → `Q3 2026`; `H1/2026` → `H1 2026`; `quý III` → `Q3`. Ngày `29/11/2026` → `29 Nov 2026`.
- **Viết tắt tiếng Việt:** `BCTC` → `financial statements`; `ĐHĐCĐ` → `AGM`; `HĐQT` → `Board of Directors`; `KCN` → `industrial park`; `BĐS` → `real estate` (khi là tên công ty con thì giữ tên riêng). Theo bảng thuật ngữ khi có.
- **Markdown giữ nguyên cấu trúc:** cùng số tiêu đề và cấp tiêu đề (`#`, `##`, `###`), cùng bảng (số cột, số dòng, căn lề `---:`), danh sách, trích dẫn, `---`, chú thích ảnh (dòng in nghiêng dưới ảnh), khối `:::` (chỉ dịch chữ bên trong, giữ tên khối và tham số), cú pháp `[[thuật ngữ]]`, chú thích cuối `[^1]`. Ảnh và link giữ nguyên địa chỉ; dịch phần mô tả `![…]`. Link nội bộ `/bai-viet/<slug>` giữ nguyên (người đọc tự chuyển ngôn ngữ).
- **Bài đọc:** dòng đầu `# Tiêu đề` và dòng `## Phụ đề` ngay sau; đoạn in nghiêng ngay sau là “Editor's note”. Phần phụ lục nguồn: dịch câu chữ, giữ nguyên tên file, trang PDF, record id, SHA-256.
- **Không dịch dữ liệu canonical** và không thêm bảng số liệu mới ngoài những gì bài gốc có.
- Câu nào bản gốc mơ hồ hoặc có thể hiểu hai cách: dịch sát nghĩa và ghi vào `p_note` để người duyệt xem.

## Admin › Nội dung › English

- Danh sách: Chưa dịch / Nháp chờ duyệt / Đang hiện / Lỗi thời / Tất cả.
- Màn duyệt: Song song (bản gốc chỉ đọc ↔ bản tiếng Anh sửa được), Xem trước, kiểm tra tự động (số tiêu đề, dòng bảng, ảnh, link, đoạn; số liệu theo giá trị), thuật ngữ trong bài theo bảng Thuật ngữ, các phiên bản.
- Lưu nháp (giữ nguyên hash bản gốc của bản dịch) · Đã theo bản gốc mới (xác nhận đã cập nhật) · Xuất bản (cần tích 4 mục rà soát; bản gốc phải đang xuất bản và chưa đổi) · Gỡ bản tiếng Anh · Xóa bản nháp.
- Sửa bản đang hiện = tạo bản nháp mới; bản đang hiện giữ nguyên tới khi xuất bản bản nháp (bản cũ → superseded).

## Kỹ thuật

- Migration: `supabase/migrations/20261203_i18n_01_translations.sql` (bảng `lib_translations`, `lib_translation_revisions`; hàm `lib_translation_source`, `lib_translation_save_draft`, `lib_translation_publish`; trigger khóa nội dung bản đã xuất bản và ghi lịch sử).
- Edge Function `lib-translations` (`verify_jwt = false`, tự kiểm tra admin): `get` / `ticker` / `list` công khai, `admin_list` / `admin_get` / `save` / `rebase` / `publish` / `unpublish` / `delete_draft` cho admin.
- Giao diện: `src/english.jsx` (trang /en), `src/i18n.js`, `src/enLink.jsx`, `src/translationsAdmin.jsx`, `src/english.css`; SEO trong `api/page.js` và `api/sitemap.js`.
