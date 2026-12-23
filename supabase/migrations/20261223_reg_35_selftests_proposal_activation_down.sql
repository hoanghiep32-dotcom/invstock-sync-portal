-- Hoàn tác reg_35: bỏ phần cộng mã từ đề xuất đã duyệt khỏi B35-01/06/08 và W1 DB16 (trả đúng thân hàm trước reg_35).
-- Phải chạy trước reg_33_down (reg_33_down xóa bảng lib_registry_proposals).
set search_path = invstock, public, extensions;
do $do$
declare
  b text := pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure);
  w text := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  addn constant text := '(select coalesce(sum(cardinality(pz.activate_ids)), 0)::int from lib_registry_proposals pz where pz.status = ''approved'')';
begin
  b := replace(b, ' + ' || addn, '');
  b := replace(b, $r$
        and version not in (select pz.export_version from lib_registry_proposals pz where pz.status = 'approved' and pz.export_version is not null)) = 0,$r$, ') = 0,');
  w := replace(w, ' + ' || addn, '');
  if md5(b) <> '4a960928a2ff50a6f25f4c0ea870e60c' then raise exception 'reg_35_down: B35 không về đúng bản cũ'; end if;
  execute b; execute w;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_W1_SELFTEST', 'allow_founder_approved_proposal_activation_rollback', null, null,
    jsonb_build_object('b35_md5', md5(pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure))));
end $do$;
