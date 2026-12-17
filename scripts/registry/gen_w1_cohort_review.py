# Rà phạm vi 167 ánh xạ ứng viên W1 (REGISTRY_W1_RESEARCH_RULES_v001.json) theo mã và tuyến; xuất JSON cho Cloud 2.
# Dùng: python3 -I gen_w1_cohort_review.py <rules.json> <out.json>
import json, sys, hashlib, collections as C
src = sys.argv[1]; raw = open(src, 'rb').read(); d = json.loads(raw)
rules = {w['metric_id']: w for w in d['wave1']}
def cls(a):
    r = a['route']
    if r == 'GAP_ONLY': return 'GAP_ONLY_NOT_IMPORTABLE'
    if r.startswith('HOLD'): return 'HOLD_NOT_W1'
    if r == 'COMMON_DEFINITION_REVIEW': return 'DEFINITION_REVIEW_FIRST'
    if r == 'COMMON_PROPOSAL' and a.get('verification_inherited') == 'VERIFIED' and a.get('raw_period'): return 'ROW_REVIEW_CANDIDATE'
    return 'ROW_REVIEW_NEEDS_SOURCE_OR_PERIOD'
rows = []
for a in d['wave1_alias_candidates']:
    rule = rules.get(a['target'], {})
    flags = []
    if a.get('raw_unit') and rule.get('unit') and a['raw_unit'] != rule['unit']: flags.append('unit_needs_explicit_conversion:%s→%s' % (a['raw_unit'], rule['unit']))
    if not a.get('raw_period'): flags.append('raw_period_missing')
    if a['target'] == 'CORP_EPS_BASIC': flags.append('eps_needs_weighted_shares_not_period_end')
    rows.append({'alias_id': a['alias_id'], 'ticker': a['ticker'], 'legacy_key': a['legacy_key'], 'target': a['target'], 'route': a['route'],
                 'verification_inherited': a.get('verification_inherited'), 'raw_period': a.get('raw_period'), 'raw_unit': a.get('raw_unit'),
                 'rule_unit': rule.get('unit'), 'review_class': cls(a), 'flags': flags, 'import_allowed': False, 'cohort': a['ticker'] + '_W1_CORP_REVIEW'})
by = lambda k: dict(C.Counter(k(r) for r in rows))
out = {'kind': 'INVSTOCK_W1_ALIAS_COHORT_REVIEW', 'issued_by': 'Core', 'date': '2026-12-17',
       'source_file': 'REGISTRY_W1_RESEARCH_RULES_v001.json', 'source_sha256': hashlib.sha256(raw).hexdigest(),
       'correction': 'Phản hồi W1 trước của Core ghi nhầm cohort đầu là "19 mã W1 cho MBB". Đúng: 167 ánh xạ ứng viên thuộc PNJ 85, FPT 53, NVL 29, MBB 0. Không cấp 19 mã CORP cho MBB mặc định (doanh thu thuần/LN gộp ≠ TOI). DB: meta.w1_candidate_cohort = <MÃ>_W1_CORP_REVIEW; quyền nhập không đổi (0).',
       'counts': {'total': len(rows), 'by_ticker': by(lambda r: r['ticker']), 'by_review_class': by(lambda r: r['review_class']),
                  'by_ticker_class': {f'{t}:{c}': n for (t, c), n in C.Counter((r['ticker'], r['review_class']) for r in rows).items()},
                  'unit_conversion_flags': sum(1 for r in rows if any(f.startswith('unit_needs') for f in r['flags']))},
       'mbb_first_cohort_note': 'MBB đợt đầu là ánh xạ BANK_* hiện hữu: 31 ánh xạ accepted + mapping_eligible trỏ mã active (cùng 5 BANK draft + 5 CORP draft eligible). Cổng vẫn đóng vì (1) chưa có phiên bản Registry approved, (2) 35 mã BANK active chưa có typed rule nên validator trả hold no_typed_rule_for_metric. Đề nghị Research cung cấp typed rule cho các mã BANK cốt lõi nếu muốn MBB là cohort đầu.',
       'proposed_next_corp_cohort': 'Chỉ các dòng ROW_REVIEW_CANDIDATE, rà từng dòng (kỳ, phạm vi hợp nhất, đơn vị, nguồn) trước khi đề nghị accepted; HOLD/GAP/DEFINITION_REVIEW không vào đợt đầu.',
       'rows': rows}
open(sys.argv[2], 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True))
print(json.dumps(out['counts'], ensure_ascii=False))
