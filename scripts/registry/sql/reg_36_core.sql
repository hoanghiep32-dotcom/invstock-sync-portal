-- reg_36 (24/12/2026, lệnh Founder bổ sung bước 9 mục 1-2, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuTMYVynpGE8BvQXBd5kVuBQ).
-- Sinh bởi scripts/registry/gen_reg36_v006_pnj_v002.py (khung: scripts/registry/sql/reg_36_core.sql). Nhúng nguyên văn
-- REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json (SHA-256 099d5a41…a2e0) và manifest (868b1e7d…a894) từ Cloud 2/00_DATA_INTERFACE.
-- 1) Kiểm gói v002: mã băm hai tệp theo manifest, bản cha v005 6d99f13b…57aa, đề xuất cha v001 (manifest 6f876b74…1bb4, JSON f1b96962…d103,
--    khớp bản đã nhận ở reg_33). Chỉ CORP_BORROWINGS_TOTAL đổi; 19 mã còn lại phải giống hệt v001. Lệch thì dừng (HOLD).
-- 2) Bản v006 cũ (sha c8a0d1a8…bd0a, dựng theo v001, chưa duyệt) chuyển approval_status = 'superseded', giữ nguyên nội dung, mã băm
--    và tệp trên Cloud 2. Đề xuất v001 chuyển 'superseded'. Khóa duy nhất của version chỉ tính bản chưa bị thay, nên chỉ còn một v006 chờ duyệt.
--    Các hàm dựng/duyệt bỏ qua bản 'superseded' khi tìm bản mới nhất, bản trước và bản cần duyệt.
-- 3) Quy tắc nhập v1 thứ 6 cho CORP_BORROWINGS_TOTAL (staging, cohort PNJ_V006_PROPOSAL) đúng typed_rule và line_339_reconciliation của v002:
--    chỉ áp khi dòng 339 không được in; cộng đủ dòng con trực tiếp của 330, so khớp tuyệt đối ở đơn vị gốc; khớp thì 339 = 0 CALCULATED,
--    giá trị gốc null, lưu đủ bằng chứng; lệch dù 1 đồng thì để trống tổng, giữ 321. Công thức chỉ lưu tham chiếu, không chạy.
-- 4) Dựng lại v006 theo v002: bật đủ 20 mã khi Founder duyệt đúng sha256. Không duyệt, không đổi mã BANK, không nhận ánh xạ cũ.
-- Quay lại: 20261224_reg_36_registry_v006_pnj_v002_down.sql.
set search_path = invstock, public, extensions;

alter table lib_registry_exports add column if not exists superseded_at timestamptz, add column if not exists superseded_reason text,
  add column if not exists superseded_by_proposal text;
alter table lib_registry_exports drop constraint if exists lib_registry_exports_version_key;
create unique index if not exists lib_registry_exports_version_live_key on lib_registry_exports (version) where approval_status <> 'superseded';
alter table lib_registry_proposals add column if not exists superseded_by text, add column if not exists superseded_at timestamptz;
alter table lib_registry_proposals drop constraint if exists lib_registry_proposals_status_check;
alter table lib_registry_proposals add constraint lib_registry_proposals_status_check check (status in ('received', 'built', 'approved', 'dropped', 'superseded'));

-- Các hàm bỏ qua bản 'superseded' (thay đúng từng mốc, kiểm md5 thân hàm trước khi thay).
do $p$
declare
  fx record; d text; k int;
begin
  for fx in select * from (values
    ('invstock.lib_registry_build_export(timestamptz,uuid)', '248c39439f5af2b8122e823ab855fea2', array[
      $a$select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e;$a$,
      $a$select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e where e.approval_status <> 'superseded';$a$,
      $a$select * into prev from lib_registry_exports e where e.version = v - 1;$a$,
      $a$select * into prev from lib_registry_exports e where e.version = v - 1 and e.approval_status <> 'superseded';$a$]),
    ('invstock.lib_registry_build_export_scoped(timestamptz,uuid)', '02b5e8cf082b7da567d43a84eac2fa40', array[
      $a$where e.version = r.version - 1;$a$,
      $a$where e.version = r.version - 1 and e.approval_status <> 'superseded';$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export' and l.after->>'file_name' = r.file_name;$a$]),
    ('invstock.lib_registry_build_export_proposal(text,timestamptz,uuid)', '958642104cad5e1d5258a9fd100578b1', array[
      $a$(select max(e.version) from lib_registry_exports e)$a$,
      $a$(select max(e.version) from lib_registry_exports e where e.approval_status <> 'superseded')$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export' and l.after->>'file_name' = r.file_name;$a$,
      $a$(select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), (select string_agg(x->>'reason', '; ') from jsonb_array_elements(pr.held) x),$a$,
      $a$coalesce((select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), 'không mã nào'), coalesce((select string_agg(x->>'reason', '; ') from jsonb_array_elements(pr.held) x), 'bật đủ mã của đề xuất'),$a$]),
    ('invstock.lib_registry_approve_export(integer,text,uuid,jsonb)', 'f2fe74b466ae855af02999b3afb38e12', array[
      $a$select max(x.version) into latest from invstock.lib_registry_exports x;$a$,
      $a$select max(x.version) into latest from invstock.lib_registry_exports x where x.approval_status <> 'superseded';$a$,
      $a$where x.version = p_version for update;$a$,
      $a$where x.version = p_version and x.approval_status <> 'superseded' for update;$a$]),
    ('invstock.lib_registry_stage_package(jsonb,jsonb,boolean)', 'cd03cba296cf36fb3f4009e606e8f74f', array[
      $a$(select max(version) from lib_registry_exports)$a$,
      $a$(select max(version) from lib_registry_exports where approval_status <> 'superseded')$a$])
  ) t(fn, md, pairs) loop
    d := pg_get_functiondef(fx.fn::regprocedure);
    if md5(d) <> fx.md then raise exception 'reg_36: thân hàm % khác bản đã kiểm, dừng', fx.fn; end if;
    for k in 1 .. array_length(fx.pairs, 1) / 2 loop
      if (length(d) - length(replace(d, fx.pairs[2*k-1], ''))) / length(fx.pairs[2*k-1]) <> 1 then
        raise exception 'reg_36: mốc % của % không đúng 1 chỗ', k, fx.fn; end if;
      d := replace(d, fx.pairs[2*k-1], fx.pairs[2*k]);
    end loop;
    execute d;
  end loop;
end $p$;

do $do$
declare
  ptext constant text := $prop$@@PROPOSAL@@$prop$;
  mtext constant text := $man$@@MANIFEST@@$man$;
  old_sha constant text := 'c8a0d1a8d15190d5477fbfc122383b4d2335a5817aee50453c998af5f0b8bd0a';
  p jsonb; m jsonb; ids text[]; mx jsonb; tr jsonb; rec jsonb; v1 lib_registry_proposals; ex lib_registry_proposals; oldx lib_registry_exports; res record;
  psha text; msha text; founder constant text := 'cmsg_016tfZrLx9ezjKtULUQ4yNeuTMYVynpGE8BvQXBd5kVuBQ';
begin
  psha := encode(digest(convert_to(ptext, 'UTF8'), 'sha256'), 'hex');
  msha := encode(digest(convert_to(mtext, 'UTF8'), 'sha256'), 'hex');
  if psha <> '099d5a41f7691dba936ee6ae13410cc4ed28c91e24f0a7fdb85d591c9254a2e0' then raise exception 'reg_36: JSON đề xuất v002 khác mã băm, HOLD'; end if;
  if msha <> '868b1e7dfdd68c21d08b2aa3201ff665a3d36d3835637834ab01ca8263d4a894' then raise exception 'reg_36: manifest v002 khác mã băm, HOLD'; end if;
  p := ptext::jsonb; m := mtext::jsonb;

  select * into ex from lib_registry_proposals where proposal_id = p->>'proposal_id';
  if found then
    if ex.proposal_sha256 = psha then raise notice 'reg_36: đã nhận cùng mã băm, không làm gì'; return; end if;
    raise exception 'reg_36: cùng mã gói khác mã băm, HOLD';
  end if;

  -- manifest v002
  if m->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL_MANIFEST' or m->>'package_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v002' or (m->>'version')::int <> 2
     or (m->>'target_registry_version')::int <> 6 or m->>'allowed_action' <> 'STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY' or (m->>'approved')::boolean
     or (m->>'activate_on_import')::boolean or (m->>'formula_exec_allowed')::boolean or (m->>'production_import_allowed')::boolean
     or m->'changed_metric_ids' <> '["CORP_BORROWINGS_TOTAL"]'::jsonb then raise exception 'reg_36: manifest v002 sai cấu trúc hoặc cờ, HOLD'; end if;
  if not exists (select 1 from jsonb_array_elements(m->'files') f where f->>'role' = 'PROPOSAL' and f->>'sha256' = psha
                 and (f->>'bytes')::int = octet_length(convert_to(ptext, 'UTF8')) and f->>'file_name' = 'REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json')
     or not exists (select 1 from jsonb_array_elements(m->'files') f where f->>'role' = 'READER' and f->>'file_name' = 'REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.md'
                 and f->>'sha256' = 'c40fa52e1801fe65a4e94a1af8da8aae6346f06b744c8167f2230336c5151596' and (f->>'bytes')::int = 38882) then
    raise exception 'reg_36: manifest không ghi đúng hai tệp v002, HOLD'; end if;
  if m->'predecessor'->>'sha256' <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa' or (m->'predecessor'->>'bytes')::int <> 1596177
     or (m->'predecessor'->>'registry_version')::int <> 5 then raise exception 'reg_36: bản cha trong manifest không phải v005, HOLD'; end if;

  -- đề xuất cha v001: đúng bản đã nhận ở reg_33
  select * into v1 from lib_registry_proposals where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v001';
  if not found or v1.status <> 'built' or v1.export_version <> 6 then raise exception 'reg_36: đề xuất v001 không ở trạng thái đã dựng v006, HOLD'; end if;
  if m->'parent_proposal'->>'package_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v001' or m->'parent_proposal'->>'manifest_sha256' <> v1.manifest_sha256
     or not exists (select 1 from jsonb_array_elements(m->'parent_proposal'->'files') f where f->>'role' = 'PROPOSAL' and f->>'sha256' = v1.proposal_sha256)
     or v1.manifest_sha256 <> '6f876b74b4181e8a23b9567cda60e2c8a1902b32bc6e3ecaebdf798b33841bb4'
     or v1.proposal_sha256 <> 'f1b9696244d0db09dd128297172b152886954512f793eb51aa5e1a16b082d103' then raise exception 'reg_36: đề xuất cha khác bản v001 đã nhận, HOLD'; end if;

  -- nội dung v002
  if p->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL' or p->>'proposal_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v002' or (p->>'proposal_version')::int <> 2
     or (p->>'target_registry_version')::int <> 6 or p->>'approval_status' <> 'PROPOSED_PENDING_FOUNDER' or (p->'policy'->>'approved')::boolean
     or (p->'policy'->>'activate_on_import')::boolean or (p->'policy'->>'formula_exec_allowed')::boolean or p->'entity'->>'entity_id' <> 'ENT_PNJ'
     then raise exception 'reg_36: đề xuất v002 sai cấu trúc hoặc cờ, HOLD'; end if;
  if (p->'predecessor'->>'registry_version')::int <> 5 or p->'predecessor'->>'sha256' <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'
     or (p->'predecessor'->>'bytes')::int <> 1596177 then raise exception 'reg_36: bản cha của đề xuất không phải v005, HOLD'; end if;
  if (select sha256 from lib_registry_exports where version = 5) <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'
     or (select approval_status from lib_registry_exports where version = 5) <> 'approved' then raise exception 'reg_36: v005 trên hệ thống khác bản cha, HOLD'; end if;
  select array_agg(x->>'metric_id' order by x->>'metric_id') into ids from jsonb_array_elements(p->'metrics') x;
  if cardinality(ids) <> 20 or ids is distinct from (select array_agg(v order by v) from jsonb_array_elements_text(p->'proposed_active_ids') v)
     or ids is distinct from (select array_agg(x->>'metric_id' order by x->>'metric_id') from jsonb_array_elements(v1.body->'metrics') x) then
    raise exception 'reg_36: danh sách 20 mã khác v001 hoặc khác proposed_active_ids, HOLD'; end if;
  if exists (select 1 from unnest(ids) i where i like 'BANK%') or jsonb_array_length(p->'new_metric_ids') <> 0 then raise exception 'reg_36: có mã BANK hoặc mã mới, HOLD'; end if;
  if (select count(*) from lib_metric_defs where metric_id = any (ids) and status = 'draft') <> 20 then raise exception 'reg_36: có mã không ở draft, HOLD'; end if;
  if (select status from lib_metric_defs where metric_id = 'CORP_SUB_STAKE') <> 'hold' then raise exception 'reg_36: CORP_SUB_STAKE không còn hold, HOLD'; end if;
  if exists (select 1 from jsonb_array_elements(p->'metrics') a join jsonb_array_elements(v1.body->'metrics') b on a->>'metric_id' = b->>'metric_id'
             where a->>'metric_id' <> 'CORP_BORROWINGS_TOTAL' and a <> b) then raise exception 'reg_36: có mã ngoài CORP_BORROWINGS_TOTAL đổi so với v001, HOLD'; end if;
  select x into mx from jsonb_array_elements(p->'metrics') x where x->>'metric_id' = 'CORP_BORROWINGS_TOTAL';
  tr := mx->'typed_rule'; rec := mx->'missing_policy'->'line_339_reconciliation';
  if tr->>'action' <> 'PROPOSE_RULE' or rec is null or rec->>'applies_only_if' <> 'LINE_NOT_PRINTED' or rec->>'comparison' <> 'EXACT_EQUAL'
     or (rec->>'tolerance')::numeric <> 0 or rec->>'subtotal_line' <> '330' or rec->>'target_line' <> '339'
     or (rec->'on_mismatch_or_incomplete'->>'infer_zero')::boolean or not (rec->'on_mismatch_or_incomplete'->>'retain_verified_321')::boolean
     or (mx->>'formula_exec_allowed')::boolean or (mx->'formula_expr'->>'execution_allowed')::boolean then
    raise exception 'reg_36: quy tắc CORP_BORROWINGS_TOTAL trong v002 khác mô tả, HOLD'; end if;
  if exists (select 1 from lib_metric_rules where metric_id = 'CORP_BORROWINGS_TOTAL') then raise exception 'reg_36: CORP_BORROWINGS_TOTAL đã có quy tắc, dừng'; end if;
  if (select count(*) from lib_metric_rules where cohort = 'PNJ_V006_PROPOSAL' and status = 'staging') <> 5 then raise exception 'reg_36: thiếu 5 quy tắc của v001, dừng'; end if;

  -- bản v006 cũ: chỉ thay khi chưa duyệt
  select * into oldx from lib_registry_exports where version = 6 and approval_status <> 'superseded';
  if not found or oldx.sha256 <> old_sha or oldx.approval_status <> 'for_acceptance' or oldx.body->'proposal'->>'proposal_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v001' then
    raise exception 'reg_36: v006 hiện tại không phải bản c8a0d1a8 chờ duyệt, dừng'; end if;
  update lib_registry_exports set approval_status = 'superseded', superseded_at = now(), superseded_by_proposal = 'REGISTRY_v006_PROPOSAL_PNJ_v002',
    superseded_reason = 'Founder 24/12/2026: dựng lại v006 theo đề xuất v002 (bật đủ 20 mã). Bản này giữ nguyên, không duyệt.'
   where export_id = oldx.export_id;
  update lib_registry_proposals set status = 'superseded', superseded_by = 'REGISTRY_v006_PROPOSAL_PNJ_v002', superseded_at = now()
   where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v001';
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', '6', 'export_superseded', null, jsonb_build_object('sha256', old_sha, 'approval_status', 'for_acceptance', 'file_name', oldx.file_name),
    jsonb_build_object('approval_status', 'superseded', 'by_proposal', 'REGISTRY_v006_PROPOSAL_PNJ_v002', 'founder_ref', founder));

  -- quy tắc thứ 6
  insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency,
    scale_to_base, sign, allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage,
    change_note, hold_only, limits, disposition, formula_reference_only)
  values ('CORP_BORROWINGS_TOTAL', 1, 'PNJ_V006_PROPOSAL', 'staging',
    array(select jsonb_array_elements_text(tr->'scope_allowed')), array(select jsonb_array_elements_text(tr->'allowed_period_types')), '[]'::jsonb,
    jsonb_build_object('xor', '[]'::jsonb, 'optional', '{}'::jsonb) || tr->'dimensions', mx->>'unit', mx->>'currency',
    coalesce((mx->>'unit_scale')::numeric, 1), tr->>'sign', array(select jsonb_array_elements_text(tr->'allowed_nature')),
    mx->>'definition',
    format('%s dòng %s (%s), trang PDF tham chiếu %s; phép đổi %s. Tổng = 321 + 339; dòng 339 vắng chỉ được xác định bằng line_339_reconciliation.',
      mx->'source'->>'form', array_to_string(array(select jsonb_array_elements_text(mx->'source'->'line_codes')), ' và '),
      mx->'source'->>'line_name_vi', mx->'source'->>'pdf_page', mx->>'transformation'),
    concat_ws(' ', mx->>'control', mx->'missing_policy'->>'specific',
      'Đối chiếu dòng 339 (line_339_reconciliation, nguyên văn v002, bỏ reference_case): ' || (rec - 'reference_case')::text),
    'REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json', psha,
    jsonb_build_object((tr->'allowed_nature'->>0), tr->'dimensions'->'required'->'measurement_basis'->'allowed'),
    coalesce((tr->>'calculated_requires_lineage')::boolean, false),
    'Đề xuất v006 PNJ bản 2 (Research 23/12/2026); lập theo lệnh Founder 24/12/2026 mục 2. PROPOSED_STAGING_RULE. Công thức không chạy trong Registry.',
    false, '{}'::jsonb, 'PROPOSED_STAGING_RULE', mx->'formula_expr'->>'expression_text');

  insert into lib_registry_proposals (proposal_id, proposal_sha256, manifest_sha256, source_file_name, parent_version, parent_sha256, target_version,
    body_text, body, manifest, activate_ids, held, rules_added, authorized_by)
  values (p->>'proposal_id', psha, msha, 'REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json', 5, p->'predecessor'->>'sha256', 6, ptext, p, m, ids, '[]'::jsonb,
    array['CORP_BORROWINGS_TOTAL@v1'],
    jsonb_build_object('by', 'Founder', 'at', '2026-12-24T00:42:52Z', 'message_ref', founder, 'parent_proposal', 'REGISTRY_v006_PROPOSAL_PNJ_v001',
      'inherited_rules', (select to_jsonb(array_agg(metric_id || '@v' || rule_version order by metric_id)) from lib_metric_rules where cohort = 'PNJ_V006_PROPOSAL' and metric_id <> 'CORP_BORROWINGS_TOTAL'),
      'text', 'Bổ sung bước 9 mục 1-2: dựng lại v006 theo v002, bật đủ 20 mã gồm CORP_BORROWINGS_TOTAL; thêm quy tắc thứ 6 theo line_339_reconciliation; bản c8a0d1a8 đánh dấu đã thay, không xóa.'));

  insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_sha256, status, registry_version, counts, reasons, body)
  values ('RECEIPT_REG_V006_PROPOSAL_PNJ_v002_20261224_ACCEPTED', 'REGISTRY_v006_PROPOSAL_PNJ_v002', 'REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json', psha,
    'accepted', 6, jsonb_build_object('metrics', 20, 'activate_on_approval', 20, 'held_draft', 0, 'rules_added', 1, 'rules_inherited_from_v001', 5, 'rules_referenced', 14),
    jsonb_build_array('Nhận đề xuất bản 2 chờ Founder duyệt (STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY); thay đề xuất v001.',
      'Bản v006 dựng theo v001 (sha c8a0d1a8…bd0a) chuyển superseded, giữ nguyên.'),
    jsonb_build_object('manifest_sha256', msha, 'parent', jsonb_build_object('version', 5, 'sha256', p->'predecessor'->>'sha256'),
      'parent_proposal', jsonb_build_object('proposal_id', 'REGISTRY_v006_PROPOSAL_PNJ_v001', 'proposal_sha256', v1.proposal_sha256, 'manifest_sha256', v1.manifest_sha256),
      'superseded_export', jsonb_build_object('version', 6, 'sha256', old_sha), 'rules_added', jsonb_build_array('CORP_BORROWINGS_TOTAL@v1')));

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('receipt', 'REGISTRY_v006_PROPOSAL_PNJ_v002', 'proposal_intake', null, jsonb_build_object('superseded_proposal', 'REGISTRY_v006_PROPOSAL_PNJ_v001'),
    jsonb_build_object('proposal_sha256', psha, 'manifest_sha256', msha, 'activate_ids', to_jsonb(ids), 'rules_added', jsonb_build_array('CORP_BORROWINGS_TOTAL@v1')));

  select * into res from lib_registry_build_export_proposal('REGISTRY_v006_PROPOSAL_PNJ_v002', now(), null) limit 1;
  if res.version <> 6 then raise exception 'reg_36: bản dựng không phải v006'; end if;
  if res.file_name = oldx.file_name then raise exception 'reg_36: tên tệp v006 mới trùng bản cũ, dừng'; end if;
  if (select count(*) from lib_registry_exports where version = 6 and approval_status = 'for_acceptance') <> 1 then raise exception 'reg_36: không đúng một v006 chờ duyệt'; end if;
end $do$;
