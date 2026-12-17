// Admin › Intelligence (Handoff v1.2): theo dõi các mã, hộp nhận phiên, nhập gói (ZIP hoặc từng file), lịch chạy, chính sách, nhật ký.
// Quy trình MANUAL_PILOT: xem trước → nhận gói đúng SHA-256 → duyệt đúng hash → xuất bản. Gói sandbox không bao giờ xuất bản được.
import React, { useEffect, useState } from 'react'
import { intelApi, Chip, STATE, CHECK, PRIORITY, TEMPLATE, dateVi, dateTimeVi } from './intelligence.jsx'
import { readZip, groupPackages } from './zipRead.js'
import { Hash, FilePick, StatCards } from './adminUi.jsx'
import { toast, toastError } from './adminToast.jsx'
import './intelligence.css'

const VIEWS = [['theo-doi', 'Theo dõi'], ['hop-nhan', 'Hộp nhận'], ['nhap', 'Nhập gói'], ['lich', 'Lịch chạy'], ['chinh-sach', 'Chính sách'], ['nhat-ky', 'Nhật ký']]
const ERR = {
  hash_mismatch: 'Gói đã thay đổi so với bản đã xem trước. Hãy xem trước lại.',
  sandbox_not_publishable: 'Gói sandbox chỉ để dựng thử, không duyệt hay xuất bản được.',
  kill_switch_on: 'Đang bật dừng khẩn: mọi xuất bản mới bị chặn.',
  approve_first: 'Cần duyệt đúng hash trước khi xuất bản.',
  run_key_exists_with_different_hash: 'Đã có phiên cùng run_key nhưng nội dung khác. Research cần tạo run_key mới (không sửa bản cũ).',
  p3_requires_complete_check: 'P3 chỉ hợp lệ khi phiên kiểm tra COMPLETE.',
  reason_required: 'Cần ghi lý do.',
  not_admin: 'Tài khoản này không có quyền admin.'
}
const msg = e => ERR[e?.message] || e?.message || String(e)
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const POLICY = {
  MANUAL_PILOT: ['Duyệt tay (pilot)', 'Mọi phiên chờ admin duyệt đúng hash rồi mới xuất bản.'],
  AUTO_PHASE_1: ['Tự động giai đoạn 1', 'P2/P3 tự xuất bản; P0/P1 vẫn chờ duyệt. Chỉ bật sau 10–20 phiên pilot.'],
  AUTO_PHASE_2: ['Tự động giai đoạn 2', 'Tất cả tự xuất bản; P0 chờ khoảng giữ bên dưới, mang nhãn "chưa được người duyệt xác nhận".']
}

export default function IntelligenceAdminPanel() {
  const [view, setView] = useState('theo-doi')
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [key, setKey] = useState(0)
  const reload = () => setKey(k => k + 1)
  useEffect(() => {
    let on = true
    intelApi('runs').then(x => on && (setD(x), setErr(''))).catch(e => on && setErr(msg(e)))
    return () => { on = false }
  }, [key])
  if (err) return <p className="error">Không tải được Intelligence: {err}</p>
  if (!d) return <p className="muted">Đang tải…</p>
  const pending = d.runs.filter(r => r.state === 'received' && !r.sandbox).length
  return <div className="in-admin">
    <p className="muted">Pilot MBB, PNJ, FPT, NVL. Trang đọc: <a href="/intelligence" target="_blank" rel="noreferrer">/intelligence</a> và tab 🔒 Intelligence trong từng mã (hiện chỉ admin xem). Chính sách hiện hành: <b>{POLICY[d.settings.publish_policy]?.[0]}</b>{d.settings.kill_switch && <b className="in-chip warn">Đang dừng khẩn</b>}.</p>
    <nav className="in-views" aria-label="Mục Intelligence">{VIEWS.map(([id, t]) => <button key={id} type="button" className={view === id ? 'on' : ''} onClick={() => setView(id)}>
      {t}{id === 'hop-nhan' && pending > 0 && <small>{pending}</small>}</button>)}</nav>
    {view === 'theo-doi' && <Watchlist d={d} go={setView} />}
    {view === 'hop-nhan' && <Inbox d={d} reload={reload} />}
    {view === 'nhap' && <Import reload={reload} done={() => setView('hop-nhan')} />}
    {view === 'lich' && <Schedules d={d} reload={reload} />}
    {view === 'chinh-sach' && <Policy s={d.settings} reload={reload} />}
    {view === 'nhat-ky' && <Audit />}
  </div>
}

function Watchlist({ d, go }) {
  const runs = d.runs
  return <>
    <StatCards cards={[
      { label: 'Mã đang theo dõi', value: d.profiles.filter(p => p.active).length },
      { label: 'Phiên đã nhận', value: runs.length, hint: `${runs.filter(r => r.sandbox).length} sandbox` },
      { label: 'Chờ duyệt', value: runs.filter(r => r.state === 'received' && !r.sandbox).length, tone: runs.some(r => r.state === 'received' && !r.sandbox) ? 'warn' : undefined, onClick: () => go('hop-nhan') },
      { label: 'Đang xuất bản', value: runs.filter(r => r.state === 'published').length },
      { label: 'Mã có lịch chạy', value: new Set(d.schedules.filter(s => s.active).map(s => s.ticker)).size, onClick: () => go('lich') }
    ]} />
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Mã</th><th>Mẫu</th><th>Phiên mới nhất</th><th>Dữ liệu đến</th><th>Kết quả</th><th>Đang xuất bản</th><th>Lịch</th><th></th></tr></thead>
      <tbody>{d.profiles.map(p => {
        const mine = runs.filter(r => r.ticker === p.ticker)
        const L = mine[0], pub = mine.find(r => r.state === 'published')
        const sch = d.schedules.filter(s => s.ticker === p.ticker && s.active)
        return <tr key={p.ticker}>
          <th scope="row"><b>{p.ticker}</b>{!p.active && <small className="in-block muted">tạm dừng</small>}</th>
          <td>{TEMPLATE[p.template] || p.template}</td>
          <td>{L ? <>{L.sandbox ? <span className="in-chip warn">Sandbox · chỉ dựng thử</span> : <Chip v={L.state} map={STATE} />}<small className="in-block muted">{dateTimeVi(L.created_at)}</small></> : <span className="muted">Chưa có gói</span>}</td>
          <td>{L ? dateVi(L.cutoff) : '—'}</td>
          <td>{L ? <><Chip v={L.check_status} map={CHECK} fallback="Chưa có kết quả" /> <Chip v={L.priority} map={PRIORITY} /></> : '—'}</td>
          <td>{pub ? dateTimeVi(pub.published_at) : <span className="muted">Chưa</span>}</td>
          <td>{sch.length ? sch.map(s => `${s.slot} ${String(s.local_time).slice(0, 5)}`).join(', ') : <span className="muted">Chưa có lịch</span>}</td>
          <td><a href={`/co-phieu/${p.ticker}/intelligence`} target="_blank" rel="noreferrer">Xem tab →</a></td>
        </tr>
      })}</tbody>
    </table></div>
  </>
}

function Inbox({ d, reload }) {
  const [filter, setFilter] = useState('open')
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null) // { run, action }
  const [reason, setReason] = useState('')
  const list = d.runs.filter(r => filter === 'all' || (filter === 'open' ? ['received', 'approved'].includes(r.state) : r.state === filter))
  const act = async (run, action, extra = {}) => {
    setBusy(run.run_id)
    try { await intelApi(action, { run_id: run.run_id, ...extra }); toast({ approve: 'Đã duyệt.', publish: 'Đã xuất bản.', withdraw: 'Đã thu hồi.', reject: 'Đã loại.' }[action]); setConfirm(null); setReason(''); reload() }
    catch (e) { toastError(msg(e)) } finally { setBusy('') }
  }
  return <>
    <div className="in-filter">{[['open', 'Đang chờ'], ['published', 'Đã xuất bản'], ['withdrawn', 'Đã thu hồi'], ['rejected', 'Đã loại'], ['all', 'Tất cả']].map(([k, t]) =>
      <button key={k} type="button" className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{t}</button>)}</div>
    {!list.length ? <p className="muted">Không có phiên nào ở mục này.</p> : <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Nhận lúc</th><th>Mã</th><th>Phiên</th><th>Kết quả</th><th>Nội dung</th><th>Hash gói</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.run_id}>
        <td className="nowrap">{dateTimeVi(r.created_at)}<small className="in-block muted">{r.source === 'upload' ? 'tải lên' : r.source}</small></td>
        <td><b>{r.ticker}</b></td>
        <td><small>{r.run_key}</small><small className="in-block muted">Dữ liệu đến {dateVi(r.cutoff)} · {r.interface_version || '—'}</small></td>
        <td><Chip v={r.check_status} map={CHECK} fallback="Chưa có" /> <Chip v={r.priority} map={PRIORITY} /></td>
        <td className="nowrap"><small>{r.counts?.events ?? 0} sự kiện · {r.counts?.hypotheses ?? 0} giả thuyết<br />{r.counts?.observations ?? 0} chỉ tiêu ({r.counts?.nulls ?? 0} trống)</small></td>
        <td><Hash value={r.package_sha256} /></td>
        <td>{r.sandbox && r.state === 'received' ? <span className="in-chip warn">Sandbox · chỉ dựng thử</span> : <><Chip v={r.state} map={STATE} />{r.sandbox && <span className="in-chip warn">Sandbox</span>}</>}{r.close_reason && <small className="in-block muted">{r.close_reason}</small>}</td>
        <td className="nowrap">
                    {!r.sandbox && r.state === 'received' && <button className="button secondary" disabled={busy === r.run_id} onClick={() => setConfirm({ run: r, action: 'approve' })}>Duyệt…</button>}
          {r.state === 'approved' && <button className="button secondary" disabled={busy === r.run_id || d.settings.kill_switch} onClick={() => act(r, 'publish')}>Xuất bản</button>}
          {['received', 'approved'].includes(r.state) && <button className="link-btn" onClick={() => setConfirm({ run: r, action: 'reject' })}>Loại</button>}
          {['published', 'approved'].includes(r.state) && <button className="link-btn" onClick={() => setConfirm({ run: r, action: 'withdraw' })}>Thu hồi</button>}
        </td>
      </tr>)}</tbody>
    </table></div>}
    {confirm && <div className="in-confirm" role="dialog" aria-label="Xác nhận">
      {confirm.action === 'approve' ? <>
        <p>Duyệt phiên <b>{confirm.run.ticker}</b> <small>{confirm.run.run_key}</small> với đúng hash gói:</p>
        <code className="in-hash">{confirm.run.package_sha256}</code>
        <p className="muted">Nếu Research gửi lại nội dung khác, hash sẽ khác và cần duyệt lại.</p>
        <div className="actions"><button className="button" disabled={busy} onClick={() => act(confirm.run, 'approve', { sha256: confirm.run.package_sha256 })}>Xác nhận duyệt</button><button className="link-btn" onClick={() => setConfirm(null)}>Hủy</button></div>
      </> : <>
        <p>{confirm.action === 'reject' ? 'Loại' : 'Thu hồi'} phiên <b>{confirm.run.ticker}</b> <small>{confirm.run.run_key}</small>. Lý do (bắt buộc, ghi vào nhật ký):</p>
        <textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="VD: số nợ quá hạn khác BCTC Q3" />
        <div className="actions"><button className="button" disabled={busy || !reason.trim()} onClick={() => act(confirm.run, confirm.action, { reason })}>{confirm.action === 'reject' ? 'Loại phiên' : 'Thu hồi'}</button><button className="link-btn" onClick={() => setConfirm(null)}>Hủy</button></div>
      </>}
    </div>}
  </>
}

function Import({ reload, done }) {
  const [items, setItems] = useState([]) // [{ dir, files, preview, error, state }]
  const [busy, setBusy] = useState(false)
  const pick = async e => {
    const list = [...(e.target.files || [])]
    e.target.value = ''
    if (!list.length) return
    setBusy(true)
    try {
      let packs = []
      if (list.length === 1 && /\.zip$/i.test(list[0].name)) {
        packs = groupPackages(await readZip(list[0]))
        packs = await Promise.all(packs.map(async p => ({ dir: p.dir, files: Object.fromEntries(await Promise.all(Object.entries(p.entries).map(async ([n, en]) => [n, await en.text()]))) })))
      } else {
        const files = {}
        for (const f of list) if (['update.json', 'brief.md', 'detail.md', 'manifest.json'].includes(f.name)) files[f.name] = await f.text()
        if (!files['update.json']) throw new Error('Cần chọn ít nhất file update.json (hoặc một file .zip).')
        packs = [{ dir: 'các file đã chọn', files }]
      }
      if (!packs.length) throw new Error('Không thấy update.json nào trong file ZIP.')
      const out = []
      for (const p of packs) {
        try { out.push({ ...p, preview: await intelApi('preview', { files: p.files }), state: 'ready' }) }
        catch (er) { out.push({ ...p, error: msg(er), state: 'error' }) }
      }
      setItems(out)
    } catch (er) { toastError(msg(er)) } finally { setBusy(false) }
  }
  const commit = async (i) => {
    const it = items[i]
    setItems(x => x.map((y, k) => k === i ? { ...y, state: 'saving' } : y))
    try {
      const r = await intelApi('commit', { files: it.files, approved_sha256: it.preview.sha256 })
      setItems(x => x.map((y, k) => k === i ? { ...y, state: 'done', run_id: r.run_id } : y))
      toast(`Đã nhận gói ${it.preview.ticker}.`)
      reload()
    } catch (e) {
      const d = Array.isArray(e.details) ? ` (${e.details.join('; ')})` : ''
      setItems(x => x.map((y, k) => k === i ? { ...y, state: 'ready', error: msg(e) + d } : y))
    }
  }
  return <>
    <p className="muted">Chọn file <b>.zip</b> của Research (mỗi thư mục có <code>update.json</code> là một gói) hoặc chọn các file <code>update.json</code>, <code>brief.md</code>, <code>detail.md</code>, <code>manifest.json</code> của một gói. Bước này chỉ xem trước, chưa ghi gì. Khi Google Drive Cloud 2 được kết nối, bộ quét sẽ làm thay bước này.</p>
    <FilePick label={busy ? 'Đang đọc…' : 'Chọn file ZIP hoặc các file của gói'} accept=".zip,.json,.md" multiple onChange={pick} />
    <div className="in-import">{items.map((it, i) => <section key={i} className="in-card">
      <h3>{it.preview?.ticker || '?'} <small className="muted">{it.dir}</small></h3>
      {it.error && <p className="error">{it.error}</p>}
      {it.preview && <>
        <p className="in-summary">{it.preview.summary || '—'}</p>
        <p><small>run_key <code>{it.preview.run_key}</code> · dữ liệu đến {dateVi(it.preview.cutoff)} · {it.preview.counts.events} sự kiện · {it.preview.counts.hypotheses} giả thuyết · {it.preview.counts.watch} theo dõi · {it.preview.counts.observations} chỉ tiêu · {it.preview.counts.evidence} nguồn</small></p>
        <p><small>Hash gói <Hash value={it.preview.sha256} tail={12} /> · {it.preview.files.map(f => f.name).join(', ')}</small></p>
        {it.preview.errors.length > 0 && <ul className="in-gaps error">{it.preview.errors.map((x, k) => <li key={k}>{x}</li>)}</ul>}
        {it.preview.warnings.length > 0 && <ul className="in-gaps muted">{it.preview.warnings.map((x, k) => <li key={k}>{x}</li>)}</ul>}
        {it.preview.existing && <p className="muted">{it.preview.existing.same_hash ? 'Gói này đã được nhận trước đây (cùng hash). Nhận lại không tạo phiên mới.' : 'Đã có phiên cùng run_key nhưng nội dung khác: sẽ bị từ chối.'}</p>}
        {it.state === 'done' ? <p><b>✓ Đã nhận.</b> <button className="link-btn" onClick={done}>Mở Hộp nhận</button></p>
          : <button className="button" disabled={it.state === 'saving' || it.preview.errors.length > 0} onClick={() => commit(i)}>
            {it.state === 'saving' ? 'Đang nhận…' : `Nhận gói đúng hash …${it.preview.sha256.slice(-8)}`}</button>}
      </>}
    </section>)}</div>
  </>
}

function Schedules({ d, reload }) {
  const [form, setForm] = useState({ ticker: d.profiles[0]?.ticker || '', slot: 'AM', local_time: '07:30', weekdays: [1, 2, 3, 4, 5], grace_minutes: 90, note: '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await intelApi('schedule_save', form); toast('Đã lưu lịch.'); reload() } catch (e) { toastError(msg(e)) } finally { setBusy(false) }
  }
  const del = async id => { try { await intelApi('schedule_delete', { schedule_id: id }); toast('Đã xóa lịch.'); reload() } catch (e) { toastError(msg(e)) } }
  const tw = n => setForm(f => ({ ...f, weekdays: f.weekdays.includes(n) ? f.weekdays.filter(x => x !== n) : [...f.weekdays, n].sort() }))
  return <>
    <p className="muted">Giờ chạy dự kiến của AI Research theo từng mã (giờ Việt Nam). Quá giờ + thời gian ân hạn mà chưa có phiên thật thì mã hiện "Quá hạn (STALE)". Mã chưa có lịch luôn hiện "Chưa có lịch", không bao giờ bị tính quá hạn.</p>
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Mã</th><th>Lượt</th><th>Giờ</th><th>Ngày</th><th>Ân hạn</th><th>Ghi chú</th><th></th></tr></thead>
      <tbody>{d.schedules.length ? d.schedules.map(s => <tr key={s.schedule_id}>
        <td><b>{s.ticker}</b></td><td>{s.slot}</td><td>{String(s.local_time).slice(0, 5)}</td><td>{(s.weekdays || []).map(n => WD[n - 1]).join(' ')}</td><td>{s.grace_minutes} phút</td><td>{s.note || ''}{!s.active && <span className="in-chip muted">tạm dừng</span>}</td>
        <td><button className="link-btn" onClick={() => setForm({ ticker: s.ticker, slot: s.slot, local_time: String(s.local_time).slice(0, 5), weekdays: s.weekdays, grace_minutes: s.grace_minutes, note: s.note || '' })}>Sửa</button> <button className="link-btn" onClick={() => del(s.schedule_id)}>Xóa</button></td>
      </tr>) : <tr><td colSpan={7} className="muted">Chưa có lịch nào. Anh cho giờ chạy thực tế của Tasks cho từng mã rồi nhập ở dưới.</td></tr>}</tbody>
    </table></div>
    <section className="in-card in-form">
      <h3>Thêm hoặc sửa lịch</h3>
      <label>Mã <select value={form.ticker} onChange={e => setForm(f => ({ ...f, ticker: e.target.value }))}>{d.profiles.map(p => <option key={p.ticker}>{p.ticker}</option>)}</select></label>
      <label>Lượt <select value={form.slot} onChange={e => setForm(f => ({ ...f, slot: e.target.value }))}>{['AM', 'PM', 'DAILY', 'WEEKLY'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label>Giờ <input type="time" value={form.local_time} onChange={e => setForm(f => ({ ...f, local_time: e.target.value }))} /></label>
      <label>Ân hạn (phút) <input type="number" min="0" max="1440" value={form.grace_minutes} onChange={e => setForm(f => ({ ...f, grace_minutes: e.target.value }))} /></label>
      <div className="in-wd">{WD.map((w, i) => <label key={w}><input type="checkbox" checked={form.weekdays.includes(i + 1)} onChange={() => tw(i + 1)} />{w}</label>)}</div>
      <label className="wide">Ghi chú <input value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} placeholder="VD: Tasks ChatGPT phiên sáng" /></label>
      <button className="button" disabled={busy} onClick={save}>Lưu lịch</button>
    </section>
  </>
}

function Policy({ s, reload }) {
  const [f, setF] = useState({ publish_policy: s.publish_policy, p0_hold_minutes: s.p0_hold_minutes, audience: s.audience })
  const [busy, setBusy] = useState(false)
  const save = async patch => {
    setBusy(true)
    try { await intelApi('settings_save', patch); toast('Đã lưu chính sách.'); reload() } catch (e) { toastError(msg(e)) } finally { setBusy(false) }
  }
  return <div className="in-two">
    <section className="in-card in-form">
      <h3>Chính sách xuất bản</h3>
      {Object.entries(POLICY).map(([k, [t, hint]]) => <label key={k} className="in-radio"><input type="radio" name="pol" checked={f.publish_policy === k} onChange={() => setF(x => ({ ...x, publish_policy: k }))} /><span><b>{t}</b><small className="in-block muted">{hint}</small></span></label>)}
      <label>Khoảng giữ P0 trước khi tự hiện (phút) <input type="number" min="0" max="2880" value={f.p0_hold_minutes} onChange={e => setF(x => ({ ...x, p0_hold_minutes: e.target.value }))} /></label>
      <small className="muted">Mặc định 120 phút (2 giờ). Đặt 0 nếu không cần giữ. Chỉ có tác dụng ở giai đoạn tự động 2.</small>
      <label>Ai xem được trang Intelligence <select value={f.audience} onChange={e => setF(x => ({ ...x, audience: e.target.value }))}><option value="admin">Chỉ quản trị viên (pilot)</option><option value="members">Thành viên được cấp quyền</option></select></label>
      <small className="muted">Mở cho thành viên cần danh sách thành viên (bảng reader_members) được bật trước; hiện trang vẫn chỉ cho admin.</small>
      <button className="button" disabled={busy} onClick={() => save({ ...f, p0_hold_minutes: Number(f.p0_hold_minutes) })}>Lưu</button>
      <p className="muted">Bộ tự động chưa được bật trong bản này: dù chọn giai đoạn nào, mọi phiên vẫn chờ duyệt tay.</p>
    </section>
    <section className="in-card">
      <h3>Dừng khẩn</h3>
      <p>Khi bật, mọi lệnh xuất bản Intelligence mới bị chặn ngay. Phiên đã xuất bản vẫn hiện cho tới khi thu hồi.</p>
      <button className={`button ${s.kill_switch ? 'secondary' : 'danger'}`} disabled={busy} onClick={() => save({ kill_switch: !s.kill_switch })}>{s.kill_switch ? 'Tắt dừng khẩn' : 'Bật dừng khẩn'}</button>
      <p className="muted">Cập nhật lần cuối {dateTimeVi(s.updated_at)}.</p>
    </section>
  </div>
}

function Audit() {
  const [items, setItems] = useState(null)
  useEffect(() => { intelApi('audit').then(d => setItems(d.items)).catch(e => toastError(msg(e))) }, [])
  if (!items) return <p className="muted">Đang tải…</p>
  if (!items.length) return <p className="muted">Chưa có thao tác nào.</p>
  const A = { ingest: 'Nhận gói', approve: 'Duyệt', publish: 'Xuất bản', withdraw: 'Thu hồi', reject: 'Loại', settings: 'Đổi chính sách', schedule_save: 'Lưu lịch', schedule_delete: 'Xóa lịch' }
  return <div className="in-table-wrap"><table className="in-table">
    <thead><tr><th>Lúc</th><th>Thao tác</th><th>Mã</th><th>Chi tiết</th></tr></thead>
    <tbody>{items.map(x => <tr key={x.audit_id}><td className="nowrap">{dateTimeVi(x.at)}</td><td>{A[x.action] || x.action}</td><td>{x.ticker || '—'}</td>
      <td><small className="muted">{x.detail?.run_key || x.detail?.reason || (x.detail?.sha256 ? `hash …${x.detail.sha256.slice(-8)}` : '') || (x.action === 'settings' ? `${x.detail?.after?.publish_policy} · giữ P0 ${x.detail?.after?.p0_hold_minutes} phút${x.detail?.after?.kill_switch ? ' · dừng khẩn' : ''}` : '')}</small></td></tr>)}</tbody>
  </table></div>
}
