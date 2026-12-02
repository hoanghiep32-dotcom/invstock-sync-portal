// Admin · Người đọc: ai đã đăng nhập vào thư viện, và duyệt ai được xem bài 'Dành cho thành viên'.
// Đăng nhập chỉ đồng bộ theo dõi và bộ lọc; quyền xem bài thành viên chỉ có khi admin bật ở đây.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

const FN = `${SUPABASE_URL}/functions/v1/reader-account`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'

export default function ReadersAdminPanel({ session }) {
  const [state, setState] = useState({ loading: true, error: '', readers: [] })
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const load = async () => {
    setState(s => ({ ...s, loading: true, error: '' }))
    try {
      const res = await fetch(`${FN}?action=readers`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setState({ loading: false, error: '', readers: data.readers })
    } catch (e) { setState({ loading: false, error: e.message, readers: [] }) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const setMember = async (r, active) => {
    setBusy(r.user_id)
    try {
      const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'set_member', user_id: r.user_id, active }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      await load()
    } catch (e) { setState(s => ({ ...s, error: e.message })) }
    setBusy('')
  }
  const shown = state.readers.filter(r => !q || (r.email || '').toLowerCase().includes(q.toLowerCase()))
  const members = state.readers.filter(r => r.member && !r.admin).length
  return <section className="panel">
    <h2 className="dup-title">Người đọc</h2>
    <p className="muted">Ai cũng tự đăng nhập được bằng email để đồng bộ danh sách theo dõi. Chỉ người bạn bật "Thành viên" mới xem được bài đặt chế độ Dành cho thành viên. Admin luôn xem được.</p>
    {state.error && <div className="error">Lỗi: {state.error}{/reader_members|relation/.test(state.error) ? ' (chưa chạy migration 20261129_reader_01_accounts.sql?)' : ''}</div>}
    <div className="filter-bar">
      <label htmlFor="reader-q">Tìm email</label>
      <input id="reader-q" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="ten@email.com" />
      <span className="muted">{state.readers.length} tài khoản · {members} thành viên</span>
    </div>
    {state.loading ? <p className="muted">Đang tải…</p> : !shown.length ? <p className="muted">Chưa có người đọc nào đăng nhập.</p> :
      <div className="table-wrap"><table className="readers-table">
        <thead><tr><th>Email</th><th>Tạo lúc</th><th>Đăng nhập gần nhất</th><th>Quyền</th><th /></tr></thead>
        <tbody>{shown.map(r => <tr key={r.user_id}>
          <td>{r.email}</td><td>{when(r.created_at)}</td><td>{when(r.last_sign_in_at)}</td>
          <td>{r.admin ? <span className="pill">Admin</span> : r.member ? <span className="pill ok">Thành viên từ {when(r.approved_at)}</span> : <span className="muted">Người đọc</span>}</td>
          <td>{!r.admin && <button className={`button ${r.member ? 'subtle' : 'primary'}`} disabled={busy === r.user_id} onClick={() => setMember(r, !r.member)}>
            {busy === r.user_id ? '…' : r.member ? 'Gỡ thành viên' : 'Duyệt thành viên'}</button>}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>
}
