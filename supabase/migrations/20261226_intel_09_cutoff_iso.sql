-- intel_09 (26/12/2026, lệnh Founder 13d): run.cutoff nhận YYYY-MM-DD hoặc ISO 8601 có giờ và múi giờ (ví dụ 2026-12-28T20:05:00+07:00).
-- Lưu nguyên giá trị gửi lên (intel_runs.cutoff_raw, và trong payload); intel_runs.cutoff (date) = ngày theo giờ Việt Nam; cutoff_at = thời điểm nếu có giờ.
-- Thời điểm không ghi múi giờ bị từ chối (không đoán).

alter table invstock.intel_runs add column if not exists cutoff_raw text;
alter table invstock.intel_runs add column if not exists cutoff_at timestamptz;
update invstock.intel_runs set cutoff_raw = coalesce(payload->'run'->>'cutoff', payload->>'as_of_vn') where cutoff_raw is null and package_type in ('THESIS', 'DAILY');

create or replace function invstock.intel_cutoff_at(v text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$' then return null; end if;
  return v::timestamptz;
exception when others then return null;
end $$;

create or replace function invstock.intel_cutoff_date(v text)
returns date language plpgsql immutable set search_path = '' as $$
declare t timestamptz;
begin
  if v is null then return null; end if;
  if v ~ '^\d{4}-\d{2}-\d{2}$' then return v::date; end if;
  t := invstock.intel_cutoff_at(v);
  if t is null then return null; end if;
  return (t at time zone 'Asia/Ho_Chi_Minh')::date;
exception when others then return null;
end $$;
revoke all on function invstock.intel_cutoff_at(text) from public, anon, authenticated;
revoke all on function invstock.intel_cutoff_date(text) from public, anon, authenticated;
grant execute on function invstock.intel_cutoff_at(text) to service_role;
grant execute on function invstock.intel_cutoff_date(text) to service_role;

-- intel_ingest_v2: cutoff theo intel_cutoff_date; lưu cutoff_raw / cutoff_at.
create or replace function invstock.intel_ingest_v2(
  p_payload jsonb, p_brief text, p_detail text, p_sha text, p_files jsonb, p_source text, p_actor uuid, p_force_sandbox boolean default false
) returns uuid language plpgsql security definer set search_path = invstock, public as $$
declare
  v_type   text := upper(btrim(coalesce(p_payload->>'package_type', '')));
  r        jsonb := case when jsonb_typeof(p_payload->'run') = 'object' then p_payload->'run' else p_payload end;
  v_ticker text; v_key text; v_ds text; v_check text; v_prio text; v_sandbox boolean; v_run uuid; v_old record; v_prefix text;
  e jsonb; i jsonb; h jsonb; w jsonb; t jsonb;
  v_ev uuid; v_ekey text; v_hk text; v_stmt text; v_dir text; n int;
  v_ids text[]; v_reg jsonb; v_rev text[]; v_tv numeric; v_to text; v_parent record; v_gated boolean;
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
  if r ? 'cutoff' and r->>'cutoff' is not null and intel_cutoff_date(r->>'cutoff') is null then raise exception 'intel: invalid_cutoff %', r->>'cutoff'; end if;
  if v_type = 'THESIS' and p_payload ? 'watch' then raise exception 'intel: thesis_uses_watchlist_not_watch'; end if;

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
      (select template from intel_profiles where ticker = v_ticker), intel_cutoff_date(r->>'cutoff'), intel_date(coalesce(r->>'packaged_on', p_payload->>'packaged_on')),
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
        'watch', coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'watchlist') = 'array' then p_payload->'watchlist' end), 0)
               + coalesce(jsonb_array_length(case when jsonb_typeof(p_payload->'watch_updates') = 'array' then p_payload->'watch_updates' end), 0)),
      p_actor)
  returning run_id into v_run;
  -- 13d: lưu nguyên run.cutoff; nếu có giờ thì lưu thêm thời điểm (ngày dữ liệu = ngày giờ Việt Nam).
  update intel_runs set cutoff_raw = r->>'cutoff', cutoff_at = intel_cutoff_at(r->>'cutoff') where run_id = v_run;

  -- Sự kiện (khóa toàn cục, thêm tiền tố mã nếu thiếu; gói sandbox thêm SANDBOX-).
  for e in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'events') = 'array' then p_payload->'events' else '[]' end) loop
    v_ekey := btrim(coalesce(e->>'event_key', ''));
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

  -- Tác động: mỗi dòng gắn một sự kiện (event_key) và một giả thuyết (hyp_key).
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
      i->>'counterevidence', nullif(i->>'metric_id', ''));
  end loop;

  -- THESIS: luận điểm.
  n := 0;
  for h in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'hypotheses') = 'array' then p_payload->'hypotheses' else '[]' end) loop
    n := n + 1;
    v_hk := nullif(btrim(coalesce(h->>'hyp_key', '')), '');
    if v_hk is null then raise exception 'intel: hypothesis_without_hyp_key'; end if;
    insert into intel_hypotheses(run_id, ticker, hyp_key, statement, status, mechanism, invalidation, evidence_refs, evidence_needed, evidence_note, update_kind, sort)
    values (v_run, v_ticker, v_hk, coalesce(h->>'statement', '(không có nội dung)'), h->>'status', h->>'mechanism', h->'invalidation',
      intel_text_array(h->'evidence_refs'), h->'evidence_needed', h->>'evidence_note', 'THESIS', n);
  end loop;
  -- DAILY: cập nhật trạng thái giả thuyết (reason); nội dung lấy từ THESIS gần nhất cùng mã và cùng làn.
  for h in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'hypothesis_updates') = 'array' then p_payload->'hypothesis_updates' else '[]' end) loop
    n := n + 1;
    v_hk := nullif(btrim(coalesce(h->>'hyp_key', '')), '');
    if v_hk is null then raise exception 'intel: hypothesis_update_without_hyp_key'; end if;
    select x.statement into v_stmt from intel_hypotheses x join intel_runs rr on rr.run_id = x.run_id
      where x.ticker = v_ticker and x.hyp_key = v_hk and x.update_kind = 'THESIS' and rr.sandbox = v_sandbox
        and (v_sandbox or rr.baseline_state = 'active') order by rr.created_at desc limit 1;
    insert into intel_hypotheses(run_id, ticker, hyp_key, statement, status, reason, update_kind, sort)
    values (v_run, v_ticker, v_hk, coalesce(v_stmt, '(cập nhật trạng thái; chưa có luận điểm gốc)'), h->>'status', h->>'reason', 'UPDATE', n)
    on conflict (run_id, hyp_key) do update set status = excluded.status, reason = excluded.reason;
  end loop;

  -- THESIS: watchlist. operator / value dạng chữ lưu nguyên trong comparison, đánh dấu cần người xét.
  n := 0;
  for w in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'watchlist') = 'array' then p_payload->'watchlist' else '[]' end) loop
    n := n + 1;
    if nullif(btrim(coalesce(w->>'watch_key', '')), '') is null then raise exception 'intel: watchlist_item_without_watch_key'; end if;
    v_ids := array_remove(array[nullif(w->>'metric_id', '')], null) || intel_text_array(w->'metric_ids') || intel_text_array(w->'input_metric_ids')
          || coalesce((select array_agg(x->>'metric_id') from jsonb_array_elements(case when jsonb_typeof(w->'comparison'->'tests') = 'array' then w->'comparison'->'tests' else '[]' end) x
                       where coalesce(x->>'metric_id', '') <> ''), '{}');
    v_reg := intel_metric_status(v_ids);
    v_rev := intel_comparison_review(w->'comparison');
    if exists (select 1 from jsonb_each_text(v_reg) kv where kv.value <> 'active') then
      v_rev := v_rev || ('mã chỉ tiêu chưa active trong Registry: ' || (select string_agg(kv.key || '=' || kv.value, ', ') from jsonb_each_text(v_reg) kv where kv.value <> 'active'));
    end if;
    -- Ngưỡng một phép so số đơn giản thì điền threshold_value / threshold_op để xem nhanh; còn lại chỉ nằm trong comparison.
    v_tv := null; v_to := null;
    if upper(coalesce(w->'comparison'->>'logic', '')) = 'SINGLE' and jsonb_typeof(w->'comparison'->'tests') = 'array' and jsonb_array_length(w->'comparison'->'tests') = 1 then
      t := w->'comparison'->'tests'->0;
      if jsonb_typeof(t->'value') = 'number' and t->>'operator' in ('>', '>=', '<', '<=', '=') then v_tv := (t->>'value')::numeric; v_to := t->>'operator'; end if;
    end if;
    insert into intel_watch(run_id, ticker, metric, watch_key, hyp_key, origin, metric_id, metric_ids, input_metric_ids, comparison, threshold_value, threshold_op,
        period, review_date, review_date_origin, required_evidence, action, source_refs, full_path, full_original, needs_review, review_reasons, registry_status, sort)
    values (v_run, v_ticker, coalesce(w->>'metric', w->>'metric_id', w->>'watch_key'), w->>'watch_key', nullif(w->>'hyp_key', ''),
      case when upper(coalesce(w->>'origin', '')) in ('FULL', 'PROPOSED') then upper(w->>'origin') end,
      nullif(w->>'metric_id', ''), intel_text_array(w->'metric_ids'), intel_text_array(w->'input_metric_ids'), w->'comparison', v_tv, v_to,
      w->>'period', intel_date(w->>'review_date'), w->>'review_date_origin', w->>'evidence_required', w->>'action', intel_text_array(w->'source_refs'),
      w->>'full_path', w->'full_original', coalesce(array_length(v_rev, 1), 0) > 0, v_rev, v_reg, n);
  end loop;

  -- DAILY: giá trị mới theo watch_key. Website không tự tính breached; chỉ ghi giá trị ChatGPT gửi.
  for w in select * from jsonb_array_elements(case when jsonb_typeof(p_payload->'watch_updates') = 'array' then p_payload->'watch_updates' else '[]' end) loop
    n := n + 1;
    if nullif(btrim(coalesce(w->>'watch_key', '')), '') is null then raise exception 'intel: watch_update_without_watch_key'; end if;
    -- Luôn ra đúng một dòng (giá trị null khi watch_key chưa có trong THESIS nào).
    select p.metric, p.metric_id, p.hyp_key, p.registry_status into v_parent
      from (select 1) one left join lateral (
        select x.metric, x.metric_id, x.hyp_key, x.registry_status from intel_watch x join intel_runs rr on rr.run_id = x.run_id
        where x.ticker = v_ticker and x.watch_key = w->>'watch_key' and rr.package_type = 'THESIS' and rr.sandbox = v_sandbox
          and (v_sandbox or rr.baseline_state = 'active')
        order by rr.created_at desc limit 1) p on true;
    -- Trạng thái Registry: mọi mã chỉ tiêu của ngưỡng gốc (kể cả trong comparison.tests) cộng mã gửi kèm, đọc lại tại lúc nhận.
    v_ids := array_remove(array[nullif(w->>'metric_id', ''), nullif(v_parent.metric_id, '')], null)
          || coalesce((select array_agg(k) from jsonb_object_keys(coalesce(v_parent.registry_status, '{}'::jsonb)) k), '{}');
    v_reg := intel_metric_status(v_ids);
    v_gated := exists (select 1 from jsonb_each_text(v_reg) kv where kv.value <> 'active');
    insert into intel_watch(run_id, ticker, metric, watch_key, hyp_key, metric_id, observed_value, period, breached, breached_basis, status, registry_status,
        needs_review, review_reasons, sort)
    values (v_run, v_ticker, coalesce(v_parent.metric, w->>'metric_id', w->>'watch_key'), w->>'watch_key', v_parent.hyp_key,
      coalesce(nullif(w->>'metric_id', ''), v_parent.metric_id),
      case when jsonb_typeof(w->'value') = 'number' then (w->>'value')::numeric end,
      w->>'period',
      case when jsonb_typeof(w->'breached') = 'boolean' then (w->>'breached')::boolean end,
      case when jsonb_typeof(w->'breached') <> 'boolean' or w->'breached' is null then 'not_sent'
           when v_gated then 'research_sent_metric_not_active' else 'research_sent' end,
      case w->>'breached' when 'true' then 'breached' when 'false' then 'ok' end,
      v_reg,
      v_parent.metric is null or (jsonb_typeof(w->'value') not in ('number', 'null') and w ? 'value'),
      array_remove(array[
        case when v_parent.metric is null then 'watch_key không có trong THESIS gần nhất' end,
        case when w ? 'value' and jsonb_typeof(w->'value') not in ('number', 'null') then 'value dạng chữ: ' || (w->>'value') end,
        case when v_gated then 'mã chỉ tiêu chưa active: website không tự tính breached, chỉ ghi giá trị Research gửi' end], null),
      n);
  end loop;

  insert into intel_audit(run_id, ticker, action, actor, detail)
    values (v_run, v_ticker, 'ingest_v2', p_actor, jsonb_build_object('package_type', v_type, 'source', p_source, 'sha256', p_sha, 'sandbox', v_sandbox, 'run_key', v_key, 'frame', '13d'));
  return v_run;
end $$;
revoke all on function invstock.intel_ingest_v2(jsonb, text, text, text, jsonb, text, uuid, boolean) from public, anon, authenticated;
grant execute on function invstock.intel_ingest_v2(jsonb, text, text, text, jsonb, text, uuid, boolean) to service_role;

insert into invstock.intel_audit (action, actor, detail) values ('cutoff_iso_13d', null, jsonb_build_object(
  'reason', 'Lệnh 13d ngày 26/12/2026: run.cutoff nhận YYYY-MM-DD hoặc ISO 8601 có múi giờ; ngày dữ liệu theo giờ Việt Nam', 'executed_by', 'migration intel_09'));
