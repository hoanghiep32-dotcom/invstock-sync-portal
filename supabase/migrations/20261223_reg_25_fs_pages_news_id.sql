-- reg_25 (23/12/2026, lệnh Founder bước 6 mục 1): sổ tài liệu PDF ghi thêm số trang và mã tin HOSE.
-- 1) hose_news_id: cột sinh tự động từ pdf_url (.../UploadDocuments/{mã tin}/...), không ghi tay, không đổi dữ liệu đã nhận.
-- 2) pdf_pages: số trang đếm trên đúng bản đã lưu. Chỉ ghi qua lib_fs_set_pages: mã băm phải khớp sổ, chỉ điền khi còn trống
--    (không ghi đè). Không đổi cột nào khác.
alter table invstock.lib_fs_documents
  add column if not exists hose_news_id bigint generated always as ((substring(pdf_url from '/UploadDocuments/([0-9]+)/'))::bigint) stored,
  add column if not exists pdf_pages int check (pdf_pages is null or pdf_pages > 0);

create or replace function invstock.lib_fs_set_pages(p_doc_id bigint, p_sha256 text, p_pages int, p_actor text default 'claude_session')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d invstock.lib_fs_documents;
begin
  select * into d from invstock.lib_fs_documents where doc_id = p_doc_id for update;
  if not found then raise exception 'doc_not_found'; end if;
  if d.pdf_sha256 is distinct from p_sha256 then raise exception 'sha_differs_from_register'; end if;
  if p_pages is null or p_pages < 1 then raise exception 'invalid_pages'; end if;
  if d.pdf_pages is not null then
    if d.pdf_pages <> p_pages then raise exception 'pages_differ_from_register'; end if;
    return jsonb_build_object('doc_id', d.doc_id, 'pdf_pages', d.pdf_pages, 'status', 'da_co');
  end if;
  update invstock.lib_fs_documents set pdf_pages = p_pages where doc_id = d.doc_id;
  insert into invstock.lib_registry_log (object, object_id, action, actor, after)
  values ('test', 'FS_DOC_' || d.doc_id, 'fs_set_pages', null, jsonb_build_object('doc_id', d.doc_id, 'sha256', p_sha256, 'pdf_pages', p_pages, 'by', p_actor));
  return jsonb_build_object('doc_id', d.doc_id, 'pdf_pages', p_pages, 'status', 'ghi_moi');
end $$;
revoke all on function invstock.lib_fs_set_pages(bigint,text,int,text) from public, anon, authenticated;
grant execute on function invstock.lib_fs_set_pages(bigint,text,int,text) to service_role;
