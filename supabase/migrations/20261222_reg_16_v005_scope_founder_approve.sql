-- reg_16 (22/12/2026, lệnh Founder mục A1 + A2).
-- A1: bản Registry có khối import_scope ghi rõ phạm vi nhập: chỉ mã active (35 mã ngân hàng) cùng quy tắc kiểm hiện hành;
--     mã draft/hold liệt kê là chưa nhập được. Bản dựng bằng lib_registry_build_export như cũ, rồi thêm import_scope vào
--     body và tính lại sha256 trên đúng chuỗi body::text trong cùng giao dịch (không ai thấy bản trung gian).
-- A2: chỉ Founder duyệt được bản phát hành: lib_registry_approve_export kiểm tài khoản trong lib_founders, đúng sha256,
--     đúng trạng thái for_acceptance; ghi lib_registry_log kèm số chỉ tiêu, mã băm và khác biệt đã hiện cho Founder.
--     Website không tự gọi hàm này.

create or replace function invstock.lib_registry_import_scope()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'kind', 'INVSTOCK_REGISTRY_IMPORT_SCOPE',
    'rule', 'Chỉ mã trong importable được nhập khi bản này được Founder duyệt; mỗi quan sát vẫn phải qua quy tắc kiểm ghi kèm (metric_id@rule_version). Mã trong not_importable giữ nguyên trạng thái, chưa nhập được.',
    'importable', (select coalesce(jsonb_agg(jsonb_build_object(
        'metric_id', m.metric_id, 'sector', m.sector, 'name_vi', m.name_vi,
        'rule', (select r.metric_id || '@v' || r.rule_version from invstock.lib_metric_rules r
                  where r.metric_id = m.metric_id and r.status <> 'retired' order by r.rule_version desc limit 1),
        'rule_status', (select r.status from invstock.lib_metric_rules r where r.metric_id = m.metric_id and r.status <> 'retired' order by r.rule_version desc limit 1),
        'hold_only', coalesce((select r.hold_only from invstock.lib_metric_rules r where r.metric_id = m.metric_id and r.status <> 'retired' order by r.rule_version desc limit 1), false))
        order by m.metric_id), '[]'::jsonb)
       from invstock.lib_metric_defs m where m.status = 'active'),
    'not_importable', jsonb_build_object(
      'draft', (select coalesce(jsonb_agg(m.metric_id order by m.metric_id), '[]'::jsonb) from invstock.lib_metric_defs m where m.status = 'draft'),
      'hold', (select coalesce(jsonb_agg(m.metric_id order by m.metric_id), '[]'::jsonb) from invstock.lib_metric_defs m where m.status = 'hold'),
      'other', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', m.metric_id, 'status', m.status) order by m.metric_id), '[]'::jsonb)
                  from invstock.lib_metric_defs m where m.status not in ('active', 'draft', 'hold'))),
    'importable_without_rule', (select coalesce(jsonb_agg(m.metric_id order by m.metric_id), '[]'::jsonb) from invstock.lib_metric_defs m
       where m.status = 'active' and not exists (select 1 from invstock.lib_metric_rules r where r.metric_id = m.metric_id and r.status <> 'retired')),
    'counts', jsonb_build_object(
      'importable', (select count(*) from invstock.lib_metric_defs where status = 'active'),
      'draft', (select count(*) from invstock.lib_metric_defs where status = 'draft'),
      'hold', (select count(*) from invstock.lib_metric_defs where status = 'hold'),
      'total', (select count(*) from invstock.lib_metric_defs)));
$$;
revoke all on function invstock.lib_registry_import_scope() from public, anon, authenticated;
grant execute on function invstock.lib_registry_import_scope() to service_role;

create or replace function invstock.lib_registry_build_export_scoped(p_effective_at timestamptz, p_actor uuid)
returns table(export_id bigint, version integer, sha256 text, bytes integer, file_name text)
language plpgsql security definer set search_path = '' as $$
declare r record; sc jsonb; b jsonb; t text; h text; n int; prev jsonb; man jsonb; act text;
begin
  select * into r from invstock.lib_registry_build_export(p_effective_at, p_actor) x limit 1;
  sc := invstock.lib_registry_import_scope();
  if jsonb_array_length(sc->'importable_without_rule') > 0 then raise exception 'reg16: active metric without rule %', sc->'importable_without_rule'; end if;
  act := format('Bản này cho nhập đúng %s mã active (ngân hàng) theo quy tắc kiểm ghi trong import_scope; %s mã draft và %s mã hold chưa nhập được. Chỉ có hiệu lực khi Founder duyệt đúng sha256 trong Admin.',
                sc->'counts'->>'importable', sc->'counts'->>'draft', sc->'counts'->>'hold');
  select e.body into b from invstock.lib_registry_exports e where e.export_id = r.export_id;
  b := b || jsonb_build_object('import_scope', sc, 'activation', act);
  t := b::text; h := encode(extensions.digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'); n := octet_length(convert_to(t, 'UTF8'));
  select e.body->'import_scope' into prev from invstock.lib_registry_exports e where e.version = r.version - 1;
  select e.manifest into man from invstock.lib_registry_exports e where e.export_id = r.export_id;
  man := man || jsonb_build_object('sha256', h, 'bytes', n, 'activation', act,
    'import_scope_summary', sc->'counts',
    'diff', coalesce(man->'diff', '{}'::jsonb) || jsonb_build_object('import_scope',
      case when prev is null then jsonb_build_object('added', true, 'note', 'Bản trước không có import_scope; mọi mã active trước đây chỉ được nêu trong rules, không có danh sách nhập kèm quy tắc.')
           else jsonb_build_object('added', false) end));
  -- Trigger lib_registry_queue_manifest đã xếp manifest trung gian vào outbox khi insert: bỏ dòng chưa đẩy đó rồi để trigger xếp lại bản cuối.
  delete from invstock.lib_registry_outbox o where o.file_name = regexp_replace(r.file_name, '\.json$', '') || '_RELEASE_MANIFEST.json' and o.uploaded_at is null;
  update invstock.lib_registry_exports e set body = b, body_text = t, sha256 = h, bytes = n, manifest = man where e.export_id = r.export_id;
  update invstock.lib_registry_log l set after = l.after || jsonb_build_object('sha256', h, 'import_scope', sc->'counts', 'built_by', 'lib_registry_build_export_scoped')
   where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';
  return query select r.export_id, r.version, h, n, r.file_name;
end $$;
revoke all on function invstock.lib_registry_build_export_scoped(timestamptz, uuid) from public, anon, authenticated;
grant execute on function invstock.lib_registry_build_export_scoped(timestamptz, uuid) to service_role;

create or replace function invstock.lib_registry_approve_export(p_version int, p_sha256 text, p_actor uuid, p_shown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e record;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  select * into e from invstock.lib_registry_exports x where x.version = p_version for update;
  if not found then raise exception 'export_not_found'; end if;
  if e.approval_status <> 'for_acceptance' then raise exception 'export_not_pending'; end if;
  if p_sha256 is distinct from e.sha256 then raise exception 'sha256_mismatch'; end if;
  if e.body_text is null or encode(extensions.digest(convert_to(e.body_text, 'UTF8'), 'sha256'), 'hex') <> e.sha256 then raise exception 'stored_text_sha_mismatch'; end if;
  update invstock.lib_registry_exports x set approval_status = 'approved', approved_by = p_actor, approved_at = now() where x.export_id = e.export_id;
  insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', p_version::text, 'approve', p_actor, jsonb_build_object('approval_status', 'for_acceptance'),
          jsonb_build_object('approval_status', 'approved', 'sha256', e.sha256, 'file_name', e.file_name, 'shown_to_founder', p_shown));
  return jsonb_build_object('version', p_version, 'sha256', e.sha256, 'approval_status', 'approved');
end $$;
revoke all on function invstock.lib_registry_approve_export(int, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_registry_approve_export(int, text, uuid, jsonb) to service_role;
