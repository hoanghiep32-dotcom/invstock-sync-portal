#!/usr/bin/env python3
"""Sinh migration reg_10: BANK35 typed rules + reference fixtures + DB17 projections + CORP W1 source-recheck staging.

Đầu vào (tải từ Cloud 2 / 00_DATA_INTERFACE, đã kiểm sha256 với manifest Research):
  BANK35_RESEARCH_TYPED_RULES_v001.json, BANK35_REFERENCE_TESTS_v001.json,
  W1_CORP_COHORT_ROW_TRIAGE_v002.json, W1_PNJ_SOURCE_RECHECK_DELTA_v001.json, DB17 update.json (gói gốc, chỉ đọc).
Không ghi URL/ID Drive của nguồn Cloud 1 vào repo (repo công khai): chỉ tên file, sha256, trang/dòng/cột.

  python3 -I scripts/registry/gen_reg10_bank35_corp_w1.py <dir_with_inputs> > supabase/migrations/20261217_reg_10_bank35_corp_w1.sql
"""
import hashlib, json, sys, os
from decimal import Decimal

D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))


def load(name):
    b = open(os.path.join(D, name), 'rb').read()
    return json.loads(b), hashlib.sha256(b).hexdigest()


rules, rules_sha = load('rules.json')
tests, tests_sha = load('tests.json')
triage, triage_sha = load('triage.json')
delta, delta_sha = load('pnj_delta.json')
upd, _ = load('db17_update.json')
RULES_FILE = 'BANK35_RESEARCH_TYPED_RULES_v001.json'
TESTS_FILE = 'BANK35_REFERENCE_TESTS_v001.json'
TRIAGE_FILE = 'W1_CORP_COHORT_ROW_TRIAGE_v002.json'
DELTA_FILE = 'W1_PNJ_SOURCE_RECHECK_DELTA_v001.json'
assert rules_sha.startswith('a729857a'), rules_sha
assert tests_sha.startswith('a35b2d1d'), tests_sha
assert triage_sha.startswith('6c10e5b7'), triage_sha
assert delta_sha.startswith('9e01b7b6'), delta_sha


def lit(x):
    s = x if isinstance(x, str) else json.dumps(x, ensure_ascii=False, sort_keys=True)
    assert '$q$' not in s
    return '$q$' + s + '$q$'


def arr(xs):
    return 'array[' + ','.join(lit(x) for x in xs) + ']::text[]'


def canon(o):
    return hashlib.sha256(json.dumps(o, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


out = []
P = out.append
P('-- Registry v003 → BANK35 + CORP W1 (17/12, Research handoff REGISTRY_V003_BANK35_HANDOFF_MANIFEST_v001).')
P('-- SINH TỰ ĐỘNG bởi scripts/registry/gen_reg10_bank35_corp_w1.py — không sửa tay. Rollback: 20261217_reg_10_down.sql.')
P('-- Chỉ staging: không ghi lib_observations, không đổi status mã/alias, không đổi cờ ưu tiên, công thức không tự chạy.')
P(open(os.path.join(HERE, 'sql', 'reg_10_core.sql'), encoding='utf-8').read())

P("""
-- 6b) Ảnh chụp nền trước khi nạp (để tự kiểm B35-06/07/08 so sánh): 64 quan sát, cờ ưu tiên, alias, mã active
insert into lib_registry_log (object, object_id, action, actor, before, after)
select 'test', 'B35_BASELINE', 'baseline_snapshot', null, null, jsonb_build_object(
  'lib_observations', (select count(*) from lib_observations),
  'obs_md5', (select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), '')) from lib_observations),
  'preferred', (select count(*) from lib_observations where is_preferred),
  'unprefer_log', (select count(*) from lib_registry_log where action = 'unprefer_unverified'),
  'alias_md5', (select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) from lib_metric_aliases),
  'aliases', (select count(*) from lib_metric_aliases), 'mapping_eligible', (select count(*) from lib_metric_aliases where import_allowed),
  'active_metrics', (select count(*) from lib_metric_defs where status = 'active'),
  'db17_stage_rows', (select count(*) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01'),
  'db17_stage_md5', (select md5(coalesce(string_agg(source_obs_id || content_sha256 || dims::text, ',' order by source_obs_id), '')) from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01'),
  'approved_exports', (select count(*) from lib_registry_exports where approval_status = 'approved'))
where not exists (select 1 from lib_registry_log where object = 'test' and object_id = 'B35_BASELINE');
""")

# ---------- 6c) Xuất Registry: thêm lịch sử quy tắc và diff typed_rules_changed (Research yêu cầu) ----------
src4 = open(os.path.join(HERE, '..', '..', 'supabase', 'migrations', '20261217_reg_04_w1_gate_rules.sql'), encoding='utf-8').read()
i0 = src4.index('create or replace function invstock.lib_registry_build_export')
i1 = src4.index('grant execute on function invstock.lib_registry_build_export(timestamptz, uuid) to service_role;') + len('grant execute on function invstock.lib_registry_build_export(timestamptz, uuid) to service_role;')
fn = src4[i0:i1]
def rep(a, b):
    global fn
    assert fn.count(a) == 1, a
    fn = fn.replace(a, b)
rep("TTM hoãn ở W1.'", "TTM chỉ nhận khi lịch tài chính của tổ chức phát hành đã kiểm nguồn (BANK35).', 'Quy tắc hold_only (BANK_CAR_CURRENT) chỉ để tra cứu lịch sử: mọi số mới HOLD. Giới hạn min/max sai → reject; chi phí âm → HOLD, không tự đảo dấu.'")
rep("""'typed_rules', (select count(*) from lib_metric_rules where status <> 'retired'),""",
    """'typed_rules', (select count(*) from lib_metric_rules where status <> 'retired'),
      'typed_rules_hold_only', (select count(*) from lib_metric_rules where status <> 'retired' and hold_only),
      'typed_rules_retired', (select count(*) from lib_metric_rules where status = 'retired'),""")
rep("""    'relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' - 'decided_by' order by r.rel_id), '[]'::jsonb) from lib_metric_relations r where r.status <> 'retired'),""",
    """    'typed_rules_history', (select coalesce(jsonb_agg(jsonb_build_object('metric_id', r.metric_id, 'rule_version', r.rule_version, 'status', r.status,
                  'source_file', r.source_file, 'change_note', r.change_note,
                  'superseded_by', (select max(n.rule_version) from lib_metric_rules n where n.metric_id = r.metric_id and n.rule_version > r.rule_version))
                  order by r.metric_id, r.rule_version), '[]'::jsonb) from lib_metric_rules r where r.status = 'retired'),
    'relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' - 'decided_by' order by r.rel_id), '[]'::jsonb) from lib_metric_relations r where r.status <> 'retired'),""")
rep("""      'typed_rules_added', jsonb_array_length(coalesce(b->'typed_rules','[]'::jsonb)) - jsonb_array_length(coalesce(prev.body->'typed_rules','[]'::jsonb)))""",
    """      'typed_rules_added', jsonb_array_length(coalesce(b->'typed_rules','[]'::jsonb)) - jsonb_array_length(coalesce(prev.body->'typed_rules','[]'::jsonb)),
      'typed_rules_changed', jsonb_build_object(
        'added', (select coalesce(jsonb_agg((n->>'metric_id') || '@v' || (n->>'rule_version') order by n->>'metric_id'), '[]'::jsonb) from jsonb_array_elements(b->'typed_rules') n
                  where not exists (select 1 from jsonb_array_elements(coalesce(prev.body->'typed_rules','[]'::jsonb)) o where o->>'metric_id' = n->>'metric_id' and o->>'rule_version' = n->>'rule_version')),
        'retired_or_removed', (select coalesce(jsonb_agg((o->>'metric_id') || '@v' || (o->>'rule_version') order by o->>'metric_id'), '[]'::jsonb) from jsonb_array_elements(coalesce(prev.body->'typed_rules','[]'::jsonb)) o
                  where not exists (select 1 from jsonb_array_elements(b->'typed_rules') n where n->>'metric_id' = o->>'metric_id' and n->>'rule_version' = o->>'rule_version')),
        'modified', (select coalesce(jsonb_agg(jsonb_build_object('rule', (n->>'metric_id') || '@v' || (n->>'rule_version'),
                       'fields', (select jsonb_agg(k order by k) from jsonb_object_keys(n) k where n->k is distinct from o->k))), '[]'::jsonb)
                  from jsonb_array_elements(b->'typed_rules') n join jsonb_array_elements(coalesce(prev.body->'typed_rules','[]'::jsonb)) o
                    on o->>'metric_id' = n->>'metric_id' and o->>'rule_version' = n->>'rule_version' where n <> o),
        'note', 'So sánh theo metric_id@rule_version; v1 retired nằm trong typed_rules_history.'))""")
P('\n-- 6c) lib_registry_build_export: thêm typed_rules_history + diff.typed_rules_changed (phần còn lại giữ nguyên reg_04).')
P(fn)

# ---------- 7) 35 quy tắc BANK (34 đề xuất + BANK_CAR_CURRENT chỉ tra cứu lịch sử) ----------
P('\n-- 7) 35 quy tắc BANK35 v1 (staging). BANK_CAR_CURRENT: hold_only (chỉ tra cứu lịch sử, không nhận số mới).')
assert len(rules['rules']) == 35 and len({r['metric_id'] for r in rules['rules']}) == 35
for r in rules['rules']:
    assert r['rule_version_proposed'] == 1 and r['status'] == 'staging' and r['formula_exec_allowed'] is False and r['activation_allowed'] is False
    hold_only = r['disposition'] == 'HOLD_ONLY_LEGACY_LOOKUP'
    assert hold_only == (r['metric_id'] == 'BANK_CAR_CURRENT')
    note = 'BANK35 v1 từ Research; ' + ('CHỈ TRA CỨU LỊCH SỬ — mọi số mới HOLD.' if hold_only else r['disposition'])
    P("insert into lib_metric_rules (metric_id, rule_version, cohort, status, scope_allowed, allowed_period_types, excluded_periods, dimensions, unit, currency, scale_to_base, sign,"
      " allowed_nature, definition_constraint, source_rule, condition, source_file, source_sha256, nature_basis, calculated_requires_lineage, change_note, hold_only, limits, disposition, formula_reference_only)"
      f" values ({lit(r['metric_id'])}, 1, {lit(r['cohort'])}, 'staging', {arr(r['scope_allowed'])}, {arr(r['allowed_period_types'])}, {lit(r['excluded_periods'])}::jsonb,"
      f" {lit(r['dimensions'])}::jsonb, {lit(r['unit'])}, {lit(r['currency']) if r['currency'] else 'null'}, {r['scale_to_base'] if r['scale_to_base'] is not None else 'null'}, {lit(r['sign'])},"
      f" {arr(r['allowed_nature'])}, {lit(r['definition_constraint'])}, {lit(r['source_rule'])}, {lit(r['condition'])}, {lit(RULES_FILE)}, {lit(rules_sha)},"
      f" {lit(r['nature_basis'])}::jsonb, {'true' if r['calculated_requires_lineage'] else 'false'}, {lit(note)}, {'true' if hold_only else 'false'},"
      f" {lit(r['limits_proposed'] or {})}::jsonb, {lit(r['disposition'])}, {lit(r['formula_reference_only']) if r['formula_reference_only'] else 'null'})"
      " on conflict (metric_id, rule_version) do nothing;")
P("insert into lib_registry_log (object, object_id, action, actor, before, after)\n"
  "select 'rule', metric_id, 'bank35_rule_v1_staged', null, null, jsonb_build_object('rule_version', 1, 'status', status, 'hold_only', hold_only, 'limits', limits, 'source_sha256', source_sha256)\n"
  f"from lib_metric_rules r where source_file = {lit(RULES_FILE)} and not exists (select 1 from lib_registry_log l where l.object = 'rule' and l.object_id = r.metric_id and l.action = 'bank35_rule_v1_staged');")

# ---------- 8) Fixture tham chiếu ----------
P('\n-- 8) 122 fixture BANK35 (đúng nguyên văn inputs/expected của Research).')
assert len(tests['fixtures']) == 122
for f in tests['fixtures']:
    P(f"insert into lib_registry_reference_fixtures (suite, fixture_id, inputs, expected, source_file, source_sha256) values ('BANK35_v001', {lit(f['id'])}, {lit(f['inputs'])}::jsonb, {lit(f['expected'])}, {lit(TESTS_FILE)}, {lit(tests_sha)}) on conflict do nothing;")

# ---------- 9) DB17: chiếu có phiên bản (dòng gốc giữ nguyên) ----------
P('\n-- 9) DB17: 5 bản chiếu v1 theo db17_projection của Research; dòng staging gốc và gói ZIP giữ nguyên.')
obs_by_id = {o['source_obs_id']: o for o in upd['observations']}
P('do $db17$ begin')
P("if exists (select 1 from lib_observations_stage where stage_batch = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01') then")
for p in rules['db17_projection']:
    o = obs_by_id[p['source_obs_id']]
    assert canon(o) == p['raw_row_sha256_canonical_local'], ('canonical hash mismatch', p['source_obs_id'])
    alias = f"(select alias_id from lib_metric_aliases where ticker = 'MBB' and legacy_key = {lit(o['legacy_key'])} and status <> 'retired' order by alias_version desc limit 1)"
    P(f"  perform lib_registry_project_stage_row({lit(p['source_obs_id'])}, 1, {lit(p['proposed_dimensions'])}::jsonb, {alias},"
      f" {lit('BANK35 db17_projection (Research): ' + p['method'] + ' | lịch: ' + p['calendar_basis'])}, {lit(RULES_FILE)}, {lit(p['source_sha256'])}, {lit(p['raw_row_sha256_canonical_local'])});")
P('end if; end $db17$;')

# ---------- 10) Alias số cổ phiếu lưu hành MBB (Core cấp, proposed, không nhập) ----------
sa = rules['shares_alias_proposal']
P('\n-- 10) Alias đề xuất MBB → CORP_SHARES_OUTSTANDING (cuối kỳ, cổ phiếu phổ thông). Không phải bình quân gia quyền EPS. proposed → không nhập.')
meta = {'proposal_file': RULES_FILE, 'proposal_sha256': rules_sha, 'condition': sa['condition'],
        'evidence': {k: v for k, v in sa['evidence'].items() if k != 'source_url'},
        'not_this': ['authorized_shares', 'charter_capital', 'weighted_average_shares_for_eps', 'planned_shares'],
        'allocated_by': 'Core', 'effective_import': False}
P("insert into lib_metric_aliases (source_system, ticker, legacy_key, label_raw, unit_raw, action, target_metric_id, dims, scope, period_type_rule, alias_version, status,"
  " source_review_file, source_review_sha256, note, meta, batch_key)"
  f" values ('research_package', 'MBB', {lit(sa['proposed_legacy_key'])}, 'Số cổ phiếu phổ thông đang lưu hành cuối kỳ', 'cp', 'REUSE_EXISTING', {lit(sa['target_metric_id'])},"
  f" {lit(sa['dimensions'])}::jsonb, {lit(sa['scope'])}, {lit(sa['period_type'])}, 1, 'proposed', {lit(RULES_FILE)}, {lit(rules_sha)},"
  f" {lit('Core cấp alias theo shares_alias_proposal; chỉ staging; số bình quân gia quyền dùng tính EPS KHÔNG thuộc mã này.')}, {lit(meta)}::jsonb, 'BANK35_v001')"
  " on conflict (source_system, ticker, legacy_key, alias_version) do nothing;")
P('do $sh$ begin')
P("if exists (select 1 from lib_observations_stage where source_obs_id = 'MBB-20261217-DB17-REAL-SOURCE-STAGING-01-07') then")
o7 = obs_by_id['MBB-20261217-DB17-REAL-SOURCE-STAGING-01-07']
P(f"  perform lib_registry_project_stage_row('MBB-20261217-DB17-REAL-SOURCE-STAGING-01-07', 1, {lit(o7['dimensions'])}::jsonb,"
  " (select alias_id from lib_metric_aliases where source_system = 'research_package' and ticker = 'MBB' and legacy_key = 'CORP_SHARES_OUTSTANDING' and alias_version = 1),"
  f" 'Dims giữ nguyên gói gốc; chỉ gắn alias Core cấp (shares_alias_proposal). Không sửa dòng gốc.', {lit(RULES_FILE)}, {lit(sa['evidence']['source_sha256'])}, {lit(canon(o7))});")
P('end if; end $sh$;')

# ---------- 11) Rà soát 31 alias MBB (giữ mapping_eligible, HOLD dòng) ----------
P('\n-- 11) 31 alias MBB: ghi quyết định rà soát từng alias (mapping_eligible giữ nguyên; dòng HOLD tới khi đủ nguồn/phạm vi/kỳ/dims).')
for a in rules['alias_review']:
    P("insert into lib_registry_row_reviews (review_batch, alias_id, ticker, legacy_key, target_metric_id, research_disposition, core_decision, reasons, obs)"
      f" select 'BANK35_MBB_ALIAS_REVIEW_v001', alias_id, 'MBB', {lit(a['legacy_key'])}, {lit(a['target_metric_id'])}, {lit(a['disposition'])}, 'HOLD_ROW_MAPPING_ELIGIBLE_UNCHANGED',"
      f" {lit(['required_dims:' + ','.join(a['required_dims']), 'note:' + (a.get('note') or '')])}::jsonb, {lit({'base_scope': a['base_scope'], 'base_period_type_rule': a['base_period_type_rule'], 'base_dims': a['base_dims']})}::jsonb"
      f" from lib_metric_aliases where ticker = 'MBB' and legacy_key = {lit(a['legacy_key'])} and status <> 'retired' and alias_version = {a['alias_version']}"
      " on conflict (review_batch, ticker, legacy_key) do nothing;")

# ---------- 12) CORP W1: 66 vị trí khớp nguồn → chuỗi nguồn khác nhau, staging; còn lại HOLD có lý do ----------
P('\n-- 12) CORP W1: rà 167 alias (triage v002 + PNJ delta v001). 66 vị trí khớp nguồn KHÔNG = 66 quan sát: gộp theo chuỗi nguồn.')
delta_by_alias = {r['alias_id']: r for r in delta['rows']}
ce = {x['alias_id']: x for x in delta['additional_counterevidence']}
conflict_alias = {r['alias_id'] for r in triage['rows'] if r['disposition'] == 'SOURCE_MATCH_STAGING_CANDIDATE' and r.get('preferred_replacement_allowed') is False}
src_delta = delta['sources']
series = {}
reviews = []
for r in triage['rows']:
    d = delta_by_alias.get(r['alias_id'])
    disp = d['disposition'] if d else r['disposition']
    rv = {'alias_id': r['alias_id'], 'ticker': r['ticker'], 'legacy_key': r['legacy_key'], 'target': r.get('target'),
          'research_disposition': disp + (' (PNJ delta v001; trước: ' + r['disposition'] + ')' if d else ''), 'reasons': [], 'source': None, 'obs': None, 'key': None}
    if disp == 'SOURCE_MATCH_STAGING_CANDIDATE':
        s = (d or r)['source_recheck']
        if d:
            src = src_delta[s['source_id']]
            src_info = {'file': src['file'], 'sha256': src['sha256'], 'vintage': src['vintage'], 'publication_date': s.get('publication_date_inherited'),
                        'publication_basis': src.get('publication_date_status'), 'page_pdf_1based': s['page_pdf_1based'], 'statement_line_code': s['statement_line_code'],
                        'source_column': s['source_column'], 'raw_value_vnd': s['raw_value_vnd'], 'from': DELTA_FILE}
            val = s['normalized_value_ty_vnd']; ptype = s['period_type']
        else:
            src = s['source']
            src_info = {'file': src['file'], 'sha256': src['sha256'], 'vintage': src['vintage'], 'publication_date': src.get('publication_date'),
                        'publication_basis': src.get('publication_basis'), 'page_pdf_1based': s['page_pdf_1based'], 'statement_line_code': s['statement_line_code'],
                        'source_column': s['source_column'], 'raw_value_vnd': s['raw_value_vnd'], 'from': TRIAGE_FILE}
            val = s['normalized_value_tỷ_vnd']; ptype = s['proposed_period_type']
        assert s['nature'] == 'REPORTED'
        assert Decimal(str(s['raw_value_vnd'])) / Decimal(10**9) == Decimal(val), (r['alias_id'], val)
        obs = {'ticker': r['ticker'], 'metric_id': r['target'], 'period_type': ptype, 'period_start': s.get('period_start'), 'period_end': s['period_end'],
               'scope': s['scope'], 'value': None, 'unit': 'tỷ VND', 'nature': 'REPORTED',
               'dims': {'measurement_basis': s['measurement_basis'], 'consolidation_basis': s['consolidation_basis']},
               'source_vintage': src_info['vintage'], 'origin': 'issuer', 'status': 'candidate', 'is_preferred': False,
               'source_locator': f"{src_info['file']} | sha256 {src_info['sha256'][:16]}… | trang PDF {src_info['page_pdf_1based']} | mã số {src_info['statement_line_code']} | cột {src_info['source_column']}",
               'source_disclosed_on': src_info['publication_date']}
        rv['source'] = src_info
        rv['value_text'] = val
        rv['obs'] = obs
        key = '|'.join(str(x) for x in (obs['ticker'], obs['metric_id'], obs['period_type'], obs['period_start'] or '-', obs['period_end'], obs['scope'],
                                         json.dumps(obs['dims'], sort_keys=True), obs['source_vintage']))
        rv['key'] = key
        if r['alias_id'] in conflict_alias:
            rv['decision'] = 'HOLD_VINTAGE_CONFLICT_RESEARCH'
            rv['reasons'] = ['FY2025 bản kiểm toán khác số dư đầu kỳ trên BCTC Q3/2026; giữ cả hai, không thay ưu tiên (preferred_replacement_allowed=false).']
        else:
            series.setdefault(key, []).append(rv)
            rv['decision'] = None  # quyết định sau khi validate (SQL)
    elif r['alias_id'] in ce:
        rv['decision'] = 'HOLD_VINTAGE_AND_METHOD_RECONCILIATION'
        rv['reasons'] = ['Phản chứng Q2/2026 (PNJ delta): số kế thừa tính toán lệch BCTC Q2 ' + ce[r['alias_id']]['reported_minus_inherited_ty_vnd'] + ' tỷ; Research xác minh.']
    elif disp == 'HOLD_DASH_ZERO_SEMANTICS':
        rv['decision'] = 'HOLD_DASH_ZERO_SEMANTICS'
        rv['reasons'] = ['Nguồn ghi "-" — không tự chuyển thành 0 khi chưa thống nhất ngữ nghĩa.']
    else:
        rv['decision'] = disp if disp.startswith('HOLD_') else 'HOLD_' + disp
        rv['reasons'] = ['Research chưa xếp vào nhóm khớp nguồn: ' + disp]
    reviews.append(rv)
for a in delta_by_alias:
    assert any(r['alias_id'] == a for r in triage['rows']), a
positions = sum(1 for rv in reviews if rv['research_disposition'].startswith('SOURCE_MATCH'))
assert positions == 66, positions
# trùng nguồn: cùng khóa chuỗi phải cùng giá trị, nếu khác → HOLD xung đột
stage_rows = []
for key, rvs in sorted(series.items()):
    vals = {rv['value_text'] for rv in rvs}
    sid = 'CORP_W1_SRC_v001:' + hashlib.sha256(key.encode()).hexdigest()[:20]
    if len({str(Decimal(v)) for v in vals}) > 1:
        for rv in rvs:
            rv['decision'] = 'HOLD_SAME_SERIES_VALUE_CONFLICT'; rv['reasons'] = ['Cùng chuỗi nguồn nhưng khác giá trị: ' + ', '.join(sorted(vals))]
        continue
    for i, rv in enumerate(rvs):
        rv['stage_source_obs_id'] = sid
        rv['provenance_rank'] = i
    o = dict(rvs[0]['obs']); o['source_obs_id'] = sid
    stage_rows.append((o, rvs[0]['value_text'], [rv['alias_id'] for rv in rvs]))

P('create temp table _w1 (ord int, alias_id uuid, ticker text, legacy_key text, target text, research_disposition text, decision text, reasons jsonb, series_key text, source jsonb, obs jsonb, value_text text, stage_source_obs_id text, provenance_rank int);')
for i, rv in enumerate(reviews):
    P("insert into _w1 values (" + ', '.join([str(i), lit(rv['alias_id']) + '::uuid', lit(rv['ticker']), lit(rv['legacy_key']), lit(rv['target']) if rv['target'] else 'null',
      lit(rv['research_disposition']), lit(rv['decision']) if rv['decision'] else 'null', lit(rv['reasons']) + '::jsonb', lit(rv['key']) if rv['key'] else 'null',
      lit(rv['source']) + '::jsonb' if rv['source'] else 'null', lit(rv['obs']) + '::jsonb' if rv['obs'] else 'null', lit(rv.get('value_text')) if rv.get('value_text') else 'null',
      lit(rv.get('stage_source_obs_id')) if rv.get('stage_source_obs_id') else 'null', str(rv.get('provenance_rank', 'null'))]) + ');')
P(r"""
do $w1$
declare x record; v jsonb; g jsonb; aid uuid; rows jsonb := '[]'::jsonb; o jsonb; st jsonb; dec text;
begin
  for x in select * from _w1 order by ord loop
    -- alias trên DB chính theo alias_id; DB thử nghiệm cục bộ theo (ticker, legacy_key)
    select alias_id into aid from lib_metric_aliases where alias_id = x.alias_id;
    if aid is null then select alias_id into aid from lib_metric_aliases where ticker = x.ticker and legacy_key = x.legacy_key and status <> 'retired' order by alias_version desc limit 1; end if;
    v := null; g := null; dec := x.decision; o := null;
    if x.obs is not null then
      o := x.obs || jsonb_build_object('value', x.value_text::numeric);
      v := lib_registry_validate_obs(o);
      g := case when aid is null then jsonb_build_object('allowed', false, 'reasons', jsonb_build_array('alias_not_found')) else lib_registry_import_gate(aid, o, false) end;
      if coalesce((g->>'allowed')::boolean, false) then raise exception 'w1_guard: gate unexpectedly open for %', x.legacy_key; end if;
      if dec is null then
        dec := case when v->>'status' <> 'valid' then 'HOLD_VALIDATION_' || upper(v->>'status')
                    when x.provenance_rank = 0 then 'STAGED_SOURCE_SERIES_GATE_CLOSED'
                    else 'PROVENANCE_ONLY_SAME_SOURCE_SERIES' end;
        if v->>'status' = 'valid' and x.provenance_rank = 0 then
          rows := rows || (o || jsonb_build_object('source_obs_id', x.stage_source_obs_id));
        end if;
      end if;
    end if;
    insert into lib_registry_row_reviews (review_batch, alias_id, ticker, legacy_key, target_metric_id, research_disposition, core_decision, reasons, source_series_key, source, obs, validation, gate, stage_source_obs_id)
    values ('CORP_W1_REVIEW_v001', aid, x.ticker, x.legacy_key, x.target, x.research_disposition, dec, x.reasons, x.series_key, x.source, o, v, g,
            case when dec in ('STAGED_SOURCE_SERIES_GATE_CLOSED','PROVENANCE_ONLY_SAME_SOURCE_SERIES') then x.stage_source_obs_id end)
    on conflict (review_batch, ticker, legacy_key) do nothing;
  end loop;
  if jsonb_array_length(rows) > 0 then
    st := lib_registry_stage_batch('CORP_W1_SOURCE_RECHECK_v001', rows, encode(extensions.digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
    insert into lib_registry_log (object, object_id, action, actor, before, after)
    values ('batch', 'CORP_W1_SOURCE_RECHECK_v001', 'stage_corp_w1_source_series', null, null,
            jsonb_build_object('stage', st, 'positions_source_match', (select count(*) from _w1 where research_disposition like 'SOURCE_MATCH%'),
                               'series_staged', jsonb_array_length(rows)));
  end if;
end $w1$;
drop table _w1;""")
assert len(stage_rows) > 0

# ---------- 13) Biên nhận bộ bàn giao BANK35 ----------
P('\n-- 13) Biên nhận bộ bàn giao (accepted = nhận đủ, khớp hash; KHÔNG phải kết quả kiểm thử).')
man, man_sha = load('manifest.json')
assert man_sha.startswith('147201d5')
files = [dict(f, sha256_check='MATCH (Core tải lại từ Cloud 2, tính sha256 trên đúng bytes)') for f in man['files']]
files.append({'name': DELTA_FILE, 'bytes': os.path.getsize(os.path.join(D, 'pnj_delta.json')), 'sha256': delta_sha,
              'sha256_check': 'MATCH với chính file trên Drive; file KHÔNG có trong manifest (Research tạo sau) — nhận như bổ sung riêng'})
counts = {'typed_rules_staged': 35, 'hold_only_rules': 1, 'reference_fixtures': 122, 'db17_projections': 5, 'shares_alias_proposed': 1,
          'mbb_alias_reviews': len(rules['alias_review']), 'corp_w1_alias_reviews': len(reviews), 'corp_w1_source_match_positions': positions,
          'corp_w1_series_candidates': len(stage_rows)}
body = {'kind': 'INVSTOCK_REGISTRY_RECEIPT', 'receipt_key': 'RECEIPT_REG_V003_BANK35_v001_20261217_ACCEPTED', 'batch_key': 'BANK35_HANDOFF_v001',
        'received_by': 'Core', 'status': 'accepted', 'source_file_name': 'REGISTRY_V003_BANK35_HANDOFF_MANIFEST_v001.json', 'source_sha256': man_sha,
        'target_registry_sha256_v003': man['target_registry_sha256'], 'files': files, 'loaded': counts,
        'policy': ['accepted = nhận đủ và khớp hash; KHÔNG phải kết quả kiểm thử DB (xem báo cáo kiểm thử riêng).',
                   'Quy tắc ở trạng thái staging; không mã nào đổi status; không alias nào đổi status/quyền.',
                   'Không ghi lib_observations; không sửa ZIP/dòng gốc DB17; công thức không tự chạy.']}
P("insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_file_id, source_sha256, status, registry_version, counts, reasons, body)"
  f" values ({lit(body['receipt_key'])}, 'BANK35_HANDOFF_v001', 'REGISTRY_V003_BANK35_HANDOFF_MANIFEST_v001.json', '1qPKgYFTYZBxIIHZMbFS6gMJNl0mCWl-d', {lit(man_sha)}, 'accepted',"
  f" (select max(version) from lib_registry_exports), {lit(counts)}::jsonb, '[]'::jsonb, {lit(body)}::jsonb) on conflict (receipt_key) do nothing;")
print('\n'.join(out))
print(f"-- stats: rules=35 fixtures=122 corp_w1_positions={positions} distinct_series_candidates={len(series)} stage_rows_expected<= {len(stage_rows)} reviews={len(reviews)}", file=sys.stderr)
