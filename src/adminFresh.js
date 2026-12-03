// Độ mới của research và bài đọc: dùng chung cho Hôm nay, Tổng quan cổ phiếu, Hồ sơ mã và Bài đọc.
// Chỉ đọc dữ liệu đã có (bản hiện hành, giá đóng cửa mới nhất đã khớp hai nguồn), không ghi gì.
import { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

export const FRESH = { maxAgeDays: 90, moveLimit: 0.15 }
const DAY = 86400000
export const vnd = v => v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)).toLocaleString('vi-VN')
export const pct = (v, sign = false) => v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : `${sign && v > 0 ? '+' : ''}${(Number(v) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
export const dmy = v => v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—'
export const ageDays = asOf => asOf ? Math.floor((Date.now() - new Date(`${String(asOf).slice(0, 10)}T00:00:00+07:00`).getTime()) / DAY) : null

// Bản research hiện hành của từng mã: Map ticker → record.
export function currentByTicker(pub) {
  const byId = Object.fromEntries((pub?.records || []).map(r => [r.record_id, r]))
  const m = new Map()
  for (const p of pub?.record_publications || []) if (p.role === 'current') { const r = byId[p.record_id]; if (r?.ticker) m.set(r.ticker, { ...r, visibility: p.visibility }) }
  return m
}

// Các cờ "nên đánh giá lại" của một bản hiện hành. latest = giá mới nhất của mã (market-prices ?action=latest).
export function freshFlags(rec, latest) {
  if (!rec) return []
  const flags = []
  const age = ageDays(rec.as_of)
  if (age !== null && age > FRESH.maxAgeDays) flags.push({ key: 'age', tone: 'warn', short: `${age} ngày`, text: `Đánh giá đã ${age} ngày (quá ${FRESH.maxAgeDays} ngày)` })
  const close = latest?.close
  if (close && rec.max_buy && close > rec.max_buy) flags.push({ key: 'maxbuy', tone: 'warn', short: 'Vượt giá mua', text: `Giá ${vnd(close)} đã vượt giá mua tối đa ${vnd(rec.max_buy)} của R${rec.revision}` })
  if (close && rec.price) {
    const move = close / rec.price - 1
    if (Math.abs(move) > FRESH.moveLimit) flags.push({ key: 'move', tone: 'warn', short: `Giá ${pct(move, true)}`, text: `Giá đã đi ${pct(move, true)} kể từ ngày đánh giá (${vnd(rec.price)} → ${vnd(close)})` })
  }
  // adjustment_before: phiên gần nhất mà giá điều chỉnh còn khác giá gốc, tức có sự kiện quyền (cổ tức, chia tách…) ngay sau phiên đó.
  if (latest?.adjustment_before && rec.as_of && latest.adjustment_before >= String(rec.as_of).slice(0, 10)) flags.push({ key: 'ca', tone: 'warn', short: 'Sự kiện quyền', text: `Có sự kiện quyền sau ngày đánh giá (giá bị điều chỉnh sau phiên ${dmy(latest.adjustment_before)})` })
  return flags
}

// Bài đọc đang xuất bản nhưng viết cho bản research cũ: có bản mới hơn đã thành hiện hành.
export function narrativeStale(n, pub, ops) {
  if (n.status !== 'published' || !pub) return null
  const cur = currentByTicker(pub).get(n.ticker)
  if (!cur) return null
  const byId = Object.fromEntries((pub.records || []).map(r => [r.record_id, r]))
  let base = n.record_id ? byId[n.record_id] : null
  let via = ''
  if (!base && n.note_version_id) {
    const note = (ops?.notes || []).find(x => x.note_version_id === n.note_version_id)
    base = note?.base_record_id ? byId[note.base_record_id] : null
    via = note ? ' (qua chuyên đề)' : ''
  }
  if (!base || base.record_id === cur.record_id || (base.revision ?? 0) >= (cur.revision ?? 0)) return null
  return { from: base.revision, to: cur.revision, text: `Bài đọc ${n.ticker} v${n.version} viết cho R${base.revision}${via}, bản hiện hành đã là R${cur.revision}` }
}

// Chuyên đề đang xuất bản nhưng viết trên một bản research không còn là bản hiện hành (có R mới hơn, hoặc bản gốc đã thu hồi).
// Chuyên đề không tự ẩn khi có R mới: chỉ nhắc admin xem lại hoặc thu hồi.
export function noteStale(note, pub, notePub) {
  if (!note || !pub || notePub?.role !== 'published') return null
  const base = (pub.records || []).find(r => r.record_id === note.base_record_id)
  if (!base?.ticker) return null
  const cur = currentByTicker(pub).get(base.ticker)
  if (!cur || cur.record_id === base.record_id) return null
  return { ticker: base.ticker, from: base.revision, to: cur.revision, text: `Chuyên đề ${base.ticker} “${note.title}” viết trên R${base.revision}, bản hiện hành đã là R${cur.revision}` }
}

// Giá đóng cửa mới nhất (công khai, đã khớp Vietcap) của mọi mã đang theo dõi.
export function useLatestPrices() {
  const [s, set] = useState({ loading: true, prices: {} })
  useEffect(() => {
    let on = true
    fetch(`${SUPABASE_URL}/functions/v1/market-prices?action=latest`, { headers: { apikey: SUPABASE_KEY } })
      .then(r => r.json()).then(d => { if (on) set({ loading: false, prices: d.prices || {} }) })
      .catch(() => on && set({ loading: false, prices: {} }))
    return () => { on = false }
  }, [])
  return s
}

export const tickerHref = t => `#ma/${encodeURIComponent(t)}`
