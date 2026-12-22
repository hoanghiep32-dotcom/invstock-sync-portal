-- Hộp thư đi: cho phép đặt file quy ước README_CLOUD2_* ở gốc Cloud 2 (bộ quét chỉ nhận đúng tiền tố tên này).
set search_path = invstock, public, extensions;
alter table lib_registry_outbox drop constraint if exists lib_registry_outbox_folder_check;
alter table lib_registry_outbox add constraint lib_registry_outbox_folder_check
  check (folder in ('interface', 'receipts', 'reports', 'feedback') or (folder = 'root' and file_name like 'README\_CLOUD2\_%'));
