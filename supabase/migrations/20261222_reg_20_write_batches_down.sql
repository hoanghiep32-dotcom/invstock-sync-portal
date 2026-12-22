-- Hoàn tác 20261222_reg_20_write_batches.sql. Chỉ chạy khi chưa có lô nào được áp (kho chính không có dòng BATCH:*).
set search_path = invstock, public, extensions;
do $do$
begin
  if exists (select 1 from lib_observations where source_vintage like 'BATCH:%') or exists (select 1 from lib_write_batches where status in ('applied')) then
    raise exception 'reg_20_down: đã có lô được áp, hoàn tác từng lô trước'; end if;
end $do$;
drop trigger if exists lib_obs_batch_guard on invstock.lib_observations;
drop function if exists invstock.lib_write_batch_rollback(text, text, uuid);
drop function if exists invstock.lib_write_batch_apply(text, uuid);
drop function if exists invstock.lib_write_batch_approve(text, text, uuid, jsonb);
drop function if exists invstock.lib_write_batch_register(text, text, bigint);
drop function if exists invstock.lib_write_batch_preview(text);
drop function if exists invstock.lib_write_batch_registry();
drop function if exists invstock.lib_write_batch_founder(uuid);
drop function if exists invstock.lib_write_batch_sha(text);
drop function if exists invstock.lib_obs_batch_guard();
drop table if exists invstock.lib_write_batch_rows;
drop table if exists invstock.lib_write_batches;
-- Cột lineage và bản lib_registry_stage_batch có lineage giữ lại (thêm cột không đổi dữ liệu cũ; bỏ cột sẽ mất lineage của dòng stage).
