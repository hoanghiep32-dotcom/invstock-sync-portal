-- Hoàn tác sec_02: tắt lại RLS cho 4 bảng sao lưu (không đụng dữ liệu).
alter table invstock_backup.lib_records_20261126 disable row level security;
alter table invstock_backup.lib_publications_20261126 disable row level security;
alter table invstock_backup.lib_sync_events_20261126 disable row level security;
alter table invstock_backup.research_reviewers_20261126 disable row level security;
