-- Quay lại reg_55: xóa kết quả mô phỏng đã ghi (không có gì khác để hoàn tác).
set search_path = invstock, public, extensions;
update lib_registry_proposals set simulation = null where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';
delete from lib_registry_log where object = 'proposal' and action = 'proposal_simulation' and object_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';
