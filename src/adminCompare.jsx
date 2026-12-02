// X3 · Khi nhập một bản research mới: so ngay với bản hiện hành của cùng mã (điểm, giá trị hợp lý, MOS, kết luận…)
// và liệt kê các khối nội dung đã đổi, để người duyệt biết bản mới khác gì trước khi sync và xuất bản.
import React, { useEffect, useState } from 'react'
import { DECISION, GATE, MODULES } from './library.jsx'
import { vnd, pct, dmy } from './adminFresh.js'

const SECTIONS = { identity: 'Thông tin doanh nghiệp', decision: 'Quyết định', valuation: 'Định giá', scorecard: 'Scorecard', risk: 'Rủi ro', core10: 'Core 10', catalysts: 'Catalyst', committee: 'Hội đồng', monitoring: 'Theo dõi', sources: 'Nguồn' }
const SKIP = new Set(['metadata', 'schema_name', 'schema_version', 'modules'])
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const num = v => v === null || v === undefined ? null : Number(v)

// Khối nào đổi, khối nào mới, khối nào bị bỏ: so từng phần lớn của payload và từng module.
export function changedBlocks(a, b) {
  const out = []
  if (!a || !b) return out
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP.has(k)) continue
    if (!(k in a)) out.push({ key: k, label: SECTIONS[k] || k, kind: 'mới' })
    else if (!(k in b)) out.push({ key: k, label: SECTIONS[k] || k, kind: 'bỏ' })
    else if (!same(a[k], b[k])) out.push({ key: k, label: SECTIONS[k] || k, kind: 'đổi' })
  }
  const ma = a.modules || {}, mb = b.modules || {}
  for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) {
    const label = `Module ${MODULES[k] || k}`
    if (!(k in ma)) out.push({ key: `m.${k}`, label, kind: 'mới' })
    else if (!(k in mb)) out.push({ key: `m.${k}`, label, kind: 'bỏ' })
    else if (!same(ma[k], mb[k])) out.push({ key: `m.${k}`, label, kind: 'đổi' })
  }
  return out
}

const ROWS = [
  ['Ngày đánh giá', r => r.as_of, dmy],
  ['Kết luận', r => r.decision_status, v => DECISION[v]?.vi || v || '—'],
  ['Cổng rủi ro', r => r.risk_gate, v => GATE[v]?.vi || v || '—'],
  ['Điểm chuẩn hóa', r => num(r.normalized_score), v => v === null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }), 'pt'],
  ['Giá lúc đánh giá', r => num(r.price), vnd, 'rel'],
  ['Giá trị hợp lý', r => num(r.fair_value), vnd, 'rel'],
  ['Giá mua tối đa', r => num(r.max_buy), vnd, 'rel'],
  ['Biên an toàn (MOS)', r => num(r.mos), v => pct(v), 'pp'],
  ['MOS yêu cầu', r => num(r.required_mos), v => pct(v), 'pp']
]

function delta(kind, a, b) {
  if (a === null || b === null || a === undefined || b === undefined || !kind) return null
  if (kind === 'rel') return a ? { v: b / a - 1, t: pct(b / a - 1, true) } : null
  if (kind === 'pp') return { v: b - a, t: `${b - a > 0 ? '+' : ''}${((b - a) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} điểm %` }
  return { v: b - a, t: `${b - a > 0 ? '+' : ''}${(b - a).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}` }
}

// local: bản mới (recordFromPayload). current: bản hiện hành cùng mã (lib-publish list). loadPayload: () => Promise<payload>
export default function CompareCurrent({ local, current, loadPayload }) {
  const [blocks, setBlocks] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    setBlocks(null); setErr('')
    loadPayload().then(p => { if (on) setBlocks(changedBlocks(p, local.payload)) }).catch(e => on && setErr(e.message || String(e)))
    return () => { on = false }
  }, [current.record_id, local.payload]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = ROWS.filter(([, get]) => !same(get(current), get(local))).length
  return <div className="cmp">
    <div className="cmp-head"><b>So với bản hiện hành {current.ticker} R{current.revision}</b><span className="muted">{changed ? `${changed} chỉ số thay đổi` : 'Các chỉ số chính giữ nguyên'}</span></div>
    <div className="adm-table-wrap"><table className="adm-table cmp-table">
      <thead><tr><th>Chỉ số</th><th className="num">R{current.revision} hiện hành</th><th className="num">R{local.revision} bản mới</th><th className="num">Thay đổi</th></tr></thead>
      <tbody>{ROWS.map(([label, get, show, kind]) => { const a = get(current), b = get(local), d = same(a, b) ? null : delta(kind, a, b); return <tr key={label} className={same(a, b) ? '' : 'diff'}>
        <th scope="row">{label}</th><td className="num">{show(a)}</td><td className="num">{show(b)}</td>
        <td className={`num ${d ? (d.v > 0 ? 'up' : d.v < 0 ? 'down' : '') : ''}`}>{same(a, b) ? <span className="muted-inline">=</span> : d ? d.t : 'đổi'}</td>
      </tr> })}</tbody>
    </table></div>
    <div className="cmp-blocks">
      <span className="muted">Khối nội dung:</span>
      {err ? <span className="muted">không tải được bản hiện hành ({err})</span> : !blocks ? <span className="muted">đang so…</span> : !blocks.length ? <span>không khối nào đổi</span> :
        blocks.map(b => <span key={b.key} className={`cmp-chip k-${b.kind === 'đổi' ? 'chg' : b.kind === 'mới' ? 'new' : 'del'}`}>{b.label} · {b.kind}</span>)}
    </div>
  </div>
}
