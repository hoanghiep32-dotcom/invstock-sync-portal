// Xác thực 2 lớp (TOTP) cho tài khoản admin: bật bằng ứng dụng mã (Google Authenticator, 1Password…),
// và hỏi mã 6 số sau khi đăng nhập bằng mật khẩu. Dùng sẵn tính năng MFA của Supabase Auth, không tốn phí.
// Khi tài khoản đã bật, các hàm admin phía máy chủ (requireAdmin) cũng đòi phiên đã qua bước mã (aal2).
import React, { useEffect, useState } from 'react'
import { supabase } from './supabaseClient.js'

const ERR = {
  'Invalid TOTP code entered': 'Mã không đúng hoặc đã hết hạn. Lấy mã mới trong ứng dụng rồi thử lại.',
  'invalid_code': 'Mã không đúng hoặc đã hết hạn.'
}
const msgOf = e => ERR[e?.message] || ERR[e?.code] || e?.message || String(e)

// Mức xác thực của phiên hiện tại: { current: 'aal1'|'aal2', next: 'aal1'|'aal2' }. next = aal2 nghĩa là tài khoản đã bật 2 lớp.
export function useAal(session) {
  const [aal, setAal] = useState(null)
  useEffect(() => {
    if (!session) { setAal(null); return }
    let on = true
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => { if (on) setAal(data ? { current: data.currentLevel, next: data.nextLevel } : { current: 'aal1', next: 'aal1' }) })
      .catch(() => on && setAal({ current: 'aal1', next: 'aal1' }))
    return () => { on = false }
  }, [session?.access_token]) // eslint-disable-line react-hooks/exhaustive-deps
  return aal
}

function CodeInput({ value, onChange, autoFocus }) {
  return <input className="mfa-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="123456"
    value={value} autoFocus={autoFocus} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="Mã 6 số" />
}

// Màn hình sau đăng nhập: tài khoản đã bật 2 lớp nhưng phiên mới qua mật khẩu.
export function MfaChallenge({ email, onDone }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const { data: f, error: le } = await supabase.auth.mfa.listFactors()
      if (le) throw le
      const factor = f?.totp?.find(x => x.status === 'verified')
      if (!factor) throw new Error('Không tìm thấy ứng dụng mã đã đăng ký.')
      const { error: ve } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
      if (ve) throw ve
      onDone?.()
    } catch (err) { setError(msgOf(err)); setCode('') }
    setBusy(false)
  }
  return <main className="shell">
    <section className="panel auth-panel">
      <div className="eyebrow">INVSTOCK ADMIN</div>
      <h1>Nhập mã xác thực</h1>
      <p className="muted">Tài khoản {email} đã bật xác thực 2 lớp. Mở ứng dụng mã trên điện thoại và nhập 6 số đang hiện cho InvStock.</p>
      <form onSubmit={submit}>
        <label htmlFor="mfa-code">Mã 6 số</label>
        <CodeInput value={code} onChange={setCode} autoFocus />
        <button className="button primary" disabled={busy || code.length !== 6}>{busy ? 'Đang kiểm tra…' : 'Xác nhận'}</button>
      </form>
      {error && <div className="error">{error}</div>}
      <div className="hint"><button type="button" className="link-btn" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Đăng xuất và đăng nhập tài khoản khác</button></div>
    </section>
  </main>
}

// Tab Bảo mật: bật, xem trạng thái, tắt xác thực 2 lớp.
export default function SecurityPanel({ session }) {
  const [factors, setFactors] = useState(null)
  const [enroll, setEnroll] = useState(null) // { id, qr, secret }
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const aal = useAal(session)
  const load = async () => {
    const { data, error: e } = await supabase.auth.mfa.listFactors()
    if (e) { setError(msgOf(e)); return }
    setFactors(data?.all || [])
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const verified = (factors || []).filter(f => f.factor_type === 'totp' && f.status === 'verified')

  async function start() {
    setBusy(true); setError(''); setMsg('')
    try {
      // Bỏ các lần bật dở trước đó (chưa xác nhận mã) để tên không bị trùng.
      for (const f of (factors || []).filter(x => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id })
      const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `InvStock admin ${new Date().toISOString().slice(0, 10)}`, issuer: 'InvStock' })
      if (e) throw e
      setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    } catch (err) { setError(msgOf(err)) }
    setBusy(false)
  }
  async function confirm(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const { error: ve } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code })
      if (ve) throw ve
      setEnroll(null); setCode(''); setMsg('Đã bật xác thực 2 lớp. Lần đăng nhập sau sẽ hỏi mã 6 số.')
      await load()
    } catch (err) { setError(msgOf(err)); setCode('') }
    setBusy(false)
  }
  async function cancelEnroll() {
    if (enroll) await supabase.auth.mfa.unenroll({ factorId: enroll.id }).catch(() => {})
    setEnroll(null); setCode(''); load()
  }
  async function remove(f) {
    if (!window.confirm('Tắt xác thực 2 lớp? Sau đó chỉ cần mật khẩu là vào được admin.')) return
    setBusy(true); setError(''); setMsg('')
    const { error: e } = await supabase.auth.mfa.unenroll({ factorId: f.id })
    if (e) setError(aal?.current !== 'aal2' ? 'Cần đăng nhập lại bằng mã 6 số trước khi tắt.' : msgOf(e))
    else setMsg('Đã tắt xác thực 2 lớp.')
    await load(); setBusy(false)
  }

  return <section className="panel mfa-panel">
    <h2 className="dup-title">Bảo mật</h2>
    <div className="mfa-status">
      <span className={`pill ${verified.length ? 'ok' : 'warn'}`}>{verified.length ? 'Đã bật xác thực 2 lớp' : 'Chưa bật xác thực 2 lớp'}</span>
      <span className="muted">Tài khoản {session.user.email}{aal ? ` · phiên này ${aal.current === 'aal2' ? 'đã qua bước mã' : 'chỉ qua mật khẩu'}` : ''}</span>
    </div>
    <p className="muted">Tài khoản admin xuất bản và thu hồi được mọi nội dung. Bật thêm mã 6 số từ ứng dụng trên điện thoại để người biết mật khẩu cũng không vào được nếu không có điện thoại của bạn.
      Ứng dụng dùng được: Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden.</p>
    {error && <div className="error">{error}</div>}
    {msg && <div className="message">{msg}</div>}

    {factors === null ? <p className="muted">Đang tải…</p> : verified.length ? <div className="adm-table-wrap"><table className="adm-table">
      <thead><tr><th>Ứng dụng mã</th><th>Bật lúc</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
      <tbody>{verified.map(f => <tr key={f.id}><td>{f.friendly_name || 'Ứng dụng mã'}</td><td>{new Date(f.created_at).toLocaleString('vi-VN')}</td>
        <td className="acts"><button className="button subtle danger" disabled={busy} onClick={() => remove(f)}>Tắt</button></td></tr>)}</tbody>
    </table></div> : !enroll ? <button className="button primary" disabled={busy} onClick={start}>{busy ? 'Đang chuẩn bị…' : 'Bật xác thực 2 lớp'}</button> :
      <form className="mfa-enroll" onSubmit={confirm}>
        <div className="mfa-qr"><img src={enroll.qr} alt="Mã QR để thêm InvStock vào ứng dụng mã" width="180" height="180" /></div>
        <div>
          <ol>
            <li>Mở ứng dụng mã trên điện thoại, chọn thêm tài khoản, quét mã QR bên trái.</li>
            <li>Không quét được thì nhập khóa này: <code className="mfa-secret">{enroll.secret}</code></li>
            <li>Nhập 6 số ứng dụng hiện cho InvStock để xác nhận.</li>
          </ol>
          <CodeInput value={code} onChange={setCode} autoFocus />
          <div className="file-row">
            <button className="button primary" style={{ marginTop: 0 }} disabled={busy || code.length !== 6}>{busy ? 'Đang kiểm tra…' : 'Xác nhận và bật'}</button>
            <button type="button" className="button subtle" onClick={cancelEnroll}>Hủy</button>
          </div>
        </div>
      </form>}
  </section>
}
