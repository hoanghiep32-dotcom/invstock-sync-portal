-- InvStock · Narrative First · 07 (2026-12-07) — Chuyển toàn bộ "dữ liệu và bằng chứng" của chuyên đề sang Chỉ thành viên.
-- Chạy SAU bản 06 và sau khi đã triển khai lib-narratives, lib-translations, public-research-library mới
-- (bài đọc công khai không còn phụ thuộc phạm vi chuyên đề). Bài đọc giữ nguyên phạm vi hiện tại.
-- Chỉ đổi lib_note_publications.visibility của chuyên đề đang xuất bản; bytes, SHA-256, payload giữ nguyên.
-- Mỗi chuyên đề đổi được ghi một dòng nhật ký (lib_sync_events, kind note_visibility_bulk_members). Một transaction.

begin;

with changed as (
  update invstock.lib_note_publications p
     set visibility = 'members', updated_at = now()
   where p.role = 'published' and p.visibility = 'public'
  returning p.note_version_id
)
insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
select r.base_record_id, r.sha256, 'note_published',
  (select x.user_id from invstock.research_reviewers x where x.is_active order by x.user_id limit 1), jsonb_build_object(
  'kind', 'note_visibility_bulk_members', 'note_version_id', r.note_version_id, 'from', 'public', 'visibility', 'members',
  'reason', 'Dữ liệu và bằng chứng của chuyên đề chỉ dành cho thành viên; bài đọc giữ phạm vi riêng (2026-12-07)')
from changed c join invstock.lib_notes r on r.note_version_id = c.note_version_id;

commit;

-- Kiểm tra (chỉ đọc):
-- select visibility, count(*) from invstock.lib_note_publications where role = 'published' group by 1;  -- chỉ còn members
