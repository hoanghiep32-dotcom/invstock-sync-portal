-- Quay lại reg_54 (28/12/2026). Xóa đề xuất đã nhận qua lib_registry_proposal_intake (chỉ đề xuất có mục duyệt từng mã và còn 'received'),
-- các hàm và bảng mới. Không đụng đề xuất v006, quy tắc, trạng thái mã, bản xuất. Chạy reg_55_down trước nếu đã chạy reg_55.
set search_path = invstock, public, extensions;
create temp table _reg54_drop on commit drop as
  select distinct i.proposal_id from lib_registry_proposal_items i join lib_registry_proposals p using (proposal_id) where p.status = 'received';
delete from lib_registry_log where object in ('proposal', 'proposal_item') and action in ('proposal_intake', 'proposal_item_decide');
delete from lib_registry_proposal_items where proposal_id in (select proposal_id from _reg54_drop);
delete from lib_registry_proposals where proposal_id in (select proposal_id from _reg54_drop);
drop function if exists run_registry_proposal_pull(text, jsonb);
drop function if exists lib_registry_proposal_list();
drop function if exists lib_registry_proposal_item_decide(text, text, text, uuid, text);
drop function if exists lib_registry_proposal_intake(jsonb, jsonb);
drop function if exists lib_registry_rule_typed(text);
drop table if exists lib_registry_proposal_items;
alter table lib_registry_proposals drop column if exists simulation, drop column if exists intake, drop column if exists reader_sha256, drop column if exists reader_text;
alter table lib_registry_log drop constraint if exists lib_registry_log_object_check;
alter table lib_registry_log add constraint lib_registry_log_object_check check (object in ('metric', 'alias', 'entity', 'export', 'observation', 'relation',
  'entity_relation', 'receipt', 'batch', 'rule', 'plan', 'test'));
