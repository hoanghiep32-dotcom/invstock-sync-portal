-- reg_21 down: gỡ hàm ghi/gọi tải và trả B35-06 về điều kiện cũ. Không xóa bucket, file đã lưu, cột hay dòng sổ tài liệu
-- (không xóa dữ liệu đã nhận); muốn bỏ kho phải có quyết định riêng của Founder.
drop function if exists invstock.run_fs_fetch(int, text[], int, text);
drop function if exists invstock.lib_fs_record_fetch(text,text,date,text,text,text,text,int,date,text,text,text);
do $$
declare d text; n text := '(select count(*) from lib_registry_exports where approval_status = ''approved'') = 0,';
  o text := '(select count(*) from lib_registry_exports where approval_status = ''approved'' and sha256 <> ''6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'') = 0,';
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  if position(o in d) = 0 then return; end if;
  d := replace(replace(d, o, n), 'chỉ v005 approved (Founder duyệt 22/12/2026)'');', 'chưa bản nào approved'');');
  execute d;
end $$;
