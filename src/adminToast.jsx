// Thông báo nhỏ ở góc màn hình sau mỗi thao tác trong admin (K3), có nút "Hoàn tác" cho thao tác đảo được.
//   toast('Đã lưu.')                                   thông báo thường, tự tắt sau 5 giây
//   toast('Đã chuyển…', { undo: async () => {...} })    có nút Hoàn tác (10 giây)
//   toastLater('Đã xóa…', run)                         thao tác chưa chạy ngay: chạy run() sau 10 giây nếu không bấm Hoàn tác.
//                                                       Đóng hoặc tải lại trang trong lúc chờ thì chạy luôn, không bỏ dở.
// Thao tác không đảo được (thu hồi, xuất bản bản research…) vẫn hỏi xác nhận như cũ và chỉ có thông báo thường.
import React, { useEffect, useState } from 'react'

let seq = 0
let items = []
const subs = new Set()
const emit = () => subs.forEach(f => f(items))
const pending = new Map() // id → run(): thao tác đang chờ hết giờ hoàn tác

function close(id) { items = items.filter(t => t.id !== id); emit() }
function push(t) {
  const id = ++seq
  items = [...items.slice(-3), { id, tone: 'ok', ms: t.undo || t.later ? 10000 : 5000, ...t }]
  emit()
  return id
}

export function toast(text, opts = {}) { return push({ text, ...opts }) }
export function toastError(text) { return push({ text, tone: 'bad', ms: 9000 }) }

// Hoãn một thao tác 10 giây để có thể hoàn tác. onUndo: khôi phục giao diện (ví dụ hiện lại dòng đã ẩn).
export function toastLater(text, run, { onUndo, onDone, onError } = {}) {
  let id = 0
  const fire = async () => {
    if (!pending.has(id)) return
    pending.delete(id)
    try { await run(); onDone?.() } catch (e) { onError?.(e); toastError(`Chưa thực hiện được: ${e.message || e}`) }
  }
  id = push({ text, later: fire, undo: () => { pending.delete(id); onUndo?.() } })
  pending.set(id, fire)
  return id
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { for (const fire of [...pending.values()]) fire() })

function Toast({ t }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => { if (t.later) t.later(); close(t.id) }, t.ms)
    return () => clearTimeout(timer)
  }, [t])
  const undo = async () => {
    setBusy(true)
    try { await t.undo(); close(t.id); toast('Đã hoàn tác.') } catch (e) { close(t.id); toastError(`Chưa hoàn tác được: ${e.message || e}`) }
  }
  return <div className={`toast ${t.tone}`} role={t.tone === 'bad' ? 'alert' : 'status'}>
    <span>{t.text}</span>
    {t.undo && <button type="button" disabled={busy} onClick={undo}>{busy ? 'Đang hoàn tác…' : 'Hoàn tác'}</button>}
    <button type="button" className="x" aria-label="Đóng" onClick={() => { if (t.later) t.later(); close(t.id) }}>×</button>
    {(t.undo || t.later) && <i style={{ animationDuration: `${t.ms}ms` }} />}
  </div>
}

export function Toaster() {
  const [list, set] = useState(items)
  useEffect(() => { subs.add(set); return () => subs.delete(set) }, [])
  return <div className="toaster" aria-live="polite">{list.map(t => <Toast key={t.id} t={t} />)}</div>
}
