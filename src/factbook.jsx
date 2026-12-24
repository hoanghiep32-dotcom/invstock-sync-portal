// Fundamental Monitor theo mã (spec v2, 2026-12-07): đọc Factbook (bảng quan sát lib_observations), không đọc payload nghiên cứu.
// Không chấm điểm, không định giá, không khuyến nghị. Không dùng đỏ/xanh để đánh giá.
//   Production: chỉ quan sát đã xác minh với tài liệu gốc.
//   Preview nội bộ (admin): thêm quan sát ứng viên, gắn nhãn UNVERIFIED cố định.
// Mỗi ô có ngăn "Nguồn" (tài liệu, vị trí, phương pháp, kỳ, phạm vi, trạng thái). NA không thành 0, không nối qua kỳ thiếu,
// không ghép năm / quý / lũy kế / TTM thành một chuỗi; chỉ vẽ biểu đồ khi một chuỗi cùng loại kỳ có từ 3 điểm.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { checkAdmin, recordHref } from './library.jsx'
import './factbook.css'

const API = `${SUPABASE_URL}/functions/v1/lib-observations`

async function loadMonitor(ticker, preview) {
  const url = new URL(API)
  url.searchParams.set('action', 'monitor'); url.searchParams.set('ticker', ticker)
  if (preview) url.searchParams.set('mode', 'preview')
  const headers = { apikey: SUPABASE_KEY }
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
  const r = await fetch(url, { headers })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`)
  return d
}

/* ---------- Kỳ và số ---------- */

const PT_ORDER = { FY: 0, YTD: 1, TTM: 2, Q: 3, POINT: 4 }
const PT_NAME = { POINT: 'Số dư cuối kỳ', Q: 'Quý', FY: 'Năm', YTD: 'Lũy kế', TTM: '4 quý gần nhất' }
export function periodLabel(type, end) {
  const [y, m, d] = String(end).split('-').map(Number)
  const yy = String(y).slice(2)
  if (type === 'FY') return String(y)
  if (type === 'Q') return `Q${Math.ceil(m / 3)}/${yy}`
  if (type === 'YTD') return `${m}T/${yy}`
  if (type === 'TTM') return `TTM Q${Math.ceil(m / 3)}/${yy}`
  return `${d}/${m}/${yy}`
}
const pkey = o => `${o.period_type}|${o.period_end}`
const isNum = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
// Số hiển thị: tỷ đồng làm tròn; % giữ 2 chữ số. Số gốc đầy đủ chỉ ở ngăn Nguồn.
export function fmtVal(v, unit) {
  if (!isNum(v)) return '—'
  const n = Number(v)
  if (unit === '%') return n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('vi-VN')
  return n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}
const rawVal = v => isNum(v) ? Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 10 }) : '—'
const unitShort = u => u === 'tỷ VND' ? 'tỷ đồng' : u === 'VND' ? 'đồng' : u
const GROUPS = [['scale', 'Quy mô và nguồn vốn'], ['results', 'Kết quả kinh doanh'], ['credit', 'Chất lượng tín dụng'], ['efficiency', 'An toàn vốn và hiệu quả']]
const SCOPE = { consolidated: 'Hợp nhất', separate: 'Riêng lẻ', research_loan_book: 'Dư nợ nghiên cứu (gồm margin/ứng trước MBS)', regulatory_consolidated_tbc: 'Hợp nhất theo quy định an toàn vốn (cần kiểm tra)', proxy: 'Proxy', unknown: 'Chưa xác định' }
const STATUS = { verified: 'Đã xác minh', candidate: 'Chưa xác minh', rejected: 'Đã loại' }
const CLS = { REPORTED: 'Số công bố', CALCULATED: 'Tính toán', ESTIMATED: 'Ước tính', FORECAST: 'Dự phóng', UNAVAILABLE: 'Không có số' }
const dateVi = s => { if (!s) return '—'; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${+d}/${+m}/${y}` }

function useMember() {
  const [v, set] = useState(null)
  useEffect(() => { let on = true; checkAdmin().then(x => { if (on) set(Boolean(x)) }); return () => { on = false } }, [])
  return v
}

export default function FactbookTab({ item }) {
  const member = useMember()
  const [state, setState] = useState({ loading: true, error: '', data: null })
  const [mode, setMode] = useState(null) // 'production' | 'preview'
  const [view, setView] = useState('overview')
  const [cell, setCell] = useState(null)
  useEffect(() => {
    if (!member) return
    let on = true
    setState({ loading: true, error: '', data: null })
    loadMonitor(item.ticker, true).then(d => { if (!on) return; setState({ loading: false, error: '', data: d }); setMode(m => m || (d.counts?.verified ? 'production' : 'preview')) })
      .catch(e => { if (on) setState({ loading: false, error: e.message, data: null }) })
    return () => { on = false }
  }, [member, item.ticker])

  if (member === null) return <p className="rl-muted fb-wait">Đang kiểm tra quyền xem…</p>
  if (!member) return <section className="fb-locked"><h2>🔒 Số liệu {item.ticker}</h2>
    <p>Fundamental Monitor (số liệu tài chính theo kỳ, kèm nguồn và trạng thái xác minh) chỉ dành cho thành viên.</p>
    <p className="rl-muted rl-small">Đã là thành viên? Đăng nhập rồi tải lại trang.</p></section>
  if (state.loading) return <p className="rl-muted fb-wait">Đang tải Factbook…</p>
  if (state.error) return <p className="fb-empty">Không tải được Factbook: {state.error}</p>
  const d = state.data
  if (!d.counts?.total) return <section className="fb-empty"><h2>Chưa có số liệu Factbook cho {item.ticker}</h2>
    <p>Mã này chưa có quan sát nào được nạp. Số liệu trong bản nghiên cứu vẫn xem ở tab Tổng quan và Dữ liệu &amp; định giá.</p></section>
  return <Monitor item={item} d={d} mode={mode} setMode={setMode} view={view} setView={setView} cell={cell} setCell={setCell} />
}

function Monitor({ item, d, mode, setMode, view, setView, cell, setCell }) {
  const preview = mode === 'preview'
  const defs = useMemo(() => Object.fromEntries(d.defs.map(m => [m.metric_id, m])), [d.defs])
  const obs = useMemo(() => d.obs.filter(o => preview || o.status === 'verified'), [d.obs, preview])
  const candidates = d.obs.filter(o => o.status === 'candidate').length
  const latestPoint = obs.filter(o => o.period_type === 'POINT').map(o => o.period_end).sort().pop()
  const usedIds = new Set(obs.flatMap(o => o.source_ids))
  const sourcesDate = Object.values(d.sources || {}).flat().filter(s => usedIds.has(s.id)).map(s => s.published_on).filter(Boolean).sort().pop()
  return <div className="fb">
    <header className="fb-top">
      <div><h2>{item.ticker} · Fundamental Monitor</h2>
        <p className="rl-muted rl-small">Số dư mới nhất: {latestPoint ? dateVi(latestPoint) : '—'} · tài liệu nguồn mới nhất công bố {dateVi(sourcesDate)} · {d.counts.verified}/{d.counts.total} quan sát đã xác minh</p></div>
      <div className="fb-mode" role="group" aria-label="Chế độ dữ liệu">
        <button type="button" className={!preview ? 'on' : ''} aria-pressed={!preview} onClick={() => setMode('production')}>Production <small>{d.counts.verified}</small></button>
        <button type="button" className={preview ? 'on' : ''} aria-pressed={preview} onClick={() => setMode('preview')}>Preview nội bộ <small>{candidates}</small></button>
      </div>
    </header>
    {preview && <p className="fb-banner" role="note"><b>PREVIEW NỘI BỘ · UNVERIFIED</b> Số ứng viên lấy từ bản nghiên cứu, chưa đối chiếu tài liệu gốc. Chỉ để kiểm tra, không dùng để kết luận. Duyệt từng số ở Admin › Số liệu.</p>}
    <nav className="fb-views" aria-label="Phần của Monitor">
      {[['overview', 'Tổng quan'], ['table', 'Bảng số liệu'], ['gaps', 'Nguồn & điểm mù']].map(([k, t]) => <button key={k} type="button" className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => setView(k)}>{t}</button>)}
    </nav>
    {!obs.length && view !== 'gaps' ? <div className="fb-empty"><p><b>Chưa có số nào đã xác minh.</b> Production chỉ hiện số đã đối chiếu tài liệu gốc. Hiện có {candidates} số ứng viên đang chờ duyệt.</p>
      <button type="button" className="rl-link" onClick={() => setMode('preview')}>Xem Preview nội bộ</button></div>
      : view === 'overview' ? <Overview obs={obs} defs={defs} onCell={setCell} />
      : view === 'table' ? <Tables obs={obs} defs={defs} onCell={setCell} />
      : <Gaps d={d} defs={defs} obs={obs} preview={preview} />}
    {cell && <SourceDrawer o={cell} def={defs[cell.metric_id]} sources={d.sources?.[cell.record_id] || []} item={item} onClose={() => setCell(null)} />}
  </div>
}

/* ---------- Tổng quan: 4 ô số + biểu đồ đủ điều kiện ---------- */

const KPI = [['BANK_ASSETS', 'POINT', 'Tổng tài sản'], ['BANK_DEPOSITS', 'POINT', 'Tiền gửi khách hàng'], ['BANK_EQUITY', 'POINT', 'Vốn chủ sở hữu'], ['BANK_PBT', 'Q', 'LNTT quý']]

function Overview({ obs, defs, onCell }) {
  const series = useMemo(() => {
    const by = new Map()
    for (const o of obs) {
      if (!isNum(o.value) || !defs[o.metric_id]?.chart_ok) continue
      const k = `${o.metric_id}|${o.period_type}|${o.scope}`
      if (!by.has(k)) by.set(k, { k, def: defs[o.metric_id], type: o.period_type, pts: [] })
      by.get(k).pts.push(o)
    }
    return [...by.values()].filter(s => s.pts.length >= 3).map(s => ({ ...s, pts: s.pts.sort((a, b) => a.period_end.localeCompare(b.period_end)) }))
  }, [obs, defs])
  const twoPoint = useMemo(() => {
    const by = new Map()
    for (const o of obs) { const k = `${o.metric_id}|${o.period_type}|${o.scope}`; by.set(k, (by.get(k) || 0) + 1) }
    return [...by.values()].filter(n => n < 3).length
  }, [obs])
  return <>
    <div className="fb-kpis">{KPI.map(([id, pt, label]) => {
      const o = obs.filter(x => x.metric_id === id && x.period_type === pt && isNum(x.value)).sort((a, b) => a.period_end.localeCompare(b.period_end)).pop()
      const big = o && o.unit === 'tỷ VND' && Math.abs(o.value) >= 100000
      return <button key={id} type="button" className="fb-kpi" disabled={!o} onClick={() => o && onCell(o)}>
        <span>{label}</span>
        <b>{o ? (big ? `${(o.value / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} nghìn tỷ` : `${fmtVal(o.value, o.unit)} ${unitShort(o.unit)}`) : '—'}</b>
        <small>{o ? <>{periodLabel(o.period_type, o.period_end)} · {o.source_ids.join(', ') || 'chưa ghi nguồn'} · <Status s={o.status} /></> : 'Chưa có số'}</small>
      </button>
    })}</div>
    {series.length ? <section className="fb-card"><h3>Chuỗi đủ điểm để vẽ ({series.length})</h3>
      <div className="fb-charts">{series.map(s => <SeriesChart key={s.k} s={s} onCell={onCell} />)}</div>
      <p className="fb-note">Chỉ vẽ khi một chỉ số có từ 3 kỳ cùng loại (cùng là quý, hoặc cùng là năm…). {twoPoint ? `${twoPoint} chuỗi khác mới có 1–2 kỳ nên chỉ xem ở Bảng số liệu.` : ''} Bấm vào cột để xem nguồn.</p>
    </section> : <p className="fb-note">Chưa có chỉ số nào đủ 3 kỳ cùng loại để vẽ. Xem số ở Bảng số liệu.</p>}
  </>
}

function Status({ s }) { return <span className={`fb-st ${s}`}>{STATUS[s] || s}</span> }

function SeriesChart({ s, onCell }) {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useEffect(() => { if (!ref.current) return; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(ref.current); return () => ro.disconnect() }, [])
  const W = w || 320, H = 190, L = 8, R = 8, T = 22, B = 24
  const pct = s.def.unit === '%'
  const vals = s.pts.map(p => Number(p.value))
  const lo = pct ? Math.min(...vals) * 0.9 : Math.min(0, ...vals), hi = Math.max(0, ...vals) * (pct ? 1.05 : 1.08) || 1
  const n = s.pts.length, iw = W - L - R, ih = H - T - B
  const x = i => L + (i + 0.5) * iw / n
  const y = v => T + (1 - (v - lo) / (hi - lo || 1)) * ih
  const bw = Math.max(6, Math.min(36, iw / n - 8))
  const first = s.pts[0], last = s.pts[n - 1]
  return <figure className="fb-chart" ref={ref}>
    <figcaption><b>{s.def.name_vi}</b><span>{unitShort(s.def.unit)} · {PT_NAME[s.type]}</span></figcaption>
    {w > 0 && <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${s.def.name_vi}: ${s.pts.map(p => `${periodLabel(p.period_type, p.period_end)} ${fmtVal(p.value, p.unit)}`).join('; ')}`}>
      <line className="base" x1={L} x2={L + iw} y1={y(pct ? lo : 0)} y2={y(pct ? lo : 0)} />
      {pct ? <polyline className="ln" points={s.pts.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} /> : null}
      {s.pts.map((p, i) => <g key={p.obs_id} className={`pt ${p.status}`} onClick={() => onCell(p)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onCell(p) }}>
        {pct ? <circle cx={x(i)} cy={y(p.value)} r="4" /> : <rect x={x(i) - bw / 2} width={bw} y={y(Math.max(0, p.value))} height={Math.max(1, Math.abs(y(p.value) - y(0)))} />}
        <title>{`${periodLabel(p.period_type, p.period_end)}: ${rawVal(p.value)} ${unitShort(p.unit)} · ${STATUS[p.status]}`}</title>
      </g>)}
      {[first, last].map((p, k) => <text key={k} className="val" x={x(k ? n - 1 : 0)} y={y(Math.max(pct ? lo : 0, p.value)) - 6} textAnchor="middle">{fmtVal(p.value, p.unit)}</text>)}
      {s.pts.map((p, i) => (n <= 8 || i % 2 === 0 || i === n - 1) && <text key={'t' + i} className="tick" x={x(i)} y={H - 6} textAnchor="middle">{periodLabel(p.period_type, p.period_end)}</text>)}
    </svg>}
  </figure>
}

/* ---------- Bảng số liệu ---------- */

const MODES = [['all', 'Tất cả'], ['Q', 'Quý'], ['FY', 'Năm'], ['YTD', 'Lũy kế']]

function Tables({ obs, defs, onCell }) {
  const [pm, setPm] = useState('all')
  const [closed, setClosed] = useState({})
  const keep = o => pm === 'all' || o.period_type === 'POINT' || o.period_type === pm
  return <>
    <div className="fb-filter" role="group" aria-label="Loại kỳ">{MODES.map(([k, t]) => <button key={k} type="button" className={pm === k ? 'on' : ''} aria-pressed={pm === k} onClick={() => setPm(k)}>{t}</button>)}
      <span className="rl-muted rl-small">Số dư cuối kỳ luôn hiện. Không cộng các quý, không ghép năm với quý.</span></div>
    {GROUPS.map(([g, title]) => {
      const rows = Object.values(defs).filter(m => m.grp === g).sort((a, b) => a.sort - b.sort)
      const list = obs.filter(o => defs[o.metric_id]?.grp === g && keep(o))
      const cols = [...new Map(list.map(o => [pkey(o), o])).values()]
        .sort((a, b) => (PT_ORDER[a.period_type] - PT_ORDER[b.period_type]) || a.period_end.localeCompare(b.period_end))
      const shown = rows.filter(m => list.some(o => o.metric_id === m.metric_id) || m.is_core)
      const isClosed = closed[g]
      return <section key={g} className="fb-card">
        <button type="button" className="fb-group" aria-expanded={!isClosed} onClick={() => setClosed(c => ({ ...c, [g]: !c[g] }))}>
          <h3>{title}</h3><span className="rl-muted rl-small">{list.length} số · {shown.length} chỉ số</span><i aria-hidden="true">{isClosed ? '▸' : '▾'}</i></button>
        {!isClosed && (cols.length ? <div className="fb-table-wrap"><table className="fb-table">
          <thead>
            <tr><th rowSpan={2}>Chỉ số</th>{spans(cols).map(([pt, n]) => <th key={pt} colSpan={n} className="pt">{PT_NAME[pt]}</th>)}</tr>
            <tr>{cols.map(c => <th key={pkey(c)} className="num">{periodLabel(c.period_type, c.period_end)}</th>)}</tr>
          </thead>
          <tbody>{shown.map(m => <tr key={m.metric_id}>
            <th scope="row">{m.name_vi}<small>{unitShort(m.unit)}{m.scope_note ? ` · ${m.scope_note}` : ''}{m.is_core ? '' : ' · bổ sung'}</small></th>
            {cols.map(c => { const o = list.find(x => x.metric_id === m.metric_id && pkey(x) === pkey(c))
              return <td key={pkey(c)} className={`num ${o ? o.status : 'na'}`}>{o
                ? <button type="button" onClick={() => onCell(o)} title={`${STATUS[o.status]} · bấm để xem nguồn`}>{isNum(o.value) ? fmtVal(o.value, o.unit) : <span className="na">—<sup>NA</sup></span>}{o.status !== 'verified' && <sup aria-label="chưa xác minh">*</sup>}{o.nature === 'CALCULATED' && <sup className="fb-calc" title="CALCULATED: số tính từ các dòng công bố, xem công thức trong nguồn">tính</sup>}</button>
                : <span className="na" title="Chưa có quan sát cho kỳ này">—</span>}</td> })}
          </tr>)}</tbody>
        </table></div> : <p className="fb-note">Chưa có số cho nhóm này ở chế độ đang chọn.</p>)}
      </section>
    })}
    <p className="fb-note">— : chưa có quan sát cho kỳ đó (không phải 0). * : số chưa xác minh với tài liệu gốc. Bấm vào một ô để xem tài liệu, vị trí, phương pháp và phạm vi.</p>
  </>
}
function spans(cols) { const out = []; for (const c of cols) { const l = out[out.length - 1]; if (l && l[0] === c.period_type) l[1]++; else out.push([c.period_type, 1]) } return out }

/* ---------- Nguồn & điểm mù ---------- */

function Gaps({ d, defs, obs, preview }) {
  const has = new Set(obs.map(o => o.metric_id))
  const all = d.obs
  const missingCore = Object.values(defs).filter(m => m.is_core && !has.has(m.metric_id)).sort((a, b) => a.grp.localeCompare(b.grp) || a.sort - b.sort)
  const hidden = (d.gaps || []).filter(g => g.period_end)
  const srcs = Object.values(d.sources || {}).flat()
  const used = new Set(all.flatMap(o => o.source_ids))
  return <>
    <section className="fb-card"><h3>Chỉ số cốt lõi chưa có số ({missingCore.length}/{Object.values(defs).filter(m => m.is_core).length})</h3>
      <ul className="fb-gaps">{missingCore.map(m => { const cand = all.filter(o => o.metric_id === m.metric_id).length
        return <li key={m.metric_id}><b>{m.name_vi}</b> <span className="rl-muted">{GROUPS.find(g => g[0] === m.grp)?.[1]}</span>
          <div className="rl-small">{!preview && cand ? `Có ${cand} số ứng viên, chưa xác minh.` : 'Chưa có quan sát trong Factbook.'} {m.definition}</div></li> })}</ul>
    </section>
    {hidden.length > 0 && <section className="fb-card"><h3>Có trong bản nghiên cứu nhưng không đưa lên Monitor ({hidden.length})</h3>
      <ul className="fb-gaps">{hidden.map((g, i) => <li key={i}><b>{defs[g.metric_id]?.name_vi || g.metric_id}</b> · {periodLabel(g.period_type, g.period_end)}{isNum(g.value) ? ` · ${fmtVal(g.value, g.unit)} ${unitShort(g.unit)}` : ' · không có số'}
        <div className="rl-small">{g.reason}</div></li>)}</ul></section>}
    <section className="fb-card"><h3>Tài liệu nguồn</h3>
      <ul className="fb-srcs">{srcs.filter(s => used.has(s.id)).map(s => <li key={s.id}><b>{s.id}</b> {s.locator ? <a href={s.locator} target="_blank" rel="noopener noreferrer">{s.title || s.locator}</a> : s.title}
        {s.published_on && <span className="rl-muted"> · công bố {dateVi(s.published_on)}</span>}</li>)}</ul>
      <p className="fb-note">Nguồn được lưu trong bản nghiên cứu chứa số gốc. Một số chỉ được coi là đã xác minh khi admin đối chiếu đúng vị trí trong tài liệu và ghi lại vị trí đó.</p></section>
  </>
}

/* ---------- Ngăn Nguồn ---------- */

function SourceDrawer({ o, def, sources, item, onClose }) {
  const ref = useRef(null)
  useEffect(() => { const el = ref.current; if (el && !el.open) el.showModal() }, [])
  const src = o.source_ids.map(id => sources.find(s => s.id === id) || { id })
  return <dialog ref={ref} className="fb-drawer" onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current.close() }} aria-labelledby="fb-drawer-title">
    <div className="fb-drawer-body">
      <header><h3 id="fb-drawer-title">{def?.name_vi || o.metric_id}</h3><button type="button" className="fb-x" onClick={() => ref.current?.close()} aria-label="Đóng">×</button></header>
      <p className="fb-big">{isNum(o.value) ? `${rawVal(o.value)} ${unitShort(o.unit)}` : 'Không có số'} <Status s={o.status} /></p>
      <dl>
        <dt>Kỳ</dt><dd>{periodLabel(o.period_type, o.period_end)} ({PT_NAME[o.period_type]}) · ghi trong nguồn: “{o.period_raw}”</dd>
        <dt>Phạm vi</dt><dd>{SCOPE[o.scope] || o.scope}</dd>
        <dt>Định nghĩa</dt><dd>{def?.definition}</dd>
        <dt>Phân loại</dt><dd>{CLS[o.classification] || o.classification || '—'}{o.verification_raw ? ` · bản nghiên cứu ghi ${o.verification_raw}` : ''}</dd>
        <dt>Phương pháp</dt><dd>{o.method || '—'}</dd>
        {o.nature && <><dt>Loại số</dt><dd>{o.nature === 'CALCULATED' ? <>CALCULATED · số tính, không in trực tiếp trong báo cáo{o.lineage?.formula ? <> · công thức <code>{o.lineage.formula}</code></> : null}{o.lineage?.method ? ` · ${o.lineage.method}` : ''}</> : o.nature === 'REPORTED' ? 'REPORTED · số công bố trực tiếp' : o.nature}</dd></>}
        {!isNum(o.value) && <><dt>Lý do không có số</dt><dd>{o.missing_reason}</dd></>}
        <dt>Tài liệu</dt><dd><ul>{src.map(s => <li key={s.id}><b>{s.id}</b> {s.locator ? <a href={s.locator} target="_blank" rel="noopener noreferrer">{s.title || 'Mở tài liệu'}</a> : (s.title || 'Không tìm thấy trong bản nghiên cứu')}{s.published_on ? ` · công bố ${dateVi(s.published_on)}` : ''}</li>)}</ul></dd>
        <dt>Vị trí đã đối chiếu</dt><dd>{o.status === 'verified' ? `${o.source_locator} · ${dateVi(o.reviewed_at)}` : 'Chưa đối chiếu với tài liệu gốc'}</dd>
        {o.review_note && <><dt>Ghi chú duyệt</dt><dd>{o.review_note}</dd></>}
        <dt>Số gốc</dt><dd>{o.name_raw} = {rawVal(o.value_raw)} {o.unit_raw} {o.record_id && <> · <a href={recordHref(item, o.record_id)}>bản nghiên cứu</a> <code>{o.json_pointer}</code></>}</dd>
      </dl>
    </div>
  </dialog>
}
