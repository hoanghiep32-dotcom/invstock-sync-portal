-- reg_17 (22/12/2026, lệnh Founder mục A3): sổ tài liệu BCTC cho đường trích số.
-- Mỗi lần lấy một BCTC ghi một dòng: trang công bố chính thức, link PDF, SHA-256 và kích thước file, ngày công bố,
-- cách trích (code | claude_session) kèm lý do, trạng thái. Không lấy được (bị chặn, trang quét không đọc được) → status 'missing'
-- kèm lý do, không đoán số. Bảng này không ghi stage hay kho chính; số trích được chỉ vào lib_observations_stage qua bộ kiểm.
create table if not exists invstock.lib_fs_documents (
  doc_id bigint generated always as identity primary key,
  ticker text not null,
  period_label text not null,                 -- VD: Q3/2026
  period_end date not null,
  statement text not null,                    -- VD: BCTC hợp nhất
  source_page_url text not null,              -- trang công bố chính thức của doanh nghiệp
  pdf_url text,
  pdf_sha256 text check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_bytes int,
  disclosed_on date,
  text_layer boolean,                         -- PDF có lớp chữ hay là bản quét
  extraction_mode text not null check (extraction_mode in ('code', 'claude_session')),
  mode_reason text not null,
  status text not null check (status in ('fetched', 'missing', 'extracted', 'staged')),
  missing_reason text,
  stage_batch_key text,
  checked_at timestamptz not null default now(),
  check ((status = 'missing') = (missing_reason is not null)),
  check (status = 'missing' or (pdf_url is not null and pdf_sha256 is not null and disclosed_on is not null))
);
alter table invstock.lib_fs_documents enable row level security;
revoke all on invstock.lib_fs_documents from anon, authenticated;
grant select, insert, update on invstock.lib_fs_documents to service_role;
