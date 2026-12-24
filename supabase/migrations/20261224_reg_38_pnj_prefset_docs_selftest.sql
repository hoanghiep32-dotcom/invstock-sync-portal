-- reg_38 (24/12/2026, lệnh Founder bước 10, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuKz9t1e9T2t1MQFLz1tLxhW), sau khi Founder duyệt v006
-- (08:38 VN) và áp lô PNJ_FS_Q3_2026_HOSE_v002 (08:39 VN, 25 dòng, kho chính 189 → 214).
-- 1) Tự kiểm B35-07 theo kho chính mới: số dòng 189 → 214; md5 d800775b… → 874d13b7… (đúng số log áp lô ghi lại; kiểm lại trước khi thay).
-- 2) Sổ tài liệu: doc 7 (PNJ) staged → applied vì lô của nó đã áp.
-- 3) Đề xuất danh sách ưu tiên PREFSET:PNJ_FS_Q3_2026_HOSE_v002 qua lib_pref_set_propose (bước 8): mỗi dòng đã áp của lô mà chuỗi chưa có
--    dòng ưu tiên. Dự kiến 25 dòng PNJ (2 dòng EPS đang HOLD không có trong lô đã áp). Chưa đổi cờ nào; chỉ Founder duyệt trong Admin.
-- Không đổi giá trị, Registry, MBB, TCB. Quay lại: 20261224_reg_38_pnj_prefset_docs_selftest_down.sql.
set search_path = invstock, public;
do $do$
declare d text; n int; r jsonb;
  md_now text;
begin
  if (select status from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v002') <> 'applied' then raise exception 'reg_38: lô PNJ v002 chưa áp, dừng'; end if;
  if (select count(*) from lib_observations) <> 214 then raise exception 'reg_38: kho chính không phải 214 dòng, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '874d13b777aab8ce4e15a20533caed50' then raise exception 'reg_38: md5 kho chính % khác số log áp lô, dừng', md_now; end if;

  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 189', ''))) / length('(select count(*) from lib_observations) = 189');
  if n <> 1 then raise exception 'reg_38: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, 'd800775b69729f297af107b6b73ee9b1', ''))) / 32;
  if n <> 1 then raise exception 'reg_38: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 189', '(select count(*) from lib_observations) = 214');
  d := replace(d, 'd800775b69729f297af107b6b73ee9b1', '874d13b777aab8ce4e15a20533caed50');
  execute d;

  update lib_fs_documents f set status = 'applied'
   where f.doc_id = 7 and f.status = 'staged' and f.stage_batch_key = 'PNJ_FS_Q3_2026_HOSE_v002'
     and exists (select 1 from lib_write_batches b where b.batch_key = f.stage_batch_key and b.status = 'applied' and b.fs_doc_id = 7);
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'reg_38: doc 7 không đúng điều kiện'; end if;

  r := lib_pref_set_propose('PNJ_FS_Q3_2026_HOSE_v002',
    'Lệnh Founder bước 10 (24/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi PNJ từ BCTC hợp nhất Q3/2026 (HOSE tin 2510173, doc 7, lô PNJ_FS_Q3_2026_HOSE_v002), chỉ chuỗi chưa có dòng ưu tiên; 2 dòng EPS đang HOLD không thuộc lô đã áp.',
    'claude_session');
  if (r->>'proposed')::int <> 25 or (r->>'skipped')::int <> 0 then raise exception 'reg_38: danh sách ưu tiên không đúng 25 dòng: %', r; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs where c.set_key = 'PREFSET:PNJ_FS_Q3_2026_HOSE_v002' and (o.ticker <> 'PNJ' or o.metric_id = 'CORP_EPS_BASIC')) then
    raise exception 'reg_38: danh sách có dòng ngoài PNJ hoặc EPS, dừng'; end if;

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_pnj_batch', null,
    jsonb_build_object('obs', 189, 'obs_md5', 'd800775b69729f297af107b6b73ee9b1', 'doc7', 'staged'),
    jsonb_build_object('obs', 214, 'obs_md5', md_now, 'doc7', 'applied', 'prefset', r, 'order', 'Founder bước 10, 24/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
