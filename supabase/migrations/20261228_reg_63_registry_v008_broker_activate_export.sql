-- reg_63 (28/12/2026, lệnh Founder 24 mục 4, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuCoqAPQy53uTvWgVUJMmSar): dựng METRIC_REGISTRY_v008.
-- Bản cha: v007 (export 260, SHA-256 90860977…d4cc3bd0, đã duyệt). Chỉ thay đổi khi Founder duyệt đúng sha256 v008 trong Admin:
-- 25 mã BROKER_ (nháp trong v007, quy tắc staging v1) chuyển sang active. Quy tắc giữ nguyên như v007; 57 mã active và mọi mã khác không đổi.
-- 1) Ghi đề xuất REGISTRY_v008_FOUNDER_ORDER24_BROKER_ACTIVATE_v001 (nguồn: lệnh Founder 24, không có tệp Research mới; không có mục duyệt từng mã,
--    không có quy tắc mới, không có hướng dẫn điền). Thân đề xuất chỉ chứa nội dung lệnh, danh sách mã, căn cứ HOSE và hai lô; không có link Cloud 1.
-- 2) Tự kiểm đổi sang theo trạng thái (như reg_57): v007 V7-07 (25 mã BROKER_ draft trước khi v008 được duyệt, active sau khi duyệt);
--    W1 DB09 (ánh xạ bị chặn tới mã đã active trong một bản xuất đã duyệt không còn lý do no_approved_release_with_metric_active:
--    v008 là bản duyệt đầu tiên có BANK_CIR, BANK_PROVISION_USED active; cổng vẫn phải đóng với cả 10 ánh xạ). Chạy thử mô phỏng sau duyệt: W1 18/19 nếu không sửa.
-- 3) Dựng bản xuất v8 bằng lib_registry_build_export_proposal (for_acceptance); máy chủ đẩy JSON và RELEASE_MANIFEST lên Cloud 2/04_SYNC_REPORTS
--    ở lượt quét kế tiếp. Không duyệt, không áp lô, không đổi dòng ưu tiên.
-- Quay lại: 20261228_reg_63_registry_v008_broker_activate_export_down.sql (chỉ khi v8 chưa duyệt).
set search_path = invstock, public, extensions;
do $do$
declare
  pid constant text := 'REGISTRY_v008_FOUNDER_ORDER24_BROKER_ACTIVATE_v001';
  parent_sha constant text := '908609778a5675d038eded91f907c6d2dd91267a4606f732aeee2f90d4cc3bd0';
  ids text[]; body jsonb; btxt text; man jsonb; reader text; d text; r record; ex lib_registry_exports; t7 jsonb;
  defs_md5 text; rules_md5 text; obs_md5 text;
  old_v707 text := $o$and d.status = 'draft' and d.sector = 'securities'$o$;
  old_db09 text := $o$and not (lib_registry_import_gate(a2.alias_id, null, false)->'reasons' ? 'no_approved_release_with_metric_active'))$o$;
  new_db09 text := $n$and not (lib_registry_import_gate(a2.alias_id, null, false)->'reasons' ? 'no_approved_release_with_metric_active')
                and not exists (select 1 from lib_registry_exports e2, jsonb_array_elements(e2.body->'metrics') m2
                      where e2.approval_status = 'approved' and m2->>'metric_id' = a2.target_metric_id and m2->>'status' = 'active'))$n$;
  new_v707 text := $n$and d.status = case when exists (select 1 from lib_registry_exports e8 where e8.version = 8 and e8.approval_status = 'approved') then 'active' else 'draft' end and d.sector = 'securities'$n$;
begin
  -- Điều kiện
  if (select max(version) from lib_registry_exports where approval_status <> 'superseded') <> 7
     or (select sha256 from lib_registry_exports where version = 7 and approval_status = 'approved') is distinct from parent_sha
     or (select export_id from lib_registry_exports where version = 7 and approval_status = 'approved') <> 260 then
    raise exception 'reg_63: bản mới nhất không phải v7 đã duyệt (export 260, …d4cc3bd0), dừng'; end if;
  if exists (select 1 from lib_registry_proposals where proposal_id = pid) then raise exception 'reg_63: đề xuất % đã có, dừng', pid; end if;
  if exists (select 1 from lib_registry_proposals where status in ('received', 'built')) then raise exception 'reg_63: còn đề xuất khác đang chờ, dừng'; end if;
  select array_agg(metric_id order by metric_id) into ids from lib_metric_defs where metric_id like 'BROKER\_%' and status = 'draft' and sector = 'securities';
  if cardinality(ids) <> 25 then raise exception 'reg_63: không đúng 25 mã BROKER_ nháp, dừng'; end if;
  if (select count(*) from lib_metric_rules x where x.metric_id = any (ids) and x.rule_version = 1 and x.status = 'staging') <> 25
     or exists (select 1 from lib_metric_rules x where x.metric_id = any (ids) and x.rule_version <> 1) then raise exception 'reg_63: quy tắc BROKER_ không đúng staging v1, dừng'; end if;
  if (select count(*) from lib_metric_defs where status = 'active') <> 57 then raise exception 'reg_63: số mã active khác 57, dừng'; end if;
  if (select count(*) from lib_write_batches where batch_key in ('SSI_FS_Q3_2026_HOSE_v001', 'VIX_FS_Q3_2026_HOSE_v001') and status = 'staged' and registered_row_count = 25) <> 2 then
    raise exception 'reg_63: hai lô SSI/VIX chưa đăng ký đủ, dừng'; end if;

  -- Ảnh chụp trước dựng: định nghĩa, quy tắc, kho chính
  select md5(string_agg(to_jsonb(m)::text, ',' order by metric_id)) into defs_md5 from lib_metric_defs m;
  select md5(string_agg(to_jsonb(x)::text, ',' order by metric_id, rule_version)) into rules_md5 from lib_metric_rules x;
  select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) into obs_md5 from lib_observations;
  if obs_md5 <> '5859f973717b9be590b01adc033ad266' or (select count(*) from lib_observations) <> 333 or (select count(*) from lib_observations where is_preferred) <> 192 then
    raise exception 'reg_63: kho chính khác 333 / 192 / 5859f973…, dừng'; end if;

  -- 1) Đề xuất từ lệnh Founder 24
  body := jsonb_build_object(
    'kind', 'INVSTOCK_REGISTRY_FOUNDER_ORDER_PROPOSAL', 'proposal_id', pid, 'founder_order', 24, 'issued', '2026-12-28',
    'message_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuCoqAPQy53uTvWgVUJMmSar',
    'decision', 'Founder quyết định: bật 25 mã BROKER_ qua bản xuất v008, sau khi các bước thực thể, tài liệu, lô quý III đạt.',
    'parent', jsonb_build_object('version', 7, 'export_id', 260, 'sha256', parent_sha),
    'target_version', 8, 'activate_on_founder_approval', to_jsonb(ids), 'rules_added', '[]'::jsonb, 'rules_changed', '[]'::jsonb,
    'unchanged', jsonb_build_array('57 mã active', 'mọi mã khác', 'quy tắc', 'alias', 'quan hệ', 'kho chính', 'dòng ưu tiên', 'FV', 'MOS', 'bảng điểm'),
    'basis', jsonb_build_object(
      'hose_match', 'Lệnh 20 và lệnh 24: SSI tin HOSE 2510039, VIX tin HOSE 2506211 khớp từng byte; VIX không có BCTC hợp nhất trên HOSE.',
      'documents', jsonb_build_array(
        jsonb_build_object('ticker', 'SSI', 'fs_doc_id', 12, 'hose_news_id', 2510039, 'pages', 76, 'pdf_sha256', 'ee59d475e409a78d2733c637ec918be5ce1404f49a61c731c6212795b9724e7a', 'scope', 'consolidated'),
        jsonb_build_object('ticker', 'VIX', 'fs_doc_id', 13, 'hose_news_id', 2506211, 'pages', 42, 'pdf_sha256', 'e272123d9ef2639381b6437436fc8808e0dba47108677299e903581bfcbed28a', 'scope', 'issuer')),
      'entities', jsonb_build_array('ENT_SSI', 'ENT_VIX'),
      'batches', jsonb_build_array(
        jsonb_build_object('batch_key', 'SSI_FS_Q3_2026_HOSE_v001', 'rows', 25, 'valid', 25, 'hold', 0, 'rows_sha256_v2', (select registered_rows_sha256 from lib_write_batches where batch_key = 'SSI_FS_Q3_2026_HOSE_v001')),
        jsonb_build_object('batch_key', 'VIX_FS_Q3_2026_HOSE_v001', 'rows', 25, 'valid', 25, 'hold', 0, 'rows_sha256_v2', (select registered_rows_sha256 from lib_write_batches where batch_key = 'VIX_FS_Q3_2026_HOSE_v001'))),
      'research_test_table', 'Đề xuất v007 mục 6: 50/50 số khớp bản HOSE (SSI 25, VIX 25); kiểm 114 = ký quỹ + ứng trước và tổng tài sản = nợ phải trả + vốn chủ đạt cả hai công ty.'),
    'formula_exec_allowed', false);
  btxt := body::text;
  man := jsonb_build_object('kind', 'INVSTOCK_REGISTRY_FOUNDER_ORDER_PROPOSAL_MANIFEST', 'proposal_id', pid,
    'proposal_sha256', encode(digest(convert_to(btxt, 'UTF8'), 'sha256'), 'hex'), 'proposal_bytes', octet_length(convert_to(btxt, 'UTF8')),
    'source', 'Lệnh Founder 24 trong chat website, không có tệp gói từ Research', 'parent_sha256', parent_sha, 'target_version', 8);
  reader := 'Lệnh Founder 24 (28/12/2026): bật 25 mã BROKER_ qua bản xuất v008 khi Founder duyệt đúng sha256. Bản cha v007 (export 260, đuôi d4cc3bd0). '
         || 'Quy tắc giữ nguyên như v007 (staging v1), 57 mã active và mọi mã khác không đổi. Căn cứ: SSI tin HOSE 2510039 (doc 12, hợp nhất), VIX tin HOSE 2506211 '
         || '(doc 13, báo cáo của Công ty); ENT_SSI, ENT_VIX đã kiểm; hai lô SSI_FS_Q3_2026_HOSE_v001, VIX_FS_Q3_2026_HOSE_v001 mỗi lô 25/25 hợp lệ, chỉ áp sau khi v008 được duyệt.';
  insert into lib_registry_proposals (proposal_id, proposal_sha256, manifest_sha256, source_file_name, parent_version, parent_sha256, target_version,
      body_text, body, manifest, activate_ids, held, rules_added, status, authorized_by, reader_text, reader_sha256, intake)
  values (pid, man->>'proposal_sha256', encode(digest(convert_to(man::text, 'UTF8'), 'sha256'), 'hex'), 'FOUNDER_ORDER_24_2026-12-28 (chat website)', 7, parent_sha, 8,
      btxt, body, man, ids, '[]'::jsonb, '{}', 'received',
      jsonb_build_object('by', 'Founder', 'founder_order', 24, 'message', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuCoqAPQy53uTvWgVUJMmSar', 'at', '2026-12-28T04:23:00Z',
        'scope', 'build_v008_activate_25_broker_on_founder_approval'),
      reader, encode(digest(convert_to(reader, 'UTF8'), 'sha256'), 'hex'),
      jsonb_build_object('path', 'founder_order', 'recorded_by', 'reg_63', 'recorded_at', now()));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('proposal', pid, 'record_founder_order_proposal', null, null, jsonb_build_object('proposal_sha256', man->>'proposal_sha256', 'activate_ids', to_jsonb(ids), 'parent_version', 7, 'target_version', 8));

  -- 2) V7-07 theo trạng thái duyệt v008
  d := pg_get_functiondef('invstock.lib_registry_v007_selftest()'::regprocedure);
  if (length(d) - length(replace(d, old_v707, ''))) / length(old_v707) <> 1 then raise exception 'reg_63: không thấy đúng một đoạn V7-07, dừng'; end if;
  insert into lib_registry_fn_backup (backup_key, fn, def) values ('reg_63', 'lib_registry_v007_selftest()', d);
  execute replace(d, old_v707, new_v707);
  t7 := lib_registry_v007_selftest();
  if (t7->>'passed')::int <> (t7->>'total')::int then raise exception 'reg_63: tự kiểm v007 sau sửa không đạt: %', t7; end if;
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, old_db09, ''))) / length(old_db09) <> 1 then raise exception 'reg_63: không thấy đúng một đoạn DB09, dừng'; end if;
  insert into lib_registry_fn_backup (backup_key, fn, def) values ('reg_63', 'lib_registry_w1_selftest()', d);
  execute replace(d, old_db09, new_db09);
  if (lib_registry_w1_selftest()->>'passed')::int <> 19 then raise exception 'reg_63: W1 sau sửa DB09 không đạt 19/19, dừng'; end if;

  -- 3) Dựng v8
  select * into r from lib_registry_build_export_proposal(pid, now(), null) x limit 1;
  if r.version <> 8 then raise exception 'reg_63: bản dựng không phải v8: %', r.version; end if;

  -- Bất biến
  select * into ex from lib_registry_exports where version = 8 and approval_status <> 'superseded';
  if ex.approval_status <> 'for_acceptance' or ex.body->'predecessor'->>'sha256' <> parent_sha or (ex.body->'predecessor'->>'version')::int <> 7
     or encode(digest(convert_to(ex.body_text, 'UTF8'), 'sha256'), 'hex') <> ex.sha256 then raise exception 'reg_63: bản v8 sai bản cha hoặc mã băm'; end if;
  if ex.body_text ~* '(drive\.google|docs\.google|onedrive|sharepoint|1drv\.ms)' then raise exception 'reg_63: bản v8 chứa link lưu trữ đám mây, dừng'; end if;
  if (ex.body->'import_scope'->'counts'->>'importable')::int <> 82 or (ex.body->'import_scope'->'counts'->>'importable_active_now')::int <> 57
     or (ex.body->'import_scope'->'counts'->>'importable_on_approval_via_proposal')::int <> 25
     or (select count(*) from jsonb_array_elements(ex.body->'import_scope'->'importable') i where i->>'via_proposal' = pid and (i->>'metric_id') like 'BROKER\_%' and i->>'rule_status' = 'staging') <> 25
     or jsonb_array_length(coalesce(ex.body->'proposal'->'rules_switch_on_approval', '[]'::jsonb)) <> 0
     or jsonb_array_length(coalesce(ex.body->'proposal'->'fill_guidance_on_approval', '[]'::jsonb)) <> 0 then
    raise exception 'reg_63: phạm vi nhập v8 không đúng 57 + 25: %', ex.body->'import_scope'->'counts'; end if;
  if (select md5(string_agg(to_jsonb(m)::text, ',' order by metric_id)) from lib_metric_defs m) <> defs_md5
     or (select md5(string_agg(to_jsonb(x)::text, ',' order by metric_id, rule_version)) from lib_metric_rules x) <> rules_md5
     or (select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) from lib_observations) <> obs_md5
     or (select count(*) from lib_metric_defs where status = 'active') <> 57 then raise exception 'reg_63: định nghĩa, quy tắc hoặc kho chính bị đổi khi dựng, dừng'; end if;
  if (lib_registry_b35_selftest()->>'passed')::int <> 11 or (lib_registry_w1_selftest()->>'passed')::int <> 19 or (lib_registry_v007_selftest()->>'passed')::int <> 10 then
    raise exception 'reg_63: tự kiểm sau dựng không đạt (B35 %, W1 %, v007 %)', lib_registry_b35_selftest()->>'passed', lib_registry_w1_selftest()->>'passed', lib_registry_v007_selftest()->>'passed'; end if;

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', '8', 'build_v008_founder_order24', null, jsonb_build_object('parent_version', 7, 'parent_sha256', parent_sha),
    jsonb_build_object('export', to_jsonb(r), 'proposal', pid, 'activate_on_approval', 25, 'import_scope', ex.body->'import_scope'->'counts',
      'defs_md5', defs_md5, 'rules_md5', rules_md5, 'obs_md5', obs_md5, 'selftests', jsonb_build_object('b35', 11, 'w1', 19, 'v007', 10)));
end $do$;
