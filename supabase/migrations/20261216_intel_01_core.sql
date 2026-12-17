-- InvStock Intelligence — khung dữ liệu (Handoff v1.2, 2026-12-16).
-- Lớp nghiên cứu "sống": mỗi gói AI Research giao (update.json + brief.md + detail.md) là một phiên (intel_runs).
-- Sự kiện ghi một lần (intel_events) và tác động theo từng mã (intel_event_impacts); giả thuyết, lịch theo dõi, nguồn
-- được chụp theo từng phiên. Chỉ THÊM bảng/hàm mới, không đụng lib_records, Factbook hay publication hiện hành.
--
-- Nguyên tắc:
--   * Intelligence không bao giờ sửa FV/Scorecard; research_impact chỉ là gợi ý Revision.
--   * AI không tự xuất bản. Xuất bản = admin duyệt đúng SHA-256 của gói, rồi bấm xuất bản (MANUAL_PILOT).
--   * Gói sandbox (dữ liệu lịch sử, publication_eligible=false) chỉ admin xem, không bao giờ xuất bản được (ràng buộc DB).
--   * P3 chỉ khi phiên kiểm tra COMPLETE; PARTIAL/FAILED/không rõ không bao giờ là P3.
--   * null ≠ 0: giữ nguyên payload gốc trong intel_runs.payload, không tự điền.
--   * Chỉ tiêu (metric) thuộc Metric Registry (lib_metric_defs/lib_metric_aliases, luồng riêng); ở đây chỉ chừa cột metric_id
--     và dimension (không FK cứng để mã nháp vẫn ghi được).
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-intel) đọc/ghi.

begin;

-- Cài đặt chung (một dòng). publish_policy chỉ Founder đổi; mặc định MANUAL_PILOT. P0 ở phase 2 chờ p0_hold_minutes trước khi tự hiện.
create table invstock.intel_settings (
  id               smallint primary key default 1 check (id = 1),
  publish_policy   text not null default 'MANUAL_PILOT' check (publish_policy in ('MANUAL_PILOT','AUTO_PHASE_1','AUTO_PHASE_2')),
  p0_hold_minutes  integer not null default 120 check (p0_hold_minutes between 0 and 2880),
  kill_switch      boolean not null default false,          -- dừng khẩn: chặn mọi xuất bản mới
  audience         text not null default 'admin' check (audience in ('admin','members')),  -- pilot: chỉ admin
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);
insert into invstock.intel_settings(id) values (1);

-- Danh sách mã được theo dõi và mẫu ngành (template dashboard).
create table invstock.intel_profiles (
  ticker      text primary key check (ticker ~ '^[A-Z0-9]{2,10}$'),
  template    text not null check (template ~ '^[a-z_]{3,30}$'),
  active      boolean not null default true,
  sort        integer not null default 100,
  note        text,
  created_at  timestamptz not null default now()
);
insert into invstock.intel_profiles(ticker, template, sort) values
  ('MBB','banking',10), ('PNJ','recovery',20), ('FPT','technology',30), ('NVL','restructuring',40);

-- Lịch chạy dự kiến theo mã (để biết STALE/quá hạn). Mã chưa có dòng nào = "chưa có lịch", không bao giờ "quá hạn".
create table invstock.intel_schedules (
  schedule_id    uuid primary key default gen_random_uuid(),
  ticker         text not null references invstock.intel_profiles(ticker) on delete cascade,
  slot           text not null check (slot in ('AM','PM','DAILY','WEEKLY')),
  local_time     time not null,                               -- giờ Việt Nam
  weekdays       smallint[] not null default '{1,2,3,4,5}',   -- 1 = thứ Hai … 7 = Chủ nhật
  grace_minutes  integer not null default 90 check (grace_minutes between 0 and 1440),
  active         boolean not null default true,
  note           text,
  updated_at     timestamptz not null default now(),
  unique (ticker, slot)
);

-- Một gói giao nhận = một phiên.
create table invstock.intel_runs (
  run_id             uuid primary key default gen_random_uuid(),
  ticker             text not null check (ticker ~ '^[A-Z0-9]{2,10}$'),
  run_key            text not null unique check (char_length(run_key) between 3 and 200),
  source             text not null default 'upload' check (source in ('upload','scanner','sandbox_seed')),
  package_kind       text,
  interface_version  text,
  sandbox            boolean not null default false,
  template           text,
  cutoff             date,
  packaged_on        date,
  finished_at        timestamptz,
  data_status        text,
  check_status       text check (check_status in ('COMPLETE','PARTIAL','FAILED')),
  priority           text check (priority in ('P0','P1','P2','P3')),
  material_change    boolean,
  summary            text,
  brief_md           text,
  detail_md          text,
  coverage           jsonb,
  research_impact    jsonb,
  payload            jsonb not null,
  package_sha256     text not null check (package_sha256 ~ '^[0-9a-f]{64}$'),
  files              jsonb not null default '[]',              -- [{name, bytes, sha256}]
  counts             jsonb not null default '{}',              -- {events, hypotheses, watch, observations, nulls, evidence}
  state              text not null default 'received' check (state in ('received','approved','published','withdrawn','rejected','superseded')),
  approved_sha256    text,
  approved_by        uuid,
  approved_at        timestamptz,
  hold_until         timestamptz,                              -- P0 tự động: chưa hiện trước thời điểm này
  published_by       uuid,
  published_at       timestamptz,
  closed_by          uuid,
  closed_at          timestamptz,
  close_reason       text,
  created_at         timestamptz not null default now(),
  created_by         uuid,
  constraint intel_p3_needs_complete check (priority is distinct from 'P3' or check_status = 'COMPLETE'),
  constraint intel_sandbox_never_published check (not sandbox or state in ('received','rejected','withdrawn','superseded')),
  constraint intel_approved_hash check (state not in ('approved','published') or approved_sha256 = package_sha256),
  constraint intel_close_reason check (state not in ('withdrawn','rejected') or coalesce(btrim(close_reason),'') <> '')
);
create index intel_runs_ticker on invstock.intel_runs (ticker, created_at desc);
-- Mỗi mã chỉ một phiên đang xuất bản.
create unique index intel_runs_one_published on invstock.intel_runs (ticker) where state = 'published';

-- Sự kiện: ghi một lần, nhiều mã cùng tham chiếu.
create table invstock.intel_events (
  event_id         uuid primary key default gen_random_uuid(),
  event_key        text not null unique,
  title            text not null,
  event_date       date,
  event_window     text,
  published_on     date,
  theme            text,
  status           text,
  reference_value  numeric,
  unit             text,
  source_refs      text[] not null default '{}',
  first_run_id     uuid references invstock.intel_runs(run_id) on delete set null,
  last_run_id      uuid references invstock.intel_runs(run_id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table invstock.intel_event_impacts (
  impact_id        uuid primary key default gen_random_uuid(),
  event_id         uuid not null references invstock.intel_events(event_id) on delete cascade,
  ticker           text not null,
  run_id           uuid not null references invstock.intel_runs(run_id) on delete cascade,
  impact           text,
  direction        text check (direction in ('positive','negative','mixed','unclear')),
  hypothesis_keys  text[] not null default '{}',
  next_check       text,
  counterevidence  text,
  metric_id        text,           -- Metric Registry (không FK cứng)
  dimension        jsonb,          -- ví dụ {"holder":"Viettel"}, {"subsidiary":"MBS","stake_basis":"direct"}
  unique (event_id, ticker, run_id)
);
create index intel_event_impacts_ticker on invstock.intel_event_impacts (ticker, run_id);

create table invstock.intel_hypotheses (
  hypothesis_id  uuid primary key default gen_random_uuid(),
  run_id         uuid not null references invstock.intel_runs(run_id) on delete cascade,
  ticker         text not null,
  hyp_key        text not null,
  statement      text not null,
  status         text,
  invalidation   jsonb,
  evidence_refs  text[] not null default '{}',
  sort           integer not null default 0,
  unique (run_id, hyp_key)
);

create table invstock.intel_watch (
  watch_id           uuid primary key default gen_random_uuid(),
  run_id             uuid not null references invstock.intel_runs(run_id) on delete cascade,
  ticker             text not null,
  metric             text not null,
  threshold          text,
  required_evidence  text,
  action             text,
  review_date        date,
  status             text,
  metric_id          text,         -- Metric Registry (không FK cứng)
  dimension          jsonb,
  threshold_value    numeric,
  threshold_op       text check (threshold_op in ('>','>=','<','<=','=','between','outside')),
  sort               integer not null default 0
);
create index intel_watch_run on invstock.intel_watch (run_id);

create table invstock.intel_evidence (
  evidence_id   uuid primary key default gen_random_uuid(),
  run_id        uuid not null references invstock.intel_runs(run_id) on delete cascade,
  source_key    text not null,
  label         text,
  locator       text,              -- có thể là link nội bộ (Drive): lib-intel không bao giờ trả link nội bộ ra trang đọc
  published_on  date,
  tier          smallint,
  status        text,
  visibility    text,
  unique (run_id, source_key)
);

create table invstock.intel_audit (
  audit_id  bigserial primary key,
  run_id    uuid references invstock.intel_runs(run_id) on delete set null,
  ticker    text,
  action    text not null,
  actor     uuid,
  at        timestamptz not null default now(),
  detail    jsonb
);
create index intel_audit_at on invstock.intel_audit (at desc);

-- Ngày từ chuỗi tự do: '2026-09-30', '2026-09-30T…', '30/09/2026'. Không đoán khi không chắc.
create or replace function invstock.intel_date(v text) returns date language plpgsql immutable as $$
declare m text[];
begin
  if v is null then return null; end if;
  m := regexp_match(v, '^\s*(\d{4})-(\d{2})-(\d{2})');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  m := regexp_match(v, '^\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*$');
  if m is not null then return make_date(m[3]::int, m[2]::int, m[1]::int); end if;
  return null;
exception when others then return null;
end $$;

create or replace function invstock.intel_text_array(v jsonb) returns text[] language sql immutable as $$
  select case
    when v is null or jsonb_typeof(v) = 'null' then '{}'::text[]
    when jsonb_typeof(v) = 'array' then coalesce((select array_agg(x) from jsonb_array_elements_text(v) x), '{}')
    else regexp_split_to_array(btrim(v #>> '{}'), '\s+')
  end
$$;

-- Nhận một gói đã được kiểm tra hash ở Edge Function. Atomic: lỗi ở bất kỳ bước nào thì không ghi gì.
-- Trả run_id. Cùng run_key + cùng hash → trả phiên đã có (idempotent); cùng run_key khác hash → lỗi.
create or replace function invstock.intel_ingest(
  p_payload jsonb, p_brief text, p_detail text, p_sha text, p_files jsonb, p_source text, p_actor uuid
) returns uuid language plpgsql security definer set search_path = invstock, public as $$
declare
  v_ticker text := upper(btrim(p_payload->>'ticker'));
  v_key    text := btrim(p_payload->>'run_key');
  v_run    uuid;
  v_old    record;
  v_sandbox boolean;
  v_check  text := nullif(upper(btrim(coalesce(p_payload->>'check_status',''))), '');
  v_prio   text := nullif(upper(btrim(coalesce(p_payload->>'priority',''))), '');
  e jsonb; h jsonb; w jsonb; s jsonb;
  v_ev uuid; v_ekey text; i int;
  v_obs int := 0; v_nulls int := 0;
begin
  if v_ticker is null or v_ticker !~ '^[A-Z0-9]{2,10}$' then raise exception 'intel: invalid_ticker'; end if;
  if v_key is null or v_key = '' then raise exception 'intel: run_key_required'; end if;
  if v_check is not null and v_check not in ('COMPLETE','PARTIAL','FAILED') then raise exception 'intel: invalid_check_status %', v_check; end if;
  if v_prio is not null and v_prio not in ('P0','P1','P2','P3') then raise exception 'intel: invalid_priority %', v_prio; end if;
  if v_prio = 'P3' and v_check is distinct from 'COMPLETE' then raise exception 'intel: p3_requires_complete_check'; end if;

  select run_id, package_sha256 into v_old from intel_runs where run_key = v_key;
  if found then
    if v_old.package_sha256 = p_sha then return v_old.run_id; end if;
    raise exception 'intel: run_key_exists_with_different_hash';
  end if;

  v_sandbox := coalesce(p_payload->>'kind','') ilike '%SANDBOX%'
            or coalesce(p_payload->>'intended_visibility','') ilike '%SANDBOX%'
            or coalesce(p_payload->>'kind','') ilike '%FIXTURE%'
            or (p_payload ? 'publication_eligible' and (p_payload->>'publication_eligible')::boolean is false);

  if jsonb_typeof(p_payload->'observations') = 'array' then
    select count(*), count(*) filter (where x->'value' is null or jsonb_typeof(x->'value') = 'null')
      into v_obs, v_nulls from jsonb_array_elements(p_payload->'observations') x;
  end if;

  insert into intel_profiles(ticker, template, sort) values (v_ticker, coalesce(nullif(lower(p_payload->>'template'),''), 'general'), 500)
    on conflict (ticker) do nothing;

  insert into intel_runs(ticker, run_key, source, package_kind, interface_version, sandbox, template, cutoff, packaged_on, finished_at,
      data_status, check_status, priority, material_change, summary, brief_md, detail_md, coverage, research_impact, payload,
      package_sha256, files, counts, created_by)
  values (v_ticker, v_key, coalesce(p_source,'upload'), p_payload->>'kind', p_payload->>'interface_version', v_sandbox,
      nullif(lower(p_payload->>'template'),''), intel_date(p_payload->>'cutoff'), intel_date(p_payload->>'packaged_on'),
      case when coalesce(p_payload->>'finished_at','') ~ '^\d{4}-\d{2}-\d{2}T' then (p_payload->>'finished_at')::timestamptz end,
      p_payload->>'data_status', v_check, v_prio,
      case when jsonb_typeof(p_payload->'material_change') = 'boolean' then (p_payload->>'material_change')::boolean end,
      p_payload->>'summary', p_brief, p_detail, p_payload->'coverage', p_payload->'research_impact', p_payload,
      p_sha, coalesce(p_files,'[]'::jsonb),
      jsonb_build_object(
        'events', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'events')='array' then p_payload->'events' end),0),
        'hypotheses', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'hypotheses')='array' then p_payload->'hypotheses' end),0),
        'watch', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'watch')='array' then p_payload->'watch' end),0),
        'evidence', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'evidence')='array' then p_payload->'evidence' end),0),
        'observations', v_obs, 'nulls', v_nulls),
      p_actor)
  returning run_id into v_run;

  -- Sự kiện: khóa toàn cục; khóa không mang tiền tố mã thì thêm "MÃ-".
  for e in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'events')='array' then p_payload->'events' else '[]' end) loop
    v_ekey := btrim(coalesce(e->>'local_key', e->>'event_key', ''));
    if v_ekey = '' then raise exception 'intel: event_without_key'; end if;
    if v_ekey !~* ('^' || v_ticker || '[-_]') and v_ekey !~ '^[A-Z]{2,}-[A-Z0-9]' then v_ekey := v_ticker || '-' || v_ekey; end if;
    insert into intel_events(event_key, title, event_date, event_window, published_on, theme, status, reference_value, unit, source_refs, first_run_id, last_run_id)
    values (v_ekey, coalesce(nullif(e->>'title',''), v_ekey),
      intel_date(coalesce(e->>'event_date', e->>'event_date_or_window', e->>'period')),
      case when intel_date(coalesce(e->>'event_date', e->>'event_date_or_window', e->>'period')) is null then coalesce(e->>'event_date_or_window', e->>'period') end,
      intel_date(e->>'published_on'), e->>'theme', e->>'status',
      case when jsonb_typeof(e->'reference_value') = 'number' then (e->>'reference_value')::numeric end,
      e->>'unit', intel_text_array(e->'source_refs'), v_run, v_run)
    on conflict (event_key) do update set title = excluded.title, event_date = excluded.event_date, event_window = excluded.event_window,
      published_on = excluded.published_on, theme = excluded.theme, status = excluded.status, reference_value = excluded.reference_value,
      unit = excluded.unit, source_refs = excluded.source_refs, last_run_id = excluded.last_run_id, updated_at = now()
    returning event_id into v_ev;
    insert into intel_event_impacts(event_id, ticker, run_id, impact, direction, hypothesis_keys, next_check, counterevidence, metric_id, dimension)
    values (v_ev, v_ticker, v_run, e->>'impact',
      case when lower(e->>'direction') in ('positive','negative','mixed','unclear') then lower(e->>'direction') end,
      intel_text_array(coalesce(e->'hypothesis', e->'hypothesis_keys')),
      case when jsonb_typeof(e->'next_check') = 'array' then (select string_agg(x, '; ') from jsonb_array_elements_text(e->'next_check') x) else e->>'next_check' end,
      e->>'counterevidence', e->>'metric_id', case when jsonb_typeof(e->'dimension') = 'object' then e->'dimension' end);
  end loop;

  i := 0;
  for h in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'hypotheses')='array' then p_payload->'hypotheses' else '[]' end) loop
    i := i + 1;
    insert into intel_hypotheses(run_id, ticker, hyp_key, statement, status, invalidation, evidence_refs, sort)
    values (v_run, v_ticker, coalesce(nullif(h->>'local_key',''), 'H' || i), coalesce(h->>'statement', '(không có nội dung)'), h->>'status',
      h->'invalidation', intel_text_array(h->'evidence_refs'), i);
  end loop;

  i := 0;
  for w in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'watch')='array' then p_payload->'watch' else '[]' end) loop
    i := i + 1;
    insert into intel_watch(run_id, ticker, metric, threshold, required_evidence, action, review_date, status, metric_id, dimension, threshold_value, threshold_op, sort)
    values (v_run, v_ticker, coalesce(w->>'metric','(không tên)'), w->>'threshold', w->>'required_evidence', w->>'action', intel_date(w->>'review_date'), w->>'status',
      w->>'metric_id', case when jsonb_typeof(w->'dimension') = 'object' then w->'dimension' end,
      case when jsonb_typeof(w->'threshold_value') = 'number' then (w->>'threshold_value')::numeric end,
      case when w->>'threshold_op' in ('>','>=','<','<=','=','between','outside') then w->>'threshold_op' end, i);
  end loop;

  for s in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'evidence')='array' then p_payload->'evidence' else '[]' end) loop
    insert into intel_evidence(run_id, source_key, label, locator, published_on, tier, status, visibility)
    values (v_run, coalesce(nullif(s->>'source_key',''), md5(s::text)), s->>'label', s->>'locator', intel_date(s->>'published_on'),
      case when jsonb_typeof(s->'tier') = 'number' then (s->>'tier')::smallint end, s->>'status', s->>'visibility')
    on conflict (run_id, source_key) do nothing;
  end loop;

  insert into intel_audit(run_id, ticker, action, actor, detail)
    values (v_run, v_ticker, 'ingest', p_actor, jsonb_build_object('source', p_source, 'sha256', p_sha, 'sandbox', v_sandbox, 'run_key', v_key));
  return v_run;
end $$;

alter table invstock.intel_settings enable row level security;
alter table invstock.intel_profiles enable row level security;
alter table invstock.intel_schedules enable row level security;
alter table invstock.intel_runs enable row level security;
alter table invstock.intel_events enable row level security;
alter table invstock.intel_event_impacts enable row level security;
alter table invstock.intel_hypotheses enable row level security;
alter table invstock.intel_watch enable row level security;
alter table invstock.intel_evidence enable row level security;
alter table invstock.intel_audit enable row level security;
revoke all on invstock.intel_settings, invstock.intel_profiles, invstock.intel_schedules, invstock.intel_runs, invstock.intel_events,
  invstock.intel_event_impacts, invstock.intel_hypotheses, invstock.intel_watch, invstock.intel_evidence, invstock.intel_audit
  from public, anon, authenticated;
grant select, insert, update, delete on invstock.intel_settings, invstock.intel_profiles, invstock.intel_schedules, invstock.intel_runs,
  invstock.intel_events, invstock.intel_event_impacts, invstock.intel_hypotheses, invstock.intel_watch, invstock.intel_evidence,
  invstock.intel_audit to service_role;
grant usage, select on sequence invstock.intel_audit_audit_id_seq to service_role;
revoke all on function invstock.intel_ingest(jsonb, text, text, text, jsonb, text, uuid) from public, anon, authenticated;
grant execute on function invstock.intel_ingest(jsonb, text, text, text, jsonb, text, uuid) to service_role;

commit;
