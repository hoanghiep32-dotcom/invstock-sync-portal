-- reg_35 (23/12/2026, bước 9): tự kiểm B35/W1 chấp nhận đúng các mã do Founder bật qua một đề xuất Registry đã duyệt.
-- Lý do: khi Founder duyệt v006, lib_registry_approve_export bật 19 mã CORP (lib_registry_proposals.status = 'approved'),
-- nên số mã active đổi 35 -> 54 và có thêm một bản xuất approved. Chạy thử (hoàn tác) cho thấy B35-01, B35-06, B35-08 và W1 DB16
-- sẽ báo lỗi dù không có gì sai. Bản này đổi phép so cố định thành: mốc cũ + số mã trong các đề xuất đã được Founder duyệt,
-- và bản xuất approved hợp lệ là v005 hoặc bản xuất của một đề xuất đã duyệt. Trước khi Founder duyệt, kết quả y như cũ
-- (cộng 0, không có bản đề xuất nào approved). Không đổi phép kiểm nào khác. Kiểm md5 thân hàm trước và sau.
-- Quay lại: 20261223_reg_35_selftests_proposal_activation_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  b text := pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure);
  w text := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  addn constant text := '(select coalesce(sum(cardinality(pz.activate_ids)), 0)::int from lib_registry_proposals pz where pz.status = ''approved'')';
  a1 constant text := $a$= (base->>'active_metrics')::int$a$;
  a2 constant text := $a$where approval_status = 'approved' and sha256 <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa') = 0,$a$;
  a3 constant text := $a$and (select count(*) from lib_metric_defs where status = 'active') = 35;$a$;
  nb text; nw text;
begin
  if md5(b) <> '4a960928a2ff50a6f25f4c0ea870e60c' then raise exception 'reg_35: thân B35 khác bản đã kiểm, dừng'; end if;
  if (length(b) - length(replace(b, a1, ''))) / length(a1) <> 2 then raise exception 'reg_35: mốc B35 active không đúng 2 chỗ'; end if;
  if (length(b) - length(replace(b, a2, ''))) / length(a2) <> 1 then raise exception 'reg_35: mốc B35-06 không đúng 1 chỗ'; end if;
  if (length(w) - length(replace(w, a3, ''))) / length(a3) <> 1 then raise exception 'reg_35: mốc W1 DB16 không đúng 1 chỗ'; end if;
  nb := replace(b, a1, a1 || ' + ' || addn);
  nb := replace(nb, a2, $r$where approval_status = 'approved' and sha256 <> '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'
        and version not in (select pz.export_version from lib_registry_proposals pz where pz.status = 'approved' and pz.export_version is not null)) = 0,$r$);
  nw := replace(w, a3, 'and (select count(*) from lib_metric_defs where status = ''active'') = 35 + ' || addn || ';');
  execute nb; execute nw;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_W1_SELFTEST', 'allow_founder_approved_proposal_activation', null,
    jsonb_build_object('b35_md5', md5(b), 'w1_md5', md5(w)),
    jsonb_build_object('b35_md5', md5(pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure)),
                       'w1_md5', md5(pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure))));
end $do$;
