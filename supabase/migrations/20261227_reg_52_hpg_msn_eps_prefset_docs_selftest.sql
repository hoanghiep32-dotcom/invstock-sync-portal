-- reg_52 (27/12/2026, lệnh Founder 19, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuRBWqbU7cefepz8zDs5aYj2), sau khi Founder duyệt và áp
-- EPS_SUPPLEMENT_Q3_2026_v001 (1 dòng, 13:49 UTC), MSN_FS_Q3_2026_HOSE_v001 (24 dòng, 13:50 UTC), HPG_FS_Q3_2026_HOSE_v001 (23 dòng, 13:50 UTC); kho chính 272 → 320.
-- 0) Kiểm kho chính: 23 + 24 + 1 dòng BATCH khớp từng trường với stage (giá trị, kỳ, đơn vị, phạm vi, dims, locator, chỉ tiêu, nature), fs_doc 10, 11, 8;
--    không dòng HOLD nào (HPG-19/20, MSN-11/21/22) trong kho.
-- 1) Tự kiểm B35-07 theo kho chính mới: số dòng 272 → 320; md5 15b35171… → 7fbac007… (đúng số log áp lô HPG ghi lại; kiểm lại trước khi thay).
-- 2) Sổ tài liệu: doc 10 (HPG), doc 11 (MSN) staged → applied. Doc 8 đã applied từ lệnh 17, không đổi.
-- 3) Đề xuất PREFSET cho ba lô qua lib_pref_set_propose: HPG 23, MSN 24, EPS 1 (chuỗi NVL EPS 9T mới, không thay dòng ưu tiên nào).
--    Chưa đổi cờ nào; chỉ Founder duyệt trong Admin.
-- Không đổi giá trị, Registry, dòng MBB, TCB, PNJ, NVL, FPT đã có. Quay lại: 20261227_reg_52_hpg_msn_eps_prefset_docs_selftest_down.sql.
set search_path = invstock, public;
do $do$
declare d text; n int; r1 jsonb; r2 jsonb; r3 jsonb; md_now text; pref_before int; pref_other text;
  bk constant text[] := array['HPG_FS_Q3_2026_HOSE_v001','MSN_FS_Q3_2026_HOSE_v001','EPS_SUPPLEMENT_Q3_2026_v001'];
  bv constant text[] := array['BATCH:HPG_FS_Q3_2026_HOSE_v001','BATCH:MSN_FS_Q3_2026_HOSE_v001','BATCH:EPS_SUPPLEMENT_Q3_2026_v001'];
begin
  if (select count(*) from lib_write_batches where batch_key = any(bk) and status = 'applied') <> 3 then
    raise exception 'reg_52: ba lô chưa cùng ở trạng thái applied, dừng'; end if;
  if (select count(*) from lib_observations) <> 320 then raise exception 'reg_52: kho chính không phải 320 dòng, dừng'; end if;
  -- 0) kiểm kho chính khớp stage
  if (select count(*) from lib_observations where source_vintage = bv[1] and fs_doc_id = 10 and ticker = 'HPG') <> 23
     or (select count(*) from lib_observations where source_vintage = bv[2] and fs_doc_id = 11 and ticker = 'MSN') <> 24
     or (select count(*) from lib_observations where source_vintage = bv[3] and fs_doc_id = 8 and ticker = 'NVL' and metric_id = 'CORP_EPS_BASIC' and period_type = 'YTD') <> 1 then
    raise exception 'reg_52: số dòng áp không khớp 23/24/1 hoặc sai fs_doc, dừng'; end if;
  if exists (select 1 from lib_observations o left join lib_observations_stage s on s.source_obs_id = o.source_obs_id and s.stage_batch = substr(o.source_vintage, 7)
             where o.source_vintage = any(bv)
               and (s.source_obs_id is null or o.value is distinct from s.value or o.unit is distinct from s.unit or o.period_type is distinct from s.period_type
                    or o.period_start is distinct from s.period_start or o.period_end is distinct from s.period_end or o.scope is distinct from s.scope
                    or o.dims is distinct from s.dims or o.source_locator is distinct from s.source_locator or o.metric_id is distinct from s.metric_id or o.nature is distinct from s.nature)) then
    raise exception 'reg_52: có dòng kho chính khác stage, dừng'; end if;
  if exists (select 1 from lib_observations where source_obs_id in ('HPG_FS_Q3_2026_HOSE_v001-19','HPG_FS_Q3_2026_HOSE_v001-20',
             'MSN_FS_Q3_2026_HOSE_v001-11','MSN_FS_Q3_2026_HOSE_v001-21','MSN_FS_Q3_2026_HOSE_v001-22','NVL_FS_Q3_2026_HOSE_v001-11','NVL_FS_Q3_2026_HOSE_v001-12')) then
    raise exception 'reg_52: dòng HOLD lọt vào kho chính, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '7fbac00786226f3f21ae50b8325eebef' then raise exception 'reg_52: md5 kho chính % khác số log áp lô, dừng', md_now; end if;
  select count(*) into pref_before from lib_observations where is_preferred;
  select string_agg(ticker || ':' || c, ',' order by ticker) into pref_other from (select ticker, count(*) c from lib_observations where is_preferred group by 1) x;
  if pref_before <> 131 or pref_other <> 'FPT:26,MBB:20,NVL:23,PNJ:25,TCB:37' then raise exception 'reg_52: dòng ưu tiên trước khác 131: %', pref_other; end if;
  -- 1) B35-07
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 272', ''))) / length('(select count(*) from lib_observations) = 272');
  if n <> 1 then raise exception 'reg_52: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, '15b351719f0682403a8bc3e0c1a9b3c2', ''))) / 32;
  if n <> 1 then raise exception 'reg_52: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 272', '(select count(*) from lib_observations) = 320');
  d := replace(d, '15b351719f0682403a8bc3e0c1a9b3c2', '7fbac00786226f3f21ae50b8325eebef');
  execute d;
  -- 2) sổ tài liệu
  update lib_fs_documents f set status = 'applied'
   where f.doc_id in (10, 11) and f.status = 'staged' and f.stage_batch_key in ('HPG_FS_Q3_2026_HOSE_v001','MSN_FS_Q3_2026_HOSE_v001')
     and exists (select 1 from lib_write_batches b where b.batch_key = f.stage_batch_key and b.status = 'applied' and b.fs_doc_id = f.doc_id);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'reg_52: doc 10/11 không đúng điều kiện (%)', n; end if;
  -- 3) danh sách ưu tiên (chỉ đề xuất)
  r1 := lib_pref_set_propose('HPG_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 19 (27/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi HPG từ BCTC hợp nhất Q3/2026 (HOSE tin 2509615, doc 10, lô HPG_FS_Q3_2026_HOSE_v001); 2 dòng HOLD (vay ngắn hạn, tổng nợ vay) không thuộc lô đã áp.',
    'claude_session');
  if (r1->>'proposed')::int <> 23 or (r1->>'skipped')::int <> 0 then raise exception 'reg_52: danh sách HPG không đúng 23 dòng: %', r1; end if;
  r2 := lib_pref_set_propose('MSN_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 19 (27/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi MSN từ BCTC hợp nhất Q3/2026 (HOSE tin 2506950, doc 11, lô MSN_FS_Q3_2026_HOSE_v001); 3 dòng HOLD (EPS quý, vay ngắn hạn, tổng nợ vay) không thuộc lô đã áp.',
    'claude_session');
  if (r2->>'proposed')::int <> 24 or (r2->>'skipped')::int <> 0 then raise exception 'reg_52: danh sách MSN không đúng 24 dòng: %', r2; end if;
  r3 := lib_pref_set_propose('EPS_SUPPLEMENT_Q3_2026_v001',
    'Lệnh Founder 19 (27/12/2026): dòng ưu tiên đầu tiên cho chuỗi mới NVL CORP_EPS_BASIC 9T/2026 (1.245 VND/cp, tái lập từ TM 29(a) doc 8, lô EPS_SUPPLEMENT_Q3_2026_v001); không thay dòng ưu tiên nào.',
    'claude_session');
  if (r3->>'proposed')::int <> 1 or (r3->>'skipped')::int <> 0 then raise exception 'reg_52: danh sách EPS không đúng 1 dòng: %', r3; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
             where c.set_key in ('PREFSET:HPG_FS_Q3_2026_HOSE_v001','PREFSET:MSN_FS_Q3_2026_HOSE_v001','PREFSET:EPS_SUPPLEMENT_Q3_2026_v001')
               and (o.ticker not in ('HPG','MSN','NVL') or c.from_obs is not null or o.source_vintage <> 'BATCH:' || substr(c.set_key, 9))) then
    raise exception 'reg_52: danh sách có dòng ngoài HPG/MSN/NVL-EPS hoặc thay dòng ưu tiên cũ, dừng'; end if;
  if exists (select 1 from lib_preference_changes c where c.set_key in ('PREFSET:HPG_FS_Q3_2026_HOSE_v001','PREFSET:MSN_FS_Q3_2026_HOSE_v001','PREFSET:EPS_SUPPLEMENT_Q3_2026_v001')
             group by c.ticker, c.metric_id, c.period_type, c.period_start, c.period_end having count(*) > 1) then
    raise exception 'reg_52: danh sách có hai dòng cho cùng chuỗi, dừng'; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations p on p.is_preferred and p.ticker = c.ticker and p.metric_id = c.metric_id
               and p.period_type = c.period_type and p.period_start is not distinct from c.period_start and p.period_end = c.period_end
             where c.set_key in ('PREFSET:HPG_FS_Q3_2026_HOSE_v001','PREFSET:MSN_FS_Q3_2026_HOSE_v001','PREFSET:EPS_SUPPLEMENT_Q3_2026_v001')) then
    raise exception 'reg_52: có chuỗi đã có dòng ưu tiên, dừng'; end if;
  if (select count(*) from lib_observations where is_preferred) <> 131 then raise exception 'reg_52: cờ ưu tiên bị đổi, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_hpg_msn_eps_batches', null,
    jsonb_build_object('obs', 272, 'obs_md5', '15b351719f0682403a8bc3e0c1a9b3c2', 'doc10', 'staged', 'doc11', 'staged', 'preferred', pref_before),
    jsonb_build_object('obs', 320, 'obs_md5', md_now, 'doc10', 'applied', 'doc11', 'applied', 'prefset_hpg', r1, 'prefset_msn', r2, 'prefset_eps', r3, 'preferred', pref_before, 'order', 'Founder lệnh 19, 27/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
