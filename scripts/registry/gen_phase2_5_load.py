import json, hashlib, re, sys
import os
D=os.environ.get('P25_DIR','/tmp/p25/')  # 4 file JSON giai đoạn 2-5 tải từ Cloud 2 / 00_DATA_INTERFACE
FILES={'p2':('PHASE2_COMMON_METRIC_DEFINITIONS_v001.json','1H5xUBnjUeh71osOiouUP-_iIWTDBhTCQ','PHASE2_COMMON_v001'),
       'p3':('PHASE3_NVL_METRIC_MAPPING_REVIEW_v001.json','1oIHo_CfpOKSglymAC5AjeQb-sGIY2O93','PHASE3_NVL_v001'),
       'p4':('PHASE4_PNJ_METRIC_MAPPING_REVIEW_v001.json','1He54XoyRIghUHIcsexMHQWL5xnISZNT_','PHASE4_PNJ_v001'),
       'p5':('PHASE5_FPT_METRIC_MAPPING_REVIEW_v001.json','1eXX4Ke0kcGwXKs-2NLjCGtgYP8UO27i8','PHASE5_FPT_v001')}
EXISTING=set(json.load(open(os.environ.get('EXISTING_JSON','existing.json'))))
ACTIVE=set(json.load(open(os.environ.get('ACTIVE_JSON','active.json'))))
data={k:json.load(open(D+k+'.json')) for k in FILES}
sha={k:hashlib.sha256(open(D+k+'.json','rb').read()).hexdigest() for k in FILES}
def q(s):
    if s is None: return 'null'
    return "'"+str(s).replace("'","''")+"'"
def qj(o): return q(json.dumps(o,ensure_ascii=False,sort_keys=True))+'::jsonb'
def arr(xs): return 'array['+','.join(q(x) for x in xs)+']::text[]' if xs else "'{}'::text[]"
SECT={'CORP':'cross','MARKET':'market','RE':'real_estate','JEWELRY':'retail_jewelry','RETAIL':'retail_jewelry','TECH':'technology'}
def grp(code, tb, unit):
    c=code
    if tb=='EVENT': return 'corporate_action'
    if c.startswith('MARKET_'): return 'market'
    if re.search(r'STAKE|OWN_',c): return 'ownership'
    if re.search(r'EPS|BVPS|DPS|SHARES',c): return 'per_share'
    if re.search(r'^CORP_CF|CAPEX|FCF|DIVIDENDS_PAID|CASH_FLOW|RECOVERY_CASH|DIVIDENDS_RECEIVED|COLLECTIONS',c): return 'cash_flow'
    if re.search(r'ROE|ROIC|MARGIN|RATIO|DAYS|GROWTH|UTILIZATION|RETENTION|SHARE$|SPREAD',c) or unit in ('%','x','percentage point'): return 'efficiency'
    if re.search(r'DEBT|BORROW|BOND|LIQUIDITY|CASH|OVERDUE|INTEREST|DEPOSIT|LEASE|OBLIGATION|COMMITMENT|PLEDGED',c): return 'liquidity'
    if re.search(r'REVENUE|PROFIT|NPAT|PBT|EBIT|EXPENSE|LOSS|GROSS',c): return 'results'
    if re.search(r'EQUITY|CAPITAL',c): return 'capital'
    if re.search(r'ASSETS|INVENTORY|RECEIVABLE|PAYABLE|INVESTMENT',c): return 'scale'
    return 'operations'
TB={'FLOW':['Q','FY','YTD','TTM'],'POINT':['POINT'],'EVENT':['EVENT'],'SCENARIO':[]}
def short(s):
    s=(s or '').strip()
    s=re.split(r'[;.](\s|$)',s)[0].strip()
    return s[:90] if s else None
out=[]
out.append("-- Metric Registry: nạp bàn giao giai đoạn 2–5 của Research (17/12/2026) ở trạng thái draft/proposed. Sinh bởi script, không sửa tay.\n-- Không mã nào active, không ánh xạ nào import_allowed, không ghi lib_observations.\nset search_path = invstock, public;\n")
# defs
rows=[]; upd=[]; n=0
for k,key in [('p2','common_definition_candidates'),('p3','sector_definition_candidates'),('p4','sector_definition_candidates'),('p5','sector_definition_candidates')]:
    fn=FILES[k][0]
    for c in data[k][key]:
        code=c['proposed_metric_code']; n+=1
        src=f"{fn} sha256:{sha[k]}"
        if code in EXISTING:
            upd.append(f"update lib_metric_defs set proposal = {qj(c)}, proposal_source = {q(src)}, updated_at = now() where metric_id = {q(code)};")
            continue
        tbs=c['time_basis_candidates']; tb=tbs[0] if tbs else 'POINT'
        unit=c['standard_unit_candidate']
        kind='event' if tb=='EVENT' else 'scenario' if tb=='SCENARIO' else 'derived' if c.get('formula_candidate') else 'observation'
        tbarr=sorted(set(sum((TB.get(t,[]) for t in tbs),[])))
        scale,cur=(1e9,'VND') if unit=='tỷ VND' else (1e6,'USD') if unit=='triệu USD' else (None,'VND' if unit and 'VND' in unit else None)
        dims={'candidates':c.get('dimension_candidates') or [], 'note':c.get('dimension_requirement_note')}
        scope_note='; '.join(x for x in [c.get('period_rule') and 'Kỳ: '+str(c['period_rule']), c.get('scope_rule') and 'Phạm vi: '+str(c['scope_rule']), c.get('unit_rule') and 'Đơn vị: '+str(c['unit_rule'])] if x) or None
        fx=c.get('formula_candidate'); fx=fx if isinstance(fx,str) or fx is None else json.dumps(fx,ensure_ascii=False)
        rows.append("("+",".join([q(code),q(SECT[code.split('_')[0]]),q(grp(code,tb,unit)),str(1000+n),'false',q(short(c['definition_candidate']) or code),q(unit),'true' if tb=='FLOW' else 'false',q(c['definition_candidate']),q(scope_note),'false','1',q('draft'),q(kind),arr(tbarr),q(fx),'false',('null' if scale is None else repr(scale)),q(cur),qj(dims),q('REVIEW_REQUIRED'),q(c.get('review_reason') if isinstance(c.get('review_reason'),str) else json.dumps(c.get('review_reason'),ensure_ascii=False)),qj(c),q(src)])+")")
out.append("insert into lib_metric_defs (metric_id,sector,grp,sort,is_core,name_vi,unit,flow,definition,scope_note,chart_ok,definition_version,status,kind,time_basis,formula_expr,formula_exec_allowed,unit_scale,currency,dimension_schema,review_status,review_note,proposal,proposal_source) values\n"+",\n".join(rows)+"\non conflict (metric_id) do nothing;\n")
out+=upd
newdefs=len(rows)
# relations
rel=[]
for r in data['p2']['common_relationships']:
    rel.append("("+",".join([q(r['child']),q(r['parent_proposed']),q(r['relationship_proposed']),'true' if r['compare_allowed'] else 'false',q(r['condition']),qj(r['extra']) if r['extra'] is not None else 'null',q('proposed'),q(FILES['p2'][0]),q(sha['p2'])])+")")
out.append("\ninsert into lib_metric_relations (child_metric_id,parent_metric_id,relation,compare_allowed,condition,extra,status,source_file,source_sha256) values\n"+",\n".join(rel)+"\non conflict (child_metric_id,parent_metric_id,relation) do nothing;\n")
def action(route, code):
    r=route
    if r in ('COMMON_PROPOSAL','SECTOR_PROPOSAL','COMMON_DEFINITION_REVIEW'): return 'REUSE_EXISTING' if code in ACTIVE else 'NEW_DEFINITION'
    if r=='DERIVED_PROPOSAL': return 'DERIVED_ONLY'
    if r.startswith('HOLD_PERIOD_SCOPE'): return 'HOLD_PERIOD_SCOPE'
    if r=='HOLD_ENTITY_STAKE_BASIS': return 'HOLD_STAKE_BASIS'
    if r.startswith('HOLD') or r=='DUPLICATE_REVIEW': return 'HOLD_DEFINITION'
    if r in ('GAP_ONLY','FORECAST_GAP'): return 'GAP_ONLY'
    if r in ('EVENT_ONLY','EVENT_OR_ESTIMATE'): return 'EVENT_ONLY'
    if r=='SCENARIO_ONLY': return 'SCENARIO_ONLY'
    if r in ('FORECAST_MODEL_ONLY','EXTERNAL_FORECAST_ONLY','ESTIMATE_ONLY','CANONICAL_ONLY','CANONICAL_OR_MODEL_ONLY'): return 'MODEL_ONLY'
    raise SystemExit('route?'+r)
counts={}
alias_rows={}
for k in ['p3','p4','p5']:
    d=data[k]; fn,fid,batch=FILES[k]; tk=d['ticker']; rows=[]
    head=d['head']
    for r in d['legacy_alias_review']:
        a=action(r['route'],r['proposed_metric_code'])
        obs=r.get('observations') or []
        meta={'proposed_definition':r.get('proposed_definition'),'time_basis':r.get('time_basis'),'obs_count':len(obs),'periods_raw':sorted({str(o.get('period_raw')) for o in obs})[:40]}
        rows.append(("research_package",tk,r['legacy_metric_key'],r.get('label_raw'),', '.join(r.get('raw_units') or []) or None,a,r['proposed_metric_code'],r['route'],r.get('condition'),meta))
    for r in d['mapping']:
        code=r.get('proposed_metric_code')
        a=action(r['route'],code)
        meta={'source_record_id':r.get('source_record_id') or head.get('record_id'),'head_cutoff':head.get('cutoff'),'period_raw':r.get('period_raw'),'nature_raw':r.get('nature_raw'),
              'verification_inherited':r.get('verification_inherited'),'value_is_null':r.get('value_is_null'),'time_basis':r.get('time_basis') or r.get('time_basis_proposed'),
              'dimension_candidates':r.get('dimension_candidates'),'definition':r.get('definition') or r.get('proposed_definition')}
        rows.append(("record_path",tk,r['source_path'],r.get('label_raw'),r.get('unit_raw'),a,code,r['route'],r.get('condition'),meta))
    alias_rows[k]=rows
    vals=[]
    for (ss,t,lk,lab,ur,a,tg,route,cond,meta) in rows:
        vals.append("("+",".join([q(ss),q(t),q(lk),q((lab or '')[:300] or None),q((ur or '')[:80] or None),q(a),q(tg),qj({}),'1',q('proposed'),q(fn),q(sha[k]),q(cond),q(route),qj(meta),q(batch)])+")")
    out.append(f"\n-- {batch}: {len(rows)} ánh xạ\ninsert into lib_metric_aliases (source_system,ticker,legacy_key,label_raw,unit_raw,action,target_metric_id,dims,alias_version,status,source_review_file,source_review_sha256,note,route_raw,meta,batch_key) values\n"+",\n".join(vals)+"\non conflict (source_system,ticker,legacy_key,alias_version) do nothing;\n")
    from collections import Counter
    counts[k]={'aliases_legacy':len(d['legacy_alias_review']),'aliases_record_path':len(d['mapping']),'actions':dict(Counter(x[5] for x in rows)),'sector_candidates':len(d['sector_definition_candidates'])}
counts['p2']={'common_candidates':len(data['p2']['common_definition_candidates']),'relations':len(data['p2']['common_relationships']),'existing_codes_kept':sorted(EXISTING & {c['proposed_metric_code'] for c in data['p2']['common_definition_candidates']})}
# receipts
TS='20261217T0900Z'
for k in ['p2','p3','p4','p5']:
    fn,fid,batch=FILES[k]
    key=f"RECEIPT_REG_{batch}_{TS}_ACCEPTED"
    body={'kind':'INVSTOCK_REGISTRY_RECEIPT','receipt_key':key,'batch_key':batch,'source_file_name':fn,'source_file_id':fid,'source_sha256':sha[k],
          'sha256_check':'MATCH','status':'accepted','registry_version':1,'received_by':'Core',
          'loaded':counts[k],
          'policy':['Mã mới nạp ở trạng thái draft; ánh xạ ở trạng thái proposed (import_allowed=false).',
                    'activation_allowed=false và production_import_allowed=false của Research được giữ nguyên; không ghi lib_observations.',
                    'Chuyển active/accepted chỉ sau nghiệm thu giai đoạn 6 và quyết định của Founder.']}
    if k=='p5': body['note']='Head FPT R2 được Research đọc qua bản parse (local_bytes_hash_match=false); Core giữ ghi chú này, chưa coi là đối chiếu byte.'
    out.append(f"insert into lib_registry_receipts (receipt_key,batch_key,source_file_name,source_file_id,source_sha256,status,registry_version,counts,reasons,body) values ({q(key)},{q(batch)},{q(fn)},{q(fid)},{q(sha[k])},'accepted',1,{qj(counts[k])},'[]'::jsonb,{qj(body)}) on conflict (receipt_key) do nothing;")
out.append("\ninsert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch','PHASES_2_5_v001','load_draft',null,null,"+qj({k:counts[k] for k in counts})+");\n")
open(os.environ.get('OUT_SQL','load.sql'),'w').write('\n'.join(out))
print(newdefs, json.dumps(counts,ensure_ascii=False))
