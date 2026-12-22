-- Hoàn tác 20261222_cloud2_01_convention.sql. Dừng nếu đã có dòng dùng thư mục mới (không xóa dữ liệu). Giữ bảng nhật ký chuyển file.
set search_path = invstock, public, extensions;
drop function if exists invstock.run_cloud2_action(text, text, text);
alter table lib_registry_outbox drop constraint if exists lib_registry_outbox_folder_check;
alter table lib_registry_outbox add constraint lib_registry_outbox_folder_check check (folder in ('interface', 'receipts'));
