// D2. Hẹn giờ xuất bản + tab "Chia sẻ và Google" của trình soạn bài viết.
import React, { useState } from 'react'
import { Modal } from './articleEditorTools.jsx'
import { plainText } from './narrative.jsx'

const SITE = 'InvStock'
const TZ = 'Asia/Ho_Chi_Minh'
export const whenVi = iso => {
  const d = new Date(iso)
  if (isNaN(d)) return ''
  return d.toLocaleString('vi-VN', { timeZone: TZ, weekday: 'long', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
}
// datetime-local (giờ Việt Nam) <-> ISO. Trình duyệt có thể ở múi giờ khác nên tính theo +07:00.
const toLocalInput = iso => { const d = new Date(new Date(iso).getTime() + 7 * 3600e3); return d.toISOString().slice(0, 16) }
const fromLocalInput = v => v ? new Date(`${v}:00+07:00`).toISOString() : ''
const clipTo = (s, n) => s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')} …` : s

// Hộp hẹn giờ: chọn ngày giờ (giờ Việt Nam), gợi ý nhanh 7 giờ sáng mai / 20 giờ tối nay.
export function ScheduleDialog({ current, onSave, onClear, onClose, busy, note, saveLabel }) {
  const next = h => { const now = new Date(Date.now() + 7 * 3600e3); const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, 0)); if (d.getTime() - 7 * 3600e3 < Date.now() + 5 * 60e3) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 16) }
  const [v, setV] = useState(current ? toLocalInput(current) : next(7))
  const iso = fromLocalInput(v)
  const past = iso && Date.parse(iso) < Date.now() + 60e3
  return <Modal title="Hẹn giờ xuất bản" onClose={onClose}>
    <div className="sch">
      <label className="ed-field"><span>Ngày giờ đăng (giờ Việt Nam)</span>
        <input type="datetime-local" value={v} onChange={e => setV(e.target.value)} /></label>
      <div className="sch-quick">
        <button type="button" className="button subtle" onClick={() => setV(next(7))}>7:00 sáng</button>
        <button type="button" className="button subtle" onClick={() => setV(next(12))}>12:00 trưa</button>
        <button type="button" className="button subtle" onClick={() => setV(next(20))}>20:00 tối</button>
      </div>
      {iso && !past && <p className="notice">Bài sẽ tự xuất bản vào <b>{whenVi(iso)}</b> (trễ tối đa 5 phút). {note ?? 'Trước giờ đó bài vẫn là nháp, bạn sửa thoải mái; lần lưu cuối cùng sẽ được đăng.'}</p>}
      {past && <p className="error">Giờ này đã qua. Chọn giờ sau hiện tại ít nhất 1 phút.</p>}
      <div className="edt-actions">
        {current ? <button type="button" className="button subtle danger" disabled={busy} onClick={onClear}>Bỏ hẹn giờ</button> : null}
        <span />
        <button type="button" className="button secondary" onClick={onClose}>Hủy</button>
        <button type="button" className="button primary" disabled={!iso || past || busy} onClick={() => onSave(iso)}>{busy ? 'Đang lưu…' : current ? 'Đổi giờ hẹn' : saveLabel || 'Lưu và hẹn giờ'}</button>
      </div>
    </div>
  </Modal>
}

function Count({ n, ok, max }) {
  return <small className={`seo-count ${n > max ? 'bad' : n >= ok ? 'ok' : ''}`}>{n}/{max} ký tự</small>
}

// Thông tin khi bài hiện trên Google và khi chia sẻ link (Facebook, Zalo…). Để trống thì lấy tiêu đề, tóm tắt, ảnh đại diện.
export function SeoPanel({ a, set, origin, onUpload, onLibrary, busy }) {
  const title = (a.seo_title || '').trim() || `${a.title || 'Tiêu đề bài viết'} · ${SITE}`
  const firstPara = String(a.body_md || '').split(/\n\s*\n/).map(p => p.trim()).find(p => p && !/^(#|!\[|:::|\||>|-|\*\s)/.test(p)) || ''
  const desc = (a.seo_description || '').trim() || (a.excerpt || '').trim() || plainText(firstPara)
  const img = a.share_image || a.cover_image
  const focus = !a.share_image && a.cover_focus ? a.cover_focus : '50% 50%'
  const host = (origin || 'invstocktracker.vercel.app').replace(/^https?:\/\//, '')
  return <div className="seo">
    <div className="seo-fields">
      <label className="ed-field"><span>Tiêu đề trên Google <Count n={(a.seo_title || '').length} ok={30} max={60} /></span>
        <input value={a.seo_title || ''} onChange={e => set({ seo_title: e.target.value })} placeholder={`${a.title || 'Tiêu đề bài'} · ${SITE}`} />
        <small className="muted">Để trống thì dùng tiêu đề bài. Google thường cắt sau khoảng 60 ký tự.</small></label>
      <label className="ed-field"><span>Mô tả <Count n={(a.seo_description || '').length} ok={70} max={160} /></span>
        <textarea rows={3} value={a.seo_description || ''} onChange={e => set({ seo_description: e.target.value })} placeholder={desc ? clipTo(desc, 160) : 'Một hai câu nói bài này giúp người đọc hiểu gì'} />
        <small className="muted">Để trống thì dùng phần tóm tắt. Nên 70 đến 160 ký tự, có từ khóa người ta hay tìm.</small></label>
      <div className="ed-field"><span>Ảnh khi chia sẻ link</span>
        <div className="seo-img-row">
          <span className="muted">{a.share_image ? 'Ảnh riêng cho chia sẻ' : a.cover_image ? 'Đang dùng ảnh đại diện' : 'Chưa có ảnh (dùng ảnh mặc định của site)'}</span>
          <label className="button subtle ed-file">{busy === 'share' ? 'Đang tải…' : 'Tải ảnh khác'}<input type="file" accept="image/*" onChange={e => { onUpload(e.target.files?.[0]); e.target.value = '' }} /></label>
          <button type="button" className="button subtle" onClick={onLibrary}>Từ thư viện</button>
          {a.share_image && <button type="button" className="button subtle" onClick={() => set({ share_image: '' })}>Dùng ảnh đại diện</button>}
        </div>
        <small className="muted">Facebook và Zalo cắt ảnh theo tỉ lệ 1,91:1 (vd 1200×630). Chữ quan trọng nên nằm giữa ảnh.</small></div>
      <label className="seo-noindex"><input type="checkbox" checked={Boolean(a.noindex)} onChange={e => set({ noindex: e.target.checked })} />
        <span>Không cho Google hiện bài này trong kết quả tìm kiếm<small className="muted">Người có link vẫn đọc được; bài không vào sitemap.</small></span></label>
    </div>
    <div className="seo-previews">
      <div><div className="seo-pv-label">Trên Google</div>
      <div className="seo-google">
        <div className="g-site"><span className="g-fav">I</span><span><b>{SITE}</b><small>{host} › bai-viet › {a.slug || 'duong-dan'}</small></span></div>
        <div className="g-title">{clipTo(title, 62)}</div>
        <div className="g-desc">{desc ? clipTo(desc, 158) : <i>Chưa có mô tả, Google sẽ tự lấy một đoạn trong bài.</i>}</div>
        {a.noindex && <div className="g-off">Bài đang để ẩn khỏi Google</div>}
      </div></div>
      <div><div className="seo-pv-label">Khi chia sẻ lên Facebook, Zalo</div>
      <div className="seo-card">
        <div className="seo-card-img">{img ? <img src={img} alt="" style={{ objectPosition: focus }} /> : <span>Ảnh mặc định của site</span>}</div>
        <div className="seo-card-text"><small>{host.toUpperCase()}</small><b>{clipTo(title, 88)}</b><span>{clipTo(desc, 110)}</span></div>
      </div></div>
    </div>
  </div>
}
