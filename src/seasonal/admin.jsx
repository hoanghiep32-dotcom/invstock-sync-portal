// Admin · Giao diện: chọn giao diện trang chủ theo mùa. Giao diện mặc định, ghim một mẫu ngay, lịch tự bật từng dịp lễ.
// Trang chủ tự tính theo ngày: ghim (còn hạn) > dịp lễ đang trong khoảng tự bật > mặc định.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from '../supabaseClient.js'
import { toast } from '../adminToast.jsx'
import { OCCASIONS, MANUAL, DESIGNS, SIMPLE, DEFAULT_SETTINGS, BEFORE, AFTER, occasionConfig, nextWindow, resolveTheme, designName, fmtDay } from './catalog.js'
import './admin.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-site`
const ERR = { not_admin: 'Tài khoản không có quyền admin.', mfa_required: 'Cần xác thực 2 lớp.', not_signed_in: 'Phiên đăng nhập đã hết, hãy đăng nhập lại.' }
async function call(session, body) {
  const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
  if (!r.ok || !d.success) throw new Error(ERR[d.error] || d.error || `HTTP ${r.status}`)
  return d
}

// Thứ tự hiển thị: theo dòng thời gian trong năm, rồi các chủ đề bật tay, cuối cùng là giao diện đơn giản.
const ORDER = [...new Set([...OCCASIONS.flatMap(o => o.designs), ...MANUAL])]
const occasionOf = id => OCCASIONS.filter(o => o.designs.includes(id))
const preview = id => `/?giao-dien=${id}`
const thumb = id => `/seasonal/thumb/${id}.webp`
const SOURCE = { pin: 'đang ghim', auto: 'tự bật theo lịch', default: 'giao diện mặc định' }
const dayText = d => d.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export default function ThemeAdminPanel({ session }) {
  const [saved, setSaved] = useState(null)
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    call(session, { action: 'home_theme_get' })
      .then(d => { const v = { ...DEFAULT_SETTINGS, ...(d.value || {}) }; setSaved(v); setS(v) })
      .catch(e => { setErr(e.message); setSaved(DEFAULT_SETTINGS); setS(DEFAULT_SETTINGS) })
  }, [session])
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved), [s, saved])
  if (!s) return <p className="muted">Đang tải…</p>

  const now = new Date()
  const active = resolveTheme(s, now)
  const setOcc = (id, patch) => setS(x => ({ ...x, occasions: { ...x.occasions, [id]: { ...occasionConfig(x, id), ...patch } } }))
  const pin = (design, until = null) => setS(x => ({ ...x, pin: design ? { design, until } : null }))
  const save = async () => {
    setBusy(true)
    try { const d = await call(session, { action: 'home_theme_save', value: s }); const v = { ...DEFAULT_SETTINGS, ...d.value }; setSaved(v); setS(v); toast('Đã lưu giao diện. Trang chủ đổi trong khoảng 1 phút.') } catch (e) { toast(e.message, { tone: 'bad' }) }
    setBusy(false)
  }
  const activeOcc = active.occasion && OCCASIONS.find(o => o.id === active.occasion)

  return <div className="th-admin">
    {err && <div className="error">Chưa đọc được cài đặt đã lưu ({err}). Đang hiện cài đặt mặc định.</div>}

    <section className="panel th-now">
      <img src={active.design === SIMPLE ? '/logo-on-light.svg' : thumb(active.design)} alt="" className={active.design === SIMPLE ? 'th-now-logo' : ''} />
      <div>
        <div className="th-label">Trang chủ hôm nay {dirty && <span className="th-dirty">theo các thay đổi chưa lưu</span>}</div>
        <h3>{designName(active.design)}</h3>
        <p className="muted">{SOURCE[active.source]}{activeOcc ? ` · ${activeOcc.name}` : ''}{active.source === 'pin' && s.pin?.until ? ` · đến hết ${dayText(new Date(s.pin.until))}` : ''}</p>
        <div className="th-actions"><a className="th-btn" href={preview(active.design)} target="_blank" rel="noreferrer">Xem trang chủ</a></div>
      </div>
    </section>

    <div className="th-savebar" data-on={dirty || undefined}>
      <span>{dirty ? 'Có thay đổi chưa lưu.' : 'Đã lưu mọi thay đổi.'}</span>
      {dirty && <button type="button" className="link-btn" onClick={() => setS(saved)}>Hoàn tác</button>}
      <button type="button" className="th-btn th-primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
    </div>

    <section className="panel">
      <div className="th-head"><h3>Giao diện mặc định</h3><p className="muted">Dùng khi không có dịp lễ nào đang bật và không ghim mẫu nào.</p></div>
      <div className="th-row">
        <select value={s.default} onChange={e => setS(x => ({ ...x, default: e.target.value }))} aria-label="Giao diện mặc định">
          {ORDER.map(id => <option key={id} value={id}>{designName(id)}</option>)}
          <option value={SIMPLE}>Giao diện đơn giản</option>
        </select>
        <a className="th-btn" href={preview(s.default)} target="_blank" rel="noreferrer">Xem trước</a>
      </div>
    </section>

    <section className="panel">
      <div className="th-head"><h3>Áp dụng ngay</h3><p className="muted">Ghim một mẫu lên trang chủ, thắng cả lịch tự bật. Để trống ngày kết thúc thì ghim đến khi bỏ ghim.</p></div>
      <div className="th-row">
        <select value={s.pin?.design || ''} onChange={e => pin(e.target.value || null, s.pin?.until || null)} aria-label="Mẫu ghim">
          <option value="">Không ghim (theo lịch)</option>
          {ORDER.map(id => <option key={id} value={id}>{designName(id)}</option>)}
          <option value={SIMPLE}>Giao diện đơn giản</option>
        </select>
        {s.pin && <label className="th-inline">đến hết ngày <input type="date" value={s.pin.until || ''} min={isoDay(now)} onChange={e => pin(s.pin.design, e.target.value || null)} /></label>}
        {s.pin && <button type="button" className="link-btn" onClick={() => pin(null)}>Bỏ ghim</button>}
      </div>
    </section>

    <section className="panel">
      <div className="th-head"><h3>Lịch tự bật theo dịp lễ</h3><p className="muted">Mặc định bật trước ngày lễ {BEFORE} ngày và tắt sau ngày lễ {AFTER} ngày. Tết và Trung thu tính theo âm lịch. Năm, can chi và số năm Quốc khánh tự đổi theo năm.</p></div>
      <div className="th-occ-list">
        {OCCASIONS.map(o => {
          const cfg = occasionConfig(s, o.id)
          const w = nextWindow(o, cfg, now)
          const on = active.source === 'auto' && active.occasion === o.id
          return <div key={o.id} className={`th-occ${cfg.enabled ? '' : ' off'}${on ? ' live' : ''}`}>
            <img src={thumb(cfg.design)} alt="" loading="lazy" />
            <div className="th-occ-main">
              <div className="th-occ-title"><b>{o.name}</b><span className="muted">{o.when}</span>{on && <span className="th-live">Đang bật</span>}</div>
              <div className="th-occ-when">{w ? <>{o.range ? 'Mùa' : 'Lễ'} {o.range ? `${fmtDay(w.from)} – ${dayText(w.to)}` : dayText(w.day)} · tự bật <b>{fmtDay(w.from)} – {fmtDay(w.to)}</b></> : null}</div>
              <div className="th-row">
                {o.designs.length > 1
                  ? <select value={cfg.design} onChange={e => setOcc(o.id, { design: e.target.value })} aria-label={`Mẫu cho ${o.name}`}>{o.designs.map(d => <option key={d} value={d}>{designName(d)}</option>)}</select>
                  : <span className="th-one">Mẫu: {DESIGNS[cfg.design]?.short}</span>}
                {!o.range && <span className="th-days">
                  <label>trước <input type="number" min="0" max="30" value={cfg.before} onChange={e => setOcc(o.id, { before: Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0)) })} /> ngày</label>
                  <label>sau <input type="number" min="0" max="30" value={cfg.after} onChange={e => setOcc(o.id, { after: Math.max(0, Math.min(30, parseInt(e.target.value, 10) || 0)) })} /> ngày</label>
                </span>}
                <a className="th-btn" href={preview(cfg.design)} target="_blank" rel="noreferrer">Xem trước</a>
              </div>
            </div>
            <label className="th-switch" title={cfg.enabled ? 'Đang bật tự động' : 'Đang tắt'}>
              <input type="checkbox" checked={cfg.enabled} onChange={e => setOcc(o.id, { enabled: e.target.checked })} /><span aria-hidden="true" /><em>{cfg.enabled ? 'Bật' : 'Tắt'}</em>
            </label>
          </div>
        })}
      </div>
    </section>

    <section className="panel">
      <div className="th-head"><h3>Tất cả giao diện</h3><p className="muted">{ORDER.length} mẫu theo dòng thời gian trong năm. Bốn chủ đề cuối chỉ bật tay: đặt làm mặc định hoặc ghim.</p></div>
      <div className="th-grid">
        {ORDER.map(id => {
          const occ = occasionOf(id)
          const isDefault = s.default === id, isPin = s.pin?.design === id
          return <div key={id} className={`th-card${active.design === id ? ' live' : ''}`}>
            <a href={preview(id)} target="_blank" rel="noreferrer" className="th-card-img"><img src={thumb(id)} alt={`Xem trước ${designName(id)}`} loading="lazy" /></a>
            <div className="th-card-body">
              <b>{designName(id)}</b>
              <span className="muted">{occ.length ? occ.map(o => `${o.name} (${o.when})`).join(' · ') : 'Chủ đề bật tay'}</span>
              <div className="th-tags">{isDefault && <span>Mặc định</span>}{isPin && <span>Đang ghim</span>}{active.design === id && <span className="on">Đang hiện</span>}</div>
              <div className="th-actions">
                <button type="button" className="link-btn" disabled={isPin} onClick={() => pin(id)}>Áp dụng ngay</button>
                <button type="button" className="link-btn" disabled={isDefault} onClick={() => setS(x => ({ ...x, default: id }))}>Đặt làm mặc định</button>
              </div>
            </div>
          </div>
        })}
        <div className={`th-card th-simple${active.design === SIMPLE ? ' live' : ''}`}>
          <a href={preview(SIMPLE)} target="_blank" rel="noreferrer" className="th-card-img"><span>Không có phần chào đầu trang, màu gốc của InvStock</span></a>
          <div className="th-card-body">
            <b>Giao diện đơn giản</b>
            <span className="muted">Giao diện hiện tại của website</span>
            <div className="th-tags">{s.default === SIMPLE && <span>Mặc định</span>}{s.pin?.design === SIMPLE && <span>Đang ghim</span>}{active.design === SIMPLE && <span className="on">Đang hiện</span>}</div>
            <div className="th-actions">
              <button type="button" className="link-btn" disabled={s.pin?.design === SIMPLE} onClick={() => pin(SIMPLE)}>Áp dụng ngay</button>
              <button type="button" className="link-btn" disabled={s.default === SIMPLE} onClick={() => setS(x => ({ ...x, default: SIMPLE }))}>Đặt làm mặc định</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
}
