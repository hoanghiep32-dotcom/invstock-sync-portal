-- Dọn cảnh báo bảo mật Supabase (22/12/2026). Không đổi thân hàm.
-- (a) search_path cố định. Sáu hàm chỉ dùng hàm có sẵn của Postgres hoặc tên bảng đã ghi đủ invstock.*;
--     pg_catalog luôn được tìm trước nên hành vi không đổi.
alter function invstock.intel_date(text) set search_path = '';
alter function invstock.intel_text_array(jsonb) set search_path = '';
alter function invstock.lib_observation_audit() set search_path = '';
alter function invstock.lib_obs_unprefer_on_unverify() set search_path = '';
alter function invstock.lib_registry_convert(numeric, text, text) set search_path = '';
alter function invstock.lib_entity_verifications_append_only() set search_path = '';

-- (b) Hàm trigger không cần quyền gọi trực tiếp. Trigger lib_registry_exports_queue_manifest vẫn chạy.
revoke execute on function invstock.lib_registry_queue_manifest() from public, anon, authenticated;
