-- InvStock — Bản tiếng Anh (2026-12-03): bản dịch của Bài viết (lib_articles) và Bài đọc (lib_narratives).
-- Chỉ THÊM: 2 bảng + 2 trigger + 3 hàm. Không đụng Framework, schema 02/07, Contract 0.1.0, validator,
-- payload/snapshot, Note hay bảng bài viết/bài đọc. Bản dịch KHÔNG tạo Library Revision hay Research Operation.
--
-- Nguyên tắc:
--   * Tiếng Việt là bản gốc có thẩm quyền. Bản dịch ghi lại SHA-256 thân bài gốc lúc dịch (source_sha256).
--   * Bản dịch chỉ hiện cho người đọc khi source_sha256 = hash hiện tại của bản gốc và bản gốc đang xuất bản.
--     Bản gốc đổi → bản dịch "lỗi thời", tự ẩn khỏi trang công khai cho tới khi dịch lại và duyệt lại.
--   * Phạm vi hiển thị lấy theo bản gốc (Edge Function kiểm tra mỗi lần đọc): bản dịch không mở rộng phạm vi.
--   * Không bao giờ tự xuất bản: bản nháp (do Claude hoặc admin) → admin duyệt → published.
--   * Mỗi nguồn + ngôn ngữ: tối đa 1 bản nháp và 1 bản đang xuất bản. Nội dung bản đã xuất bản không sửa được;
--     sửa = tạo bản nháp mới, xuất bản bản nháp thì bản cũ thành 'superseded'.
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-translations) và chủ CSDL (luồng dịch theo yêu cầu) ghi.

begin;

create table invstock.lib_translations (
  translation_id   uuid primary key default gen_random_uuid(),
  source_type      text not null check (source_type in ('article','narrative')),
  article_id       uuid references invstock.lib_articles(article_id) on delete cascade,
  narrative_id     uuid references invstock.lib_narratives(narrative_id) on delete cascade,
  source_id        uuid generated always as (coalesce(article_id, narrative_id)) stored,
  source_sha256    text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),   -- body_sha256 của bản gốc lúc dịch
  source_title     text not null,
  lang             text not null default 'en' check (lang ~ '^[a-z]{2}$' and lang <> 'vi'),
  version          integer not null check (version >= 1),
  title            text not null check (length(btrim(title)) > 0),
  excerpt          text,
  body_md          text not null check (length(body_md) between 1 and 600000),
  body_sha256      text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  status           text not null default 'draft' check (status in ('draft','published','superseded','unpublished')),
  translator       text,                     -- 'claude' | 'admin' | tên người dịch
  note             text,                     -- ghi chú cho người duyệt (thuật ngữ còn phân vân…)
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  published_by     uuid,
  published_at     timestamptz,
  unpublished_at   timestamptz,
  unpublish_reason text,
  constraint lib_translations_source_ref check (
    (source_type = 'article' and article_id is not null and narrative_id is null) or
    (source_type = 'narrative' and narrative_id is not null and article_id is null)),
  constraint lib_translations_version_unique unique (source_type, source_id, lang, version),
  constraint lib_translations_published_fields check (status = 'draft' or published_at is not null)
);
create unique index lib_translations_one_published on invstock.lib_translations (source_type, source_id, lang) where status = 'published';
create unique index lib_translations_one_draft on invstock.lib_translations (source_type, source_id, lang) where status = 'draft';
create index lib_translations_status on invstock.lib_translations (lang, status);

create table invstock.lib_translation_revisions (
  revision_id    bigint generated always as identity primary key,
  translation_id uuid not null references invstock.lib_translations(translation_id) on delete cascade,
  title          text not null,
  excerpt        text,
  body_md        text not null,
  body_sha256    text not null,
  source_sha256  text not null,
  saved_by       uuid,
  translator     text,
  saved_at       timestamptz not null default now()
);
create index lib_translation_revisions_t on invstock.lib_translation_revisions (translation_id, saved_at desc);

-- Bản đã xuất bản: nội dung và nguồn khóa; trạng thái chỉ đi: draft→published, published→superseded|unpublished,
-- unpublished→published (đăng lại) hoặc superseded. Chỉ xóa được bản nháp (trừ khi xóa theo bản gốc).
-- Kiểm tra ở BEFORE; ghi lịch sử ở AFTER (cần translation_id đã tồn tại).
create function invstock_private.lib_translations_check() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and pg_trigger_depth() = 1 then
      raise exception 'translation_not_draft_cannot_delete' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.source_type is distinct from old.source_type or new.article_id is distinct from old.article_id
       or new.narrative_id is distinct from old.narrative_id or new.lang is distinct from old.lang or new.version is distinct from old.version then
      raise exception 'IMMUTABLE: nguồn của bản dịch không đổi được' using errcode = 'P0001';
    end if;
    if old.status <> 'draft' and (new.title is distinct from old.title or new.excerpt is distinct from old.excerpt
       or new.body_md is distinct from old.body_md or new.body_sha256 is distinct from old.body_sha256
       or new.source_sha256 is distinct from old.source_sha256) then
      raise exception 'IMMUTABLE: bản dịch đã xuất bản không sửa được; hãy tạo bản nháp mới' using errcode = 'P0001';
    end if;
    if not ((old.status = new.status)
         or (old.status = 'draft' and new.status = 'published')
         or (old.status = 'published' and new.status in ('superseded','unpublished'))
         or (old.status = 'unpublished' and new.status in ('published','superseded'))) then
      raise exception 'Chuyển trạng thái bản dịch không hợp lệ: % → %', old.status, new.status using errcode = 'P0001';
    end if;
    new.updated_at := now();
  end if;
  if new.body_sha256 <> encode(sha256(convert_to(new.body_md, 'UTF8')), 'hex') then
    raise exception 'translation_body_hash_mismatch' using errcode = 'P0001';
  end if;
  return new;
end $$;
create function invstock_private.lib_translations_history() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'INSERT' or new.body_sha256 is distinct from old.body_sha256 or new.title is distinct from old.title
     or new.excerpt is distinct from old.excerpt or new.source_sha256 is distinct from old.source_sha256 then
    insert into invstock.lib_translation_revisions (translation_id, title, excerpt, body_md, body_sha256, source_sha256, saved_by, translator)
    values (new.translation_id, new.title, new.excerpt, new.body_md, new.body_sha256, new.source_sha256, coalesce(new.updated_by, new.created_by), new.translator);
  end if;
  return null;
end $$;
create trigger lib_translations_check before insert or update or delete on invstock.lib_translations
  for each row execute function invstock_private.lib_translations_check();
create trigger lib_translations_history after insert or update on invstock.lib_translations
  for each row execute function invstock_private.lib_translations_history();

-- Nguồn hiện tại: { source_id, sha256, title, status } của bài viết (theo slug hoặc article_id) hoặc bài đọc (narrative_id).
create function invstock.lib_translation_source(p_source_type text, p_source text)
returns jsonb language plpgsql stable set search_path to '' as $$
declare r record;
begin
  if p_source_type = 'article' then
    select a.article_id as id, a.body_sha256 as sha, a.title, a.status into r from invstock.lib_articles a
      where a.slug = lower(btrim(p_source)) or a.article_id::text = lower(btrim(p_source));
  elsif p_source_type = 'narrative' then
    select n.narrative_id as id, n.body_sha256 as sha, n.title, n.status into r from invstock.lib_narratives n
      where n.narrative_id::text = lower(btrim(p_source));
  else
    raise exception 'source_type_invalid' using errcode = 'P0001';
  end if;
  if r.id is null then return null; end if;
  return jsonb_build_object('source_id', r.id, 'sha256', r.sha, 'title', r.title, 'status', r.status);
end $$;

-- Lưu BẢN NHÁP bản dịch (không bao giờ xuất bản). Dùng cho cả luồng dịch theo yêu cầu (gọi trực tiếp bằng SQL)
-- và Edge Function (admin sửa). Đã có bản nháp → cập nhật bản nháp đó; chưa có → tạo phiên bản mới.
--   p_rebase = true  : bản dịch này làm theo bản gốc HIỆN TẠI (ghi source_sha256 = hash hiện tại). Dùng khi vừa dịch xong.
--   p_rebase = false : giữ source_sha256 cũ của bản nháp / bản đang xuất bản (admin chỉ sửa câu chữ).
create function invstock.lib_translation_save_draft(
  p_source_type text, p_source text, p_title text, p_excerpt text, p_body_md text,
  p_translator text default 'claude', p_note text default null, p_actor uuid default null,
  p_rebase boolean default true, p_lang text default 'en')
returns jsonb language plpgsql set search_path to '' as $$
declare
  src jsonb;
  sid uuid;
  body text := replace(replace(coalesce(p_body_md, ''), E'\r\n', E'\n'), E'\r', E'\n');
  hash text;
  d invstock.lib_translations;
  pub invstock.lib_translations;
  base_sha text;
  v integer;
  out_id uuid;
begin
  src := invstock.lib_translation_source(p_source_type, p_source);
  if src is null then raise exception 'source_not_found' using errcode = 'P0002'; end if;
  if length(btrim(coalesce(p_title, ''))) = 0 then raise exception 'title_required' using errcode = 'P0001'; end if;
  if length(btrim(body)) = 0 then raise exception 'body_required' using errcode = 'P0001'; end if;
  sid := (src->>'source_id')::uuid;
  hash := encode(sha256(convert_to(body, 'UTF8')), 'hex');
  select * into d from invstock.lib_translations t where t.source_type = p_source_type and t.source_id = sid and t.lang = p_lang and t.status = 'draft' for update;
  select * into pub from invstock.lib_translations t where t.source_type = p_source_type and t.source_id = sid and t.lang = p_lang and t.status in ('published','unpublished')
    order by (t.status = 'published') desc, t.version desc limit 1;
  base_sha := case when p_rebase then src->>'sha256' else coalesce(d.source_sha256, pub.source_sha256, src->>'sha256') end;
  if d.translation_id is not null then
    update invstock.lib_translations set title = btrim(p_title), excerpt = nullif(btrim(coalesce(p_excerpt, '')), ''), body_md = body, body_sha256 = hash,
      source_sha256 = base_sha, source_title = case when p_rebase then src->>'title' else source_title end,
      translator = coalesce(p_translator, translator), note = coalesce(p_note, note), updated_by = p_actor
      where translation_id = d.translation_id;
    out_id := d.translation_id;
  else
    select coalesce(max(t.version), 0) + 1 into v from invstock.lib_translations t where t.source_type = p_source_type and t.source_id = sid and t.lang = p_lang;
    insert into invstock.lib_translations (source_type, article_id, narrative_id, source_sha256, source_title, lang, version, title, excerpt, body_md, body_sha256,
      status, translator, note, created_by, updated_by)
    values (p_source_type, case when p_source_type = 'article' then sid end, case when p_source_type = 'narrative' then sid end,
      base_sha, case when p_rebase or pub.translation_id is null then src->>'title' else pub.source_title end, p_lang, v, btrim(p_title),
      nullif(btrim(coalesce(p_excerpt, '')), ''), body, hash, 'draft', p_translator, p_note, p_actor, p_actor)
    returning translation_id into out_id;
  end if;
  return jsonb_build_object('translation_id', out_id, 'status', 'draft', 'body_sha256', hash, 'source_sha256', base_sha,
    'source_current_sha256', src->>'sha256', 'fresh', base_sha = src->>'sha256', 'source_title', src->>'title');
end $$;

-- Xuất bản (hoặc đăng lại) một bản dịch trong MỘT transaction. Điều kiện: đúng hash thân bài, bản gốc đang xuất bản và
-- CHƯA đổi so với lúc dịch. Bản đang xuất bản của cùng nguồn + ngôn ngữ → superseded.
create function invstock.lib_translation_publish(p_translation_id uuid, p_expected_sha256 text, p_actor uuid)
returns jsonb language plpgsql set search_path to '' as $$
declare
  t invstock.lib_translations;
  cur_sha text;
  cur_status text;
  prev uuid;
begin
  select * into t from invstock.lib_translations where translation_id = p_translation_id for update;
  if not found then raise exception 'translation_not_found' using errcode = 'P0002'; end if;
  if t.status not in ('draft','unpublished') then raise exception 'translation_not_publishable: %', t.status using errcode = 'P0001'; end if;
  if t.body_sha256 <> p_expected_sha256 then raise exception 'translation_hash_mismatch' using errcode = 'P0001'; end if;
  if t.source_type = 'article' then
    select a.body_sha256, a.status into cur_sha, cur_status from invstock.lib_articles a where a.article_id = t.article_id;
  else
    select n.body_sha256, n.status into cur_sha, cur_status from invstock.lib_narratives n where n.narrative_id = t.narrative_id;
  end if;
  if cur_status is distinct from 'published' then raise exception 'source_not_published' using errcode = 'P0001'; end if;
  if cur_sha <> t.source_sha256 then raise exception 'source_changed_since_translation' using errcode = 'P0001'; end if;
  update invstock.lib_translations set status = 'superseded', updated_by = p_actor
    where source_type = t.source_type and source_id = t.source_id and lang = t.lang and status in ('published','unpublished') and translation_id <> t.translation_id
    returning translation_id into prev;
  update invstock.lib_translations set status = 'published', published_by = p_actor, published_at = now(), unpublished_at = null, unpublish_reason = null, updated_by = p_actor
    where translation_id = t.translation_id;
  return jsonb_build_object('translation_id', t.translation_id, 'status', 'published', 'superseded', prev);
end $$;

alter table invstock.lib_translations enable row level security;
alter table invstock.lib_translation_revisions enable row level security;
revoke all on invstock.lib_translations, invstock.lib_translation_revisions from public, anon, authenticated;
grant select, insert, update, delete on invstock.lib_translations, invstock.lib_translation_revisions to service_role;
grant usage on sequence invstock.lib_translation_revisions_revision_id_seq to service_role;
revoke all on function invstock.lib_translation_source(text, text) from public, anon, authenticated;
revoke all on function invstock.lib_translation_save_draft(text, text, text, text, text, text, text, uuid, boolean, text) from public, anon, authenticated;
revoke all on function invstock.lib_translation_publish(uuid, text, uuid) from public, anon, authenticated;
grant execute on function invstock.lib_translation_source(text, text) to service_role;
grant execute on function invstock.lib_translation_save_draft(text, text, text, text, text, text, text, uuid, boolean, text) to service_role;
grant execute on function invstock.lib_translation_publish(uuid, text, uuid) to service_role;

comment on table invstock.lib_translations is 'Bản dịch (tiếng Anh) của bài viết / bài đọc. Bản gốc tiếng Việt có thẩm quyền; chỉ hiện khi source_sha256 khớp bản gốc hiện tại. Chỉ Edge Function lib-translations đọc/ghi.';
comment on table invstock.lib_translation_revisions is 'Lịch sử mỗi lần lưu nội dung bản dịch.';
comment on function invstock.lib_translation_save_draft is 'Lưu bản nháp bản dịch (không xuất bản). Xem docs/ban-tieng-anh.md.';

commit;

-- Kiểm tra sau khi chạy:
-- select count(*) from invstock.lib_translations;   -- 0
