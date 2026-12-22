-- Hoàn tác reg_16: bỏ 3 hàm. Bản xuất đã dựng (v005) giữ nguyên như mọi bản cũ (không xóa dữ liệu đã phát hành).
drop function if exists invstock.lib_registry_approve_export(int, text, uuid, jsonb);
drop function if exists invstock.lib_registry_build_export_scoped(timestamptz, uuid);
drop function if exists invstock.lib_registry_import_scope();
