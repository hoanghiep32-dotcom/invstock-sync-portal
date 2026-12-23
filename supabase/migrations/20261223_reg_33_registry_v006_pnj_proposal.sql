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
  ptext constant text := $prop${
  "kind": "INVSTOCK_METRIC_REGISTRY_PROPOSAL",
  "proposal_id": "REGISTRY_v006_PROPOSAL_PNJ_v001",
  "proposal_version": 1,
  "target_registry_version": 6,
  "as_of_vn": "2026-12-23",
  "predecessor": {
    "file_name": "METRIC_REGISTRY_v005_2026-12-22.json",
    "bytes": 1596177,
    "sha256": "6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa",
    "registry_version": 5,
    "approval_status": "for_acceptance",
    "path": "04_SYNC_REPORTS/METRIC_REGISTRY_v005_2026-12-22.json"
  },
  "approval_status": "PROPOSED_PENDING_FOUNDER",
  "policy": {
    "ready_for_proposal_intake": true,
    "founder_approval_required": true,
    "approved": false,
    "activate_on_import": false,
    "production_import_allowed": false,
    "formula_exec_allowed": false,
    "publication_allowed": false,
    "allowed_action": "STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY",
    "on_unknown_schema_or_parent_mismatch": "HOLD",
    "on_duplicate_same_hash": "NO_OP",
    "on_same_version_different_hash": "HOLD"
  },
  "entity": {
    "ticker": "PNJ",
    "exchange": "HOSE",
    "entity_id": "ENT_PNJ",
    "scope": "consolidated"
  },
  "counts": {
    "CORP": {
      "draft": 101,
      "machine": 63,
      "research": 24,
      "event": 14,
      "propose_active": 20
    },
    "JEWELRY": {
      "draft": 10,
      "machine": 2,
      "research": 6,
      "event": 2,
      "propose_active": 0
    },
    "RETAIL": {
      "draft": 2,
      "machine": 1,
      "research": 1,
      "event": 0,
      "propose_active": 0
    }
  },
  "unchanged_hold": [
    "CORP_SUB_STAKE"
  ],
  "new_metric_ids": [],
  "proposed_active_ids": [
    "CORP_REVENUE_NET",
    "CORP_GROSS_PROFIT",
    "CORP_GROSS_MARGIN",
    "CORP_PBT",
    "CORP_NPAT_TOTAL",
    "CORP_NPAT_PARENT",
    "CORP_EPS_BASIC",
    "CORP_ASSETS",
    "CORP_EQUITY_TOTAL",
    "CORP_CASH_EQUIVALENTS",
    "CORP_INVENTORY_GROSS",
    "CORP_INVENTORY_ALLOWANCE",
    "CORP_INVENTORY_NET",
    "CORP_SHORT_TERM_BORROWINGS",
    "CORP_BORROWINGS_TOTAL",
    "CORP_CFO",
    "CORP_CFI",
    "CORP_CFF",
    "CORP_CAPEX_CASH",
    "CORP_DIVIDENDS_PAID_CASH"
  ],
  "metrics": [
    {
      "metric_id": "CORP_REVENUE_NET",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Doanh thu sau giảm trừ trong kỳ.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "10"
        ],
        "line_name_vi": "Doanh thu thuần về bán hàng và cung cấp dịch vụ",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:10"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "10 = 01 − 02. Đối chiếu TM19.1 theo đúng kỳ.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 10, không dùng doanh thu trước giảm trừ."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Doanh thu thuần bán hàng/dịch vụ sau giảm trừ"
    },
    {
      "metric_id": "CORP_GROSS_PROFIT",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Doanh thu thuần trừ giá vốn, giữ cả lỗ gộp.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "20"
        ],
        "line_name_vi": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "20": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:20"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "20 = 10 − 11. TM20 chỉ kiểm giá vốn.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 20, phép trừ chỉ dùng để kiểm."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Doanh thu thuần trừ giá vốn theo BCTC"
    },
    {
      "metric_id": "CORP_GROSS_MARGIN",
      "definition_version": 1,
      "kind": "derived",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tỷ lệ lãi gộp trên doanh thu thuần, tính theo %.",
      "unit": "%",
      "currency": null,
      "unit_scale": null,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "20",
          "10"
        ],
        "line_name_vi": "Lợi nhuận gộp và doanh thu thuần",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "20": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ",
          "10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": {
        "expression_text": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET",
        "dependencies": [
          "CORP_GROSS_PROFIT",
          "CORP_REVENUE_NET"
        ],
        "execution_allowed": false,
        "requires_same_period_scope_vintage": true,
        "preconditions": [
          "CORP_REVENUE_NET > 0",
          "BOTH_INPUTS_VERIFIED"
        ]
      },
      "inputs": [
        "CORP_GROSS_PROFIT",
        "CORP_REVENUE_NET"
      ],
      "formula_exec_allowed": false,
      "transformation": "FORMULA",
      "control": "Cùng kỳ, cùng bản, cùng đơn vị. Không cộng hoặc lấy trung bình các biên.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu đầu vào hoặc doanh thu ≤ 0 thì để trống."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "CALCULATED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "CALCULATED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": true
      },
      "name_vi": "Lợi nhuận gộp / doanh thu thuần"
    },
    {
      "metric_id": "CORP_PBT",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Kết quả kế toán trước thuế TNDN.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "50"
        ],
        "line_name_vi": "Tổng (lỗ)/lợi nhuận kế toán trước thuế",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "50": "Tổng (lỗ)/lợi nhuận kế toán trước thuế"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:50"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "50 = 30 + 40. Giữ dấu âm khi lỗ.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 50, không thay bằng lợi nhuận kinh doanh."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tổng lợi nhuận trước thuế theo BCTC"
    },
    {
      "metric_id": "CORP_NPAT_TOTAL",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Lãi hoặc lỗ sau thuế của cả tập đoàn, gồm lợi ích không kiểm soát.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "60"
        ],
        "line_name_vi": "(Lỗ)/lợi nhuận sau thuế TNDN",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "60": "(Lỗ)/lợi nhuận sau thuế TNDN"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:60"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "60 = 61 + 62 khi đủ hai phần.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 60, không thay bằng 61."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "LNST tổng hợp nhất, gồm phần mẹ và NCI"
    },
    {
      "metric_id": "CORP_NPAT_PARENT",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Phần kết quả hợp nhất phân bổ cho cổ đông công ty mẹ.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "61"
        ],
        "line_name_vi": "(Lỗ)/lợi nhuận sau thuế của công ty mẹ",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "61": "(Lỗ)/lợi nhuận sau thuế của công ty mẹ"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:61"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Phân biệt báo cáo riêng và hợp nhất. Dòng 62 có thể âm.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 61, không mặc định bằng 60."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "LNST phân bổ cho cổ đông công ty mẹ trong BCTC hợp nhất"
    },
    {
      "metric_id": "CORP_EPS_BASIC",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "EPS cơ bản do PNJ trình bày cho từng kỳ, đồng trên cổ phiếu.",
      "unit": "VND/cp",
      "currency": "VND",
      "unit_scale": 1,
      "time_basis": [
        "Q",
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B02a-DN/HN",
        "line_codes": [
          "70"
        ],
        "line_name_vi": "(Lỗ)/lãi cơ bản trên cổ phiếu",
        "pdf_page": 6,
        "columns": {
          "Q": "Quý 3 năm 2026",
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "70": "(Lỗ)/lãi cơ bản trên cổ phiếu"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND/cp"
      },
      "formula_expr": null,
      "inputs": [
        "B02a-DN/HN:70"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Giữ dấu, đọc căn cứ điều chỉnh cổ phiếu thưởng, quỹ và mẫu số bình quân. Đối chiếu H1 TM26(a).",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 70 thì để trống. Thiếu căn cứ điều chỉnh thì HOLD. Không trừ EPS lũy kế hay chia cho số cổ phiếu cuối kỳ."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "Q",
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "eps_basis": {
              "type": "enum",
              "allowed": [
                "BASIC_AS_REPORTED",
                "BASIC_RESTATED"
              ]
            },
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            },
            "share_adjustment_basis": {
              "type": "nonempty_source_documented_text"
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "EPS cơ bản theo BCTC"
    },
    {
      "metric_id": "CORP_ASSETS",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tổng tài sản theo giá trị ghi sổ cuối kỳ.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "280"
        ],
        "line_name_vi": "Tổng cộng tài sản",
        "pdf_page": 4,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "280": "Tổng cộng tài sản"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:280"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "280 = 100 + 200 = 440.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 280, không lấy số đầu năm."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tổng tài sản trên bảng cân đối"
    },
    {
      "metric_id": "CORP_EQUITY_TOTAL",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Toàn bộ vốn chủ hợp nhất, gồm lợi ích không kiểm soát.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "400"
        ],
        "line_name_vi": "Vốn chủ sở hữu",
        "pdf_page": 5,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "400": "Vốn chủ sở hữu"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:400"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "400 + 300 = 440. Đã gồm 421.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 400, không dùng vốn góp 411."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tổng vốn chủ sở hữu gồm NCI nếu hợp nhất"
    },
    {
      "metric_id": "CORP_CASH_EQUIVALENTS",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tiền và tương đương tiền cuối kỳ theo BCTC.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "110"
        ],
        "line_name_vi": "Tiền và các khoản tương đương tiền",
        "pdf_page": 4,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "110": "Tiền và các khoản tương đương tiền"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:110"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "110 = 111 + 112 và khớp B03 dòng 70. Loại 120. Tiền khả dụng cần đánh giá riêng.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 110, không lấy riêng tiền 111."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tiền và tương đương tiền theo BCTC, không suy tiền khả dụng"
    },
    {
      "metric_id": "CORP_INVENTORY_GROSS",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Giá gốc tồn kho trước dự phòng.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "141"
        ],
        "line_name_vi": "Hàng tồn kho",
        "pdf_page": 4,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "141": "Hàng tồn kho"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:141"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Khớp tổng cột giá gốc toàn bộ hàng tại TM7, PDF 21.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 141, không lấy bảng con chỉ có hàng lập dự phòng."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "GROSS_COST"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tồn kho trước dự phòng"
    },
    {
      "metric_id": "CORP_INVENTORY_ALLOWANCE",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Số dư dự phòng giảm giá tồn kho, lưu độ lớn dương.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "142"
        ],
        "line_name_vi": "Dự phòng giảm giá hàng tồn kho",
        "pdf_page": 4,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "142": "Dự phòng giảm giá hàng tồn kho"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:142"
      ],
      "formula_exec_allowed": false,
      "transformation": "NEGATE_VERIFIED_NONPOSITIVE",
      "control": "Nếu số gốc ≤ 0 đã kiểm dấu, lấy giá trị đảo dấu của dòng 142. Đối chiếu TM7, tách dự phòng phải trả TM17.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 142 thì để trống. Dấu bất thường thì HOLD."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "POSITIVE_MAGNITUDE",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "ALLOWANCE_MAGNITUDE"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Dự phòng giảm giá tồn kho, kiểm quy ước dấu"
    },
    {
      "metric_id": "CORP_INVENTORY_NET",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Giá trị còn lại của tồn kho sau dự phòng.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "140"
        ],
        "line_name_vi": "Hàng tồn kho",
        "pdf_page": 4,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "140": "Hàng tồn kho"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:140"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "140 = 141 + 142 gốc = gộp − dự phòng dương. Chỉ đọc 140 một lần.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 140, giữ phép kiểm riêng. Không coi tồn kho gộp bằng tồn kho thuần."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tồn kho sau dự phòng giảm giá"
    },
    {
      "metric_id": "CORP_SHORT_TERM_BORROWINGS",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Giá trị ghi sổ phần ngắn hạn gồm nợ thuê tài chính nếu có.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "321"
        ],
        "line_name_vi": "Vay và nợ thuê tài chính ngắn hạn",
        "pdf_page": 5,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "321": "Vay và nợ thuê tài chính ngắn hạn"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B01a-DN/HN:321"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Đối chiếu tổng cuối kỳ TM16, PDF 27. Bao gồm khoản vay ngoài ngân hàng.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 321 hoặc chưa rõ phạm vi thuê thì không điền."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "CARRYING_AMOUNT"
              ]
            },
            "maturity_class": {
              "type": "enum",
              "allowed": [
                "current"
              ]
            },
            "debt_type": {
              "type": "enum",
              "allowed": [
                "BORROWINGS_INCL_FINANCE_LEASE"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Số dư vay ngắn hạn theo phạm vi báo cáo"
    },
    {
      "metric_id": "CORP_BORROWINGS_TOTAL",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tổng vay và nợ thuê tài chính ghi sổ, mọi kỳ hạn.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "POINT"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B01a-DN/HN",
        "line_codes": [
          "321",
          "339"
        ],
        "line_name_vi": "Vay và nợ thuê tài chính ngắn hạn + dài hạn",
        "pdf_page": 5,
        "columns": {
          "POINT": "Số cuối kỳ"
        },
        "line_labels": {
          "321": "Vay và nợ thuê tài chính ngắn hạn",
          "339": "Vay và nợ thuê tài chính dài hạn"
        },
        "absent_codes_in_reference": [
          "339"
        ],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": {
        "expression_text": "B01.321 + B01.339",
        "dependencies": [
          "B01a-DN/HN:321",
          "B01a-DN/HN:339"
        ],
        "execution_allowed": false,
        "requires_same_period_scope_vintage": true,
        "preconditions": [
          "BOTH_INPUTS_VERIFIED",
          "NO_IMPLICIT_ZERO",
          "MATCHED_LEASE_BASIS"
        ]
      },
      "inputs": [
        "B01a-DN/HN:321",
        "B01a-DN/HN:339"
      ],
      "formula_exec_allowed": false,
      "transformation": "FORMULA",
      "control": "Hai phần cùng ngày. Dòng 339 theo TT43, không hiện riêng ở Q3. Không cộng cam kết thuê hoạt động TM24 hoặc cộng lại TM16.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Nếu thiếu 339, chỉ điền khi có bằng chứng riêng xác nhận giá trị. Còn lại để trống tổng, giữ 321."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "POINT"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "CALCULATED"
        ],
        "sign": "NONNEGATIVE",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "CARRYING_AMOUNT"
              ]
            },
            "maturity_class": {
              "type": "enum",
              "allowed": [
                "ALL"
              ]
            },
            "debt_type": {
              "type": "enum",
              "allowed": [
                "BORROWINGS_INCL_FINANCE_LEASE"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": true
      },
      "name_vi": "Tổng dư nợ vay theo phạm vi nguồn, xác nhận có/không thuê, giá trị ghi sổ"
    },
    {
      "metric_id": "CORP_CFO",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tiền thuần kinh doanh sau biến động vốn lưu động, giữ dấu.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B03a-DN/HN",
        "line_codes": [
          "20"
        ],
        "line_name_vi": "Lưu chuyển tiền thuần từ hoạt động kinh doanh",
        "pdf_page": 7,
        "columns": {
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "20": "Lưu chuyển tiền thuần từ hoạt động kinh doanh"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B03a-DN/HN:20"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Đọc cột lũy kế. Dòng 08 là số trước biến động vốn lưu động.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 20, không thay bằng LNST."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động kinh doanh"
    },
    {
      "metric_id": "CORP_CFI",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tổng thu trừ chi đầu tư, giữ dấu.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B03a-DN/HN",
        "line_codes": [
          "30"
        ],
        "line_name_vi": "Lưu chuyển tiền thuần từ hoạt động đầu tư",
        "pdf_page": 7,
        "columns": {
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "30": "Lưu chuyển tiền thuần từ hoạt động đầu tư"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B03a-DN/HN:30"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "Bao gồm tiền gửi và các khoản đầu tư theo trình bày của PNJ.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 30, không thay bằng chi mua TSCĐ."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động đầu tư"
    },
    {
      "metric_id": "CORP_CFF",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tiền thuần tài trợ, gồm vay, trả nợ và phân phối tiền, giữ dấu.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B03a-DN/HN",
        "line_codes": [
          "40"
        ],
        "line_name_vi": "Lưu chuyển tiền thuần từ hoạt động tài chính",
        "pdf_page": 7,
        "columns": {
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "40": "Lưu chuyển tiền thuần từ hoạt động tài chính"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B03a-DN/HN:40"
      ],
      "formula_exec_allowed": false,
      "transformation": "IDENTITY",
      "control": "20 + 30 + 40 = 50. Dòng 61 là ảnh hưởng tỷ giá, nằm ngoài tổng.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 40, không dùng thay đổi dư nợ."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "SIGNED",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED"
              ]
            },
            "consolidation_basis": {
              "type": "enum",
              "allowed": [
                "AS_REPORTED_PERIMETER"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động tài chính"
    },
    {
      "metric_id": "CORP_CAPEX_CASH",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Tiền thực chi đầu tư tài sản cố định theo phạm vi dòng 21, lưu độ lớn dương.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B03a-DN/HN",
        "line_codes": [
          "21"
        ],
        "line_name_vi": "Tiền chi để mua sắm, xây dựng TSCĐ",
        "pdf_page": 7,
        "columns": {
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "21": "Tiền chi để mua sắm, xây dựng TSCĐ"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B03a-DN/HN:21"
      ],
      "formula_exec_allowed": false,
      "transformation": "NEGATE_VERIFIED_NONPOSITIVE",
      "control": "Lấy giá trị đảo dấu của dòng 21 sau khi xác minh dấu chi. Không bù thanh lý, không dùng tăng nguyên giá. Xác minh nhóm tài sản riêng từng bản.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 21 thì để trống. HOLD nếu chưa tách được tài sản khác hoặc chưa xác minh asset_class."
      },
      "typed_rule": {
        "parent_rule_version": 1,
        "action": "REFERENCE_STAGING_RULE",
        "allowed_period_types": [
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "POSITIVE_MAGNITUDE",
        "dimensions": {
          "xor": [],
          "optional": {},
          "required": {
            "asset_class": {
              "type": "enum",
              "allowed": [
                "PPE_AND_INTANGIBLES",
                "PPE_ONLY",
                "INTANGIBLES_ONLY"
              ]
            },
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "CASH_PAID"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tiền chi mua/xây dựng tài sản theo phạm vi CAPEX được xác nhận"
    },
    {
      "metric_id": "CORP_DIVIDENDS_PAID_CASH",
      "definition_version": 1,
      "kind": "observation",
      "new_code": false,
      "status": "draft",
      "proposed_status": "active",
      "classification": "MÁY",
      "definition": "Cổ tức tiền mặt thực trả trên phạm vi hợp nhất, lưu độ lớn dương.",
      "unit": "tỷ VND",
      "currency": "VND",
      "unit_scale": 1000000000,
      "time_basis": [
        "YTD"
      ],
      "scope": "consolidated",
      "source": {
        "document": "Q3",
        "form": "B03a-DN/HN",
        "line_codes": [
          "36"
        ],
        "line_name_vi": "Cổ tức, lợi nhuận đã trả cho chủ sở hữu",
        "pdf_page": 7,
        "columns": {
          "YTD": "Lũy kế từ đầu năm 2026"
        },
        "line_labels": {
          "36": "Cổ tức, lợi nhuận đã trả cho chủ sở hữu"
        },
        "absent_codes_in_reference": [],
        "columns_are_examples": true,
        "raw_unit": "VND"
      },
      "formula_expr": null,
      "inputs": [
        "B03a-DN/HN:36"
      ],
      "formula_exec_allowed": false,
      "transformation": "NEGATE_VERIFIED_NONPOSITIVE",
      "control": "Lấy giá trị đảo dấu của dòng 36 sau kiểm dấu và đối chiếu chi trả bằng tiền TM12, PDF 24. Kiểm phần cổ đông không kiểm soát.",
      "missing_policy": {
        "value": null,
        "status": "missing",
        "reason_required": true,
        "specific": "Thiếu 36 thì để trống. HOLD nếu trộn phân phối khác chưa tách. Không lấy cổ tức phải trả."
      },
      "typed_rule": {
        "parent_rule_version": null,
        "action": "PROPOSE_RULE",
        "allowed_period_types": [
          "YTD"
        ],
        "scope_allowed": [
          "consolidated"
        ],
        "allowed_nature": [
          "REPORTED"
        ],
        "sign": "POSITIVE_MAGNITUDE",
        "dimensions": {
          "required": {
            "measurement_basis": {
              "type": "enum",
              "allowed": [
                "CASH_PAID"
              ]
            },
            "cash_rights_basis": {
              "type": "enum",
              "allowed": [
                "CONSOLIDATED_DIVIDENDS"
              ]
            }
          },
          "additional_properties": false
        },
        "calculated_requires_lineage": false
      },
      "name_vi": "Tiền cổ tức đã trả theo BCLCTT"
    }
  ],
  "classification": [
    {
      "metric_id": "CORP_ASSETS",
      "group": "CORP",
      "name_vi": "Tổng tài sản trên bảng cân đối",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_AVAILABLE_CASH",
      "group": "CORP",
      "name_vi": "Tiền thực sự có quyền sử dụng tại phạm vi pháp nhân xác định",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác minh quyền dùng tiền và các nghĩa vụ cùng cửa sổ."
    },
    {
      "metric_id": "CORP_BOND_CARRYING_AMOUNT",
      "group": "CORP",
      "name_vi": "Giá trị ghi sổ trái phiếu tại ngày báo cáo",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo."
    },
    {
      "metric_id": "CORP_BORROWING_COST_CASH_PAID",
      "group": "CORP",
      "name_vi": "Chi phí đi vay đã trả theo nguồn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_BORROWINGS_TOTAL",
      "group": "CORP",
      "name_vi": "Tổng dư nợ vay theo phạm vi nguồn, xác nhận có/không thuê, giá trị ghi sổ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CAPEX_CASH",
      "group": "CORP",
      "name_vi": "Tiền chi mua/xây dựng tài sản theo phạm vi CAPEX được xác nhận",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CAPITALIZED_INTEREST_INVENTORY_PROXY",
      "group": "CORP",
      "name_vi": "Lãi vốn hóa ước tính/tồn kho",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CASH_EQUIVALENTS",
      "group": "CORP",
      "name_vi": "Tiền và tương đương tiền theo BCTC, không suy tiền khả dụng",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CASH_ISSUE_PRE_BONUS_DILUTION_PROXY",
      "group": "CORP",
      "name_vi": "Tỷ lệ tăng cổ phần do phát hành có thu tiền trước cổ phiếu thưởng/cổ tức",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CASH_MATURED_PRINCIPAL_PROXY",
      "group": "CORP",
      "name_vi": "Tiền và tương đương/gốc đã đáo hạn cùng ngày",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CASH_OVERDUE_PI_PROXY",
      "group": "CORP",
      "name_vi": "Tiền và tương đương/(gốc+lãi quá hạn), cùng phạm vi/ngày",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CASH_ST_INVESTMENTS_PROXY",
      "group": "CORP",
      "name_vi": "Tiền và tương đương cộng đầu tư tài chính ngắn hạn theo báo cáo",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CASH_TERM_DEPOSITS_PROXY",
      "group": "CORP",
      "name_vi": "Tiền và tương đương tiền cộng tiền gửi kỳ hạn không trùng",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CFF",
      "group": "CORP",
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động tài chính",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CFI",
      "group": "CORP",
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động đầu tư",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CFO",
      "group": "CORP",
      "name_vi": "Lưu chuyển tiền thuần từ hoạt động kinh doanh",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_CFO_CAPEX_INTEREST_DIVIDEND_CASH_PROXY",
      "group": "CORP",
      "name_vi": "CFO−CAPEX+lãi/cổ tức thực nhận ngoài CFO",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_CFO_INVENTORY_CHANGE",
      "group": "CORP",
      "name_vi": "Khoản điều chỉnh biến động hàng tồn kho trong BCLCTT gián tiếp",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CFO_INVESTMENT_GAIN_ADJUSTMENT",
      "group": "CORP",
      "name_vi": "Khoản điều chỉnh lãi đầu tư trong BCLCTT gián tiếp",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CFO_NPAT_TOTAL_RATIO",
      "group": "CORP",
      "name_vi": "CFO/LNST tổng hợp nhất cùng kỳ/phạm vi",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_CFO_PAYABLES_CHANGE",
      "group": "CORP",
      "name_vi": "Khoản điều chỉnh biến động phải trả trong BCLCTT gián tiếp",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CFO_PRE_WORKING_CAPITAL",
      "group": "CORP",
      "name_vi": "Lợi nhuận hoạt động trước thay đổi vốn lưu động theo BCLCTT",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CFO_PREPAYMENTS_CHANGE",
      "group": "CORP",
      "name_vi": "Khoản điều chỉnh chi phí chờ phân bổ trong BCLCTT",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CFO_RECEIVABLES_CHANGE",
      "group": "CORP",
      "name_vi": "Khoản điều chỉnh biến động phải thu trong BCLCTT gián tiếp",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_CHARTER_CAPITAL",
      "group": "CORP",
      "name_vi": "Vốn điều lệ pháp nhân tại ngày hiệu lực",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành."
    },
    {
      "metric_id": "CORP_COMPENSATION_OBLIGATION",
      "group": "CORP",
      "name_vi": "Nghĩa vụ bồi hoàn có hiệu lực theo nguồn và đối tượng",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_CURRENT_ASSETS",
      "group": "CORP",
      "name_vi": "Tổng tài sản ngắn hạn theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "CORP_CURRENT_LIABILITIES",
      "group": "CORP",
      "name_vi": "Tổng nợ phải trả ngắn hạn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "CORP_CURRENT_RATIO",
      "group": "CORP",
      "name_vi": "Tài sản ngắn hạn chia tổng nợ ngắn hạn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_CURRENT_RECEIVABLES_ALLOWANCE",
      "group": "CORP",
      "name_vi": "Dự phòng giảm giá tổng phải thu ngắn hạn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "CORP_DEBT_CARRYING_AMOUNT",
      "group": "CORP",
      "name_vi": "Giá trị ghi sổ theo công cụ, ngày, đồng tiền",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo."
    },
    {
      "metric_id": "CORP_DEBT_DISCHARGED",
      "group": "CORP",
      "name_vi": "Nợ đã được giải trừ có hiệu lực sau giao dịch vốn",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_DEBT_INCL_LEASE_EQUITY_RATIO",
      "group": "CORP",
      "name_vi": "Nợ vay gồm thuê / VCSH tổng hợp nhất",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_DEBT_INTEREST_BALANCE",
      "group": "CORP",
      "name_vi": "Dư lãi theo công cụ và ngày",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo."
    },
    {
      "metric_id": "CORP_DEBT_MATURITY_AMOUNT",
      "group": "CORP",
      "name_vi": "Giá trị nghĩa vụ nợ đến hạn theo bucket/cửa sổ và phương pháp bảng nguồn",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực."
    },
    {
      "metric_id": "CORP_DEBT_PRINCIPAL_BALANCE",
      "group": "CORP",
      "name_vi": "Dư gốc nghĩa vụ theo công cụ, đồng tiền và ngày",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo."
    },
    {
      "metric_id": "CORP_DEBT_PRINCIPAL_EST",
      "group": "CORP",
      "name_vi": "Ước tính dư gốc công cụ nợ theo mô hình tái lập",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Tái lập dư gốc theo mô hình. Kỳ EVENT của v005 chỉ định thời điểm."
    },
    {
      "metric_id": "CORP_DEBT_PRINCIPAL_EXTENDED",
      "group": "CORP",
      "name_vi": "Gốc được chấp thuận gia hạn theo nguồn",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_DEBT_PRINCIPAL_MATURED",
      "group": "CORP",
      "name_vi": "Gốc đã đến hạn theo nguồn",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực."
    },
    {
      "metric_id": "CORP_DEBT_SWAP_SHARES",
      "group": "CORP",
      "name_vi": "Số cổ phiếu thực phát hành hoán đổi nợ",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_DIVIDENDS_PAID_CASH",
      "group": "CORP",
      "name_vi": "Tiền cổ tức đã trả theo BCLCTT",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_EPS_BASIC",
      "group": "CORP",
      "name_vi": "EPS cơ bản theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_EPS_BONUS_FUND_DEDUCTION",
      "group": "CORP",
      "name_vi": "Khoản quỹ thưởng phúc lợi trừ khi tính EPS theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Bảng tính EPS phải tách riêng khoản quỹ cần lấy. Không gộp các quỹ khác."
    },
    {
      "metric_id": "CORP_EPS_BONUS_FUND_NPAT_PARENT_SHARE",
      "group": "CORP",
      "name_vi": "Khoản quỹ trừ EPS/LNST mẹ cùng kỳ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_EQUITY_METHOD_PROFIT",
      "group": "CORP",
      "name_vi": "Phần lãi từ liên doanh liên kết theo phương pháp vốn chủ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ lấy dòng kết quả theo phương pháp vốn chủ khi được trình bày."
    },
    {
      "metric_id": "CORP_EQUITY_METHOD_PROFIT_DELTA_PBT_DELTA_SHARE",
      "group": "CORP",
      "name_vi": "Chênh lệch lợi nhuận liên kết / chênh lệch LNTT ×100",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_EQUITY_METHOD_PROFIT_PBT_SHARE",
      "group": "CORP",
      "name_vi": "Lợi nhuận liên kết / LNTT ×100, cùng kỳ và scope, kiểm mẫu số",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_EQUITY_TOTAL",
      "group": "CORP",
      "name_vi": "Tổng vốn chủ sở hữu gồm NCI nếu hợp nhất",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_FCF_CFO_CAPEX_PROXY",
      "group": "CORP",
      "name_vi": "CFO trừ CAPEX tiền mặt độ lớn dương, cùng kỳ/phạm vi",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_FUNDRAISING_TARGET",
      "group": "CORP",
      "name_vi": "Mục tiêu huy động theo phương án",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_GROSS_MARGIN",
      "group": "CORP",
      "name_vi": "Lợi nhuận gộp / doanh thu thuần",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_GROSS_PROFIT",
      "group": "CORP",
      "name_vi": "Doanh thu thuần trừ giá vốn theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_INTEREST_BEARING_DEBT_INCL_LEASE",
      "group": "CORP",
      "name_vi": "Dư nợ vay và nghĩa vụ thuê theo cùng phạm vi, ngày và basis",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Có thể đo theo từng kỳ hạn. Tránh trùng tổng vay và vay ngắn hạn đã chọn."
    },
    {
      "metric_id": "CORP_INTEREST_DIVIDENDS_RECEIVED",
      "group": "CORP",
      "name_vi": "Lãi và cổ tức thực nhận theo BCLCTT",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_INVENTORY_ALLOWANCE",
      "group": "CORP",
      "name_vi": "Dự phòng giảm giá tồn kho, kiểm quy ước dấu",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_INVENTORY_GROSS",
      "group": "CORP",
      "name_vi": "Tồn kho trước dự phòng",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_INVENTORY_NET",
      "group": "CORP",
      "name_vi": "Tồn kho sau dự phòng giảm giá",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_INVENTORY_PLEDGED",
      "group": "CORP",
      "name_vi": "Giá trị tồn kho được dùng bảo đảm theo nguồn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "TM7 công bố riêng hàng dùng để bảo đảm. Không suy giá trị có thể bán."
    },
    {
      "metric_id": "CORP_INVESTED_CAPITAL_SHORT_DEBT_PROXY",
      "group": "CORP",
      "name_vi": "VCSH + vay ngắn hạn − tiền − đầu tư tài chính ngắn hạn",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_INVESTMENT_DISPOSAL_RECOVERY_CASH",
      "group": "CORP",
      "name_vi": "Dòng tiền thu từ thoái vốn/thu hồi đầu tư",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng."
    },
    {
      "metric_id": "CORP_ISSUE_PLAN_PRICE",
      "group": "CORP",
      "name_vi": "Giá phát hành theo phương án",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_ISSUE_PLAN_SHARES",
      "group": "CORP",
      "name_vi": "Số cổ phiếu phát hành theo phương án",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_LIQUIDITY_COVERAGE_WINDOW",
      "group": "CORP",
      "name_vi": "Nguồn tiền khả dụng xác minh / nghĩa vụ đến hạn xác minh trong cửa sổ",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác minh quyền dùng tiền và các nghĩa vụ cùng cửa sổ."
    },
    {
      "metric_id": "CORP_NCI_EQUITY",
      "group": "CORP",
      "name_vi": "Lợi ích cổ đông không kiểm soát thuộc vốn chủ hợp nhất",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "CORP_NET_BORROWING_CASH_FLOW",
      "group": "CORP",
      "name_vi": "Tiền vay nhận trừ tiền trả gốc vay cùng kỳ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Lấy tiền vay nhận trừ gốc đã trả trên B03, giữ cùng phạm vi thuê."
    },
    {
      "metric_id": "CORP_NET_CASH_TERM_DEPOSITS_PROXY",
      "group": "CORP",
      "name_vi": "Tiền + tiền gửi kỳ hạn − nợ vay và thuê",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_NPAT_PARENT",
      "group": "CORP",
      "name_vi": "LNST phân bổ cho cổ đông công ty mẹ trong BCTC hợp nhất",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_NPAT_TOTAL",
      "group": "CORP",
      "name_vi": "LNST tổng hợp nhất, gồm phần mẹ và NCI",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_OPERATING_LEASE_COMMITMENT",
      "group": "CORP",
      "name_vi": "Cam kết thanh toán thuê hoạt động theo cửa sổ kỳ hạn xác định",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "TM24(a) tách cam kết theo thời hạn. Không cộng vào nợ thuê tài chính."
    },
    {
      "metric_id": "CORP_OVERDUE_INTEREST",
      "group": "CORP",
      "name_vi": "Lãi nghĩa vụ tài chính quá hạn tại as-of theo công bố",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực."
    },
    {
      "metric_id": "CORP_OVERDUE_PRINCIPAL",
      "group": "CORP",
      "name_vi": "Gốc nghĩa vụ tài chính quá hạn tại as-of theo công bố",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực."
    },
    {
      "metric_id": "CORP_OWN_STAKE",
      "group": "CORP",
      "name_vi": "Tỷ lệ sở hữu của cổ đông",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Cần phân giải chủ thể và cơ sở tỷ lệ trực tiếp, hiệu dụng hoặc biểu quyết."
    },
    {
      "metric_id": "CORP_PBT",
      "group": "CORP",
      "name_vi": "Tổng lợi nhuận trước thuế theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_PBT_COMPARABLE_GROWTH",
      "group": "CORP",
      "name_vi": "Tăng trưởng LNTT cùng phạm vi và kỳ so sánh",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương."
    },
    {
      "metric_id": "CORP_PBT_EX_EQUITY_METHOD_PROFIT",
      "group": "CORP",
      "name_vi": "LNTT trừ lợi nhuận liên doanh liên kết, cùng scope",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số."
    },
    {
      "metric_id": "CORP_PBT_EX_EQUITY_METHOD_PROFIT_GROWTH",
      "group": "CORP",
      "name_vi": "Tăng trưởng LNTT loại lãi liên kết trên kỳ so sánh cùng phạm vi",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương."
    },
    {
      "metric_id": "CORP_PROJECT_CAPEX_COMMITMENT",
      "group": "CORP",
      "name_vi": "Cam kết CAPEX dự án có căn cứ, cần project_id, ngày hiệu lực, không phải CAPEX thực chi",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_RECEIVABLE_DAYS_END_BALANCE_PROXY",
      "group": "CORP",
      "name_vi": "Phải thu cuối kỳ/doanh thu trong kỳ × số ngày kỳ (R2 273)",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_RELATED_PARTY_LOAN_BALANCE",
      "group": "CORP",
      "name_vi": "Dư nợ vay từ bên liên quan",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều."
    },
    {
      "metric_id": "CORP_RELATED_PARTY_PAYABLES",
      "group": "CORP",
      "name_vi": "Số dư phải trả bên liên quan",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều."
    },
    {
      "metric_id": "CORP_RELATED_PARTY_PURCHASES",
      "group": "CORP",
      "name_vi": "Giá trị mua hàng từ bên liên quan trong kỳ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều."
    },
    {
      "metric_id": "CORP_RELATED_PARTY_RECEIVABLES",
      "group": "CORP",
      "name_vi": "Số dư phải thu bên liên quan",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều."
    },
    {
      "metric_id": "CORP_RELATED_PARTY_SALES",
      "group": "CORP",
      "name_vi": "Giá trị bán hàng cho bên liên quan trong kỳ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều."
    },
    {
      "metric_id": "CORP_RESTRICTED_CASH",
      "group": "CORP",
      "name_vi": "Số dư tiền bị hạn chế theo điều kiện nguồn",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ lấy số tách biệt kèm điều kiện hạn chế hoặc kỳ hạn tiền gửi."
    },
    {
      "metric_id": "CORP_RESTRICTED_SHARES",
      "group": "CORP",
      "name_vi": "Số cổ phiếu bị hạn chế chuyển nhượng ở ngày báo cáo",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành."
    },
    {
      "metric_id": "CORP_REVENUE_COMPARABLE_GROWTH",
      "group": "CORP",
      "name_vi": "Tăng trưởng doanh thu cùng phạm vi, kỳ tương ứng, basis tái trình bày",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương."
    },
    {
      "metric_id": "CORP_REVENUE_NET",
      "group": "CORP",
      "name_vi": "Doanh thu thuần bán hàng/dịch vụ sau giảm trừ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_RIGHTS_ISSUE_NET_CASH",
      "group": "CORP",
      "name_vi": "Tiền ròng thực nhận từ đợt quyền mua sau chi phí",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_ROE_REPORTED",
      "group": "CORP",
      "name_vi": "ROE theo phương pháp công bố",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác minh mẫu số và phương pháp ROE của bên công bố."
    },
    {
      "metric_id": "CORP_ROIC_NORMALIZED",
      "group": "CORP",
      "name_vi": "NOPAT chuẩn hóa/vốn đầu tư bình quân cùng phạm vi",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải chuẩn hóa lợi nhuận và vốn, hoặc chọn chi phí vốn."
    },
    {
      "metric_id": "CORP_ROIC_PROXY_NO_CASH_DEDUCTION",
      "group": "CORP",
      "name_vi": "ROIC proxy theo vốn đầu tư không trừ tiền",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_ROIC_PROXY_TAX_ASSUMED",
      "group": "CORP",
      "name_vi": "NOPAT proxy với thuế giả định/vốn đầu tư bình quân proxy",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định."
    },
    {
      "metric_id": "CORP_ROIC_WACC_SPREAD",
      "group": "CORP",
      "name_vi": "ROIC chuẩn hóa trừ WACC, đơn vị điểm phần trăm",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải chuẩn hóa lợi nhuận và vốn, hoặc chọn chi phí vốn."
    },
    {
      "metric_id": "CORP_SHARES_ISSUED_CASH",
      "group": "CORP",
      "name_vi": "Cổ phiếu thực phát hành có thu tiền trong kỳ",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_SHARES_ISSUED_STOCK_DIVIDEND",
      "group": "CORP",
      "name_vi": "Số cổ phiếu thực phát hành trả cổ tức trong kỳ",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện."
    },
    {
      "metric_id": "CORP_SHARES_OUTSTANDING",
      "group": "CORP",
      "name_vi": "Số cổ phiếu phổ thông đang lưu hành",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Đọc số đang lưu hành cuối kỳ nếu thuyết minh tách rõ. H1 TM23(a)."
    },
    {
      "metric_id": "CORP_SHARES_VOTING",
      "group": "CORP",
      "name_vi": "Số cổ phiếu có quyền biểu quyết theo công bố, không mặc định bằng số lưu hành",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành."
    },
    {
      "metric_id": "CORP_SHORT_TERM_BORROWINGS",
      "group": "CORP",
      "name_vi": "Số dư vay ngắn hạn theo phạm vi báo cáo",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": true,
      "reason": "Trong bộ tối thiểu. Xem định nghĩa và điều kiện nhận số."
    },
    {
      "metric_id": "CORP_SHORT_TERM_INVESTMENTS",
      "group": "CORP",
      "name_vi": "Đầu tư tài chính ngắn hạn theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "CORP_SUB_STAKE",
      "group": "CORP",
      "name_vi": "Tỷ lệ sở hữu tại công ty con / liên kết",
      "status": "hold",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Cần phân giải chủ thể và cơ sở tỷ lệ trực tiếp, hiệu dụng hoặc biểu quyết."
    },
    {
      "metric_id": "CORP_TERM_DEPOSITS",
      "group": "CORP",
      "name_vi": "Số dư tiền gửi có kỳ hạn theo BCTC",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Chỉ lấy số tách biệt kèm điều kiện hạn chế hoặc kỳ hạn tiền gửi."
    },
    {
      "metric_id": "CORP_TRADE_RECEIVABLES_GROSS",
      "group": "CORP",
      "name_vi": "Số dư phải thu khách hàng trước dự phòng, không phải tổng phải thu",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_COHORT_LOSS",
      "group": "JEWELRY",
      "name_vi": "Tổn thất ghi nhận/ước tính của cohort mua lại theo TM21",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "H1 TM21(a), PDF 40. Chỉ tiêu gộp cách hiểu tổn thất ghi nhận và ước tính cho nhóm hàng mua lại. Phải xác định nhóm, kỳ và phần đã sử dụng dự phòng."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_CUM_LOSS_EST",
      "group": "JEWELRY",
      "name_vi": "Tổn thất lũy kế ước tính theo TM17",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Q3 TM17, PDF 28. Tổn thất lũy kế theo giả định của PNJ. Cần đối chiếu các kỳ sử dụng và trích bổ sung, tránh cộng lại số dư cuối kỳ."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_EXECUTED_VALUE",
      "group": "JEWELRY",
      "name_vi": "Giá trị hàng đã mua lại thuộc chương trình và cửa sổ công bố",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "H1 TM21(a), PDF 40 ghi riêng giá trị đã mua lại từ 01/07 đến 03/09/2026. Đọc được số thực hiện nhưng khoảng này nằm ngoài kỳ H1 và không trọn Q3. Giữ nháp, không gán Q/YTD hoặc coi là tiền đã chi."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_FUTURE_BASE",
      "group": "JEWELRY",
      "name_vi": "Cơ sở hàng hóa/giá trị dùng ước tính nghĩa vụ mua lại tương lai theo TM17",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Q3 TM17. Cơ sở ước tính theo nhóm năm bán và hành vi khách hàng, chưa xác lập quyền đòi tiền hiện tại."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_LIVE_OBLIGATION",
      "group": "JEWELRY",
      "name_vi": "Nghĩa vụ mua lại còn hiệu lực theo cohort và điều kiện pháp lý",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Phải xác minh từng nhóm hợp đồng, quyền còn hiệu lực và phần đã xử lý. Số dự phòng không xác định được nghĩa vụ này."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_LOSS_PROVISION_EST",
      "group": "JEWELRY",
      "name_vi": "Mức dự phòng tổn thất ước tính trong TM17",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Q3 TM17. Mức tổn thất ước tính phụ thuộc tỷ lệ bán lại và giá trị thu hồi. Phải tách phần trích, sử dụng và còn lại trước khi so sánh."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_PROVISION_PLAN",
      "group": "JEWELRY",
      "name_vi": "Mức trích lập dự kiến theo công bố TM27",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Q3 TM27, PDF 34. Kế hoạch được ĐHĐCĐ thông qua ngày 21/10/2026 sau ngày khóa sổ. Không ghi về 30/09 hoặc lấy chênh lệch làm chi phí."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_PROVISION_REMAINING",
      "group": "JEWELRY",
      "name_vi": "Số dư dự phòng còn lại cho chương trình theo TM17",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Q3 TM17. Đọc đúng ô Cuối kỳ của dòng dự phòng tổn thất phát sinh từ chính sách thu đổi. Giữ nháp để kiểm phạm vi giữa các kỳ. Tổng 322 còn bao gồm bảo hành."
    },
    {
      "metric_id": "JEWELRY_BUYBACK_REVIEW_BASE_EST",
      "group": "JEWELRY",
      "name_vi": "Quy mô cơ sở rà soát mở rộng được lãnh đạo nêu",
      "status": "draft",
      "classification": "SỰ KIỆN",
      "propose_active": false,
      "reason": "Phát biểu của lãnh đạo về phạm vi rà soát tại một thời điểm. Ghi riêng ngày, nguồn và tính ước tính của phát biểu, không đưa vào số dư."
    },
    {
      "metric_id": "JEWELRY_DIAMOND_LIQUIDATION_PRICE",
      "group": "JEWELRY",
      "name_vi": "Giá thanh lý kim cương theo 4C, thị trường, đơn vị và ngày",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Cần đối chiếu 4C, trọng lượng, thị trường, thời điểm và khả năng bán thực tế."
    },
    {
      "metric_id": "RETAIL_REVENUE_SHARE",
      "group": "RETAIL",
      "name_vi": "Doanh thu bán lẻ chia doanh thu theo mẫu số doanh nghiệp công bố",
      "status": "draft",
      "classification": "NGHIÊN CỨU",
      "propose_active": false,
      "reason": "Q3 TM19.1, PDF 30 tách theo sản phẩm, chưa tách đúng kênh bán lẻ. Cần xác minh mẫu số và loại trừ nội bộ."
    },
    {
      "metric_id": "RETAIL_STORE_COUNT",
      "group": "RETAIL",
      "name_vi": "Số cửa hàng đang vận hành cuối kỳ",
      "status": "draft",
      "classification": "MÁY",
      "propose_active": false,
      "reason": "Q3 phần I, Cơ cấu tổ chức, PDF 8 nêu số cửa hàng cuối kỳ. Giữ nháp đến khi kiểm tính nhất quán về phạm vi cửa hàng."
    }
  ],
  "controls": {
    "Phạm vi": "Chỉ PNJ trên HOSE, ENT_PNJ, hợp nhất. Khớp mẫu, tên dòng, mã, cột và ngày. B01, B02, B03 dưới đây lần lượt là B01a-DN/HN, B02a-DN/HN, B03a-DN/HN theo bản quý III/2026. Thuyết minh (TM) thuộc B09a-DN/HN. Số trang tính từ trang đầu PDF. Đổi mẫu hoặc nhãn thì kiểm lại trước khi dùng.",
    "Kỳ": "Q ghi ngày đầu và cuối quý. YTD ghi ngày đầu năm tài chính và cuối kỳ. POINT có period_start = null và period_end là ngày số dư. Xác minh lịch từ báo cáo vì thông tin lịch ENT_PNJ trong v005 còn unverified. Cùng ngày kết thúc vẫn tách Q và YTD.",
    "Nguồn": "Lưu URL công bố và PDF, SHA-256, ngày công bố, ngày truy cập, trang, dòng, cột, số và đơn vị gốc, phạm vi, bản báo cáo, phép đổi và trạng thái kiểm. Bản quét cần đối chiếu ảnh, nhất là dòng có dấu ngoặc, dấu mộc hoặc trang xoay.",
    "Đơn vị và dấu": "Tính trên số gốc trước khi làm tròn. Chia VND cho 1.000.000.000 để ra tỷ VND. EPS giữ VND/cp. Biên gộp dùng thang 100. Chỉ đổi dấu 142, 21 và 36 ở đúng mẫu khi xác minh cách trình bày số âm. Luôn giữ số gốc.",
    "Thiếu và lệch": "Vắng số, không đọc được hoặc gạch ngang chưa xác minh thì lưu null, trạng thái missing và lý do. Chỉ nhận 0 khi có chứng cứ. Nếu mâu thuẫn, sai dấu hoặc thiếu điều kiện bắt buộc thì HOLD và giữ bằng chứng. Không bù từ kỳ trước, số riêng lẻ hoặc số ước tính.",
    "Bản báo cáo": "Tách số công bố trực tiếp REPORTED với số tính CALCULATED. Giữ riêng bản ban đầu, soát xét và trình bày lại. Tối đa một số ưu tiên cho cùng định danh kỳ, có thể chưa chọn. Không thay đổi ưu tiên đang có.",
    "Khi đổi mẫu": "Đối chiếu theo tên và nội dung. Bản bán niên soát xét ghi Vay ngắn hạn tại 321 và chi mua tài sản cố định cùng tài sản dài hạn khác tại 21. Không áp thẳng phạm vi quý III cho hai dòng này.",
    "Dòng tiền": "B03 quý III chỉ trình bày lũy kế. Năm mã B03 đề xuất YTD. Nếu cần kiểm riêng quý, lấy YTD hiện tại trừ YTD liền trước cùng năm khi cùng cơ sở, phạm vi và nhóm tài sản. Kết quả chỉ để đối chiếu, không nhập vào quy tắc REPORTED. Không trừ hai EPS hoặc hai tỷ lệ.",
    "Công thức": "Hai phép tính đề xuất yêu cầu lưu định danh đầu vào, phiên bản, kỳ, đơn vị, biểu thức và kết quả kiểm. Tổng vay dùng hai dòng gốc, không cấp mã dài hạn mới. Mã tổng vay vẫn giữ kind observation của v005, nguồn tính phải được website kiểm và duyệt quy tắc CALCULATED trước khi nhận. Không bật thực thi công thức trong Registry."
  },
  "sources": [
    {
      "key": "Q3",
      "issuer": "PNJ",
      "scope": "consolidated",
      "source_disclosed_on": "2026-10-30",
      "period_end": "2026-09-30",
      "accessed_on": "2026-12-23",
      "listing_url": "https://www.pnj.com.vn/quan-he-co-dong/bao-cao-tai-chinh/",
      "pdf_url": "https://cdn.pnj.io/images/quan-he-co-dong/2026/3b_-_20261030_-_PNJ_-_BCTC_quy_3_nam_2026__Hop_nhat_.pdf",
      "reference_copy_sha256": "a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f",
      "pdf_pages_read": [
        4,
        5,
        6,
        7,
        8,
        21,
        24,
        27,
        28,
        29,
        30,
        31,
        34
      ],
      "raw_unit": "VND",
      "verification": "Đã đọc bản lưu và kiểm lịch công bố PNJ. Hash nhận diện bản lưu. Website băm lại PDF thực tải."
    },
    {
      "key": "H1",
      "issuer": "PNJ",
      "scope": "consolidated",
      "source_disclosed_on": "2026-09-03",
      "period_end": "2026-06-30",
      "accessed_on": "2026-12-23",
      "listing_url": "https://www.pnj.com.vn/quan-he-co-dong/bao-cao-tai-chinh/",
      "pdf_url": "https://cdn.pnj.io/images/quan-he-co-dong/2026/79c_-_20260903_-_PNJ_-_BCTC_soat_xet_ban_nien_2026__Hop_nhat_.pdf",
      "reference_copy_sha256": "18a7d7ed47f75fa3a97426e6471bbc473e2d4e30a1fff2aa3bd522a796e0d601",
      "pdf_pages_read": [
        9,
        10,
        11,
        40,
        45,
        53
      ],
      "raw_unit": "VND",
      "verification": "Đã đọc bản lưu và kiểm lịch công bố PNJ. Hash nhận diện bản lưu. Website băm lại PDF thực tải."
    },
    {
      "key": "TT43",
      "title": "Thông tư 43/2026/TT-BTC, bảng chỉ tiêu tr. 83, dòng 321 và 339",
      "url": "https://cdn.thuvienphapluat.vn/phap-luat/2022-2/DTTM/THONG-TU-43-2026-TT-BTC.pdf#page=83",
      "accessed_on": "2026-12-23"
    }
  ],
  "observations": [],
  "protected": [
    "BANK_*",
    "aliases",
    "relations",
    "preferred",
    "FV",
    "MOS",
    "scorecard",
    "Risk Gate"
  ]
}
$prop$;
  mtext constant text := $man${
  "kind": "INVSTOCK_METRIC_REGISTRY_PROPOSAL_MANIFEST",
  "package_id": "REGISTRY_v006_PROPOSAL_PNJ_v001",
  "version": 1,
  "created_on_vn": "2026-12-23",
  "predecessor": {
    "file_name": "METRIC_REGISTRY_v005_2026-12-22.json",
    "bytes": 1596177,
    "sha256": "6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa",
    "registry_version": 5,
    "approval_status": "for_acceptance",
    "path": "04_SYNC_REPORTS/METRIC_REGISTRY_v005_2026-12-22.json"
  },
  "target_registry_version": 6,
  "scope": "PNJ_HOSE_CONSOLIDATED_DEFINITIONS_ONLY",
  "ready": true,
  "ready_scope": "PROPOSAL_INTAKE_ONLY",
  "ready_for_proposal_intake": true,
  "founder_approval_required": true,
  "approved": false,
  "activate_on_import": false,
  "production_import_allowed": false,
  "formula_exec_allowed": false,
  "publication_allowed": false,
  "allowed_action": "STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY",
  "on_unknown_schema_or_parent_mismatch": "HOLD",
  "on_duplicate_same_hash": "NO_OP",
  "on_same_version_different_hash": "HOLD",
  "files": [
    {
      "file_name": "REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.md",
      "bytes": 36614,
      "sha256": "22a497c99706adda051b1a7c836d789cc940cd592fae91b3c7e7244f146b2a97",
      "role": "READER"
    },
    {
      "file_name": "REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json",
      "bytes": 99123,
      "sha256": "f1b9696244d0db09dd128297172b152886954512f793eb51aa5e1a16b082d103",
      "role": "PROPOSAL"
    }
  ]
}
$man$;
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
