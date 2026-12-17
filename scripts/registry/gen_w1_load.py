# Sinh 20261217_reg_05_w1_load.sql từ REGISTRY_W1_RESEARCH_RULES_v001.json (Cloud 2 / 00_DATA_INTERFACE).
import json, hashlib, os, sys
W = os.environ.get('W1_DIR', '/tmp/w1/')
raw = open(W + 'rules.json', 'rb').read()
sha = hashlib.sha256(raw).hexdigest()
d = json.loads(raw)
FN = 'REGISTRY_W1_RESEARCH_RULES_v001.json'
def q(s): return 'null' if s is None else "'" + str(s).replace("'", "''") + "'"
def qj(o): return q(json.dumps(o, ensure_ascii=False, sort_keys=True)) + '::jsonb'
def arr(xs): return 'array[' + ','.join(q(x) for x in xs) + ']::text[]'
out = ["-- Dữ liệu W1 (sinh bởi scripts/registry/gen_w1_load.py, không sửa tay). Nguồn: %s sha256 %s" % (FN, sha),
       "set search_path = invstock, public;"]
rows = []
for cohort, items in (('W1_REPORTED_ONLY', d['wave1']), ('SPECIAL_FOLLOWUP', d['special_followup'])):
    for w in items:
        dims = dict(w['dimensions']); dims.setdefault('xor', [])
        rows.append('(' + ','.join([q(w['metric_id']), '1', q(w.get('cohort') or cohort), "'staging'", arr(w['scope_allowed']), arr(w['allowed_period_types']),
            qj(w.get('excluded_periods') or []), qj(dims), q(w['unit']), q(w.get('currency')), ('null' if w.get('scale_to_base') is None else repr(float(w['scale_to_base']))),
            q(w['sign']), arr(w.get('allowed_nature') or ['REPORTED']), q(w.get('definition_constraint')), q(w.get('source_rule')), q(w.get('condition')), q(FN), q(sha)]) + ')')
out.append("insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency, scale_to_base, sign, allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256) values\n" + ",\n".join(rows) + "\non conflict (metric_id, rule_version) do nothing;")
# defs (chỉ mã draft/hold): dimension_schema kiểu hóa + đơn vị theo quy tắc, ghi before vào log
out.append("""with src as (select metric_id, dimensions, unit, scale_to_base from lib_metric_rules where rule_version = 1),
upd as (
  update lib_metric_defs d set dimension_schema = s.dimensions, unit = s.unit, unit_scale = s.scale_to_base, updated_at = now()
  from src s, lib_metric_defs old where d.metric_id = s.metric_id and old.metric_id = d.metric_id and d.status <> 'active'
  returning d.metric_id, old.dimension_schema as o_dims, old.unit as o_unit, old.unit_scale as o_scale, d.unit as n_unit)
insert into lib_registry_log (object, object_id, action, actor, before, after)
select 'rule', metric_id, 'w1_typed_dims', null, jsonb_build_object('dimension_schema', o_dims, 'unit', o_unit, 'unit_scale', o_scale),
       jsonb_build_object('unit', n_unit, 'source', %s) from upd;""" % q(FN))
# rà soát công thức
for f in d['formula_review']:
    out.append("update lib_metric_defs set formula_review = %s where metric_id = %s;" % (qj({k: f[k] for k in f if k != 'metric_id'} | {'source_file': FN, 'source_sha256': sha}), q(f['metric_id'])))
# 167 ánh xạ ứng viên W1: chỉ đánh dấu để rà soát, không đổi quyền
ids = [a['alias_id'] for a in d['wave1_alias_candidates']]
out.append("update lib_metric_aliases set meta = meta || '{\"w1_candidate_review_only\": true}'::jsonb where alias_id in (%s);" % ','.join(q(i) + '::uuid' for i in ids))
# entity
out.append("""update lib_entities set verification = 'unverified', evidence = null where verification is distinct from 'source_checked';
update lib_entities set note = coalesce(note || ' ', '') || 'Nhóm phân tích (tổng 4 cổ đông lớn), không phải pháp nhân nắm cổ phần; không cộng với thành viên.' where entity_id = 'ENT_MBB_TOP4_HOLDERS' and coalesce(note,'') not like '%Nhóm phân tích%';
update lib_entities set parent_entity_id = parent_entity_id, note = coalesce(note || ' ', '') || 'parent_entity_id chỉ là gợi ý cấu trúc, không chứng minh sở hữu trực tiếp/hiệu dụng.' where parent_entity_id is not null and coalesce(note,'') not like '%gợi ý cấu trúc%';
insert into lib_entities (entity_id, name, kind, ticker, exchange, parent_entity_id, status, verification, source, note) values
  ('ENT_FOX', 'FPT Telecom', 'company', 'FOX', 'UPCOM', null, 'draft', 'unverified', 'core_w1_2026-12-17', 'Cần tên pháp lý, sàn, tỷ lệ sở hữu FPT theo direct/effective/voting từ nguồn.'),
  ('ENT_FRT', 'FPT Retail', 'company', 'FRT', 'HOSE', null, 'draft', 'unverified', 'core_w1_2026-12-17', 'Cần tên pháp lý, tỷ lệ sở hữu FPT theo direct/effective/voting từ nguồn.'),
  ('ENT_SYNNEX_FPT', 'Synnex FPT', 'company', null, null, null, 'draft', 'unverified', 'core_w1_2026-12-17', 'Cần tên pháp lý và quan hệ với FPT (công ty con hay liên kết) từ nguồn.')
on conflict (entity_id) do nothing;""")
# receipt nhận bộ W1 (đã đối chiếu sha256 3 file với manifest)
MAN = {'name': 'REGISTRY_W1_HANDOFF_MANIFEST_v001.json', 'id': '1hO2i8qloetkW0NNz4B5qgekAfYvyiLrM', 'sha256': 'f3d16fbf93be1a0b76f4b5eb13c182c58a33c5b25641ce608b880284d2c3f6e3'}
files = [
  {'name': '2026-12-17_REGISTRY_W1_CORE_ACTION_HANDOFF.md', 'drive_file_id': '1JjxN5lZ1fsKnbrrQS-eMZ5QivqjieBb3', 'bytes': 6168, 'sha256': '77b11557d9d4b698bb5165c75b9f61b9af1beed7e17c2047c297659221d1ebac', 'sha256_check': 'MATCH'},
  {'name': FN, 'drive_file_id': '1awmEhjK4kSVebrgo-zpz8mJMVXTojSEz', 'bytes': 143249, 'sha256': sha, 'sha256_check': 'MATCH'},
  {'name': 'REGISTRY_W1_TEST_FIXTURES_v001.json', 'drive_file_id': '1aHY4Qr1Uuff7zAFgPyvxvjIAOcOi7XXQ', 'bytes': 16759, 'sha256': '9a7c34e3c3f0bcdfb462f97b247aa2d2dad76ccc5400916a02dd3d96ad0195ea', 'sha256_check': 'MATCH'}]
rk = 'RECEIPT_REG_W1_v001_20261217T1200Z_ACCEPTED'
counts = {'wave1_rules': len(d['wave1']), 'special_followup_rules': len(d['special_followup']), 'formula_review': len(d['formula_review']), 'alias_candidates_review_only': len(ids), 'blocking_aliases': len(d['blocking_aliases']), 'entities_added_draft': 3}
body = {'kind': 'INVSTOCK_REGISTRY_RECEIPT', 'receipt_key': rk, 'batch_key': 'REGISTRY_W1_v001', 'received_by': 'Core', 'status': 'accepted',
        'source_file_name': MAN['name'], 'source_file_id': MAN['id'], 'source_sha256': MAN['sha256'], 'target_registry_sha256_v001': '29ad2f0cdb72cda6f2ff24613aba99015e2eaf1c760cf5bf8d6c139ff7d31701',
        'files': files, 'loaded': counts,
        'policy': ['Quy tắc nạp ở trạng thái staging (lib_metric_rules.status=staging); không mã nào chuyển active.',
                   '167 ánh xạ ứng viên chỉ gắn cờ w1_candidate_review_only; không đổi quyền.',
                   'Receipt accepted = đã nhận và khớp hash, KHÔNG phải kết quả kiểm thử DB (xem báo cáo kiểm thử riêng).',
                   'Không ghi lib_observations production; không sửa v001.']}
out.append("insert into lib_registry_receipts (receipt_key,batch_key,source_file_name,source_file_id,source_sha256,status,registry_version,counts,reasons,body) values (%s,'REGISTRY_W1_v001',%s,%s,%s,'accepted',2,%s,'[]'::jsonb,%s) on conflict (receipt_key) do nothing;" % (q(rk), q(MAN['name']), q(MAN['id']), q(MAN['sha256']), qj(counts), qj(body)))
open(os.environ.get('OUT_SQL', 'reg_05.sql'), 'w').write('\n'.join(out) + '\n')
print(len(rows), len(d['formula_review']), len(ids), sha)
