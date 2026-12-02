// Công cụ trực quan của trình soạn bài viết: khung chỉnh ảnh, danh sách "Ảnh trong bài" (gom gallery / slider),
// cài đặt khối ảnh, và bảng kiểm tra trước khi xuất bản. Tất cả chỉ sửa body_md; bài vẫn lưu bằng Markdown.
import React, { useEffect, useMemo, useState } from 'react'
import { IMAGE_SIZES } from './narrative.jsx'
import { scanImages, updateImage, removeImage, moveImage, groupImages, ungroup, updateGroup, GROUP_KINDS, GROUP_LIMITS } from './mdImages.js'

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className="edt-modal-wrap" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className={`edt-modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="edt-modal-head"><b>{title}</b><button type="button" className="edt-x" onClick={onClose} aria-label="Đóng">×</button></div>
      {children}
    </div>
  </div>
}

// ---------- A1. Khung chỉnh một ảnh ----------
export function ImageDialog({ md, index, setMd, onClose, onReplace, title }) {
  const u = scanImages(md).units[index]
  const [f, setF] = useState(() => u ? { alt: u.alt, caption: u.caption, co: u.opts.co || 'cot', nguon: u.opts.nguon || '', link: u.opts.link || '' } : null)
  const [busy, setBusy] = useState(false)
  if (!u || !f) return null
  const inGroup = u.group !== null
  const altWarn = f.alt.trim() && title && f.alt.trim().toLowerCase() === title.trim().toLowerCase()
  const save = () => {
    setMd(updateImage(md, index, { alt: f.alt, caption: f.caption, opts: { co: inGroup ? undefined : f.co, nguon: f.nguon.trim() || undefined, link: f.link.trim() || undefined } }))
    onClose()
  }
  return <Modal title={inGroup ? 'Sửa ảnh trong khối' : 'Sửa ảnh'} onClose={onClose}>
    <div className="edt-img">
      <div className="edt-img-preview"><img src={u.src} alt="" />
        <label className="button subtle ed-file">{busy ? 'Đang tải…' : 'Thay ảnh khác'}<input type="file" accept="image/*" disabled={busy}
          onChange={async e => { const file = e.target.files?.[0]; if (!file) return; setBusy(true); const url = await onReplace(file); setBusy(false); if (url) { setMd(updateImage(md, index, { src: url })) } }} /></label>
      </div>
      <div className="edt-img-form">
        <label className="ed-field"><span>Chú thích (hiện dưới ảnh)</span>
          <textarea rows={2} value={f.caption} onChange={e => setF({ ...f, caption: e.target.value })} placeholder="Ví dụ: Ga Shinjuku đón gần 3,5 triệu lượt khách mỗi ngày" /></label>
        <label className="ed-field"><span>Mô tả ảnh cho Google và trình đọc màn hình (alt)</span>
          <input value={f.alt} onChange={e => setF({ ...f, alt: e.target.value })} placeholder="Tả ngắn ảnh có gì, không lặp tên bài" />
          {altWarn && <small className="edt-warn">Mô tả đang trùng tên bài, nên tả nội dung ảnh.</small>}
          {!f.alt.trim() && f.caption.trim() && <button type="button" className="edt-link" onClick={() => setF({ ...f, alt: f.caption.replace(/[*_]/g, '') })}>Dùng chú thích làm mô tả</button>}</label>
        <label className="ed-field"><span>Nguồn ảnh</span>
          <input value={f.nguon} onChange={e => setF({ ...f, nguon: e.target.value })} placeholder="Reuters, Unsplash, tác giả…" /><small className="muted">Hiện sau chú thích: "Ảnh: …"</small></label>
        {!inGroup && <div className="ed-field"><span>Cỡ hiển thị</span>
          <div className="edt-sizes">{Object.entries(IMAGE_SIZES).map(([k, l]) => <button key={k} type="button" className={f.co === k ? 'on' : ''} onClick={() => setF({ ...f, co: k })} title={l}>
            <SizeIcon k={k} /><span>{l}</span></button>)}</div></div>}
        <label className="ed-field"><span>Bấm ảnh thì mở link (để trống: bấm để phóng to)</span>
          <input value={f.link} onChange={e => setF({ ...f, link: e.target.value })} placeholder="https://… hoặc /bai-viet/…" /></label>
      </div>
    </div>
    <div className="edt-actions">
      <button type="button" className="button subtle edt-danger" onClick={() => { if (window.confirm('Xóa ảnh này khỏi bài? (file ảnh vẫn giữ trên máy chủ)')) { setMd(removeImage(md, index)); onClose() } }}>Xóa ảnh khỏi bài</button>
      <span />
      <button type="button" className="button secondary" onClick={onClose}>Hủy</button>
      <button type="button" className="button primary" onClick={save}>Lưu ảnh</button>
    </div>
  </Modal>
}

function SizeIcon({ k }) {
  const r = { cot: [6, 4, 12, 9], nho: [8, 5, 8, 6], rong: [3, 4, 18, 9], tran: [0, 4, 24, 9], trai: [3, 4, 8, 6], phai: [13, 4, 8, 6] }[k]
  return <svg viewBox="0 0 24 18" aria-hidden="true"><rect x="5" y="1" width="14" height="1.6" rx=".8" /><rect x={r[0]} y={r[1]} width={r[2]} height={r[3]} rx="1.2" className="img" />
    {(k === 'trai' || k === 'phai') && <><rect x={k === 'trai' ? 12 : 3} y="5" width="9" height="1.4" rx=".7" /><rect x={k === 'trai' ? 12 : 3} y="8" width="9" height="1.4" rx=".7" /></>}
    <rect x="5" y="15" width="14" height="1.6" rx=".8" /></svg>
}

// ---------- A2/A3. Cài đặt gallery / slider ----------
export function GroupDialog({ md, g, setMd, onClose }) {
  const gr = scanImages(md).groups[g]
  const [f, setF] = useState(() => gr ? { kind: gr.kind, cot: String(gr.opts.cot || 3), cat: Boolean(gr.opts.cat), tu: String(gr.opts['tu-chay'] || ''), tyle: gr.opts['ty-le'] || '3:2', caption: gr.caption } : null)
  if (!gr || !f) return null
  const n = scanImages(md).units.filter(u => u.group === g).length
  const save = () => {
    const opts = f.kind === 'gallery' ? { cot: f.cot, cat: f.cat || undefined } : f.kind === 'slider' ? { 'tu-chay': f.tu || undefined, 'ty-le': f.tyle !== '3:2' ? f.tyle : undefined } : {}
    setMd(updateGroup(md, g, { kind: f.kind, opts, caption: f.caption })); onClose()
  }
  return <Modal title="Cài đặt khối ảnh" onClose={onClose}>
    <div className="edt-form">
      <div className="ed-field"><span>Kiểu</span><div className="edt-seg">{Object.entries(GROUP_KINDS).map(([k, l]) => {
        const ok = n >= GROUP_LIMITS[k][0] && n <= GROUP_LIMITS[k][1]
        return <button key={k} type="button" className={f.kind === k ? 'on' : ''} disabled={!ok} title={ok ? '' : `Cần ${GROUP_LIMITS[k][0] === GROUP_LIMITS[k][1] ? GROUP_LIMITS[k][0] : `${GROUP_LIMITS[k][0]}–${GROUP_LIMITS[k][1]}`} ảnh; khối đang có ${n}`} onClick={() => setF({ ...f, kind: k })}>{l}</button>
      })}</div></div>
      {f.kind === 'canh-nhau' && <p className="muted">Các ảnh đứng cùng hàng, giữ nguyên tỷ lệ, mỗi ảnh một chú thích riêng. Trên điện thoại xếp dọc.</p>}
      {f.kind === 'so-sanh' && <p className="muted">Hai ảnh chồng lên nhau, người đọc kéo thanh giữa để so sánh. Ảnh thứ nhất bên trái (trước), ảnh thứ hai bên phải (sau); chú thích từng ảnh là nhãn. Hai ảnh nên cùng khung hình.</p>}
      {f.kind === 'gallery' ? <>
        <div className="ed-field"><span>Số cột</span><div className="edt-seg">{['2', '3', '4'].map(c => <button key={c} type="button" className={f.cot === c ? 'on' : ''} onClick={() => setF({ ...f, cot: c })}>{c} cột</button>)}</div>
          <small className="muted">Trên điện thoại luôn 2 cột.</small></div>
        <label className="edt-check"><input type="checkbox" checked={f.cat} onChange={e => setF({ ...f, cat: e.target.checked })} /> Cắt ảnh cho đều ô (4:3). Bỏ chọn để giữ nguyên tỷ lệ từng ảnh.</label>
      </> : f.kind === 'slider' && <>
        <div className="ed-field"><span>Tự chạy</span><div className="edt-seg">{[['', 'Không'], ['4', '4 giây'], ['6', '6 giây'], ['8', '8 giây']].map(([v, l]) => <button key={v} type="button" className={f.tu === v ? 'on' : ''} onClick={() => setF({ ...f, tu: v })}>{l}</button>)}</div>
          <small className="muted">Khi tự chạy luôn có nút tạm dừng; dừng khi rê chuột vào; không tự chạy trên điện thoại hoặc máy bật "giảm chuyển động".</small></div>
        <div className="ed-field"><span>Khung ảnh</span><div className="edt-seg">{['3:2', '16:9', '4:3', '1:1'].map(v => <button key={v} type="button" className={f.tyle === v ? 'on' : ''} onClick={() => setF({ ...f, tyle: v })}>{v}</button>)}</div></div>
      </>}
      <label className="ed-field"><span>Chú thích chung cho cả khối</span><input value={f.caption} onChange={e => setF({ ...f, caption: e.target.value })} placeholder="Ví dụ: Một vài hình ảnh về Nhật Bản. Ảnh: Unsplash" /></label>
    </div>
    <div className="edt-actions"><span /><button type="button" className="button secondary" onClick={onClose}>Hủy</button><button type="button" className="button primary" onClick={save}>Lưu</button></div>
  </Modal>
}

// ---------- Danh sách "Ảnh trong bài": sửa từng ảnh, chọn nhiều ảnh để gom ----------
export function ImagePanel({ md, setMd, onEdit, onEditGroup, onClose, title }) {
  const { units, groups } = useMemo(() => scanImages(md), [md])
  const [sel, setSel] = useState([])
  useEffect(() => { setSel(s => s.filter(i => units[i] && units[i].group === null)) }, [units])
  const rows = []
  let lastGroup = null
  units.forEach(u => {
    if (u.group !== null && u.group !== lastGroup) rows.push({ g: groups[u.group] })
    lastGroup = u.group
    rows.push({ u })
  })
  const toggle = i => setSel(s => s.includes(i) ? s.filter(x => x !== i) : [...s, i])
  const gather = kind => { setMd(groupImages(md, sel, kind)); setSel([]) }
  const loose = units.filter(u => u.group === null)
  return <aside className="edt-panel" aria-label="Ảnh trong bài">
    <div className="edt-panel-head"><b>Ảnh trong bài ({units.length})</b><button type="button" className="edt-x" onClick={onClose} aria-label="Đóng">×</button></div>
    {!units.length && <p className="muted">Bài chưa có ảnh. Dùng nút Ảnh, Gallery hoặc Slider trên thanh công cụ, hoặc kéo thả ảnh vào ô soạn.</p>}
    {loose.length > 1 && <div className="edt-gather">
      <span>{sel.length ? `Đã chọn ${sel.length} ảnh, gom thành:` : 'Chọn từ 2 ảnh đứng riêng để gom'}</span>
      {[['gallery', 'Gallery'], ['slider', 'Slider'], ['canh-nhau', 'Cạnh nhau'], ['so-sanh', 'So sánh']].map(([k, l]) =>
        <button key={k} type="button" className="button secondary" disabled={sel.length < GROUP_LIMITS[k][0] || sel.length > GROUP_LIMITS[k][1]}
          title={GROUP_KINDS[k]} onClick={() => gather(k)}>{l}</button>)}
      {sel.length < loose.length && <button type="button" className="edt-link" onClick={() => setSel(loose.map(u => u.index))}>Chọn tất cả</button>}
    </div>}
    <ul className="edt-list">{rows.map((r, k) => r.g
      ? <li key={`g${k}`} className="edt-group-head">
          <b>{r.g.kind === 'gallery' ? `Gallery · ${r.g.opts.cot || 3} cột${r.g.opts.cat ? ' · cắt đều' : ''}` : r.g.kind === 'slider' ? `Slider${r.g.opts['tu-chay'] ? ` · tự chạy ${r.g.opts['tu-chay']} giây` : ' · không tự chạy'}` : GROUP_KINDS[r.g.kind]}</b>
          <button type="button" className="edt-link" onClick={() => onEditGroup(r.g.index)}>Cài đặt</button>
          <button type="button" className="edt-link" onClick={() => setMd(ungroup(md, r.g.index))}>Tách ra</button>
        </li>
      : <li key={r.u.index} className={`edt-item${r.u.group !== null ? ' in-group' : ''}`}>
          {r.u.group === null ? <input type="checkbox" checked={sel.includes(r.u.index)} onChange={() => toggle(r.u.index)} aria-label="Chọn ảnh" /> : <span className="edt-order">
            <button type="button" disabled={units[r.u.index - 1]?.group !== r.u.group} onClick={() => setMd(moveImage(md, r.u.index, -1))} aria-label="Lên">↑</button>
            <button type="button" disabled={units[r.u.index + 1]?.group !== r.u.group} onClick={() => setMd(moveImage(md, r.u.index, 1))} aria-label="Xuống">↓</button></span>}
          <button type="button" className="edt-thumb" onClick={() => onEdit(r.u.index)}><img src={r.u.src} alt="" loading="lazy" /></button>
          <button type="button" className="edt-meta" onClick={() => onEdit(r.u.index)}>
            <span className={r.u.caption ? '' : 'missing'}>{r.u.caption || 'Chưa có chú thích'}</span>
            <small>{!r.u.alt.trim() ? 'Thiếu mô tả (alt)' : title && r.u.alt.trim().toLowerCase().includes(title.trim().toLowerCase()) ? 'Mô tả trùng tên bài' : `alt: ${r.u.alt}`}{r.u.opts.co && r.u.opts.co !== 'cot' ? ` · ${IMAGE_SIZES[r.u.opts.co] || r.u.opts.co}` : ''}{r.u.opts.nguon ? ` · Ảnh: ${r.u.opts.nguon}` : ''}</small>
          </button>
        </li>)}</ul>
  </aside>
}

// ---------- D1. Bảng kiểm tra trước khi xuất bản ----------
export function CheckPanel({ items, onFix, onClose, onPublishAnyway, sizes, anywayLabel = 'Vẫn lưu và xuất bản' }) {
  const icon = { bad: '✕', warn: '!', info: 'i' }
  const all = [...items, ...(sizes || [])]
  return <Modal title="Kiểm tra trước khi xuất bản" onClose={onClose} wide>
    {!all.length ? <p className="edt-ok">Không thấy vấn đề nào. Bài sẵn sàng xuất bản.</p>
      : <ul className="edt-checks">{all.map((x, k) => <li key={k} className={`lv-${x.level}`}><span className="edt-ic">{icon[x.level]}</span><span>{x.text}</span>
        {x.fix && <button type="button" className="button subtle" onClick={() => onFix(x)}>{x.fixLabel || 'Sửa'}</button>}</li>)}</ul>}
    <p className="muted">Chỉ là nhắc: không mục nào chặn việc lưu hay xuất bản. Sửa tự động chỉ đổi nội dung trong ô soạn; bấm Lưu để ghi lại (có lịch sử).</p>
    <div className="edt-actions"><span />
      <button type="button" className="button secondary" onClick={onClose}>Đóng</button>
      {onPublishAnyway && <button type="button" className="button primary" onClick={onPublishAnyway}>{anywayLabel}</button>}
    </div>
  </Modal>
}
