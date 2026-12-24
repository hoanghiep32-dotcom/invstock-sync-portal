-- intel_06 (24/12/2026, lệnh Founder 13b "Intelligence hằng ngày: phần máy").
-- Quyết định Founder 24/12: ChatGPT chấm tác động mọi tin hằng ngày; website thu dữ liệu chính thức, nhận kết quả, lưu và hiển thị.
-- 1. Hồ sơ TCB (mẫu banking) trong intel_profiles.
-- 2. Cột mới cho gói THESIS / DAILY: sự kiện (published_at, source_tier), tác động (hyp_key, mechanism, confidence),
--    giả thuyết (reason, update_kind), theo dõi (observed_value, period, breached), phiên (package_type).
--    Một sự kiện có thể tác động nhiều giả thuyết trong cùng phiên: khóa duy nhất tác động thêm hyp_key.
-- 3. intel_ingest_v2: nhận gói THESIS / DAILY (lưu nguyên JSON vào intel_runs.payload). Gói sandbox: khóa sự kiện mang tiền tố SANDBOX-
--    để không bao giờ đè sự kiện thật; phiên sandbox không bao giờ xuất bản (ràng buộc sẵn có).
-- 4. Tờ dữ liệu hằng ngày: bảng intel_daily_sheets, hàm gọi Edge Function, bật/tắt lịch chỉ Founder. Lịch TẠO Ở TRẠNG THÁI TẮT.
-- 5. intel_daily_missing(): gói DAILY nào chưa đến sau giờ dự kiến + 120 phút (đưa vào SITE_STATUS). Không chạy bù.
-- Không đổi intel_settings.publish_policy / kill_switch, không đụng intel_schedules.

insert into invstock.intel_profiles (ticker, template, sort, active)
values ('TCB', 'banking', 15, true)
on conflict (ticker) do nothing;

alter table invstock.intel_events add column if not exists published_at timestamptz;
alter table invstock.intel_events add column if not exists source_tier text;
alter table invstock.intel_event_impacts add column if not exists hyp_key text;
alter table invstock.intel_event_impacts add column if not exists mechanism text;
alter table invstock.intel_event_impacts add column if not exists confidence text;
alter table invstock.intel_hypotheses add column if not exists reason text;
alter table invstock.intel_hypotheses add column if not exists update_kind text check (update_kind in ('THESIS', 'UPDATE'));
alter table invstock.intel_watch add column if not exists observed_value numeric;
alter table invstock.intel_watch add column if not exists period text;
alter table invstock.intel_watch add column if not exists breached boolean;
alter table invstock.intel_runs add column if not exists package_type text check (package_type in ('THESIS', 'DAILY'));

alter table invstock.intel_event_impacts drop constraint if exists intel_event_impacts_event_id_ticker_run_id_key;
create unique index if not exists intel_event_impacts_one_per_hyp on invstock.intel_event_impacts (event_id, ticker, run_id, coalesce(hyp_key, ''));
create index if not exists intel_runs_type_ticker_cutoff on invstock.intel_runs (package_type, ticker, cutoff);

-- Cài đặt phần hằng ngày: 5 mã, giờ dự kiến có gói DAILY (giờ VN) và thời gian chờ.
alter table invstock.intel_settings add column if not exists daily_tickers text[] not null default '{MBB,TCB,PNJ,FPT,NVL}';
alter table invstock.intel_settings add column if not exists daily_expected_time time not null default '19:30';
alter table invstock.intel_settings add column if not exists daily_grace_minutes integer not null default 120 check (daily_grace_minutes between 0 and 1440);

/* ---------- Nhận gói THESIS / DAILY ---------- */
create or replace function invstock.intel_ingest_v2(
  p_payload jsonb, p_brief text, p_detail text, p_sha text, p_files jsonb, p_source text, p_actor uuid, p_force_sandbox boolean default false
) returns uuid language plpgsql security definer set search_path = invstock, public as $$
declare
  v_type   text := upper(btrim(coalesce(p_payload->>'package_type', '')));
  r        jsonb := case when jsonb_typeof(p_payload->'run') = 'object' then p_payload->'run' else p_payload end;
  v_ticker text;
  v_key    text;
  v_ds     text;
  v_check  text;
  v_prio   text;
  v_sandbox boolean;
  v_run    uuid;
  v_old    record;
  v_prefix text;
  e jsonb; i jsonb; h jsonb; w jsonb;
  v_ev uuid; v_ekey text; v_hk text; v_stmt text; v_metric text; v_dir text; n int;
  arr jsonb;
begin
  if v_type not in ('THESIS', 'DAILY') then raise exception 'intel: package_type_must_be_THESIS_or_DAILY'; end if;
  v_ticker := upper(btrim(coalesce(r->>'ticker', p_payload->>'ticker', '')));
  v_key := btrim(coalesce(r->>'run_key', p_payload->>'run_key', ''));
  if v_ticker !~ '^[A-Z0-9]{2,10}$' then raise exception 'intel: invalid_ticker'; end if;
  if v_key = '' then raise exception 'intel: run_key_required'; end if;
  v_ds := nullif(btrim(coalesce(r->>'data_status', '')), '');
  v_check := case when upper(coalesce(r->>'check_status', v_ds, '')) in ('COMPLETE', 'PARTIAL', 'FAILED') then upper(coalesce(r->>'check_status', v_ds)) end;
  v_prio := nullif(upper(btrim(coalesce(r->>'priority', ''))), '');
  if v_prio is not null and v_prio not in ('P0', 'P1', 'P2', 'P3') then raise exception 'intel: invalid_priority %', v_prio; end if;
  if v_prio = 'P3' and v_check is distinct from 'COMPLETE' then raise exception 'intel: p3_requires_complete_check'; end if;

  select run_id, package_sha256 into v_old from intel_runs where run_key = v_key;
  if found then
    if v_old.package_sha256 = p_sha then return v_old.run_id; end if;
    raise exception 'intel: run_key_exists_with_different_hash';
  end if;

  v_sandbox := coalesce(p_force_sandbox, false)
            or coalesce(p_payload->>'kind', '') ilike '%SANDBOX%' or coalesce(p_payload->>'kind', '') ilike '%FIXTURE%'
            or coalesce(p_payload->>'intended_visibility', '') ilike '%SANDBOX%';
  v_prefix := case when v_sandbox then 'SANDBOX-' else '' end;

  insert into intel_runs(ticker, run_key, source, package_kind, package_type, interface_version, sandbox, template, cutoff, packaged_on, finished_at,
      data_status, check_status, priority, material_change, summary, brief_md, detail_md, coverage, research_impact, payload,
      package_sha256, files, counts, created_by)
  values (v_ticker, v_key, coalesce(p_source, 'scanner'), v_type, v_type, p_payload->>'interface_version', v_sandbox,
      (select template from intel_profiles where ticker = v_ticker), intel_date(r->>'cutoff'), intel_date(coalesce(r->>'packaged_on', p_payload->>'packaged_on')),
      case when coalesce(r->>'finished_at', '') ~ '^\d{4}-\d{2}-\d{2}T' then (r->>'finished_at')::timestamptz end,
      v_ds, v_check, v_prio,
      case when jsonb_typeof(r->'material_change') = 'boolean' then (r->>'material_change')::boolean end,
      r->>'summary', coalesce(p_brief, r->>'brief_md'), coalesce(p_detail, r->>'detail_md'), r->'coverage', r->'research_impact', p_payload,
      p_sha, coalesce(p_files, '[]'::jsonb),
      jsonb_build_object(
        'events', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'events') = 'array' then p_payload->'events' end), 0),
        'impacts', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'impacts') = 'array' then p_payload->'impacts' end), 0),
        'hypotheses', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'hypotheses') = 'array' then p_payload->'hypotheses' end), 0)
                    + coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'hypothesis_updates') = 'array' then p_payload->'hypothesis_updates' end), 0),
        'watch', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'watch') = 'array' then p_payload->'watch' end), 0)
               + coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'watch_updates') = 'array' then p_payload->'watch_updates' end), 0)),
      p_actor)
  returning run_id into v_run;

  -- Sự kiện (khóa toàn cục, thêm tiền tố mã nếu thiếu; gói sandbox thêm SANDBOX-).
  for e in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'events') = 'array' then p_payload->'events' else '[]' end) loop
    v_ekey := btrim(coalesce(e->>'event_key', e->>'local_key', ''));
    if v_ekey = '' then raise exception 'intel: event_without_key'; end if;
    if v_ekey !~* ('^' || v_ticker || '[-_]') and v_ekey !~ '^[A-Z]{2,}-[A-Z0-9]' then v_ekey := v_ticker || '-' || v_ekey; end if;
    v_ekey := v_prefix || v_ekey;
    insert into intel_events(event_key, title, event_date, event_window, published_on, published_at, theme, status, source_tier, source_refs, first_run_id, last_run_id)
    values (v_ekey, coalesce(nullif(e->>'title', ''), v_ekey), intel_date(e->>'event_date'),
      case when intel_date(e->>'event_date') is null then e->>'event_date' end,
      coalesce(intel_date(e->>'published_on'), case when coalesce(e->>'published_at', '') ~ '^\d{4}-\d{2}-\d{2}T' then ((e->>'published_at')::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date end),
      case when coalesce(e->>'published_at', '') ~ '^\d{4}-\d{2}-\d{2}T' then (e->>'published_at')::timestamptz end,
      e->>'theme', e->>'status', e->>'source_tier', intel_text_array(e->'source_refs'), v_run, v_run)
    on conflict (event_key) do update set title = excluded.title, event_date = excluded.event_date, event_window = excluded.event_window,
      published_on = excluded.published_on, published_at = excluded.published_at, theme = excluded.theme, status = excluded.status,
      source_tier = excluded.source_tier, source_refs = excluded.source_refs, last_run_id = excluded.last_run_id, updated_at = now();
  end loop;

  -- Tác động: mỗi dòng gắn một sự kiện (theo event_key) và một giả thuyết (hyp_key).
  for i in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'impacts') = 'array' then p_payload->'impacts' else '[]' end) loop
    v_ekey := btrim(coalesce(i->>'event_key', ''));
    if v_ekey = '' then raise exception 'intel: impact_without_event_key'; end if;
    if v_ekey !~* ('^' || v_ticker || '[-_]') and v_ekey !~ '^[A-Z]{2,}-[A-Z0-9]' then v_ekey := v_ticker || '-' || v_ekey; end if;
    v_ekey := v_prefix || v_ekey;
    select event_id into v_ev from intel_events where event_key = v_ekey;
    if v_ev is null then raise exception 'intel: impact_event_not_found %', v_ekey; end if;
    v_dir := lower(btrim(coalesce(i->>'direction', '')));
    v_dir := case when v_dir in ('positive', 'negative', 'mixed', 'unclear') then v_dir when v_dir in ('neutral', 'none', '') then 'unclear' else null end;
    if v_dir is null then raise exception 'intel: invalid_direction %', i->>'direction'; end if;
    v_hk := nullif(btrim(coalesce(i->>'hyp_key', '')), '');
    insert into intel_event_impacts(event_id, ticker, run_id, impact, direction, hyp_key, hypothesis_keys, mechanism, confidence, next_check, counterevidence, metric_id)
    values (v_ev, v_ticker, v_run, i->>'impact', v_dir, v_hk, case when v_hk is null then '{}' else array[v_hk] end, i->>'mechanism', i->>'confidence',
      case when jsonb_typeof(i->'next_check') = 'array' then (select string_agg(x, '; ') from jsonb_array_elements_text(i->'next_check') x) else i->>'next_check' end,
      i->>'counterevidence', i->>'metric_id');
  end loop;

  -- THESIS: luận điểm đầy đủ.
  n := 0;
  for h in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'hypotheses') = 'array' then p_payload->'hypotheses' else '[]' end) loop
    n := n + 1;
    insert into intel_hypotheses(run_id, ticker, hyp_key, statement, status, invalidation, evidence_refs, reason, update_kind, sort)
    values (v_run, v_ticker, coalesce(nullif(h->>'hyp_key', ''), nullif(h->>'local_key', ''), 'H' || n), coalesce(h->>'statement', '(không có nội dung)'),
      h->>'status', h->'invalidation', intel_text_array(h->'evidence_refs'), coalesce(h->>'reason', h->>'ly_do', h->>'lý do'), 'THESIS', n);
  end loop;
  -- DAILY: cập nhật trạng thái giả thuyết; nội dung lấy từ THESIS gần nhất cùng mã (cùng làn thật/sandbox).
  for h in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'hypothesis_updates') = 'array' then p_payload->'hypothesis_updates' else '[]' end) loop
    n := n + 1;
    v_hk := nullif(btrim(coalesce(h->>'hyp_key', '')), '');
    if v_hk is null then raise exception 'intel: hypothesis_update_without_hyp_key'; end if;
    select x.statement into v_stmt from intel_hypotheses x join intel_runs rr on rr.run_id = x.run_id
      where x.ticker = v_ticker and x.hyp_key = v_hk and x.update_kind = 'THESIS' and rr.sandbox = v_sandbox order by rr.created_at desc limit 1;
    insert into intel_hypotheses(run_id, ticker, hyp_key, statement, status, reason, update_kind, sort)
    values (v_run, v_ticker, v_hk, coalesce(v_stmt, '(cập nhật trạng thái; chưa có luận điểm gốc)'), h->>'status',
      coalesce(h->>'reason', h->>'ly_do', h->>'lý do'), 'UPDATE', n)
    on conflict (run_id, hyp_key) do update set status = excluded.status, reason = excluded.reason;
  end loop;

  -- THESIS: ngưỡng theo dõi.
  n := 0;
  for w in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'watch') = 'array' then p_payload->'watch' else '[]' end) loop
    n := n + 1;
    insert into intel_watch(run_id, ticker, metric, threshold, required_evidence, action, review_date, status, metric_id, threshold_value, threshold_op, sort)
    values (v_run, v_ticker, coalesce(w->>'metric', w->>'metric_id', '(không tên)'), w->>'threshold', w->>'required_evidence', w->>'action', intel_date(w->>'review_date'), w->>'status',
      w->>'metric_id', case when jsonb_typeof(w->'threshold_value') = 'number' then (w->>'threshold_value')::numeric end,
      case when w->>'threshold_op' in ('>', '>=', '<', '<=', '=', 'between', 'outside') then w->>'threshold_op' end, n);
  end loop;
  -- DAILY: giá trị mới của chỉ tiêu theo dõi.
  for w in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'watch_updates') = 'array' then p_payload->'watch_updates' else '[]' end) loop
    n := n + 1;
    if nullif(btrim(coalesce(w->>'metric_id', '')), '') is null then raise exception 'intel: watch_update_without_metric_id'; end if;
    arr := coalesce(w->'value', w->'gia_tri', w->'giá trị');
    select x.metric into v_metric from intel_watch x join intel_runs rr on rr.run_id = x.run_id
      where x.ticker = v_ticker and x.metric_id = w->>'metric_id' and rr.package_type = 'THESIS' and rr.sandbox = v_sandbox order by rr.created_at desc limit 1;
    insert into intel_watch(run_id, ticker, metric, metric_id, observed_value, period, breached, status, sort)
    values (v_run, v_ticker, coalesce(v_metric, w->>'metric_id'), w->>'metric_id',
      case when jsonb_typeof(arr) = 'number' then (arr #>> '{}')::numeric end,
      coalesce(w->>'period', w->>'ky', w->>'kỳ'),
      case when jsonb_typeof(w->'breached') = 'boolean' then (w->>'breached')::boolean end,
      case w->>'breached' when 'true' then 'breached' when 'false' then 'ok' end, n);
  end loop;

  insert into intel_audit(run_id, ticker, action, actor, detail)
    values (v_run, v_ticker, 'ingest_v2', p_actor, jsonb_build_object('package_type', v_type, 'source', p_source, 'sha256', p_sha, 'sandbox', v_sandbox, 'run_key', v_key));
  return v_run;
end $$;
revoke all on function invstock.intel_ingest_v2(jsonb, text, text, text, jsonb, text, uuid, boolean) from public, anon, authenticated;
grant execute on function invstock.intel_ingest_v2(jsonb, text, text, text, jsonb, text, uuid, boolean) to service_role;

/* ---------- Tờ dữ liệu hằng ngày ---------- */
create table if not exists invstock.intel_daily_sheets (
  sheet_id      bigint generated always as identity primary key,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  trigger       text not null check (trigger in ('manual', 'cron')),
  actor         uuid,
  tickers       text[] not null,
  mark_from     timestamptz,          -- mốc trước (lần xuất tờ thành công gần nhất)
  mark_to       timestamptz,
  collect_run_id bigint,              -- lần thu tin chạy kèm (intel_collect_runs)
  status        text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  sources       jsonb,
  counts        jsonb,
  file_name     text,
  sha256        text,
  error         text
);
alter table invstock.intel_daily_sheets enable row level security;
revoke all on invstock.intel_daily_sheets from public, anon, authenticated;
grant select, insert, update on invstock.intel_daily_sheets to service_role;

create or replace function invstock.run_intel_daily_sheet(p_manual boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/intel-collect',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'sheet', 'trigger', case when p_manual then 'manual' else 'cron' end),
    timeout_milliseconds := 150000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_intel_daily_sheet(boolean) from public, anon, authenticated;
grant execute on function invstock.run_intel_daily_sheet(boolean) to service_role;

-- Bật/tắt lịch xuất tờ dữ liệu (17:30 giờ VN = 10:30 UTC, thứ Hai–thứ Sáu): chỉ Founder, có lý do, ghi intel_audit.
create or replace function invstock.intel_sheet_set_daily(p_on boolean, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare was boolean;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  was := exists (select 1 from cron.job where jobname = 'invstock-intel-daily-sheet');
  if p_on and not was then
    perform cron.schedule('invstock-intel-daily-sheet', '30 10 * * 1-5', 'select invstock.run_intel_daily_sheet(false)');
  elsif not p_on and was then
    perform cron.unschedule('invstock-intel-daily-sheet');
  end if;
  insert into invstock.intel_audit (action, actor, detail)
  values (case when p_on then 'sheet_daily_on' else 'sheet_daily_off' end, p_actor,
          jsonb_build_object('reason', p_reason, 'before', was, 'after', p_on, 'cron', '30 10 * * 1-5 (17:30 giờ VN, thứ Hai–thứ Sáu)'));
  return jsonb_build_object('daily', p_on, 'was', was);
end $$;
revoke all on function invstock.intel_sheet_set_daily(boolean, uuid, text) from public, anon, authenticated;
grant execute on function invstock.intel_sheet_set_daily(boolean, uuid, text) to service_role;

create or replace function invstock.intel_sheet_daily_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from cron.job where jobname = 'invstock-intel-daily-sheet') $$;
revoke all on function invstock.intel_sheet_daily_enabled() from public, anon, authenticated;
grant execute on function invstock.intel_sheet_daily_enabled() to service_role;

/* ---------- Cảnh báo thiếu gói DAILY ---------- */
-- Ngày làm việc (thứ Hai–thứ Sáu, giờ VN), sau giờ dự kiến + thời gian chờ mà mã nào chưa có gói DAILY thật (không sandbox)
-- với cutoff = hôm nay hoặc nhận trong hôm nay → missing. Chỉ đánh giá khi lịch tờ dữ liệu đang bật. Không chạy bù.
create or replace function invstock.intel_daily_missing(p_now timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record; v_local timestamp := p_now at time zone 'Asia/Ho_Chi_Minh'; v_day date; v_due timestamp; v_on boolean;
  v_recv text[]; v_miss text[];
begin
  select daily_tickers, daily_expected_time, daily_grace_minutes into s from invstock.intel_settings where id = 1;
  v_day := v_local::date;
  v_due := v_day + s.daily_expected_time + make_interval(mins => s.daily_grace_minutes);
  v_on := exists (select 1 from cron.job where jobname = 'invstock-intel-daily-sheet');
  select coalesce(array_agg(distinct r.ticker order by r.ticker), '{}') into v_recv from invstock.intel_runs r
    where r.package_type = 'DAILY' and not r.sandbox and r.ticker = any (s.daily_tickers)
      and (r.cutoff = v_day or (r.created_at at time zone 'Asia/Ho_Chi_Minh')::date = v_day);
  select coalesce(array_agg(t order by t), '{}') into v_miss from unnest(s.daily_tickers) t where not (t = any (v_recv));
  return jsonb_build_object(
    'date_vn', v_day, 'expected_vn', to_char(s.daily_expected_time, 'HH24:MI'), 'grace_minutes', s.daily_grace_minutes,
    'sheet_schedule_enabled', v_on, 'working_day', extract(isodow from v_day) <= 5,
    'checked', v_on and extract(isodow from v_day) <= 5 and v_local >= v_due,
    'received', to_jsonb(v_recv),
    'missing', case when v_on and extract(isodow from v_day) <= 5 and v_local >= v_due then to_jsonb(v_miss) else '[]'::jsonb end,
    'note', 'Không chạy bù. Chỉ kiểm khi lịch tờ dữ liệu đang bật, ngày làm việc, sau giờ dự kiến + thời gian chờ.');
end $$;
revoke all on function invstock.intel_daily_missing(timestamptz) from public, anon, authenticated;
grant execute on function invstock.intel_daily_missing(timestamptz) to service_role;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'invstock-intel-daily-sheet') then raise exception 'intel_06: lịch tờ dữ liệu phải ở trạng thái tắt'; end if;
  if exists (select 1 from invstock.intel_schedules where active) then raise exception 'intel_06: 5 lịch cũ phải vẫn tạm dừng'; end if;
  insert into invstock.intel_audit (action, actor, detail) values ('daily_machine_installed', null, jsonb_build_object(
    'reason', 'Lệnh Founder 13b ngày 24/12/2026: phần máy Intelligence hằng ngày', 'executed_by', 'migration intel_06',
    'sheet_schedule', 'tạo ở trạng thái TẮT; Founder bật trong Admin', 'profiles_added', jsonb_build_array('TCB')));
end $$;
