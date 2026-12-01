// Tài khoản người đọc: đăng nhập bằng link gửi qua email (không mật khẩu), đồng bộ danh sách theo dõi và bộ lọc đã lưu.
// Chưa đăng nhập thì mọi thứ vẫn lưu trong trình duyệt như cũ. Đăng nhập lần đầu: gộp dữ liệu trong trình duyệt với dữ liệu trên máy chủ.
// Xem nội dung 'members' cần admin duyệt (bảng reader_members); chỉ đăng nhập thì chưa đủ.
import React, { useEffect, useRef, useState } from 'react'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

const FN = `${SUPABASE_URL}/functions/v1/reader-account`
// Công tắc: tài khoản người đọc chỉ bật khi biến môi trường VITE_READER_ACCOUNTS=1 (Vercel). Mặc định TẮT:
// thư viện vẫn mở cho mọi người, theo dõi và bộ lọc lưu trong trình duyệt như cũ. Bật khi đã có SMTP riêng và đã deploy reader-account.
export const ACCOUNTS_ENABLED = import.meta.env.VITE_READER_ACCOUNTS === '1'
export const WATCH_KEY = 'invstock_watch_v1'
export const SAVED_KEY = 'invstock_saved_filters_v1'
export const PREFS_EVENT = 'rl:prefs'
const SYNCED_KEY = 'invstock_account_synced_v1' // user id đã gộp lần đầu

const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* bỏ qua */ } }

async function call(method, body) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return null
  const res = await fetch(FN, { method, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

/* ---------- Trạng thái dùng chung ---------- */

let state = { ready: false, session: null, account: null, error: '' }
const listeners = new Set()
const setState = patch => { state = { ...state, ...patch }; listeners.forEach(fn => fn(state)) }
const applyServer = acc => {
  write(WATCH_KEY, acc.watch || [])
  write(SAVED_KEY, acc.saved_filters || [])
  window.dispatchEvent(new Event(PREFS_EVENT))
}

async function loadAccount(session) {
  if (!session) { setState({ account: null }); return }
  try {
    let acc = await call('GET')
    // Lần đầu tài khoản này đăng nhập trên trình duyệt này: gộp theo dõi và bộ lọc đang có trong trình duyệt.
    let synced = ''
    try { synced = localStorage.getItem(SYNCED_KEY) || '' } catch { /* bỏ qua */ }
    if (synced !== session.user.id) {
      const watch = [...new Set([...(acc.watch || []), ...read(WATCH_KEY, [])])]
      const names = new Set((acc.saved_filters || []).map(s => s.name))
      const saved = [...(acc.saved_filters || []), ...read(SAVED_KEY, []).filter(s => s?.name && !names.has(s.name))]
      if (watch.length !== (acc.watch || []).length || saved.length !== (acc.saved_filters || []).length) acc = await call('PUT', { watch, saved_filters: saved })
      try { localStorage.setItem(SYNCED_KEY, session.user.id) } catch { /* bỏ qua */ }
    }
    applyServer(acc)
    setState({ account: acc, error: '' })
  } catch (e) {
    setState({ account: null, error: e.message })
  }
}

let started = false
function start() {
  if (started || !ACCOUNTS_ENABLED) return
  started = true
  let lastUid
  supabase.auth.onAuthStateChange((event, session) => {
    const uid = session?.user?.id ?? null
    setState({ ready: true, session })
    if (uid === lastUid) return
    lastUid = uid
    // setTimeout: không gọi API của Supabase ngay trong callback (tránh khóa phiên).
    setTimeout(() => loadAccount(session), 0)
  })
}

export function useAccount() {
  const [s, set] = useState(state)
  useEffect(() => { start(); listeners.add(set); set(state); return () => { listeners.delete(set) } }, [])
  return s
}

// Gọi sau khi người đọc đổi theo dõi hoặc bộ lọc trong trình duyệt: đã đăng nhập thì gửi lên máy chủ (gộp các lần bấm liên tiếp).
let timer = null
export function queuePrefsSync() {
  if (!ACCOUNTS_ENABLED || !state.session) return
  clearTimeout(timer)
  timer = setTimeout(async () => {
    try { const acc = await call('PUT', { watch: read(WATCH_KEY, []), saved_filters: read(SAVED_KEY, []) }); if (acc) setState({ account: acc, error: '' }) }
    catch (e) { setState({ error: e.message }) }
  }, 800)
}

/* ---------- Nút tài khoản trên thanh trên cùng ---------- */

export function AccountButton() {
  const { ready, session, account, error } = useAccount()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const off = e => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  if (!ACCOUNTS_ENABLED || !ready) return null
  const send = async e => {
    e.preventDefault()
    setBusy(true); setErr('')
    const redirect = window.location.origin + window.location.pathname + window.location.search
    const { error: er } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect } })
    setBusy(false)
    if (er) setErr(/rate|limit/i.test(er.message) ? 'Bạn vừa yêu cầu link quá nhiều lần, thử lại sau ít phút.' : er.message)
    else setSent(email.trim())
  }
  const who = session?.user?.email || ''
  return <div className="rl-account" ref={box}>
    {session
      ? <button type="button" className="rl-account-btn on" onClick={() => setOpen(o => !o)} aria-expanded={open} title={who}>
        <span className="rl-avatar" aria-hidden="true">{who.slice(0, 1).toUpperCase()}</span><span className="rl-account-label">Tài khoản</span></button>
      : <button type="button" className="rl-account-btn" onClick={() => setOpen(o => !o)} aria-expanded={open}>Đăng nhập</button>}
    {open && <div className="rl-account-pop" role="dialog" aria-label="Tài khoản">
      {session ? <>
        <p className="rl-account-email">{who}</p>
        {account && <p className={`rl-account-tier ${account.member ? 'ok' : ''}`}>{account.admin ? 'Admin · xem được mọi bài' : account.member ? 'Thành viên · xem được bài dành cho thành viên' : 'Người đọc · bài dành cho thành viên cần admin duyệt'}</p>}
        <p className="rl-muted">Danh sách theo dõi và bộ lọc đã lưu được đồng bộ theo tài khoản này trên mọi máy.</p>
        {error && <p className="rl-account-err">Chưa đồng bộ được ({error}). Dữ liệu vẫn lưu trong trình duyệt.</p>}
        <button type="button" className="rl-link" onClick={() => { setOpen(false); supabase.auth.signOut({ scope: 'local' }) }}>Đăng xuất</button>
      </> : sent ? <>
        <p><b>Đã gửi link đăng nhập tới {sent}.</b></p>
        <p className="rl-muted">Mở email và bấm link để đăng nhập. Link chỉ dùng được một lần. Không thấy thư thì xem cả mục Spam.</p>
        <button type="button" className="rl-link" onClick={() => setSent('')}>Dùng email khác</button>
      </> : <form onSubmit={send}>
        <p><b>Đăng nhập bằng email</b></p>
        <p className="rl-muted">Không cần mật khẩu. Đăng nhập để giữ danh sách theo dõi và bộ lọc trên mọi máy.</p>
        <input type="email" required autoFocus autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="ban@email.com" aria-label="Email" />
        <button type="submit" className="rl-account-send" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi link đăng nhập'}</button>
        {err && <p className="rl-account-err">{err}</p>}
      </form>}
    </div>}
  </div>
}
