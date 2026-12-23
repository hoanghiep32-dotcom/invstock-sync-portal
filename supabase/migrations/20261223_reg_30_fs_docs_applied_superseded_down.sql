-- Hoàn tác reg_30: doc 3/6 về 'staged', bỏ đánh dấu thay thế của doc 1, bỏ hai cột và trạng thái 'applied'.
set search_path = invstock, public;
update lib_fs_documents set status = 'staged' where status = 'applied';
alter table lib_fs_documents drop constraint if exists lib_fs_documents_not_self_superseded;
alter table lib_fs_documents drop column if exists superseded_by, drop column if exists superseded_at;
alter table lib_fs_documents drop constraint if exists lib_fs_documents_status_check;
alter table lib_fs_documents add constraint lib_fs_documents_status_check check (status = any (array['fetched', 'missing', 'extracted', 'staged']));
insert into lib_registry_log (object, object_id, action, actor, before, after) values ('test', 'FS_DOCS', 'fs_docs_cleanup_rollback', null, null, null);
