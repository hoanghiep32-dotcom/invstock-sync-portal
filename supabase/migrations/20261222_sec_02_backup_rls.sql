-- sec_02 (22/12/2026, lệnh Founder mục C11): bật RLS cho 4 bảng sao lưu invstock_backup.*_20261126, KHÔNG thêm policy.
-- Kết quả: anon/authenticated không đọc được (vốn cũng không có quyền GRANT); chỉ service role (bỏ qua RLS) đọc được.
-- Kiểm trước khi bật (22/12): không view, hàm, Edge Function hay màn nào nhắc tới schema invstock_backup;
-- pg_stat_user_tables: lần đọc cuối 26/11/2026 07:36 UTC (lúc tạo bản sao). Dữ liệu trong bảng không đổi.
alter table invstock_backup.lib_records_20261126 enable row level security;
alter table invstock_backup.lib_publications_20261126 enable row level security;
alter table invstock_backup.lib_sync_events_20261126 enable row level security;
alter table invstock_backup.research_reviewers_20261126 enable row level security;
