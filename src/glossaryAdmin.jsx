import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { INDUSTRIES, industryLabel, fold } from './glossary.jsx'
import { toast } from './adminToast.jsx'

// Admin: nhập thuật ngữ đơn giản, không theo chuẩn JSON research.
// Nhập nhanh nhiều dòng: "Thuật ngữ | Định nghĩa ngắn | Nhóm ngành | Tên đầy đủ | Tên tiếng Việt", hoặc dán mảng JSON.

const EMPTY = { term: '', full_name: '', vi_name: '', industry: 'general', aliases: '', short_def: '', body: '', formula: '', example: '', related: '', auto_link: true, match_case: true, is_published: true }

const industryByText = s => {
  const v = fold(s).trim()
  if (!v) return 'general'
  if (INDUSTRIES[v]) return v
  const hit = Object.entries(INDUSTRIES).find(([, x]) => fold(x.vi) === v || fold(x.vi).startsWith(v))
  return hit ? hit[0] : v.replace(/[^a-z_]+/g, '_').replace(/^_+|_+$/g, '') || 'other'
}

export function parseBulk(text) {
  const s = text.trim()
  if (!s) return []
  if (s.startsWith('[') || s.startsWith('{')) {
    const data = JSON.parse(s)
    return (Array.isArray(data) ? data : [data]).map(t => ({ ...t, industry: industryByText(t.industry || '') }))
  }
  return s.split(/\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(line => {
    const [term, short_def, industry, full_name, vi_name] = line.split(/\s*[|\t]\s*/)
    return { term, short_def, industry: industryByText(industry || ''), full_name, vi_name }
  })
}

// Độ đầy đủ của một thuật ngữ: 5 phần người đọc thấy ở trang Thuật ngữ.
const PARTS = [
  ['short_def', 'định nghĩa ngắn', 'thieu-dinh-nghia'],
  ['body', 'giải thích đầy đủ', 'thieu-giai-thich'],
  ['formula', 'công thức', 'thieu-cong-thuc'],
  ['example', 'ví dụ', 'thieu-vi-du'],
  ['related', 'thuật ngữ liên quan', 'thieu-lien-quan']
]
const has = (t, k) => Array.isArray(t[k]) ? t[k].length > 0 : Boolean(String(t[k] || '').trim())
const FILL = { '': 'Mọi độ đầy đủ', ...Object.fromEntries(PARTS.slice(1).map(([, l, slug]) => [slug, `Thiếu ${l}`])), du: 'Đủ cả 5 phần', an: 'Đang ẩn' }
const fillFromHash = () => { const s = window.location.hash.slice(1).split('/')[1] || ''; return FILL[s] ? s : '' }
const fillMatch = (t, k) => k === 'du' ? PARTS.every(([x]) => has(t, x)) : k === 'an' ? !t.is_published : !has(t, PARTS.find(x => x[2] === k)[0])

function Completeness({ t }) {
  const miss = PARTS.filter(([k]) => !has(t, k)).map(([, l]) => l)
  return <span className="gla-fill" title={miss.length ? `Còn thiếu: ${miss.join(', ')}` : 'Đủ cả 5 phần'} aria-label={`${5 - miss.length}/5 phần`}>
    {PARTS.map(([k]) => <i key={k} className={has(t, k) ? 'on' : ''} />)}</span>
}

const toForm = t => ({ ...EMPTY, ...t, aliases: (t.aliases || []).join(', '), related: (t.related || []).join(', ') })

function TermForm({ initial, busy, onSave, onCancel, onDelete }) {
  const [v, setV] = useState(() => toForm(initial || {}))
  const set = patch => setV(prev => ({ ...prev, ...patch }))
  const ok = v.term.trim() && v.short_def.trim()
  return <form className="gla-form" onSubmit={e => { e.preventDefault(); if (ok) onSave(v) }}>
    <div className="gla-grid">
      <div><label>Thuật ngữ / viết tắt *</label><input value={v.term} onChange={e => set({ term: e.target.value })} placeholder="Ví dụ: CASA" required /></div>
      <div><label>Nhóm ngành</label>
        <select value={INDUSTRIES[v.industry] ? v.industry : '__custom'} onChange={e => set({ industry: e.target.value === '__custom' ? '' : e.target.value })}>
          {Object.entries(INDUSTRIES).map(([k, x]) => <option key={k} value={k}>{x.vi}</option>)}
          <option value="__custom">Nhóm khác (tự đặt mã)…</option>
        </select>
        {!INDUSTRIES[v.industry] && <input value={v.industry} onChange={e => set({ industry: e.target.value.toLowerCase().replace(/[^a-z_]/g, '') })} placeholder="mã nhóm, ví dụ: aviation" />}
      </div>
      <div><label>Tên đầy đủ</label><input value={v.full_name || ''} onChange={e => set({ full_name: e.target.value })} placeholder="Current Account Savings Account" /></div>
      <div><label>Tên tiếng Việt</label><input value={v.vi_name || ''} onChange={e => set({ vi_name: e.target.value })} placeholder="Tiền gửi không kỳ hạn" /></div>
    </div>
    <label>Định nghĩa ngắn * <small>hiện trong tooltip, nên dưới 250 ký tự ({v.short_def.length})</small></label>
    <textarea className="gla-short" value={v.short_def} onChange={e => set({ short_def: e.target.value })} maxLength={500} required />
    <label>Giải thích đầy đủ <small>tự do, xuống dòng để tách đoạn</small></label>
    <textarea className="gla-long" value={v.body || ''} onChange={e => set({ body: e.target.value })} />
    <div className="gla-grid">
      <div><label>Công thức</label><input value={v.formula || ''} onChange={e => set({ formula: e.target.value })} /></div>
      <div><label>Ví dụ</label><input value={v.example || ''} onChange={e => set({ example: e.target.value })} /></div>
      <div><label>Cách viết khác <small>cách nhau bằng dấu phẩy</small></label><input value={v.aliases} onChange={e => set({ aliases: e.target.value })} placeholder="tỷ lệ CASA" /></div>
      <div><label>Thuật ngữ liên quan <small>dấu phẩy</small></label><input value={v.related} onChange={e => set({ related: e.target.value })} placeholder="NIM, CoF" /></div>
    </div>
    <div className="gla-checks">
      <label className="check"><input type="checkbox" checked={v.auto_link} onChange={e => set({ auto_link: e.target.checked })} />Tự liên kết trong bài</label>
      <label className="check"><input type="checkbox" checked={v.match_case} onChange={e => set({ match_case: e.target.checked })} />Phân biệt hoa thường<small>nên bật cho từ viết tắt (CAR ≠ car)</small></label>
      <label className="check"><input type="checkbox" checked={v.is_published} onChange={e => set({ is_published: e.target.checked })} />Hiển thị công khai</label>
    </div>
    <div className="file-row">
      <button className="button primary gla-save" disabled={!ok || busy}>{busy ? 'Đang lưu…' : initial?.term_id ? 'Lưu thay đổi' : 'Thêm thuật ngữ'}</button>
      <button type="button" className="button subtle" onClick={onCancel}>Hủy</button>
      {onDelete && <button type="button" className="button subtle gla-delete" onClick={onDelete} disabled={busy}>Xóa thuật ngữ</button>}
    </div>
  </form>
}

export default function GlossaryAdminPanel({ session, callFn }) {
  const [terms, setTerms] = useState([])
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [ind, setInd] = useState('')
  const [editing, setEditing] = useState(null) // 'new' | term_id
  const [confirmDel, setConfirmDel] = useState(null)
  const [bulk, setBulk] = useState('')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [fill, setFill] = useState(fillFromHash)
  useEffect(() => { const on = () => { if (window.location.hash.startsWith('#thuat-ngu')) setFill(fillFromHash()) }; window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on) }, [])
  const pickFill = v => { setFill(v); try { window.history.replaceState(null, '', `#thuat-ngu${v ? `/${v}` : ''}`) } catch { /* bỏ qua */ } }

  const load = useCallback(async () => {
    setError('')
    const r = await callFn('lib-glossary', { action: 'list' }, session)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setTerms(r.data.terms || [])
  }, [session, callFn])
  useEffect(() => { load() }, [load])
  // M2: số lần mỗi thuật ngữ được dùng trong bài đã đăng, và chữ viết tắt hay gặp mà chưa có trong thư viện.
  const [usage, setUsage] = useState(null)
  const [draft, setDraft] = useState(null)
  const [skip, setSkip] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('invstock_gloss_skip') || '[]')) } catch { return new Set() } })
  const loadUsage = useCallback(async () => {
    const r = await callFn('lib-glossary', { action: 'usage' }, session)
    setUsage(r.ok ? r.data : { error: r.data.error || `Lỗi ${r.status}` })
  }, [session, callFn])
  useEffect(() => { loadUsage() }, [loadUsage])
  const skipTerm = w => setSkip(s => { const x = new Set(s).add(w); try { localStorage.setItem('invstock_gloss_skip', JSON.stringify([...x])) } catch { /* bỏ qua */ } return x })
  const suggestions = (usage?.suggestions || []).filter(s => !skip.has(s.term) && !terms.some(t => t.term.toUpperCase() === s.term || (t.aliases || []).some(a => a.toUpperCase() === s.term)))

  async function save(v) {
    setBusy(true); setError(''); setMsg('')
    const term = { ...v, term_id: editing === 'new' ? undefined : editing }
    const r = await callFn('lib-glossary', { action: 'save', term }, session)
    setBusy(false)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    // Hoàn tác: thuật ngữ mới thì xóa đi; thuật ngữ đã có thì ghi lại đúng nội dung trước khi sửa.
    const before = terms.find(t => t.term_id === term.term_id)
    const saved = r.data.term
    toast(r.data.action === 'created' ? `Đã thêm ${saved.term}.` : `Đã cập nhật ${saved.term}.`, { undo: async () => {
      const u = r.data.action === 'created' ? await callFn('lib-glossary', { action: 'delete', term_id: saved.term_id }, session)
        : await callFn('lib-glossary', { action: 'save', term: { ...before } }, session)
      load()
      if (!u.ok) throw new Error(u.data.error || 'lỗi')
    } })
    setEditing(null); setDraft(null); load(); loadUsage()
  }
  async function remove(t) {
    setBusy(true); setError(''); setMsg('')
    const r = await callFn('lib-glossary', { action: 'delete', term_id: t.term_id }, session)
    setBusy(false); setConfirmDel(null)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setEditing(null); load()
    // Hoàn tác: tạo lại thuật ngữ với đúng nội dung cũ (mã nội bộ mới, đường dẫn giữ nguyên).
    toast(`Đã xóa ${t.term}.`, { undo: async () => {
      const { term_id: _old, updated_at: _u, ...rest } = t
      const u = await callFn('lib-glossary', { action: 'save', term: rest }, session)
      load()
      if (!u.ok) throw new Error(u.data.error || 'lỗi')
    } })
  }
  let parsed = [], parseError = ''
  try { parsed = parseBulk(bulk) } catch (e) { parseError = `JSON không hợp lệ: ${e.message}` }
  async function runImport() {
    setBusy(true); setError(''); setMsg('')
    const r = await callFn('lib-glossary', { action: 'import', terms: parsed }, session)
    setBusy(false)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    const res = r.data.results || []
    const bad = res.filter(x => x.error)
    const created = res.filter(x => x.action === 'created').length
    const updated = res.filter(x => x.action === 'updated').length
    setMsg(`Nhập xong: thêm ${created}, cập nhật ${updated}${bad.length ? `, lỗi ${bad.length}` : ''}.`)
    if (bad.length) setError(bad.map(x => `Dòng ${x.i + 1} (${x.term || '?'}): ${x.error}`).join('\n'))
    else setBulk('')
    load()
  }

  const needle = fold(q.trim())
  const list = useMemo(() => terms
    .filter(t => !ind || t.industry === ind)
    .filter(t => !fill || fillMatch(t, fill))
    .filter(t => !needle || fold(`${t.term} ${t.full_name || ''} ${t.vi_name || ''} ${(t.aliases || []).join(' ')}`).includes(needle))
    .sort((a, b) => fold(a.term).localeCompare(fold(b.term))), [terms, needle, ind, fill])
  const industries = useMemo(() => [...new Set(terms.map(t => t.industry))].sort((a, b) => (INDUSTRIES[a]?.order ?? 50) - (INDUSTRIES[b]?.order ?? 50)), [terms])

  return <section className="panel gla">
    <div className="section-head"><h2 className="dup-title">Thư viện thuật ngữ</h2>
      <div className="file-row" style={{ margin: 0 }}>
        <a className="button subtle" href="/thuat-ngu" target="_blank" rel="noreferrer">Xem trang công khai ↗</a>
        <button className="button subtle" onClick={() => setBulkOpen(!bulkOpen)}>{bulkOpen ? 'Đóng nhập nhanh' : 'Nhập nhanh nhiều thuật ngữ'}</button>
        <button className="button secondary" onClick={() => { setEditing('new'); setMsg('') }}>+ Thêm thuật ngữ</button>
      </div>
    </div>
    <p className="muted">Không cần theo chuẩn JSON research. Thuật ngữ bật "Tự liên kết" sẽ được tự nhận diện trong mọi bài đã xuất bản và hiện giải thích khi người đọc rê chuột vào.</p>
    {error && <div className="error" style={{ whiteSpace: 'pre-line' }}>{error}</div>}
    {msg && <div className="message">{msg}</div>}

    {bulkOpen && <div className="gla-bulk">
      <label>Dán danh sách, mỗi dòng một thuật ngữ: <code>Thuật ngữ | Định nghĩa ngắn | Nhóm ngành | Tên đầy đủ | Tên tiếng Việt</code>. Có thể dán mảng JSON. Thuật ngữ đã có (cùng tên, cùng nhóm ngành) sẽ được cập nhật.</label>
      <textarea value={bulk} onChange={e => setBulk(e.target.value)} placeholder={'NIM | Thu nhập lãi thuần chia cho tài sản sinh lãi bình quân | Ngân hàng | Net Interest Margin | Biên lãi ròng\nBacklog | Giá trị hợp đồng đã ký chưa thực hiện | Xây dựng'} />
      {parseError ? <div className="error">{parseError}</div>
        : parsed.length > 0 && <p className="muted">Đọc được {parsed.length} thuật ngữ: {parsed.slice(0, 8).map(t => `${t.term} (${industryLabel(t.industry)})`).join(', ')}{parsed.length > 8 ? '…' : ''}</p>}
      <button className="button primary" disabled={!parsed.length || !!parseError || busy} onClick={runImport}>Nhập {parsed.length || ''} thuật ngữ</button>
    </div>}


    <div className="file-row">
      <input className="gla-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm thuật ngữ…" />
      <select value={ind} onChange={e => setInd(e.target.value)}>
        <option value="">Mọi nhóm ngành ({terms.length})</option>
        {industries.map(i => <option key={i} value={i}>{industryLabel(i)} ({terms.filter(t => t.industry === i).length})</option>)}
      </select>
      <select value={fill} onChange={e => pickFill(e.target.value)} aria-label="Lọc theo độ đầy đủ">
        {Object.entries(FILL).map(([k, l]) => <option key={k} value={k}>{l}{k ? ` (${terms.filter(t => fillMatch(t, k)).length})` : ''}</option>)}
      </select>
      <span className="muted">{list.length}/{terms.length} thuật ngữ</span>
    </div>
    {terms.length > 0 && <div className="gla-coverage">{PARTS.map(([k, l]) => { const n = terms.filter(t => has(t, k)).length; return <span key={k}><b>{n}/{terms.length}</b> có {l}<i style={{ '--p': `${Math.round(n / terms.length * 100)}%` }} /></span> })}</div>}
    {suggestions.length > 0 && <details className="adm-details gla-suggest">
      <summary>Gợi ý {suggestions.length} thuật ngữ còn thiếu · quét {usage.scanned.articles} bài viết và {usage.scanned.narratives} bài đọc đang đăng</summary>
      <p className="muted">Chữ viết tắt xuất hiện từ 2 lần trở lên mà chưa có trong thư viện (đã bỏ mã cổ phiếu, đơn vị tiền, quý, năm). Bấm Thêm để mở khung soạn với tên điền sẵn; Bỏ qua để ẩn gợi ý trên máy này.</p>
      <div className="adm-table-wrap"><table className="adm-table gla-suggest-table">
        <thead><tr><th>Chữ</th><th className="num">Lần dùng</th><th>Ví dụ trong bài</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
        <tbody>{suggestions.slice(0, 30).map(s => <tr key={s.term}>
          <th scope="row">{s.term}</th>
          <td className="num">{s.uses}<small>{s.docs} bài</small></td>
          <td className="gla-sample">…{s.sample.split(s.term).map((x, i, a) => <React.Fragment key={i}>{x}{i < a.length - 1 && <mark>{s.term}</mark>}</React.Fragment>)}…<small>{s.titles.join(' · ')}</small></td>
          <td className="acts"><button type="button" className="button secondary" onClick={() => { setDraft({ term: s.term }); setEditing('new'); setMsg('') }}>Thêm</button><button type="button" className="button subtle" onClick={() => skipTerm(s.term)}>Bỏ qua</button></td>
        </tr>)}</tbody>
      </table></div>
    </details>}
    {usage?.error && <p className="muted">Chưa quét được bài đã đăng: {usage.error}</p>}
    <div className="gla-list">
      {list.map(t => <div key={t.term_id} className={`gla-row ${editing === t.term_id ? 'editing' : ''}`}>
        {<button type="button" className="gla-row-btn" onClick={() => { setEditing(t.term_id); setMsg('') }}>
            <b>{t.term}</b>
            <span className="gla-row-def">{t.short_def}</span>
            <span className="gla-tags">
              <Completeness t={t} />
              {usage?.counts && <span className={usage.counts[t.term_id]?.uses ? 'uses' : 'off'} title="Số lần xuất hiện trong bài viết và bài đọc đang đăng">{usage.counts[t.term_id]?.uses ? `dùng ${usage.counts[t.term_id].uses} lần` : 'chưa bài nào dùng'}</span>}
              <span>{industryLabel(t.industry)}</span>
              {!t.auto_link && <span className="off">không tự liên kết</span>}
              {!t.is_published && <span className="off">ẩn</span>}
            </span>
          </button>}
      </div>)}
      {!list.length && <p className="muted">{terms.length ? 'Không có thuật ngữ nào khớp.' : 'Chưa có thuật ngữ nào.'}</p>}
    </div>
    {editing && <TermDrawer key={editing} term={editing === 'new' ? null : terms.find(t => t.term_id === editing)} draft={editing === 'new' ? draft : null} busy={busy}
      onSave={save} onClose={() => { setEditing(null); setConfirmDel(null); setDraft(null) }}
      confirmDel={confirmDel} onAskDelete={t => setConfirmDel(t)} onDelete={remove} onKeep={() => setConfirmDel(null)} />}
  </section>
}

// Khung sửa trượt từ bên phải: danh sách vẫn nằm yên phía sau, Esc để đóng.
function TermDrawer({ term, draft, busy, onSave, onClose, confirmDel, onAskDelete, onDelete, onKeep }) {
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return <div className="gla-drawer-wrap" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <aside className="gla-drawer gla" role="dialog" aria-modal="true" aria-label={term ? `Sửa ${term.term}` : 'Thuật ngữ mới'}>
      <div className="gla-drawer-head"><h3>{term ? term.term : 'Thuật ngữ mới'}</h3>{term && <Completeness t={term} />}<button type="button" className="button subtle" onClick={onClose}>Đóng</button></div>
      <TermForm initial={term || draft || undefined} busy={busy} onSave={onSave} onCancel={onClose} onDelete={term ? () => onAskDelete(term) : undefined} />
      {term && confirmDel?.term_id === term.term_id && <div className="approval">
        Xóa vĩnh viễn thuật ngữ <b>{term.term}</b>? Bài viết sẽ không còn tự liên kết từ này.
        <div className="file-row">
          <button className="button danger-button" style={{ width: 'auto', marginTop: 0 }} disabled={busy} onClick={() => onDelete(term)}>Xóa</button>
          <button className="button subtle" onClick={onKeep}>Giữ lại</button>
        </div>
      </div>}
    </aside>
  </div>
}
