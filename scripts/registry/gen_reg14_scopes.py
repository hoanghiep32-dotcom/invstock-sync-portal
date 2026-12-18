#!/usr/bin/env python3
"""Lập 3 phạm vi reg_14 từ hồ sơ Research (đọc tệp đầu vào; không ghi DB, không chứa dữ liệu Research trong repo).

Cách dùng: python3 -I gen_reg14_scopes.py <input_dir> <prod_rows.txt> <out_dir>
  input_dir: dec.json (MBB_64_RESEARCH_DECISIONS_v003), src.json (MBB_METRIC_SOURCE_CHECKS_v001), manifest.json,
             handoff.md, pnj.json (PNJ_RECONCILIATION_v001), corp.json (CORP_W1_34_RESEARCH_v001)
  prod_rows.txt: index|exists|key_match|value|is_preferred|status|scope|dims_key|vintage|defv|... (SELECT chỉ đọc trên máy chủ)
Đầu ra: <scope_key>.json (bytes chuẩn: sort_keys, separators (',',':'), ensure_ascii=False) + scopes_summary.json.
Phạm vi không chứa đường dẫn (URL/Drive); nguồn được nhận diện bằng tên tài liệu, loại, ngày công bố và SHA-256 nếu có bytes gốc.
"""
import hashlib, json, sys
from decimal import Decimal
from pathlib import Path

inp, prod_path, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
sha = lambda b: hashlib.sha256(b).hexdigest()
fsha = lambda name: sha((inp / name).read_bytes())
canon = lambda o: json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
FOUNDER_MSG = 'cmsg_016tfZrLx9ezjKtULUQ4yNeuDyFS1BbfVWX8ViuCS6eyEg'  # 18/12 17:05 VN: duyệt xây reg_14, NPL giữ số cũ, STANDALONE_ONLY
REG = {'registry_version': 4, 'registry_sha256': 'eeacf64d2cb8da498f629247edda1ac31f8973a0549b9e2d0c1e062f91ebdab4'}

def num(x):
    """JSON number giữ đúng chữ số thập phân của chuỗi gốc."""
    d = Decimal(str(x))
    f = float(d)
    assert Decimal(repr(f)) == d, (x, repr(f))
    return f

# ---------------- MBB_NORM_SCOPE_v002 ----------------
dec = json.loads((inp / 'dec.json').read_text())
src = json.loads((inp / 'src.json').read_text())
prod = {}
for line in prod_path.read_text().splitlines():
    f = line.split('|'); prod[int(f[0])] = f
KIND = {'Q1': 'ISSUER_PRIMARY', 'Q2': 'ISSUER_PRIMARY', 'Q3': 'ISSUER_PRIMARY', 'Q4': 'ISSUER_PRIMARY',
        'AR24': 'ISSUER_ANNUAL_REPORT', 'AR25': 'ISSUER_ANNUAL_REPORT', 'CAR': 'ISSUER_REGULATORY', 'S4': 'THIRD_PARTY'}
PRECISION = set(range(35, 43)) | {3}
RECALC = {25, 26}
EXTERNAL = {63}
USAGE = {27: 'STANDALONE_ONLY', 28: 'STANDALONE_ONLY', 63: 'EXTERNAL_TTM_ONLY'}
KEEP_LEGACY_VALUE = {44, 45}  # Research xác nhận giữ nguyên hai giá trị NPL (Founder 18/12 17:05)

used = sorted({r['review_source'] for r in dec['rows'] if r.get('proposed_only')})
sources = {}
for k in used:
    s = src['sources'][k]
    disc = s.get('disclosed_on') or s.get('posted') or s.get('report_date')
    e = {'kind': KIND[k], 'document': s.get('title') or s.get('document'), 'disclosed_on': disc,
         'locator_scope': s.get('locator') or None}
    if s.get('sha256'): e['sha256'] = s['sha256']
    if KIND[k] == 'THIRD_PARTY': e['provider'] = s.get('provider')
    sources[k] = {a: b for a, b in e.items() if b is not None}

rows, held = [], []
for r in dec['rows']:
    i = r['index']; f = prod[i]; p = r.get('proposed_only')
    if not p:
        held.append({'index': i, 'obs_id': r['obs_id'], 'value': f[3] or None, 'is_preferred': f[4] == 't', 'status': f[5],
                     'reason': r['review_disposition']})
        continue
    obs = {k: v for k, v in p.items() if v is not None}
    obs['ticker'] = 'MBB'
    obs['value'] = num(f[3]) if i in KEEP_LEGACY_VALUE else num(p['value'])
    rel = ('PRECISION_OF' if i in PRECISION else 'RECALCULATED_FROM_SAME_INPUTS' if i in RECALC
           else 'EXTERNAL_SOURCE' if i in EXTERNAL else 'NORMALIZED_REPRESENTATION_OF')
    rows.append({'index': i, 'legacy_obs_id': r['obs_id'], 'legacy_value': f[3], 'legacy_is_preferred': f[4] == 't',
                 'legacy_status': f[5], 'legacy_scope': f[6], 'relation': rel, 'usage_restriction': USAGE.get(i, 'NONE'),
                 'source_key': r['review_source'], 'research_disposition': r['review_disposition'], 'obs': obs})

mbb = {
    'kind': 'NORMALIZE', 'scope_key': 'MBB_NORM_SCOPE_v002', 'version': 2, 'mode': 'NORMALIZE_LEGACY_ADD_ONLY',
    'source_vintage': 'NORM:MBB_NORM_SCOPE_v002', 'ticker': 'MBB', 'exchange': 'HOSE', **REG,
    'entity': {'entity_id': 'ENT_MBB', 'verification_version': 1,
               'evidence_sha256': '19a1b8409cbd4d77124c11f14abfd7a20ab567df788c1e0be366780967edb07a'},
    'flags': {'production_import_allowed': False, 'publication_allowed': False, 'preferred_change_allowed': False,
              'overwrite_allowed': False, 'db17_replay_allowed': False},
    'research': {'decisions_file': 'MBB_64_RESEARCH_DECISIONS_v003.json', 'decisions_sha256': fsha('dec.json'),
                 'source_checks_file': 'MBB_METRIC_SOURCE_CHECKS_v001.json', 'source_checks_sha256': fsha('src.json'),
                 'manifest_file': 'MBB_REGISTRY_8_MANIFEST_v001.json', 'manifest_sha256': fsha('manifest.json'),
                 'handoff_file': '2026-12-18_MBB_REGISTRY_8_RESEARCH_TO_CORE_v001.md', 'handoff_sha256': fsha('handoff.md'),
                 'confirmations': ['NPL 44–45 giữ đúng giá trị cũ', 'Số dư dự phòng 27–28 STANDALONE_ONLY'],
                 'founder_message_id': FOUNDER_MSG},
    'supersedes_scope': {'scope_key': 'MBB_NORM_SCOPE_v001', 'sha256': '2f6ce2c6e1fe376b9331802cccb81794275a61bb8619a36c23ae4a3a261c6625',
                         'change': 'NPL 44–45 giữ số cũ; thêm quan hệ, điều kiện sử dụng, nguồn chứng từ vào phạm vi khóa hash'},
    'preference_policy': 'Không đổi ưu tiên. 20 cờ cũ giữ nguyên; dòng chuẩn hóa là candidate, không ưu tiên; đổi ưu tiên cần quyết định riêng.',
    'sources': sources, 'held': held, 'expected_rows': len(rows), 'rows': rows,
}

# ---------------- Stage NVL ----------------
corp = json.loads((inp / 'corp.json').read_text())
pnj = json.loads((inp / 'pnj.json').read_text())
VINT = {'nvl3': 'Q3_2026_ISSUER_CONSOLIDATED', 'nvl22': 'FY2022_AUDITED_CONSOLIDATED', 'nvl23': 'FY2023_AUDITED_CONSOLIDATED',
        'nvl25': 'FY2025_AUDITED_CONSOLIDATED'}
DIMS = {'measurement_basis': 'AS_REPORTED', 'consolidation_basis': 'AS_REPORTED_PERIMETER'}
UNIT = lambda m: 'VND/cp' if m == 'CORP_EPS_BASIC' else 'tỷ VND'

def src_entry(s, vint):
    e = {'kind': 'ISSUER_PRIMARY', 'document': s['title'], 'sha256': s['sha256'], 'disclosed_on': s.get('disclosed_on'), 'vintage': vint}
    if not s.get('disclosed_on'): e['disclosed_on_null_reason'] = 'Research: chưa xác minh riêng ngày công bố; không lấy ngày trong tên tệp.'
    return e

def period(p):
    p = p.strip()
    if p.startswith('30/09/2026'): return 'POINT', None, '2026-09-30'
    if p in ('9M2026', '9T2026'): return 'YTD', '2026-01-01', '2026-09-30'
    if p.startswith('9M2025'): return 'YTD', '2025-01-01', '2025-09-30'
    if p == 'Q3 2026': return 'Q', '2026-07-01', '2026-09-30'
    if p.isdigit(): return 'FY', f'{p}-01-01', f'{p}-12-31'
    raise ValueError(p)

nvl_sources = {k: src_entry(corp['sources'][k], VINT[k]) for k in sorted({r['reported_source'] for r in corp['rows'] if r['ticker'] == 'NVL'})}
nvl_rows = []
for r in [x for x in corp['rows'] if x['ticker'] == 'NVL']:
    if r['review'].startswith('SAME_SOURCE'):
        continue  # NVL-K01 trùng nguồn financial_forensics/0, không lập bản trùng
    pt, ps, pe = period(r['period'])
    s = corp['sources'][r['reported_source']]
    restated = 'restated' in str(r.get('line', '')) or 'trình bày lại' in r['period']
    val = num(r['source_raw']) if r['target'] == 'CORP_EPS_BASIC' else num(Decimal(r['source_raw']) / Decimal(10**9))
    assert Decimal(str(val)) == Decimal(r['normalized'])
    obs = {'ticker': 'NVL', 'metric_id': r['target'], 'period_type': pt, 'period_end': pe, 'scope': 'consolidated', 'unit': UNIT(r['target']),
           'nature': 'REPORTED', 'dims': DIMS, 'value': val,
           'source_locator': f"{s['title']} | sha256 {s['sha256'][:16]}… | trang PDF {r['page']} | mã số {r['line']}",
           'source_disclosed_on': s.get('disclosed_on'),
           'source_vintage': VINT[r['reported_source']] + ('_RESTATED_COMPARATIVE' if restated else ''),
           'source_obs_id': 'CORP_W1_NVL_SRC_v001:' + sha((r['alias_id'] + r['period']).encode())[:20]}
    if ps: obs['period_start'] = ps
    obs = {k: v for k, v in obs.items() if v is not None}
    row = {'alias_id': r['alias_id'], 'legacy_key': r['legacy_key'], 'source_key': r['reported_source'], 'legacy_value': r['legacy'],
           'round_decimals': r['round_decimals'], 'obs': obs}
    if restated: row['vintage_override'] = obs['source_vintage']
    if r['target'] == 'CORP_EPS_BASIC':
        # quy tắc EPS cần dims eps_basis + share_adjustment_basis; Research chưa cung cấp, Core không tự suy → vào stage ở trạng thái HOLD
        row['expected_hold'] = True
        row['hold_reason'] = 'dim_missing:eps_basis,share_adjustment_basis (chờ Research)'
    nvl_rows.append(row)
nvl_rows.sort(key=lambda x: (x['obs']['metric_id'], x['obs']['period_end'], x['obs']['period_type']))
for n, x in enumerate(nvl_rows, 1): x['index'] = n
nvl = {'kind': 'STAGE', 'scope_key': 'STAGE_NVL_CORP_W1_SCOPE_v001', 'version': 1, 'mode': 'STAGE_CANDIDATE_GATE_CLOSED',
       'stage_batch': 'CORP_W1_NVL_SOURCE_RECHECK_v001', 'ticker': 'NVL', **REG,
       'flags': {'production_import_allowed': False, 'publication_allowed': False, 'preferred_change_allowed': False, 'overwrite_allowed': False},
       'research': {'file': 'CORP_W1_34_RESEARCH_v001.json', 'sha256': fsha('corp.json'), 'founder_message_id': FOUNDER_MSG},
       'excluded': [{'legacy_key': 'NVL-K01', 'reason': 'SAME_SOURCE_AS_FINANCIAL_FORENSICS_0_DO_NOT_DUPLICATE'}],
       'sources': nvl_sources, 'expected_rows': len(nvl_rows), 'max_rows': 22, 'rows': nvl_rows}

# ---------------- Stage PNJ (tối đa 7) ----------------
ps_ = pnj['sources']
pnj_sources = {'pnj25': src_entry(ps_['pnj25'], 'FY2025_AUDITED_CONSOLIDATED_ALTERNATE_COPY'),
               'pnjh': src_entry(ps_['pnjh'], 'H1_2026_REVIEWED_RESTATED_OPENING'),
               'pnj2': src_entry(ps_['pnj2'], 'Q2_2026_ISSUER_CONSOLIDATED')}
br = {b['line']: b for b in pnj['bridge']}
qb = {b['line']: b for b in pnj['quarter_bridge']}
def bil(v): return num(Decimal(v) / Decimal(10**9))
def prow(key, metric, pt, ps, pe, raw, page, line, note):
    s = ps_[key]
    o = {'ticker': 'PNJ', 'metric_id': metric, 'period_type': pt, 'period_end': pe, 'scope': 'consolidated', 'unit': 'tỷ VND', 'nature': 'REPORTED',
         'dims': DIMS, 'value': bil(raw), 'source_locator': f"{s['title']} | sha256 {s['sha256'][:16]}… | {page} | mã số {line} | {note}",
         'source_vintage': pnj_sources[key]['vintage'],
         'source_obs_id': 'PNJ_RECON_v001:' + sha(f'{key}|{metric}|{pt}|{pe}'.encode())[:20]}
    if ps: o['period_start'] = ps
    if s.get('disclosed_on'): o['source_disclosed_on'] = s['disclosed_on']
    return {'source_key': key, 'obs': o}
pnj_rows = [
    prow('pnj25', 'CORP_CASH_EQUIVALENTS', 'POINT', None, '2025-12-31', br['110']['as_reported'], 'trang PDF 7', '110', 'số cuối năm FY2025 theo BCTC kiểm toán'),
    prow('pnj25', 'CORP_SHORT_TERM_INVESTMENTS', 'POINT', None, '2025-12-31', br['120']['as_reported'], 'trang PDF 7', '120', 'số cuối năm FY2025 theo BCTC kiểm toán'),
    prow('pnjh', 'CORP_CASH_EQUIVALENTS', 'POINT', None, '2025-12-31', br['110']['restated_opening'], 'trang PDF 54 thuyết minh 40', '110', 'số đầu kỳ trình bày lại (phân loại lại)'),
    prow('pnjh', 'CORP_SHORT_TERM_INVESTMENTS', 'POINT', None, '2025-12-31', br['120']['restated_opening'], 'trang PDF 54 thuyết minh 40', '120', 'số đầu kỳ trình bày lại (phân loại lại)'),
    prow('pnj2', 'CORP_REVENUE_NET', 'Q', '2026-04-01', '2026-06-30', qb['10']['Q2_direct'], 'trang PDF 6', '10', 'cột quý II/2026 trực tiếp'),
    prow('pnj2', 'CORP_GROSS_PROFIT', 'Q', '2026-04-01', '2026-06-30', qb['20']['Q2_direct'], 'trang PDF 6', '20', 'cột quý II/2026 trực tiếp'),
    prow('pnj2', 'CORP_NPAT_TOTAL', 'Q', '2026-04-01', '2026-06-30', qb['60']['Q2_direct'], 'trang PDF 6', '60', 'cột quý II/2026 trực tiếp'),
]
for n, x in enumerate(pnj_rows, 1): x['index'] = n
pnj_scope = {'kind': 'STAGE', 'scope_key': 'STAGE_PNJ_RECON_SCOPE_v001', 'version': 1, 'mode': 'STAGE_CANDIDATE_GATE_CLOSED',
             'stage_batch': 'PNJ_RECONCILIATION_STAGE_v001', 'ticker': 'PNJ', **REG,
             'flags': {'production_import_allowed': False, 'publication_allowed': False, 'preferred_change_allowed': False, 'overwrite_allowed': False},
             'research': {'file': 'PNJ_RECONCILIATION_v001.json', 'sha256': fsha('pnj.json'), 'decision_FY25': pnj['decision_FY25'][:60],
                          'founder_message_id': FOUNDER_MSG},
             'policy': 'Giữ cả hai vintage FY2025 và Q2 trực tiếp tách khỏi Q2 suy ra (vẫn HOLD); không cộng, không chọn ưu tiên.',
             'sources': pnj_sources, 'expected_rows': 7, 'max_rows': 7, 'rows': pnj_rows}

summary = {}
for sc in (mbb, nvl, pnj_scope):
    b = canon(sc).encode()
    (out / f"{sc['scope_key']}.json").write_bytes(b)
    summary[sc['scope_key']] = {'kind': sc['kind'], 'rows': len(sc['rows']), 'sha256': sha(b), 'bytes': len(b)}
(out / 'scopes_summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1))
print(json.dumps(summary, ensure_ascii=False, indent=1))
