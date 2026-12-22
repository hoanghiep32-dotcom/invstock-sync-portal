-- Quy ước Cloud 2 bản 3 (22/12/2026): nhật ký chuyển file cho phép đích 00_DATA_INTERFACE/_TRUOC_QUY_UOC. Không sửa dòng nào.
set search_path = invstock, public, extensions;
alter table lib_cloud2_moves drop constraint if exists lib_cloud2_moves_to_folder_check;
alter table lib_cloud2_moves add constraint lib_cloud2_moves_to_folder_check
  check (to_folder in ('00_DATA_INTERFACE/_DA_NHAN', '00_DATA_INTERFACE/_TRUOC_QUY_UOC', '03_ADMIN_FEEDBACK', '04_SYNC_REPORTS'));
