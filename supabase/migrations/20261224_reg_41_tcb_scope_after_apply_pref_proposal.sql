-- reg_41 (24/12/2026, lệnh Founder bước 11 mục 5, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj). SOẠN SẴN, CHỈ CHẠY SAU KHI
-- Founder đã duyệt và áp lô TCB_FS_Q3_2026_HOSE_SCOPE_v001 (9 dòng, kho chính 214 → 223).
-- 1) Tự kiểm B35-07 theo kho chính mới: số dòng 214 → 223; md5 ebc61102… → đúng md5 mà log áp lô ghi lại (obs_md5_for_selftest_pr),
--    kiểm lại md5 thật trước khi thay.
-- 2) Đề xuất đổi ưu tiên (một dòng, qua lib_pref_change_propose của bước 4, Founder duyệt trong Admin):
--    BANK_LOANS_RESEARCH TCB, POINT 30/09/2026, hợp nhất: từ dòng 868.473,392 tỷ (lô TCB_FS_Q3_2026_HOSE_v001, gồm ký quỹ và ứng trước)
--    sang dòng 813.733,754 tỷ (lô TCB_FS_Q3_2026_HOSE_SCOPE_v001, TM 9.1 tổng nhóm 1–5). Dòng cũ giữ nguyên, không xóa, không đổi giá trị.
--    Chưa đổi cờ nào. Sau khi Founder duyệt đổi ưu tiên, md5 B35-07 sẽ đổi một lần nữa (cần một migration tự kiểm riêng).
-- Không đổi Registry, BANK_LLR, MBB. Quay lại: 20261224_reg_41_tcb_scope_after_apply_pref_proposal_down.sql.
set search_path = invstock, public;
do $do$
declare d text; n int; md_now text; md_log text; v_from uuid; v_to uuid; r jsonb;
begin
  if (select status from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001') <> 'applied' then raise exception 'reg_41: lô TCB scope chưa áp, dừng'; end if;
  if (select count(*) from lib_observations) <> 223 then raise exception 'reg_41: kho chính không phải 223 dòng, dừng'; end if;
  select after->>'obs_md5_for_selftest_pr' into md_log from lib_registry_log
   where object = 'batch' and object_id = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001' and action = 'write_batch_apply' order by log_id desc limit 1;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_log is null or md_now <> md_log then raise exception 'reg_41: md5 kho chính % khác số log áp lô %, dừng', md_now, md_log; end if;

  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 214', ''))) / length('(select count(*) from lib_observations) = 214');
  if n <> 1 then raise exception 'reg_41: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, 'ebc611029b51c4c61860881b3f7c8019', ''))) / 32;
  if n <> 1 then raise exception 'reg_41: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 214', '(select count(*) from lib_observations) = 223');
  d := replace(d, 'ebc611029b51c4c61860881b3f7c8019', md_now);
  execute d;

  select obs_id into strict v_from from lib_observations
   where ticker = 'TCB' and metric_id = 'BANK_LOANS_RESEARCH' and period_type = 'POINT' and period_end = '2026-09-30' and scope = 'consolidated'
     and is_preferred and status = 'verified' and value = 868473.392 and source_vintage = 'BATCH:TCB_FS_Q3_2026_HOSE_v001';
  select obs_id into strict v_to from lib_observations
   where ticker = 'TCB' and metric_id = 'BANK_LOANS_RESEARCH' and period_type = 'POINT' and period_end = '2026-09-30' and scope = 'consolidated'
     and not is_preferred and value = 813733.754 and source_vintage = 'BATCH:TCB_FS_Q3_2026_HOSE_SCOPE_v001';
  r := to_jsonb(lib_pref_change_propose(v_from, v_to,
    'Lệnh Founder bước 11 (24/12/2026) theo quy tắc BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001: dư nợ nghiên cứu TCB dùng tổng nhóm 1–5 TM 9.1 (813.733,754 tỷ, '
    || 'loại ký quỹ và ứng trước 54.739,638 tỷ) để cùng mẫu số với nợ xấu và nhóm 2. Dòng 868.473,392 tỷ giữ lại, không xóa.',
    'claude_session'));

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_tcb_scope_batch', null,
    jsonb_build_object('obs', 214, 'obs_md5', 'ebc611029b51c4c61860881b3f7c8019'),
    jsonb_build_object('obs', 223, 'obs_md5', md_now, 'pref_change_proposed', r, 'from_obs', v_from, 'to_obs', v_to, 'order', 'Founder bước 11, 24/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
