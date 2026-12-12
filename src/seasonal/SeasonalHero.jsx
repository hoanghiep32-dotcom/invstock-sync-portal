// Phần đầu trang chủ theo giao diện đang áp dụng (Tết, Quốc khánh, Văn hóa Việt…). "Giao diện đơn giản" thì không có gì.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from '../supabaseClient.js'
import { resolveTheme, fillText, contextFor, DESIGNS, SIMPLE } from './catalog.js'
import './seasonal.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-site`
const CACHE = 'invstock_home_theme_v1'

export async function fetchThemeSettings() {
  const r = await fetch(`${FN}?action=home_theme`, { headers: { apikey: SUPABASE_KEY } })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.success) throw new Error(j.error || `HTTP ${r.status}`)
  return j.value
}

const designCache = new Map()
export function loadDesign(id) {
  if (!designCache.has(id)) designCache.set(id, fetch(`/seasonal/${id}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() }))
  return designCache.get(id)
}

// Xem trước một mẫu bất kỳ: /?giao-dien=<mẫu> (nút "Xem trước" trong admin).
const previewId = () => { try { return new URLSearchParams(window.location.search).get('giao-dien') } catch { return null } }

// Giao diện cho trang chủ: đọc cài đặt (nhớ bản gần nhất để lần sau hiện ngay), tính theo ngày hôm nay, tải mẫu.
export function useHomeTheme() {
  const [settings, setSettings] = useState(() => { try { return JSON.parse(localStorage.getItem(CACHE) || 'null') } catch { return null } })
  const [design, setDesign] = useState(null)
  useEffect(() => {
    let live = true
    fetchThemeSettings().then(v => { if (!live) return; setSettings(v || {}); try { localStorage.setItem(CACHE, JSON.stringify(v || {})) } catch { /* ignore */ } })
      .catch(() => { if (live && !settings) setSettings({}) })
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pv = previewId()
  const picked = pv && (DESIGNS[pv] || pv === SIMPLE) ? { design: pv, ctx: contextFor(pv, null) } : settings ? resolveTheme(settings) : null
  const id = picked?.design
  useEffect(() => {
    if (!id || id === SIMPLE) { setDesign(null); return }
    let live = true
    loadDesign(id).then(d => { if (live) setDesign(d) }).catch(() => { if (live) setDesign(null) })
    return () => { live = false }
  }, [id])
  return design && design.id === id ? { design, ctx: picked.ctx } : null
}

// Phông chữ riêng của mẫu (Lora, Playfair Display, Dancing Script…), nạp khi cần.
function useThemeFonts(q) {
  useEffect(() => {
    if (!q) return
    const href = `https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700;800${q}&display=swap`
    if (document.querySelector(`link[data-season-font="${CSS.escape(href)}"]`)) return
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.dataset.seasonFont = href
    document.head.appendChild(l)
  }, [q])
}

// Biến màu của mẫu, gắn lên khung trang chủ (.rl-landing).
export function themeVars(theme) {
  if (!theme) return undefined
  const c = theme.design.c
  const v = {}
  for (const [k, val] of Object.entries(c)) v[`--s-${k}`] = val
  v['--s-font'] = theme.design.font
  v['--s-hfont'] = theme.design.hfont
  return v
}

const html = s => ({ __html: s })

export function SeasonalHero({ theme, libHref = '/thu-vien' }) {
  useThemeFonts(theme?.design?.fontq)
  if (!theme) return null
  const d = theme.design, c = d.c, f = s => fillText(s, theme.ctx)
  return <section className="rl-season-hero" aria-label="Lời chào theo mùa" style={{ background: c.hero, color: c.herotext }}>
    <div className="rl-season-bg" dangerouslySetInnerHTML={html(d.herobg)} />
    <div className="rl-season-inner" style={{ padding: d.heropad || undefined }}>
      <div className="rl-season-text">
        {d.eyebrow && <span className="rl-season-eyebrow" style={{ color: c.eyebrow, borderColor: c.eyebrowline }} dangerouslySetInnerHTML={html(f(d.eyebrow))} />}
        <h2 className="rl-season-h1" style={{ fontFamily: d.hfont, fontWeight: d.h1w, color: c.h1 }} dangerouslySetInnerHTML={html(f(d.h1))} />
        {d.sub && <p className="rl-season-sub" style={{ color: c.herosub }} dangerouslySetInnerHTML={html(f(d.sub))} />}
        <div className="rl-season-btns">
          <a href={libHref} style={{ background: c.btn, color: c.btntext }}>Mở Stock Tracker</a>
          <a href="/bai-viet" style={{ borderColor: c.btn2line, color: c.btn2text }}>{d.btn2 || 'Đọc bài viết'}</a>
        </div>
      </div>
      {d.art && <div className="rl-season-art" dangerouslySetInnerHTML={html(d.art)} />}
    </div>
    {d.credit && <a className="rl-season-credit" href={d.credit.url} target="_blank" rel="noopener noreferrer" style={{ color: c.herotext }}>{d.credit.text}</a>}
  </section>
}

export const footLine = theme => theme ? fillText(theme.design.footline || '', theme.ctx) : ''
