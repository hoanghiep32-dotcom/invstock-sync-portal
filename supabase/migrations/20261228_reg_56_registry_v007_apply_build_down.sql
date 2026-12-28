-- Quay lại reg_56 (chỉ khi Founder CHƯA duyệt bản xuất v7). Trả hàm về đúng thân cũ đã lưu, bỏ bản v7 chưa duyệt và mọi thứ reg_56 thêm.
-- Nhật ký lib_registry_log giữ nguyên (thêm một dòng ghi việc quay lại).
set search_path = invstock, public, extensions;

do $down$
declare b record;
begin
  if exists (select 1 from lib_registry_exports where version = 7 and approval_status = 'approved') then
    raise exception 'reg_56 down: bản v7 đã được Founder duyệt, không quay lại tự động'; end if;

  -- bản xuất v7 chưa duyệt và hàng đợi Cloud 2 chưa đẩy
  delete from lib_registry_outbox where file_name like 'METRIC_REGISTRY_v007_%' and uploaded_at is null;
  delete from lib_registry_exports where version = 7 and approval_status = 'for_acceptance';

  -- đề xuất và quyết định từng mã về trạng thái trước lệnh 21
  update lib_registry_proposals set status = 'received', export_version = null, rules_added = '{}'
   where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';
  update lib_registry_proposal_items set decision = 'pending', decided_by = null, decided_at = null, decision_reason = null
   where proposal_id = 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001';

  -- quy tắc, định nghĩa, hướng dẫn reg_56 thêm
  delete from lib_metric_rules where cohort in ('V007_PROPOSAL', 'V007_BROKER_PROPOSAL');
  delete from lib_metric_defs where metric_id like 'BROKER\_%' and sector = 'securities' and status = 'draft';
  drop table if exists lib_metric_fill_guidance;

  -- thân hàm cũ
  for b in select fn, def from lib_registry_fn_backup where backup_key = 'reg_56' loop execute b.def; end loop;
  drop function if exists lib_registry_v007_selftest();
  drop function if exists lib_registry_validate_obs_rule(jsonb, lib_metric_rules);
  delete from lib_registry_fn_backup where backup_key = 'reg_56';

  alter table lib_metric_rules drop constraint if exists lib_metric_rules_status_check;
  alter table lib_metric_rules add constraint lib_metric_rules_status_check check (status in ('staging', 'approved', 'retired'));
  alter table lib_metric_defs drop constraint if exists lib_metric_defs_sector_check;
  alter table lib_metric_defs add constraint lib_metric_defs_sector_check check (sector in ('bank', 'cross', 'market', 'real_estate', 'retail_jewelry', 'technology'));

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', 'REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001', 'reg_56_down', null, null, jsonb_build_object('note', 'Quay lại reg_56: bỏ bản v7 chưa duyệt, quyết định về pending'));

  if md5(pg_get_functiondef('lib_registry_validate_obs(jsonb)'::regprocedure)) <> 'c0cb9198936a6877261cdcbc020f194b'
     or md5(pg_get_functiondef('lib_registry_build_export_proposal(text,timestamptz,uuid)'::regprocedure)) <> 'd37f322223bcac9c37f132b201b6f5ad'
     or md5(pg_get_functiondef('lib_registry_approve_export(integer,text,uuid,jsonb)'::regprocedure)) <> 'a0d3dba95ecf699573acd27b124711a2'
  then raise exception 'reg_56 down: thân hàm chưa về đúng bản cũ'; end if;
end $down$;
-- Bảng lib_registry_fn_backup giữ lại (rỗng) để dùng cho lần sau.
