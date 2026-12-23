-- reg_21 (22/12/2026, lệnh Founder bước 3 mục 2): kho lưu trữ riêng cho PDF báo cáo tài chính tải từ HOSE.
-- 1) Bucket "fs-documents" KHÔNG công khai (chỉ service_role đọc/ghi; không có policy nào cho anon/authenticated).
-- 2) Sổ tài liệu lib_fs_documents thêm cột storage_path / file_name / fetched_at / fetched_by; mỗi link PDF chỉ một dòng.
-- 3) lib_fs_record_fetch: hàm duy nhất ghi kết quả tải. Dòng đã có cùng link: chỉ điền chỗ lưu khi mã băm khớp, không đổi
--    cột nào khác (không ghi đè dữ liệu đã nhận); link mới: thêm dòng status "fetched".
-- 4) run_fs_fetch: gọi hàm fs-fetch từ máy chủ bằng khóa intel_scan_cron_key đã có trong Vault. Không tạo khóa mới.
--    Không có lịch chạy hằng ngày (chỉ chạy khi được gọi).
-- 5) B35-06: điều kiện "chưa bản Registry nào approved" đổi thành "chỉ bản v005 đã được Founder duyệt 22/12/2026" vì Founder
--    đã duyệt v005 lúc 16:33 UTC; các điều kiện khác của B35-06 giữ nguyên.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fs-documents', 'fs-documents', false, 62914560, array['application/pdf'])
on conflict (id) do nothing;
do $$ begin
  if (select public from storage.buckets where id = 'fs-documents') then raise exception 'fs-documents must be private'; end if;
end $$;

alter table invstock.lib_fs_documents
  add column if not exists storage_path text,
  add column if not exists file_name text,
  add column if not exists fetched_at timestamptz,
  add column if not exists fetched_by text;
create unique index if not exists lib_fs_documents_pdf_url_key on invstock.lib_fs_documents (pdf_url) where pdf_url is not null;
create unique index if not exists lib_fs_documents_storage_key on invstock.lib_fs_documents (storage_path) where storage_path is not null;

create or replace function invstock.lib_fs_record_fetch(
  p_ticker text, p_period_label text, p_period_end date, p_statement text, p_source_page_url text, p_pdf_url text,
  p_sha256 text, p_bytes int, p_disclosed_on date, p_storage_path text, p_file_name text, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d invstock.lib_fs_documents; nid bigint;
begin
  if p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid_sha256'; end if;
  if p_pdf_url !~ '^https://staticfile\.hsx\.vn/' then raise exception 'source_not_hose'; end if;
  select * into d from invstock.lib_fs_documents where pdf_url = p_pdf_url for update;
  if found then
    if d.pdf_sha256 is distinct from p_sha256 then raise exception 'sha_differs_from_register'; end if;
    if d.storage_path is not null then return jsonb_build_object('doc_id', d.doc_id, 'status', 'da_co'); end if;
    update invstock.lib_fs_documents set storage_path = p_storage_path, file_name = p_file_name, fetched_at = now(), fetched_by = p_actor
     where doc_id = d.doc_id;
    insert into invstock.lib_registry_log (object, object_id, action, actor, after)
    values ('test', 'FS_DOC_' || d.doc_id, 'fs_store_existing', null, jsonb_build_object('doc_id', d.doc_id, 'sha256', p_sha256, 'storage_path', p_storage_path, 'by', p_actor));
    return jsonb_build_object('doc_id', d.doc_id, 'status', 'luu_ban_cho_dong_da_co');
  end if;
  insert into invstock.lib_fs_documents (ticker, period_label, period_end, statement, source_page_url, pdf_url, pdf_sha256, pdf_bytes,
    disclosed_on, text_layer, extraction_mode, mode_reason, status, storage_path, file_name, fetched_at, fetched_by, checked_at)
  values (p_ticker, p_period_label, p_period_end, p_statement, p_source_page_url, p_pdf_url, p_sha256, p_bytes,
    p_disclosed_on, null, 'claude_session', 'Máy chủ tự tải từ HOSE (lệnh Founder 22/12/2026 bước 3 mục 2); SHA-256 tính trên đúng các byte đã tải. Chưa trích; phiên trích đọc bản lưu trong kho fs-documents.',
    'fetched', p_storage_path, p_file_name, now(), p_actor, now())
  returning doc_id into nid;
  insert into invstock.lib_registry_log (object, object_id, action, actor, after)
  values ('test', 'FS_DOC_' || nid, 'fs_fetch_new', null, jsonb_build_object('doc_id', nid, 'ticker', p_ticker, 'period', p_period_label, 'sha256', p_sha256, 'bytes', p_bytes, 'by', p_actor));
  return jsonb_build_object('doc_id', nid, 'status', 'fetched');
end $$;
revoke all on function invstock.lib_fs_record_fetch(text,text,date,text,text,text,text,int,date,text,text,text) from public, anon, authenticated;
grant execute on function invstock.lib_fs_record_fetch(text,text,date,text,text,text,text,int,date,text,text,text) to service_role;

create or replace function invstock.run_fs_fetch(p_year int default null, p_tickers text[] default null, p_max int default 2, p_statement text default 'consolidated')
returns bigint language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint; b jsonb;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  if k is null then raise exception 'cron_key_missing'; end if;
  b := jsonb_build_object('action', 'fetch', 'max', greatest(1, least(coalesce(p_max, 2), 4)), 'statement', coalesce(p_statement, 'consolidated'));
  if p_year is not null then b := b || jsonb_build_object('year', p_year); end if;
  if p_tickers is not null then b := b || jsonb_build_object('tickers', to_jsonb(p_tickers)); end if;
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/fs-fetch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := b, timeout_milliseconds := 150000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_fs_fetch(int, text[], int, text) from public, anon, authenticated;

-- B35-06: chỉ đổi đúng một điều kiện, kiểm chuỗi thay thế khớp đúng một lần.
do $$
declare d text; o text := '(select count(*) from lib_registry_exports where approval_status = ''approved'') = 0,';
  n text := '(select count(*) from lib_registry_exports where approval_status = ''approved'' and sha256 <> ''6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'') = 0,';
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'b35_06 anchor not unique'; end if;
  d := replace(d, o, n);
  d := replace(d, 'chưa bản nào approved'');', 'chỉ v005 approved (Founder duyệt 22/12/2026)'');');
  execute d;
end $$;
