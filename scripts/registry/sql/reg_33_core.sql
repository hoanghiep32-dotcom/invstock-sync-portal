-- reg_33 (23/12/2026, lệnh Founder bước 9 mục 1-2, tin cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ).
-- Sinh bởi scripts/registry/gen_reg33_v006_pnj.py (khung: scripts/registry/sql/reg_33_core.sql). Nhúng nguyên văn
-- REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json (SHA-256 f1b96962…d103) và manifest (6f876b74…1bb4) từ Cloud 2/00_DATA_INTERFACE.
-- 1) Kiểm gói: mã băm theo manifest, cấu trúc, bản cha v005 (6d99f13b…57aa, đã duyệt, là bản mới nhất), 20 mã có trong v005 ở trạng thái draft,
--    không có mã BANK, CORP_SUB_STAKE vẫn hold. Nhận lại cùng mã băm thì không làm gì; cùng mã gói khác mã băm thì dừng.
-- 2) Bảng lib_registry_proposals giữ đề xuất (nguyên văn, mã băm) và danh sách bật khi Founder duyệt: 19 mã.
--    CORP_BORROWINGS_TOTAL không bật, giữ nháp, lý do "chờ Research sửa quy tắc dòng 339". Không nhận ánh xạ cũ, không đổi mã BANK.
-- 3) Quy tắc nhập v1 (staging) cho 5 mã đề xuất quy tắc mới, lấy đúng typed_rule trong đề xuất: CORP_GROSS_MARGIN (số tính, lưu công thức
--    tham chiếu, không chạy), CORP_INVENTORY_GROSS, CORP_INVENTORY_ALLOWANCE, CORP_SHORT_TERM_BORROWINGS, CORP_DIVIDENDS_PAID_CASH.
--    14 mã còn lại dùng quy tắc staging v1 sẵn có của v005, không đổi.
-- 4) Dựng bản Registry v006 (for_acceptance) bằng lib_registry_build_export_proposal: như bản dựng có import_scope, cộng 19 mã vào importable
--    (cổng nhập của lô chỉ đọc bản đã duyệt mới nhất, nên chưa mở cho tới khi Founder duyệt), thêm khối proposal. Trạng thái mã trong
--    lib_metric_defs giữ draft; khi Founder duyệt đúng sha256 v006 thì lib_registry_approve_export đổi đúng 19 mã sang active trong cùng giao dịch.
-- Không duyệt, không bật chạy công thức, không ghi kho chính. Quay lại: 20261223_reg_33_registry_v006_pnj_proposal_down.sql.
set search_path = invstock, public, extensions;

create table if not exists lib_registry_proposals (
  proposal_id text primary key,
  proposal_sha256 text not null check (proposal_sha256 ~ '^[0-9a-f]{64}$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  source_file_name text not null,
  parent_version int not null,
  parent_sha256 text not null,
  target_version int not null,
  body_text text not null,
  body jsonb not null,
  manifest jsonb not null,
  activate_ids text[] not null,
  held jsonb not null default '[]'::jsonb,
  rules_added text[] not null default '{}',
  status text not null default 'received' check (status in ('received', 'built', 'approved', 'dropped')),
  export_version int,
  authorized_by jsonb not null,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);
alter table lib_registry_proposals enable row level security;
revoke all on lib_registry_proposals from public, anon, authenticated;
grant select, insert, update on lib_registry_proposals to service_role;

-- Dựng bản Registry từ một đề xuất đã nhận: bản dựng có import_scope + 19 mã chờ bật + khối proposal; sha256 tính lại trên đúng body::text.
create or replace function lib_registry_build_export_proposal(p_proposal text, p_effective_at timestamptz, p_actor uuid)
returns table(export_id bigint, version integer, sha256 text, bytes integer, file_name text)
language plpgsql security definer set search_path = invstock, public, extensions as $f$
declare pr lib_registry_proposals; r record; b jsonb; sc jsonb; add jsonb; t text; h text; n int; man jsonb; act text; pblock jsonb;
begin
  select * into pr from lib_registry_proposals where proposal_id = p_proposal for update;
  if not found then raise exception 'proposal_not_found'; end if;
  if pr.status <> 'received' then raise exception 'proposal_not_received:%', pr.status; end if;
  if (select max(e.version) from lib_registry_exports e) <> pr.parent_version then raise exception 'parent_not_latest'; end if;
  if (select e.sha256 from lib_registry_exports e where e.version = pr.parent_version and e.approval_status = 'approved') is distinct from pr.parent_sha256 then
    raise exception 'parent_sha_or_approval_mismatch'; end if;
  if exists (select 1 from lib_metric_defs d where d.metric_id = any (pr.activate_ids) and d.status <> 'draft') then raise exception 'activate_ids_not_draft'; end if;
  if exists (select 1 from unnest(pr.activate_ids) m where not exists (select 1 from lib_metric_rules x where x.metric_id = m and x.status <> 'retired')) then
    raise exception 'activate_ids_without_rule'; end if;

  select * into r from lib_registry_build_export_scoped(p_effective_at, p_actor) x limit 1;
  if r.version <> pr.target_version then raise exception 'target_version_mismatch:%', r.version; end if;
  select e.body, e.manifest into b, man from lib_registry_exports e where e.export_id = r.export_id;
  sc := b->'import_scope';
  select jsonb_agg(jsonb_build_object('metric_id', d.metric_id, 'sector', d.sector, 'name_vi', d.name_vi,
           'rule', (select x.metric_id || '@v' || x.rule_version from lib_metric_rules x where x.metric_id = d.metric_id and x.status <> 'retired' order by x.rule_version desc limit 1),
           'rule_status', (select x.status from lib_metric_rules x where x.metric_id = d.metric_id and x.status <> 'retired' order by x.rule_version desc limit 1),
           'hold_only', coalesce((select x.hold_only from lib_metric_rules x where x.metric_id = d.metric_id and x.status <> 'retired' order by x.rule_version desc limit 1), false),
           'via_proposal', pr.proposal_id, 'status_in_defs', d.status, 'becomes_active_on_approval', true) order by d.metric_id)
    into add from lib_metric_defs d where d.metric_id = any (pr.activate_ids);
  sc := jsonb_set(sc, '{importable}', (select jsonb_agg(x order by x->>'metric_id') from jsonb_array_elements((sc->'importable') || add) x));
  sc := jsonb_set(sc, '{not_importable,draft}', (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_array_elements_text(sc->'not_importable'->'draft') x where not (x = any (pr.activate_ids))));
  sc := jsonb_set(sc, '{counts}', (sc->'counts') || jsonb_build_object(
          'importable', (sc->'counts'->>'importable')::int + cardinality(pr.activate_ids),
          'draft', (sc->'counts'->>'draft')::int - cardinality(pr.activate_ids),
          'importable_active_now', (sc->'counts'->>'importable')::int,
          'importable_on_approval_via_proposal', cardinality(pr.activate_ids)));
  sc := sc || jsonb_build_object('rule', 'Chỉ mã trong importable được nhập khi bản này được Founder duyệt; mỗi quan sát vẫn phải qua quy tắc kiểm ghi kèm (metric_id@rule_version). Mã có via_proposal đang draft và chỉ đổi sang active khi Founder duyệt đúng sha256 bản này. Mã trong not_importable giữ nguyên trạng thái, chưa nhập được.');
  pblock := jsonb_build_object('proposal_id', pr.proposal_id, 'source_file_name', pr.source_file_name, 'proposal_sha256', pr.proposal_sha256,
    'manifest_sha256', pr.manifest_sha256, 'parent', jsonb_build_object('version', pr.parent_version, 'sha256', pr.parent_sha256),
    'activate_on_founder_approval', to_jsonb(pr.activate_ids), 'held_draft', pr.held, 'rules_added', to_jsonb(pr.rules_added),
    'unchanged', jsonb_build_array('BANK_*', 'aliases', 'relations', 'preferred', 'FV', 'MOS', 'scorecard', 'Risk Gate', 'CORP_SUB_STAKE (hold)'),
    'formula_exec_allowed', false, 'authorized_by', pr.authorized_by);
  act := format('Bản này giữ %s mã active hiện có (ngân hàng) và bật thêm %s mã CORP theo đề xuất %s khi Founder duyệt đúng sha256 trong Admin; %s giữ nháp (%s). Công thức không chạy. %s mã draft khác và %s mã hold chưa nhập được.',
    sc->'counts'->>'importable_active_now', cardinality(pr.activate_ids), pr.proposal_id,
    (select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), (select string_agg(x->>'reason', '; ') from jsonb_array_elements(pr.held) x),
    sc->'counts'->>'draft', sc->'counts'->>'hold');
  b := b || jsonb_build_object('import_scope', sc, 'activation', act, 'proposal', pblock);
  t := b::text; h := encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'); n := octet_length(convert_to(t, 'UTF8'));
  man := man || jsonb_build_object('sha256', h, 'bytes', n, 'activation', act, 'import_scope_summary', sc->'counts', 'proposal', pblock,
    'diff', coalesce(man->'diff', '{}'::jsonb) || jsonb_build_object('import_scope', jsonb_build_object('added', false,
      'importable_added_on_approval', to_jsonb(pr.activate_ids), 'held_draft', pr.held)));
  delete from lib_registry_outbox o where o.file_name = regexp_replace(r.file_name, '\.json$', '') || '_RELEASE_MANIFEST.json' and o.uploaded_at is null;
  update lib_registry_exports e set body = b, body_text = t, sha256 = h, bytes = n, manifest = man where e.export_id = r.export_id;
  update lib_registry_log l set after = l.after || jsonb_build_object('sha256', h, 'import_scope', sc->'counts', 'built_by', 'lib_registry_build_export_proposal', 'proposal', pr.proposal_id)
   where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';
  update lib_registry_proposals set status = 'built', export_version = r.version where proposal_id = pr.proposal_id;
  return query select r.export_id, r.version, h, n, r.file_name;
end $f$;
revoke all on function lib_registry_build_export_proposal(text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function lib_registry_build_export_proposal(text, timestamptz, uuid) to service_role;

-- Duyệt bản phát hành (giữ nguyên kiểm tra reg_16/reg_18). Nếu bản được dựng từ đề xuất: đổi đúng các mã chờ bật từ draft sang active trong cùng giao dịch.
create or replace function lib_registry_approve_export(p_version int, p_sha256 text, p_actor uuid, p_shown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare e record; latest int; pr record; n int := 0;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  select max(x.version) into latest from invstock.lib_registry_exports x;
  if p_version is distinct from latest then raise exception 'not_latest'; end if;
  select * into e from invstock.lib_registry_exports x where x.version = p_version for update;
  if not found then raise exception 'export_not_found'; end if;
  if e.approval_status <> 'for_acceptance' then raise exception 'export_not_pending'; end if;
  if p_sha256 is distinct from e.sha256 then raise exception 'sha256_mismatch'; end if;
  if e.body_text is null or encode(extensions.digest(convert_to(e.body_text, 'UTF8'), 'sha256'), 'hex') <> e.sha256 then raise exception 'stored_text_sha_mismatch'; end if;
  update invstock.lib_registry_exports x set approval_status = 'approved', approved_by = p_actor, approved_at = now() where x.export_id = e.export_id;
  select * into pr from invstock.lib_registry_proposals p where p.export_version = p_version and p.status = 'built' for update;
  if found then
    if (e.body->'proposal'->>'proposal_sha256') is distinct from pr.proposal_sha256 then raise exception 'proposal_block_mismatch'; end if;
    update invstock.lib_metric_defs d set status = 'active', updated_at = now() where d.metric_id = any (pr.activate_ids) and d.status = 'draft';
    get diagnostics n = row_count;
    if n <> cardinality(pr.activate_ids) then raise exception 'proposal_activation_count:%/%', n, cardinality(pr.activate_ids); end if;
    update invstock.lib_registry_proposals p set status = 'approved', approved_at = now() where p.proposal_id = pr.proposal_id;
    insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
    values ('metric', pr.proposal_id, 'activate_via_proposal', p_actor, jsonb_build_object('status', 'draft', 'metrics', to_jsonb(pr.activate_ids)),
            jsonb_build_object('status', 'active', 'export_version', p_version, 'sha256', e.sha256, 'held_draft', pr.held));
  end if;
  insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', p_version::text, 'approve', p_actor, jsonb_build_object('approval_status', 'for_acceptance'),
          jsonb_build_object('approval_status', 'approved', 'sha256', e.sha256, 'file_name', e.file_name, 'shown_to_founder', p_shown, 'activated_via_proposal', n));
  return jsonb_build_object('version', p_version, 'sha256', e.sha256, 'approval_status', 'approved', 'activated', n);
end $f$;
revoke all on function lib_registry_approve_export(int, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function lib_registry_approve_export(int, text, uuid, jsonb) to service_role;

do $do$
declare
  ptext constant text := $prop$@@PROPOSAL@@$prop$;
  mtext constant text := $man$@@MANIFEST@@$man$;
  p jsonb; m jsonb; ids text[]; act text[]; held jsonb; rules text[] := '{}'; mx jsonb; tr jsonb; mid text; res record; ex lib_registry_proposals;
  psha text; msha text;
begin
  psha := encode(digest(convert_to(ptext, 'UTF8'), 'sha256'), 'hex');
  msha := encode(digest(convert_to(mtext, 'UTF8'), 'sha256'), 'hex');
  if psha <> 'f1b9696244d0db09dd128297172b152886954512f793eb51aa5e1a16b082d103' then raise exception 'reg_33: JSON đề xuất khác mã băm, HOLD'; end if;
  if msha <> '6f876b74b4181e8a23b9567cda60e2c8a1902b32bc6e3ecaebdf798b33841bb4' then raise exception 'reg_33: manifest khác mã băm, HOLD'; end if;
  p := ptext::jsonb; m := mtext::jsonb;

  select * into ex from lib_registry_proposals where proposal_id = p->>'proposal_id';
  if found then
    if ex.proposal_sha256 = psha then raise notice 'reg_33: đã nhận cùng mã băm, không làm gì'; return; end if;
    raise exception 'reg_33: cùng mã gói khác mã băm, HOLD';
  end if;

  -- manifest
  if m->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL_MANIFEST' or m->>'package_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v001' or (m->>'target_registry_version')::int <> 6
     or m->>'allowed_action' <> 'STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY' or (m->>'approved')::boolean or (m->>'activate_on_import')::boolean
     or (m->>'formula_exec_allowed')::boolean or (m->>'production_import_allowed')::boolean then raise exception 'reg_33: manifest sai cấu trúc hoặc cờ, HOLD'; end if;
  if not exists (select 1 from jsonb_array_elements(m->'files') f where f->>'role' = 'PROPOSAL' and f->>'sha256' = psha
                 and (f->>'bytes')::int = octet_length(convert_to(ptext, 'UTF8')) and f->>'file_name' = 'REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json') then
    raise exception 'reg_33: manifest không ghi đúng tệp đề xuất, HOLD'; end if;
  if m->'predecessor'->>'sha256' <> p->'predecessor'->>'sha256' then raise exception 'reg_33: bản cha trong manifest và đề xuất khác nhau, HOLD'; end if;

  -- đề xuất
  if p->>'kind' <> 'INVSTOCK_METRIC_REGISTRY_PROPOSAL' or p->>'proposal_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v001' or (p->>'target_registry_version')::int <> 6
     or p->>'approval_status' <> 'PROPOSED_PENDING_FOUNDER' or (p->'policy'->>'approved')::boolean or (p->'policy'->>'activate_on_import')::boolean
     or (p->'policy'->>'formula_exec_allowed')::boolean or p->'entity'->>'entity_id' <> 'ENT_PNJ' then raise exception 'reg_33: đề xuất sai cấu trúc hoặc cờ, HOLD'; end if;
  if (p->'predecessor'->>'registry_version')::int <> 5 or p->'predecessor'->>'sha256' <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'
     or (p->'predecessor'->>'bytes')::int <> 1596177 then raise exception 'reg_33: bản cha không phải v005, HOLD'; end if;
  if (select max(version) from lib_registry_exports) <> 5
     or (select sha256 from lib_registry_exports where version = 5) <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'
     or (select bytes from lib_registry_exports where version = 5) <> 1596177
     or (select approval_status from lib_registry_exports where version = 5) <> 'approved' then raise exception 'reg_33: v005 trên hệ thống khác bản cha hoặc không còn là bản mới nhất, HOLD'; end if;
  select array_agg(x->>'metric_id' order by x->>'metric_id') into ids from jsonb_array_elements(p->'metrics') x;
  if cardinality(ids) <> 20 or ids is distinct from (select array_agg(v order by v) from jsonb_array_elements_text(p->'proposed_active_ids') v) then
    raise exception 'reg_33: metrics và proposed_active_ids không khớp 20 mã, HOLD'; end if;
  if exists (select 1 from unnest(ids) i where i like 'BANK%') then raise exception 'reg_33: đề xuất có mã BANK, HOLD'; end if;
  if (select count(*) from lib_metric_defs where metric_id = any (ids) and status = 'draft') <> 20 then raise exception 'reg_33: có mã không tồn tại hoặc không ở draft, HOLD'; end if;
  if jsonb_array_length(p->'new_metric_ids') <> 0 then raise exception 'reg_33: đề xuất có mã mới, HOLD'; end if;
  if (select status from lib_metric_defs where metric_id = 'CORP_SUB_STAKE') <> 'hold' then raise exception 'reg_33: CORP_SUB_STAKE không còn hold, HOLD'; end if;

  -- Lệnh Founder: bật 19 mã, CORP_BORROWINGS_TOTAL giữ nháp.
  act := array_remove(ids, 'CORP_BORROWINGS_TOTAL');
  held := jsonb_build_array(jsonb_build_object('metric_id', 'CORP_BORROWINGS_TOTAL', 'keep_status', 'draft', 'reason', 'chờ Research sửa quy tắc dòng 339',
    'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ'));

  -- Quy tắc mới đúng theo đề xuất (typed_rule.action = PROPOSE_RULE), trừ mã giữ nháp.
  for mx in select * from jsonb_array_elements(p->'metrics') loop
    mid := mx->>'metric_id'; tr := mx->'typed_rule';
    if tr->>'action' = 'REFERENCE_STAGING_RULE' then
      if not exists (select 1 from lib_metric_rules where metric_id = mid and rule_version = (tr->>'parent_rule_version')::int and status = 'staging') then
        raise exception 'reg_33: % tham chiếu quy tắc v% không có, HOLD', mid, tr->>'parent_rule_version'; end if;
      continue;
    end if;
    if tr->>'action' <> 'PROPOSE_RULE' then raise exception 'reg_33: % action lạ %', mid, tr->>'action'; end if;
    if mid = 'CORP_BORROWINGS_TOTAL' then continue; end if;
    if exists (select 1 from lib_metric_rules where metric_id = mid) then raise exception 'reg_33: % đã có quy tắc, dừng', mid; end if;
    insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency,
      scale_to_base, sign, allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage,
      change_note, hold_only, limits, disposition, formula_reference_only)
    values (mid, 1, 'PNJ_V006_PROPOSAL', 'staging',
      array(select jsonb_array_elements_text(tr->'scope_allowed')), array(select jsonb_array_elements_text(tr->'allowed_period_types')), '[]'::jsonb,
      jsonb_build_object('xor', '[]'::jsonb, 'optional', '{}'::jsonb) || tr->'dimensions', mx->>'unit', case when mx->>'unit' = '%' then null else mx->>'currency' end,
      coalesce((mx->>'unit_scale')::numeric, 1), tr->>'sign', array(select jsonb_array_elements_text(tr->'allowed_nature')),
      mx->>'definition',
      format('%s dòng %s (%s), trang PDF tham chiếu %s; phép đổi %s.', mx->'source'->>'form', array_to_string(array(select jsonb_array_elements_text(mx->'source'->'line_codes')), ' và '),
             mx->'source'->>'line_name_vi', mx->'source'->>'pdf_page', mx->>'transformation'),
      concat_ws(' ', mx->>'control', mx->'missing_policy'->>'specific'),
      'REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json', psha,
      jsonb_build_object((tr->'allowed_nature'->>0), tr->'dimensions'->'required'->'measurement_basis'->'allowed'),
      coalesce((tr->>'calculated_requires_lineage')::boolean, false),
      'Đề xuất v006 PNJ (Research 23/12/2026); lập theo lệnh Founder bước 9 mục 2. PROPOSED_STAGING_RULE.', false, '{}'::jsonb, 'PROPOSED_STAGING_RULE',
      mx->'formula_expr'->>'expression_text');
    rules := rules || (mid || '@v1');
  end loop;
  if cardinality(rules) <> 5 then raise exception 'reg_33: số quy tắc mới % khác 5', cardinality(rules); end if;

  insert into lib_registry_proposals (proposal_id, proposal_sha256, manifest_sha256, source_file_name, parent_version, parent_sha256, target_version,
    body_text, body, manifest, activate_ids, held, rules_added, authorized_by)
  values (p->>'proposal_id', psha, msha, 'REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json', 5, p->'predecessor'->>'sha256', 6, ptext, p, m, act, held, rules,
    jsonb_build_object('by', 'Founder', 'at', '2026-12-23T15:33:49Z', 'message_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeu3i4T43yZWLZmKXKevGR4BZ',
      'text', 'Lệnh bước 9 mục 1-2: nhập đề xuất thành bản Registry v006 chờ Founder duyệt; chỉ bật 19 mã, CORP_BORROWINGS_TOTAL giữ nháp; lập quy tắc nhập cho 5 mã mới.'));

  insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_sha256, status, registry_version, counts, reasons, body)
  values ('RECEIPT_REG_V006_PROPOSAL_PNJ_v001_20261223_ACCEPTED', 'REGISTRY_v006_PROPOSAL_PNJ_v001', 'REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json', psha,
    'accepted', 6, jsonb_build_object('metrics', 20, 'activate_on_approval', cardinality(act), 'held_draft', 1, 'rules_added', 5, 'rules_referenced', 14),
    jsonb_build_array('Nhận đề xuất chờ Founder duyệt (STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY).', 'CORP_BORROWINGS_TOTAL giữ nháp: chờ Research sửa quy tắc dòng 339 (lệnh Founder).'),
    jsonb_build_object('manifest_sha256', msha, 'parent', jsonb_build_object('version', 5, 'sha256', p->'predecessor'->>'sha256'), 'rules_added', to_jsonb(rules)));

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('receipt', 'REGISTRY_v006_PROPOSAL_PNJ_v001', 'proposal_intake', null, null,
    jsonb_build_object('proposal_sha256', psha, 'manifest_sha256', msha, 'activate_ids', to_jsonb(act), 'held', held, 'rules_added', to_jsonb(rules)));

  select * into res from lib_registry_build_export_proposal('REGISTRY_v006_PROPOSAL_PNJ_v001', now(), null) limit 1;
  if res.version <> 6 then raise exception 'reg_33: bản dựng không phải v006'; end if;
end $do$;
