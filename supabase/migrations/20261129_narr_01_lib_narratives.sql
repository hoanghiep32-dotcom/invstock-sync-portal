-- InvStock — Research Narrative First (đề xuất 2026-11-29; tài liệu 14 bản PROPOSED).
-- Bài đọc (Narrative) là file Markdown biên tập, gắn với ĐÚNG một snapshot (record_id + SHA-256)
-- hoặc một Note Version (note_version_id + SHA-256). Bài đọc nằm NGOÀI payload:
--   * Không sửa lib_records / lib_notes / lib_publications / lib_record_publications / lib_note_publications.
--   * Không đổi schema 02/07, Contract 0.1.0, validator hay dữ liệu canonical.
-- Chỉ THÊM: 1 bảng (lib_narratives) + 2 trigger bảo vệ. Chạy trong 1 transaction.
--
-- Nguyên tắc:
--   * Nội dung (body_md + body_sha256 + đích gắn) bất biến sau khi tải lên. Sửa bài = tải phiên bản mới.
--   * Mỗi đích có tối đa 1 bài đọc đang xuất bản; bản cũ chuyển 'superseded'.
--   * Phạm vi hiển thị của bài đọc không rộng hơn đích (Edge Function kiểm tra khi xuất bản VÀ mỗi lần đọc).
--   * Bản nháp được xóa; bản đã từng xuất bản thì không xóa, chỉ thu hồi.
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-narratives) đọc/ghi.

begin;

create table invstock.lib_narratives (
  narrative_id      uuid primary key default gen_random_uuid(),
  target_type       text not null check (target_type in ('record','note_version')),
  target_id         uuid not null,
  target_sha256     text not null check (target_sha256 ~ '^[0-9a-f]{64}$'),
  record_id         uuid references invstock.lib_records(record_id),
  note_version_id   uuid references invstock.lib_notes(note_version_id),
  ticker            text not null,
  exchange          text not null,
  version           integer not null check (version >= 1),
  parent_narrative_id uuid references invstock.lib_narratives(narrative_id),
  title             text not null check (length(btrim(title)) > 0),
  subtitle          text,
  body_md           text not null check (length(body_md) between 200 and 400000),
  body_sha256       text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  source_filename   text,
  cutoff            date,
  edited_on         date,
  visibility        text not null check (visibility in ('members','public')),
  status            text not null default 'draft' check (status in ('draft','published','superseded','withdrawn')),
  consistency       jsonb not null default '[]'::jsonb,
  review_checklist  jsonb not null default '{}'::jsonb,
  review_note       text,
  uploaded_by       uuid,
  uploaded_at       timestamptz not null default now(),
  published_by      uuid,
  published_at      timestamptz,
  approval_text     text,
  withdrawn_by      uuid,
  withdrawn_at      timestamptz,
  withdraw_reason   text,
  updated_at        timestamptz not null default now(),
  constraint lib_narratives_target_ref check (
    (target_type = 'record' and record_id = target_id and note_version_id is null) or
    (target_type = 'note_version' and note_version_id = target_id and record_id is null)),
  constraint lib_narratives_version_unique unique (target_type, target_id, version),
  constraint lib_narratives_body_unique unique (target_type, target_id, body_sha256),
  constraint lib_narratives_published_fields check (status = 'draft' or (published_at is not null and approval_text is not null))
);
create unique index lib_narratives_one_published on invstock.lib_narratives (target_type, target_id) where status = 'published';
create index lib_narratives_ticker on invstock.lib_narratives (ticker, exchange, status);

-- Nội dung và đích gắn không được sửa; trạng thái chỉ đi theo một chiều.
create function invstock_private.lib_narratives_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'IMMUTABLE: chỉ xóa được bài đọc nháp (status=%)', old.status using errcode = 'P0001';
    end if;
    return old;
  end if;
  if new.narrative_id is distinct from old.narrative_id or new.target_type is distinct from old.target_type
     or new.target_id is distinct from old.target_id or new.target_sha256 is distinct from old.target_sha256
     or new.record_id is distinct from old.record_id or new.note_version_id is distinct from old.note_version_id
     or new.ticker is distinct from old.ticker or new.exchange is distinct from old.exchange
     or new.version is distinct from old.version or new.parent_narrative_id is distinct from old.parent_narrative_id
     or new.title is distinct from old.title or new.subtitle is distinct from old.subtitle
     or new.body_md is distinct from old.body_md or new.body_sha256 is distinct from old.body_sha256
     or new.uploaded_by is distinct from old.uploaded_by or new.uploaded_at is distinct from old.uploaded_at then
    raise exception 'IMMUTABLE: nội dung bài đọc không sửa được; hãy tải phiên bản mới' using errcode = 'P0001';
  end if;
  if not ((old.status = new.status)
       or (old.status = 'draft' and new.status = 'published')
       or (old.status = 'published' and new.status in ('superseded','withdrawn'))
       or (old.status = 'superseded' and new.status = 'withdrawn')) then
    raise exception 'Chuyển trạng thái không hợp lệ: % → %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and (new.visibility is distinct from old.visibility or new.approval_text is distinct from old.approval_text
     or new.published_at is distinct from old.published_at or new.published_by is distinct from old.published_by) then
    raise exception 'IMMUTABLE: thông tin xuất bản đã chốt' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger lib_narratives_guard before update or delete on invstock.lib_narratives
  for each row execute function invstock_private.lib_narratives_guard();

alter table invstock.lib_narratives enable row level security;
revoke all on invstock.lib_narratives from public, anon, authenticated;
grant select, insert, update, delete on invstock.lib_narratives to service_role;

-- Xuất bản trong MỘT transaction: bản đang xuất bản của cùng đích → superseded, bản nháp → published.
-- Edge Function đã kiểm tra đích, hash, phạm vi; hàm này kiểm tra lại các ràng buộc then chốt.
create function invstock.lib_narrative_publish(
  p_narrative_id uuid, p_expected_sha256 text, p_approval_text text, p_actor uuid,
  p_checklist jsonb, p_review_note text, p_consistency jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare
  n invstock.lib_narratives;
  prev uuid;
begin
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.status <> 'draft' then raise exception 'narrative_not_draft: %', n.status using errcode = 'P0001'; end if;
  if n.body_sha256 <> p_expected_sha256 then raise exception 'narrative_hash_mismatch' using errcode = 'P0001'; end if;
  if right(n.body_sha256, 8) <> right(coalesce(p_approval_text, ''), 8) then
    raise exception 'approval_must_end_with_hash8' using errcode = 'P0001';
  end if;
  if n.target_type = 'record' and not exists (select 1 from invstock.lib_records r where r.record_id = n.target_id and r.sha256 = n.target_sha256) then
    raise exception 'target_hash_mismatch' using errcode = 'P0001';
  end if;
  if n.target_type = 'note_version' and not exists (select 1 from invstock.lib_notes x where x.note_version_id = n.target_id and x.sha256 = n.target_sha256) then
    raise exception 'target_hash_mismatch' using errcode = 'P0001';
  end if;
  update invstock.lib_narratives set status = 'superseded'
    where target_type = n.target_type and target_id = n.target_id and status = 'published'
    returning narrative_id into prev;
  update invstock.lib_narratives set status = 'published', published_by = p_actor, published_at = now(),
    approval_text = p_approval_text, review_checklist = coalesce(p_checklist, '{}'::jsonb), review_note = p_review_note,
    consistency = coalesce(p_consistency, consistency)
    where narrative_id = n.narrative_id;
  return jsonb_build_object('narrative_id', n.narrative_id, 'superseded', prev, 'body_sha256', n.body_sha256);
end $$;
revoke all on function invstock.lib_narrative_publish(uuid, text, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_publish(uuid, text, text, uuid, jsonb, text, jsonb) to service_role;

commit;

-- Kiểm tra sau khi chạy (chỉ đọc):
-- select count(*) from invstock.lib_narratives;   -- 0
-- select tgname from pg_trigger where tgrelid = 'invstock.lib_narratives'::regclass and not tgisinternal;  -- lib_narratives_guard
