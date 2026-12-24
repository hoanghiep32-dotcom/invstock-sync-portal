// Admin › Intelligence (Handoff v1.2): theo dõi các mã, hộp nhận phiên, nhập gói (ZIP hoặc từng file), Cloud 2 (bộ quét Google Drive),
// lịch chạy, thành viên được xem, chính sách, nhật ký.
// Quy trình MANUAL_PILOT: xem trước → nhận gói đúng SHA-256 → duyệt đúng hash → xuất bản. Gói sandbox không bao giờ xuất bản được.
import React, { useEffect, useState } from 'react'
import { intelApi, Chip, AutoChip, STATE, CHECK, PRIORITY, TEMPLATE, SCHED, dateVi, dateTimeVi } from './intelligence.jsx'
import { readZip, groupPackages } from './zipRead.js'
import { Hash, FilePick, StatCards } from './adminUi.jsx'
import { toast, toastError } from './adminToast.jsx'
import { DailyBoard, DailySheets } from './intelligenceDaily.jsx'
import './intelligence.css'

const VIEWS = [['theo-doi', 'Theo dõi'], ['phien-ngay', 'Phiên hằng ngày'], ['to-du-lieu', 'Tờ dữ liệu'], ['ban-tin', 'Bản tin ngày'], ['hop-nhan', 'Hộp nhận'], ['nhap', 'Nhập gói'], ['cloud2', 'Cloud 2'], ['lich', 'Lịch chạy'], ['thanh-vien', 'Thành viên'], ['chinh-sach', 'Chính sách'], ['nhat-ky', 'Nhật ký']]
const driveApi = (action, body) => intelApi(action, body, 'lib-intel-drive')
const collectApi = (action, body) => intelApi(action, body, 'intel-collect')
const ERR = {
  hash_mismatch: 'Gói đã thay đổi so với bản đã xem trước. Hãy xem trước lại.',
  sandbox_not_publishable: 'Gói sandbox chỉ để dựng thử, không duyệt hay xuất bản được.',
  kill_switch_on: 'Đang bật dừng khẩn: mọi xuất bản mới bị chặn.',
  approve_first: 'Cần duyệt đúng hash trước khi xuất bản.',
  run_key_exists_with_different_hash: 'Đã có phiên cùng run_key nhưng nội dung khác. Research cần tạo run_key mới (không sửa bản cũ).',
  p3_requires_complete_check: 'P3 chỉ hợp lệ khi phiên kiểm tra COMPLETE.',
  reason_required: 'Cần ghi lý do.',
  not_admin: 'Tài khoản này không có quyền admin.',
  not_founder: 'Chỉ tài khoản Founder được làm thao tác này.',
  oauth_client_not_configured: 'Chưa có GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET trong secret của Edge Function.',
  drive_not_connected: 'Chưa kết nối Google Drive.',
  root_folder_missing: 'Chưa nhập ID thư mục gốc Cloud 2.',
  invalid_folder_id: 'ID thư mục không hợp lệ (chuỗi sau /folders/ trong đường dẫn Drive).',
  google_token_invalid_grant: 'Google đã thu hồi quyền (hoặc token hết hạn). Hãy kết nối lại.',
  not_auto_or_already_confirmed: 'Phiên này không phải tự xuất bản hoặc đã được xác nhận.'
}
const msg = e => ERR[e?.message] || e?.message || String(e)
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const POLICY = {
  MANUAL_PILOT: ['Duyệt tay (pilot)', 'Mọi phiên chờ admin duyệt đúng hash rồi mới xuất bản.'],
  AUTO_PHASE_1: ['Tự động giai đoạn 1', 'P2/P3 tự xuất bản; P0/P1 vẫn chờ duyệt. Chỉ bật sau 10–20 phiên pilot.'],
  AUTO_PHASE_2: ['Tự động giai đoạn 2', 'Tất cả tự xuất bản; P0 chờ khoảng giữ bên dưới, mang nhãn "chưa được người duyệt xác nhận".']
}

export default function IntelligenceAdminPanel() {
  const [view, setView] = useState(() => /[?&]drive=/.test(window.location.search) ? 'cloud2' : 'theo-doi')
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
  const pending = d.runs.filter(r => (r.state === 'received' && !r.sandbox) || (r.auto_published && !r.approved_by && ['approved', 'published'].includes(r.state))).length
  return <div className="in-admin">
    <p className="muted">Pilot MBB, PNJ, FPT, NVL. Trang đọc: <a href="/intelligence" target="_blank" rel="noreferrer">/intelligence</a> và tab 🔒 Intelligence trong từng mã ({d.settings.audience === 'members' ? 'mở cho thành viên được cấp quyền' : 'hiện chỉ admin xem'}). Chính sách hiện hành: <b>{POLICY[d.settings.publish_policy]?.[0]}</b>{d.settings.kill_switch && <b className="in-chip warn">Đang dừng khẩn</b>}.</p>
    <nav className="in-views" aria-label="Mục Intelligence">{VIEWS.map(([id, t]) => <button key={id} type="button" className={view === id ? 'on' : ''} onClick={() => setView(id)}>
      {t}{id === 'hop-nhan' && pending > 0 && <small>{pending}</small>}</button>)}</nav>
    {view === 'theo-doi' && <Watchlist d={d} go={setView} />}
    {view === 'phien-ngay' && <DailyBoard />}
    {view === 'to-du-lieu' && <DailySheets />}
    {view === 'ban-tin' && <Bulletin />}
    {view === 'hop-nhan' && <Inbox d={d} reload={reload} />}
    {view === 'nhap' && <Import reload={reload} done={() => setView('hop-nhan')} />}
    {view === 'cloud2' && <Cloud2 reload={reload} />}
    {view === 'lich' && <Schedules d={d} reload={reload} />}
    {view === 'thanh-vien' && <Members audience={d.settings.audience} go={setView} />}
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
  const list = d.runs.filter(r => filter === 'all' || (filter === 'open' ? ['received', 'approved'].includes(r.state) || (r.auto_published && !r.approved_by && r.state === 'published') : r.state === filter))
  const act = async (run, action, extra = {}) => {
    setBusy(run.run_id)
    try { await intelApi(action, { run_id: run.run_id, ...extra }); toast({ approve: 'Đã duyệt.', publish: 'Đã xuất bản.', withdraw: 'Đã thu hồi.', reject: 'Đã loại.', confirm: 'Đã xác nhận.' }[action]); setConfirm(null); setReason(''); reload() }
    catch (e) { toastError(msg(e)) } finally { setBusy('') }
  }
  return <>
    <div className="in-filter">{[['open', 'Đang chờ'], ['published', 'Đã xuất bản'], ['withdrawn', 'Đã thu hồi'], ['rejected', 'Đã loại'], ['all', 'Tất cả']].map(([k, t]) =>
      <button key={k} type="button" className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{t}</button>)}</div>
    {!list.length ? <p className="muted">Không có phiên nào ở mục này.</p> : <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Nhận lúc</th><th>Mã</th><th>Phiên</th><th>Kết quả</th><th>Nội dung</th><th>Hash gói</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.run_id}>
        <td className="nowrap">{dateTimeVi(r.created_at)}<small className="in-block muted">{{ upload: 'tải lên', scanner: 'bộ quét Cloud 2', sandbox_seed: 'dựng thử' }[r.source] || r.source}</small></td>
        <td><b>{r.ticker}</b></td>
        <td><small>{r.run_key}</small><small className="in-block muted">Dữ liệu đến {dateVi(r.cutoff)} · {r.interface_version || '—'}</small></td>
        <td><Chip v={r.check_status} map={CHECK} fallback="Chưa có" /> <Chip v={r.priority} map={PRIORITY} /></td>
        <td className="nowrap"><small>{r.counts?.events ?? 0} sự kiện · {r.counts?.hypotheses ?? 0} giả thuyết<br />{r.counts?.observations ?? 0} chỉ tiêu ({r.counts?.nulls ?? 0} trống)</small></td>
        <td><Hash value={r.package_sha256} /></td>
        <td>{r.sandbox && r.state === 'received' ? <span className="in-chip warn">Sandbox · chỉ dựng thử</span> : <><Chip v={r.state} map={STATE} />{r.sandbox && <span className="in-chip warn">Sandbox</span>}</>}<AutoChip run={{ auto_unconfirmed: r.auto_published && !r.approved_by }} />{r.state === 'approved' && r.hold_until && <small className="in-block muted">P0 giữ đến {dateTimeVi(r.hold_until)}</small>}{r.close_reason && <small className="in-block muted">{r.close_reason}</small>}</td>
        <td className="nowrap">
                    {!r.sandbox && r.state === 'received' && <button className="button secondary" disabled={busy === r.run_id} onClick={() => setConfirm({ run: r, action: 'approve' })}>Duyệt…</button>}
          {r.state === 'approved' && <button className="button secondary" disabled={busy === r.run_id || d.settings.kill_switch} onClick={() => act(r, 'publish')}>Xuất bản</button>}
          {['received', 'approved'].includes(r.state) && <button className="link-btn" onClick={() => setConfirm({ run: r, action: 'reject' })}>Loại</button>}
          {r.auto_published && !r.approved_by && ['approved', 'published'].includes(r.state) && <button className="button secondary" disabled={busy === r.run_id} onClick={() => act(r, 'confirm')} title="Người duyệt xác nhận nội dung phiên tự xuất bản">Xác nhận</button>}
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
    <p className="muted">Chọn file <b>.zip</b> của Research (mỗi thư mục có <code>update.json</code> là một gói) hoặc chọn các file <code>update.json</code>, <code>brief.md</code>, <code>detail.md</code>, <code>manifest.json</code> của một gói. Bước này chỉ xem trước, chưa ghi gì. Khi Google Drive Cloud 2 đã kết nối (mục Cloud 2), bộ quét tự nhận gói mỗi 10 phút; bước này chỉ còn để nhập tay.</p>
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

// Admin › Intelligence › Bản tin ngày (lệnh 22/12/2026 mục B8): tin công bố thông tin do máy chủ thu (intel-collect), chỉ admin xem.
// Mức P0–P3 là gợi ý của máy theo luật từ khóa. Chạy hằng ngày chỉ Founder bật.
const PRI_CLS = { P0: 'warn', P1: 'warn', P2: '', P3: 'muted' }
const SRC_LABEL = { HOSE: 'HOSE', HOSE_BCTC: 'HOSE – BCTC', IR_PNJ: 'Trang PNJ', IR_FPT: 'Trang FPT', IR_NVL: 'Trang NVL', IR_KOS: 'Trang KOS', IR_MBB: 'Trang MB', HNX: 'HNX', UBCKNN: 'UBCKNN' }
const vnDay = iso => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 10)
function Bulletin() {
  const today = vnDay(new Date().toISOString())
  const [range, setRange] = useState({ from: vnDay(new Date(Date.now() - 6 * 86400e3).toISOString()), to: today })
  const [b, setB] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [tk, setTk] = useState('')
  const load = () => collectApi('bulletin', range).then(x => { setB(x); setErr('') }).catch(e => setErr(msg(e)))
  useEffect(() => { load() }, [range.from, range.to])
  const runNow = async () => {
    if (!window.confirm(`Chạy tay bộ thu tin cho ${range.from} → ${range.to}? Kết quả lưu vào bản tin và một tệp tóm tắt lên Cloud 2 / 04_SYNC_REPORTS.`)) return
    setBusy(true)
    try { const r = await collectApi('run', { from: range.from, to: range.to }); toast(`Lần chạy ${r.run_id}: ${r.items_seen} tin, ${r.items_new} tin mới.`); load() } catch (e) { toastError(msg(e)) } finally { setBusy(false) }
  }
  const toggleDaily = async () => {
    const on = !b.daily_enabled
    const reason = window.prompt(`${on ? 'BẬT' : 'TẮT'} chạy hằng ngày (18:30 giờ VN, thứ Hai–thứ Sáu, từ lần chạy thành công trước)? Chỉ tài khoản Founder.\n\nLý do (bắt buộc, ghi nhật ký):`)
    if (!reason || !reason.trim()) return
    try { await collectApi('daily', { on, reason: reason.trim() }); toast(on ? 'Đã bật chạy hằng ngày.' : 'Đã tắt chạy hằng ngày.'); load() } catch (e) { toastError(msg(e)) }
  }
  if (err) return <p className="error">Không tải được bản tin: {err}</p>
  if (!b) return <p className="muted">Đang tải…</p>
  const items = b.items.filter(x => !tk || x.ticker === tk)
  const days = [...new Set(items.map(x => vnDay(x.published_at)))].sort().reverse()
  const lr = b.last_run
  return <>
    <p className="muted">Tin công bố thông tin của FPT, KOS, MBB, NVL, PNJ, SSI, TCB, VIX do máy chủ thu từ HOSE và trang quan hệ cổ đông. <b>Mức P0–P3 là gợi ý của máy</b> theo luật từ khóa (chuẩn pilot 16/12: P0 khẩn, P1 cao, P2 theo dõi, P3 lưu), chưa phải đánh giá của Research. Tin trùng ở nhiều nguồn được gộp làm một, giữ link mọi nguồn. Chỉ admin xem, không hiện cho thành viên.</p>
    {b.alerts.length > 0 && <section className="in-card"><h3>Cảnh báo nguồn</h3><ul>{b.alerts.map((a, i) => <li key={i}><span className={`in-chip ${a.level === 'error' ? 'warn' : ''}`}>{a.level === 'error' ? 'Lỗi' : '0 tin 2 ngày'}</span> {a.message}</li>)}</ul></section>}
    <section className="in-card in-form">
      <label>Từ <input type="date" value={range.from} max={range.to} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
      <label>Đến <input type="date" value={range.to} max={today} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
      <label>Mã <select value={tk} onChange={e => setTk(e.target.value)}><option value="">Tất cả</option>{['FPT', 'KOS', 'MBB', 'NVL', 'PNJ', 'SSI', 'TCB', 'VIX'].map(x => <option key={x}>{x}</option>)}</select></label>
      <button className="button" disabled={busy} onClick={runNow}>{busy ? 'Đang chạy…' : 'Chạy tay'}</button>
      <button className="button secondary" onClick={toggleDaily}>{b.daily_enabled ? 'Tắt chạy hằng ngày (Founder)' : 'Bật chạy hằng ngày (Founder)'}</button>
      <p className="wide muted"><small>Chạy hằng ngày: <b>{b.daily_enabled ? 'đang bật' : 'đang tắt'}</b>.{lr && <> Lần chạy gần nhất #{lr.run_id} lúc {dateTimeVi(lr.started_at)} ({lr.trigger === 'cron' ? 'tự động' : 'chạy tay'}, {lr.window_from} → {lr.window_to}): {lr.status}, {lr.items_seen} tin, {lr.items_new} mới{lr.report_file ? `, tệp ${lr.report_file}` : ''}.</>}</small></p>
      {lr && <p className="wide"><small>{(lr.sources || []).map(s => <span key={s.source} className={`in-chip ${s.ok ? 'ok' : 'warn'}`} title={s.note || s.error || ''}>{SRC_LABEL[s.source] || s.source}: {s.ok ? `${s.in_window} tin` : (s.error || 'lỗi')}</span>)}</small></p>}
    </section>
    {days.length === 0 ? <p className="muted">Không có tin trong khoảng này.</p> : days.map(day => <section key={day} className="in-card">
      <h3>{dateVi(day)}</h3>
      <div className="in-table-wrap"><table className="in-table"><thead><tr><th>Mã</th><th>Giờ</th><th>Gợi ý máy</th><th>Loại tin</th><th>Tiêu đề</th><th>Nguồn</th></tr></thead>
        <tbody>{items.filter(x => vnDay(x.published_at) === day).map(x => <tr key={x.disclosure_id}>
          <td><b>{x.ticker}</b></td><td className="nowrap">{x.source.startsWith('HOSE') ? new Date(new Date(x.published_at).getTime() + 7 * 3600e3).toISOString().slice(11, 16) : '—'}</td>
          <td><span className={`in-chip ${PRI_CLS[x.priority_suggested] || ''}`} title={`Luật ${x.rule_hit} (${x.suggested_by})`}>{x.priority_suggested}</span></td>
          <td><small>{x.category}</small></td><td><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a>{(x.sources || []).length > 1 && <div><small className="muted">Cùng sự kiện: {x.sources.filter(o => o.url !== x.url).map(o => <a key={o.url} href={o.url} target="_blank" rel="noreferrer" title={o.title}>{SRC_LABEL[o.source] || o.source} </a>)}</small></div>}</td><td><small>{(x.sources || [x]).map(o => SRC_LABEL[o.source] || o.source).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</small></td>
        </tr>)}</tbody></table></div>
    </section>)}
  </>
}

function Schedules({ d, reload }) {
  const [form, setForm] = useState({ ticker: d.profiles[0]?.ticker || '', slot: 'AM', local_time: '07:30', weekdays: [1, 2, 3, 4, 5], grace_minutes: 120, note: '', active: false })
  const [busy, setBusy] = useState(false)
  // Từ 22/12/2026 lịch giữ ở Supabase; mọi thay đổi chỉ tài khoản Founder bấm được và phải ghi lý do (máy chủ kiểm, ghi nhật ký).
  const ask = what => { const r = window.prompt(`${what}\n\nLý do (bắt buộc, ghi vào nhật ký):`); return r && r.trim() ? r.trim() : null }
  const save = async () => {
    const reason = ask(`Lưu lịch ${form.ticker} ${form.slot} ${form.local_time} (${form.active ? 'BẬT' : 'tạm dừng'})?`); if (!reason) return
    setBusy(true)
    try { await intelApi('schedule_save', { ...form, reason }); toast('Đã lưu lịch.'); reload() } catch (e) { toastError(msg(e)) } finally { setBusy(false) }
  }
  const toggle = async s => {
    const reason = ask(`${s.active ? 'Tạm dừng' : 'Bật lại'} lịch ${s.ticker} ${s.slot} ${String(s.local_time).slice(0, 5)}?`); if (!reason) return
    try { await intelApi('schedule_toggle', { schedule_id: s.schedule_id, active: !s.active, reason }); toast(s.active ? 'Đã tạm dừng.' : 'Đã bật lại.'); reload() } catch (e) { toastError(msg(e)) }
  }
  const del = async s => {
    const reason = ask(`Xóa hẳn lịch ${s.ticker} ${s.slot}? (Nên dùng Tạm dừng thay vì xóa.)`); if (!reason) return
    try { await intelApi('schedule_delete', { schedule_id: s.schedule_id, reason }); toast('Đã xóa lịch.'); reload() } catch (e) { toastError(msg(e)) }
  }
  const tw = n => setForm(f => ({ ...f, weekdays: f.weekdays.includes(n) ? f.weekdays.filter(x => x !== n) : [...f.weekdays, n].sort() }))
  return <>
    <p className="muted">Giờ chạy dự kiến theo từng mã (giờ Việt Nam). <b>Từ 22/12/2026 lịch giữ ở Supabase</b>: bộ quét không còn áp dụng file <code>INTELLIGENCE_SCHEDULE_REGISTRY_v…json</code> trên Cloud 2. Mọi thay đổi (thêm, sửa, tạm dừng, bật lại, xóa) chỉ tài khoản Founder bấm được, phải ghi lý do và được ghi vào Nhật ký. Mã chưa có lịch, tạm dừng hoặc hết hạn lịch không bao giờ bị tính quá hạn.</p>
    <p>{d.profiles.map(p => <span key={p.ticker} className="in-sched-pill"><b>{p.ticker}</b> <Chip v={{ ACTIVE: 'on_time', NO_SCHEDULE: 'no_schedule', PAUSED: 'paused', EXPIRED: 'expired' }[p.schedule_status] || 'no_schedule'} map={{ ...SCHED, on_time: ['Có lịch', 'ok'] }} />{p.schedule_revision ? <small className="muted"> rev {p.schedule_revision}</small> : null}</span>)}</p>
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Mã</th><th>Lượt</th><th>Giờ</th><th>Ngày</th><th>Ân hạn</th><th>Hiệu lực</th><th>Trạng thái</th><th>Ghi chú</th><th></th></tr></thead>
      <tbody>{d.schedules.length ? d.schedules.map(s => <tr key={s.schedule_id}>
        <td><b>{s.ticker}</b></td><td>{s.slot}</td><td>{String(s.local_time).slice(0, 5)}</td><td>{(s.weekdays || []).map(n => WD[n - 1]).join(' ')}</td><td>{s.grace_minutes} phút</td><td className="nowrap"><small>{s.effective_from ? `từ ${dateVi(new Date(new Date(s.effective_from).getTime() + 7 * 3600e3).toISOString())}` : ''}{s.effective_until ? ` đến ${dateTimeVi(s.effective_until)}` : ''}</small></td>
        <td>{s.active ? <span className="in-chip ok">đang bật</span> : <span className="in-chip muted">tạm dừng</span>}</td><td><small>{s.note || ''}</small></td>
        <td className="nowrap"><button className="link-btn" onClick={() => toggle(s)}>{s.active ? 'Tạm dừng' : 'Bật lại'}</button> <button className="link-btn" onClick={() => setForm({ ticker: s.ticker, slot: s.slot, local_time: String(s.local_time).slice(0, 5), weekdays: s.weekdays, grace_minutes: s.grace_minutes, note: s.note || '', active: s.active })}>Sửa</button> <button className="link-btn" onClick={() => del(s)}>Xóa</button></td>
      </tr>) : <tr><td colSpan={9} className="muted">Chưa có lịch nào.</td></tr>}</tbody>
    </table></div>
    <section className="in-card in-form">
      <h3>Thêm hoặc sửa lịch (chỉ Founder)</h3>
      <label>Mã <select value={form.ticker} onChange={e => setForm(f => ({ ...f, ticker: e.target.value }))}>{d.profiles.map(p => <option key={p.ticker}>{p.ticker}</option>)}</select></label>
      <label>Lượt <select value={form.slot} onChange={e => setForm(f => ({ ...f, slot: e.target.value }))}>{['AM', 'PM', 'DAILY', 'WEEKLY'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label>Giờ <input type="time" value={form.local_time} onChange={e => setForm(f => ({ ...f, local_time: e.target.value }))} /></label>
      <label>Ân hạn (phút) <input type="number" min="0" max="1440" value={form.grace_minutes} onChange={e => setForm(f => ({ ...f, grace_minutes: e.target.value }))} /></label>
      <div className="in-wd">{WD.map((w, i) => <label key={w}><input type="checkbox" checked={form.weekdays.includes(i + 1)} onChange={() => tw(i + 1)} />{w}</label>)}</div>
      <label><input type="checkbox" checked={form.active} onChange={e => setForm(f => ({ ...f, active: e.target.checked }))} /> Bật lịch</label>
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
      <small className="muted">Khi mở, chỉ người có trong mục Thành viên (đã bật) xem được, và chỉ thấy phiên đã xuất bản. Không bao giờ thấy gói sandbox, hash hay link nội bộ.</small>
      <button className="button" disabled={busy} onClick={() => save({ ...f, p0_hold_minutes: Number(f.p0_hold_minutes) })}>Lưu</button>
      <p className="muted">Chính sách áp cho gói bộ quét Cloud 2 nhận được. Gói sandbox, phiên lỗi (FAILED), phiên chưa có kết quả kiểm tra/ưu tiên, hoặc khi đang dừng khẩn: không bao giờ tự xuất bản. Gói nhập tay luôn chờ duyệt.</p>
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
  const A = { ingest: 'Nhận gói', approve: 'Duyệt', publish: 'Xuất bản', withdraw: 'Thu hồi', reject: 'Loại', settings: 'Đổi chính sách', schedule_save: 'Lưu lịch', schedule_delete: 'Xóa lịch', schedule_pause: 'Tạm dừng lịch', schedule_resume: 'Bật lại lịch', collect_daily_on: 'Bật thu tin hằng ngày', collect_daily_off: 'Tắt thu tin hằng ngày',
    auto_approve: 'Tự duyệt theo chính sách', confirm: 'Xác nhận phiên tự động', scan_ingest: 'Bộ quét nhận gói', schedule_registry: 'Nhận bảng lịch Research',
    drive_connect: 'Kết nối Google Drive', drive_disconnect: 'Ngắt Google Drive', drive_root: 'Đổi thư mục Cloud 2', member_set: 'Đổi quyền thành viên' }
  return <div className="in-table-wrap"><table className="in-table">
    <thead><tr><th>Lúc</th><th>Thao tác</th><th>Mã</th><th>Chi tiết</th></tr></thead>
    <tbody>{items.map(x => <tr key={x.audit_id}><td className="nowrap">{dateTimeVi(x.at)}</td><td>{A[x.action] || x.action}</td><td>{x.ticker || '—'}</td>
      <td><small className="muted">{x.detail?.run_key || x.detail?.reason || (x.detail?.revision ? `revision ${x.detail.revision}` : '') || (x.detail?.policy ? `${x.detail.policy}${x.detail.priority ? ' · ' + x.detail.priority : ''}` : '') || (x.detail?.sha256 ? `hash …${x.detail.sha256.slice(-8)}` : '') || (x.action === 'settings' ? `${x.detail?.after?.publish_policy} · giữ P0 ${x.detail?.after?.p0_hold_minutes} phút${x.detail?.after?.kill_switch ? ' · dừng khẩn' : ''}` : '')}</small></td></tr>)}</tbody>
  </table></div>
}

const REG = { 'not_applied:schedules_in_supabase': 'không áp dụng (lịch giữ ở Supabase từ 22/12)', imported: 'đã nhận', duplicate: 'đã có', conflict: 'xung đột: cùng revision nhưng nội dung khác', stale_revision: 'revision cũ, bỏ qua' }
const RC = { accepted: ['Đã nhận', 'ok'], duplicate: ['Trùng, bỏ qua', 'muted'], rejected: ['Từ chối', 'warn'], error: ['Lỗi', 'warn'] }
const POLICY_RESULT = { manual: 'chờ duyệt tay', published: 'đã tự xuất bản', held: 'P0 đang giữ', blocked_sandbox: 'sandbox, không xuất bản', blocked_kill_switch: 'dừng khẩn', blocked_unclassified: 'thiếu kết quả/ưu tiên, chờ duyệt', blocked_failed: 'phiên lỗi, chờ duyệt' }

function Cloud2({ reload }) {
  const [st, setSt] = useState(null)
  const [root, setRoot] = useState('')
  const [busy, setBusy] = useState('')
  const load = () => driveApi('status').then(x => { setSt(x); setRoot(x.drive.root_folder_id || '') }).catch(e => toastError(msg(e)))
  useEffect(() => {
    load()
    const m = window.location.search.match(/[?&]drive=([^&]+)/)
    if (m) {
      const v = decodeURIComponent(m[1])
      v === 'ok' ? toast('Đã kết nối Google Drive.') : toastError(`Kết nối Google Drive chưa thành công: ${ERR[v] || v}`)
      window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    }
  }, [])
  const run = async (action, body, ok) => {
    setBusy(action)
    try {
      const r = await driveApi(action, body)
      if (action === 'connect') { window.location.href = r.url; return }
      if (ok) toast(typeof ok === 'function' ? ok(r) : ok)
      await load(); if (action === 'scan') reload()
    } catch (e) { toastError(msg(e)) } finally { setBusy('') }
  }
  if (!st) return <p className="muted">Đang tải…</p>
  const det = st.drive.last_scan_detail || {}
  return <>
    <p className="muted">Website tự đọc thư mục Google Drive Cloud 2 mỗi 10 phút: nhận gói trong <code>01_INTELLIGENCE/&lt;MÃ&gt;/…</code> khi có <code>READY.json</code> (kiểm SHA-256 của manifest và từng file), ghi biên nhận vào <code>02_RECEIPTS</code>, đọc bảng lịch trong <code>00_DATA_INTERFACE</code>, và ghi file trạng thái nội bộ <code>04_SYNC_REPORTS/SITE_STATUS_latest.json</code> (không có toàn văn) để Research tra cứu. Đường dẫn Drive không bao giờ hiện cho người đọc.</p>
    <div className="in-two">
      <section className="in-card in-form">
        <h3>Kết nối</h3>
        {!st.configured && <p className="error">Chưa có thông tin ứng dụng Google (secret GOOGLE_OAUTH_CLIENT_ID và GOOGLE_OAUTH_CLIENT_SECRET của Edge Function). Redirect URI cần đăng ký: <code>{st.redirect_uri}</code></p>}
        <p>{st.connected ? <>Đã kết nối bằng <b>{st.drive.account_email || 'tài khoản Google'}</b> lúc {dateTimeVi(st.drive.connected_at)}.</> : 'Chưa kết nối.'}</p>
        <div className="actions">
          <button className="button" disabled={!st.configured || busy} onClick={() => run('connect', { return_url: `${window.location.origin}/admin` })}>{st.connected ? 'Kết nối lại' : 'Kết nối Google Drive'}</button>
          {st.connected && <button className="link-btn" disabled={busy} onClick={() => run('disconnect', {}, 'Đã ngắt kết nối và xóa token.')}>Ngắt kết nối</button>}
        </div>
        <small className="muted">Đăng nhập bằng tài khoản Google sở hữu thư mục Cloud 2. Token chỉ lưu trong Supabase Vault.</small>
        <label className="wide">ID thư mục gốc Cloud 2 <input value={root} onChange={e => setRoot(e.target.value.trim())} placeholder="chuỗi sau /folders/ trong đường dẫn Drive" /></label>
        <button className="button secondary" disabled={busy || !root || root === st.drive.root_folder_id} onClick={() => run('save_root', { root_folder_id: root }, 'Đã lưu thư mục.')}>Lưu thư mục</button>
      </section>
      <section className="in-card">
        <h3>Lần quét gần nhất</h3>
        {st.drive.last_scan_at ? <>
          <p>{dateTimeVi(st.drive.last_scan_at)} · {st.drive.last_scan_status === 'ok' ? 'bình thường' : st.drive.last_scan_status}</p>
          {det.folders && <p><small className="muted">Thư mục: 01_INTELLIGENCE {det.folders.intelligence ? '✓' : '✗'} · 02_RECEIPTS {det.folders.receipts ? '✓' : '✗'} · 00_DATA_INTERFACE {det.folders.interface ? '✓' : '✗'}</small></p>}
          <p><small>{det.ready_found ?? 0} gói có READY.json · lượt này xử lý {(det.packages || []).length}{det.pending_after ? ` · còn ${det.pending_after} chờ lượt sau` : ''}</small></p>
          {det.site_status && <p><small className="muted">Trạng thái cho Research (<code>SITE_STATUS_latest.json</code>): {det.site_status.error ? <span className="error">lỗi {det.site_status.error}</span> : det.site_status.skipped ? 'chưa có thư mục 04_SYNC_REPORTS' : det.site_status.changed ? 'đã cập nhật lượt này' : 'không đổi so với lần trước'}</small></p>}
          {(det.schedule || []).length > 0 && <p><small className="muted">Bảng lịch: {det.schedule.map(x => `${x.name.replace(/^INTELLIGENCE_SCHEDULE_REGISTRY_/, '')} → ${REG[x.result] || x.result}`).join('; ')}</small></p>}
        </> : <p className="muted">Chưa quét lần nào.</p>}
        <button className="button secondary" disabled={!st.connected || !st.drive.root_folder_id || busy} onClick={() => run('scan', {}, r => `Đã quét: ${(r.packages || []).length} gói mới.`)}>{busy === 'scan' ? 'Đang quét…' : 'Quét ngay'}</button>
        {st.schedule_versions.length > 0 && <p><small className="muted">Revision lịch đã nhận: {st.schedule_versions.map(v => `${v.revision} (${dateVi(v.verified_on)}, ân hạn ${v.grace_minutes} phút)`).join(', ')}</small></p>}
      </section>
    </div>
    <h3>Biên nhận</h3>
    {!st.receipts.length ? <p className="muted">Chưa có biên nhận nào.</p> : <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Lúc</th><th>Mã</th><th>Gói</th><th>Kết quả</th><th>Chính sách</th><th>Chi tiết</th></tr></thead>
      <tbody>{st.receipts.map(r => <tr key={r.receipt_id}>
        <td className="nowrap">{dateTimeVi(r.created_at)}</td><td><b>{r.ticker}</b></td>
        <td><small>{r.run_key || '—'}</small><small className="in-block muted">{r.folder_path}</small></td>
        <td><Chip v={r.status} map={RC} />{r.receipt_file_id ? <small className="in-block muted">đã ghi biên nhận</small> : <small className="in-block muted">chưa ghi lên Drive</small>}</td>
        <td><small>{POLICY_RESULT[r.policy_result] || r.policy_result || '—'}</small></td>
        <td>{(r.errors || []).length > 0 && <ul className="in-gaps error">{r.errors.slice(0, 4).map((x, k) => <li key={k}>{ERR[x] || x}</li>)}</ul>}{(r.warnings || []).length > 0 && <small className="muted">{r.warnings.length} cảnh báo</small>}</td>
      </tr>)}</tbody>
    </table></div>}
  </>
}

function Members({ audience, go }) {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const load = () => intelApi('members').then(setSt).catch(e => toastError(msg(e)))
  useEffect(() => { load() }, [])
  const set = async (u, active) => {
    setBusy(u.user_id)
    try { await intelApi('member_set', { user_id: u.user_id, active }); toast(active ? `Đã cấp quyền cho ${u.email}.` : `Đã gỡ quyền của ${u.email}.`); await load() }
    catch (e) { toastError(msg(e)) } finally { setBusy('') }
  }
  if (!st) return <p className="muted">Đang tải…</p>
  const shown = st.users.filter(u => !q || (u.email || '').toLowerCase().includes(q.toLowerCase()))
  return <>
    <p className="muted">Danh sách tài khoản đã có trên website. Bật "Thành viên" để người đó xem được Intelligence (khi Chính sách mở cho thành viên) và các nội dung "Dành cho thành viên" khác. Admin luôn xem được. Người chưa đăng nhập không bao giờ xem được.</p>
    {audience !== 'members' && <p className="in-banner"><b>PILOT</b>Intelligence đang chỉ cho admin. Thành viên đã bật ở đây chỉ xem được khi anh chọn "Thành viên được cấp quyền" trong <button className="link-btn" onClick={() => go('chinh-sach')}>Chính sách</button>.</p>}
    <div className="in-filter"><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm email" aria-label="Tìm email" />
      <span className="muted">{st.users.length} tài khoản · {st.users.filter(u => u.member && !u.admin).length} thành viên</span></div>
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Email</th><th>Đăng nhập gần nhất</th><th>Quyền</th><th></th></tr></thead>
      <tbody>{shown.map(u => <tr key={u.user_id}>
        <td>{u.email}</td><td>{dateTimeVi(u.last_sign_in_at)}</td>
        <td>{u.admin ? <span className="in-chip info">Admin</span> : u.member ? <span className="in-chip ok">Thành viên từ {dateVi(u.approved_at)}</span> : <span className="muted">Người đọc</span>}</td>
        <td>{!u.admin && <button className={`button ${u.member ? 'secondary' : ''}`} disabled={busy === u.user_id} onClick={() => set(u, !u.member)}>{busy === u.user_id ? '…' : u.member ? 'Gỡ quyền' : 'Cấp quyền'}</button>}</td>
      </tr>)}</tbody>
    </table></div>
  </>
}
