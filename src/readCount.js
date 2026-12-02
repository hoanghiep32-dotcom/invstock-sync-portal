// S1: đếm lượt đọc theo bài viết và theo mã. Không cookie, không lưu IP, không định danh người đọc:
// chỉ cộng 1 vào ô (ngày, loại, khóa) trên Supabase. Mở lại cùng trang trong cùng tab không tính thêm
// (nhớ bằng sessionStorage, mất khi đóng tab). Bỏ qua trình duyệt tự động và bản chạy thử trên máy.
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

export function countRead(kind, key) {
  if (!key || typeof window === 'undefined' || import.meta.env.DEV || navigator.webdriver) return
  const k = `invstock_read:${kind}:${key}`
  try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1') } catch { /* vẫn đếm */ }
  fetch(`${SUPABASE_URL}/rest/v1/rpc/invstock_count_read`, {
    method: 'POST', keepalive: true,
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_kind: kind, p_key: key })
  }).catch(() => {})
}
