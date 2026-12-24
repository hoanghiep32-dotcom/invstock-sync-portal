// Ảnh chụp trạng thái nội bộ cho Research (2026-12-18).
//
// Mỗi lượt quét, lib-intel-drive dựng SITE_STATUS_latest.json và ghi vào Cloud 2 / 04_SYNC_REPORTS.
// Chỉ ghi khi nội dung đổi (so content_sha256 lưu trong appProperties của file trên Drive), nên
// generated_at = lúc trạng thái đổi lần cuối.
//
// Có: danh mục mã (profile_id = invstock.securities.id), bản research + công bố, manifest, Note,
//     Bài đọc, Bài viết (nháp, hẹn giờ, lỗi hẹn giờ, đã xuất bản, đã gỡ), gói Intelligence, lô Registry.
// Không có: toàn văn (body_md, brief/detail, payload), email, id người dùng, danh sách thành viên,
//           token, lời duyệt / ghi chú duyệt nội bộ, link Drive Cloud 1.

export const SITE_STATUS_FILE = "SITE_STATUS_latest.json";
export const SITE_STATUS_KIND = "INVSTOCK_SITE_STATUS";
export const SITE_STATUS_VERSION = "0.3";

type Row = Record<string, any>;

async function rows(db: any, table: string, cols: string, order: string, limit = 2000): Promise<Row[]> {
  const { data, error } = await db.from(table).select(cols).order(order, { ascending: true }).limit(limit);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data ?? [];
}

const pick = (r: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));

function articleState(a: Row): string {
  if (a.status === "draft" && a.scheduled_at) return "scheduled";
  return a.status ?? "unknown";
}

function narrativeState(n: Row): string {
  if (n.status === "draft" && n.schedule_error) return "schedule_failed";
  if (n.status === "draft" && n.scheduled_at) return "scheduled";
  return n.status ?? "unknown";
}

function tally(list: { state: string }[]) {
  const out: Record<string, number> = {};
  for (const x of list) out[x.state] = (out[x.state] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** Dựng nội dung (không có generated_at) theo thứ tự cố định, để cùng dữ liệu cho cùng chuỗi JSON. */
export async function buildSiteStatus(db: any, cloud2?: unknown) {
  const [secs, records, pubs, manifests, notes, narrs, arts, runs, stages, exportsRows] = await Promise.all([
    rows(db, "securities", "id,ticker,exchange,company_name,sector,industry,icb_code,currency,is_active,created_at", "ticker"),
    rows(db, "lib_records", "record_id,record_type,ticker,exchange,revision,parent_id,as_of,cutoff,schema_version,sha256,approved_at,created_at", "created_at"),
    rows(db, "lib_record_publications", "record_id,lineage_key,role,visibility,first_published_at,became_current_at,superseded_at,withdrawn_at", "record_id"),
    rows(db, "lib_manifests", "manifest_id,record_id,profile_id,manifest_sha256,contract_version,created_at", "created_at"),
    rows(db, "lib_notes", "note_version_id,note_id,note_version,profile_id,topic,title,status,requested_visibility,base_record_id,as_of,cutoff,sha256,reviewed_at,created_at", "created_at"),
    rows(db, "lib_narratives", "narrative_id,target_type,target_id,record_id,note_version_id,ticker,exchange,version,parent_narrative_id,title,source_filename,cutoff,edited_on,visibility,status,body_sha256,uploaded_at,updated_at,published_at,scheduled_at,schedule_error,schedule_failed_at,withdrawn_at", "uploaded_at"),
    rows(db, "lib_articles", "article_id,slug,title,kind,visibility,status,categories,tickers,words,body_sha256,uploaded_at,updated_at,published_at,first_published_at,scheduled_at,unpublished_at", "uploaded_at"),
    rows(db, "intel_runs", "run_id,ticker,run_key,source,package_kind,package_type,sandbox,cutoff,packaged_on,data_status,check_status,priority,material_change,package_sha256,state,approved_sha256,approved_at,hold_until,published_at,auto_published,closed_at,close_reason,created_at", "created_at"),
    rows(db, "lib_registry_stage_packages", "package_id,delivery_key,kind,ticker,zip_name,zip_sha256,manifest_sha256,counts,receipt_key,replays,created_at,last_seen_at", "package_id"),
    rows(db, "lib_registry_exports", "version,sha256,file_name,approval_status,approved_at,effective_at,drive_file_id", "version"),
  ]);

  // Lệnh 13b: gói DAILY nào chưa đến sau giờ dự kiến + thời gian chờ (không chạy bù).
  const dm = await db.rpc("intel_daily_missing");
  const dailyPackages = dm.error ? { error: dm.error.message } : dm.data;
  const tickerOf = new Map(secs.map((s) => [s.id, s.ticker]));
  const pubOf = new Map<string, Row[]>();
  for (const p of pubs) pubOf.set(p.record_id, [...(pubOf.get(p.record_id) ?? []), p]);
  const manOf = new Map<string, Row[]>();
  for (const m of manifests) manOf.set(m.record_id, [...(manOf.get(m.record_id) ?? []), m]);

  const recordsOut: (Row & { state: string })[] = records.map((r) => {
    const ps = pubOf.get(r.record_id) ?? [];
    const live = ps.find((p) => !p.withdrawn_at && !p.superseded_at);
    const state = live ? "published" : ps.some((p) => p.withdrawn_at) ? "withdrawn" : ps.some((p) => p.superseded_at) ? "superseded" : "uploaded";
    const ms = manOf.get(r.record_id) ?? [];
    return {
      ...pick(r, ["record_id", "record_type", "ticker", "exchange", "revision", "parent_id", "as_of", "cutoff", "schema_version", "sha256", "approved_at", "created_at"]),
      state,
      publications: ps.map((p) => pick(p, ["lineage_key", "role", "visibility", "first_published_at", "became_current_at", "superseded_at", "withdrawn_at"])),
      manifests: ms.map((m) => pick(m, ["manifest_id", "manifest_sha256", "contract_version", "created_at"])),
    };
  });

  const securities = secs.map((s) => {
    const own = recordsOut.filter((r) => r.ticker === s.ticker && r.exchange === s.exchange);
    return {
      ticker: s.ticker, exchange: s.exchange, profile_id: s.id,
      ...pick(s, ["company_name", "sector", "industry", "icb_code", "currency", "is_active", "created_at"]),
      records: own.length,
      published_record_ids: own.filter((r) => r.state === "published").map((r) => r.record_id),
      has_manifest: own.some((r) => r.manifests.length > 0),
    };
  });

  const notesOut = notes.map((n) => ({
    ticker: tickerOf.get(n.profile_id) ?? null, profile_id: n.profile_id,
    ...pick(n, ["note_version_id", "note_id", "note_version", "topic", "title", "requested_visibility", "base_record_id", "as_of", "cutoff", "sha256", "reviewed_at", "created_at"]),
    state: n.status ?? "unknown",
  }));

  const narrativesOut = narrs.map((n) => ({
    ...pick(n, ["narrative_id", "ticker", "exchange", "target_type", "target_id", "record_id", "note_version_id", "version", "parent_narrative_id", "title", "source_filename", "cutoff", "edited_on", "visibility", "body_sha256", "uploaded_at", "updated_at", "published_at", "scheduled_at", "schedule_error", "schedule_failed_at", "withdrawn_at"]),
    state: narrativeState(n),
  }));

  const articlesOut = arts.map((a) => ({
    ...pick(a, ["article_id", "slug", "title", "kind", "visibility", "categories", "tickers", "words", "body_sha256", "uploaded_at", "updated_at", "published_at", "first_published_at", "scheduled_at", "unpublished_at"]),
    state: articleState(a),
  }));

  const runsOut = runs.map((r) => ({
    ...pick(r, ["run_id", "ticker", "run_key", "source", "package_kind", "package_type", "sandbox", "cutoff", "packaged_on", "data_status", "check_status", "priority", "material_change", "package_sha256", "approved_sha256", "approved_at", "hold_until", "published_at", "auto_published", "closed_at", "close_reason", "created_at"]),
    state: r.state ?? "unknown",
  }));

  const stagesOut = stages.slice(-50).map((p) => pick(p, ["package_id", "delivery_key", "kind", "ticker", "zip_name", "zip_sha256", "manifest_sha256", "counts", "receipt_key", "replays", "created_at", "last_seen_at"]));
  const exportsOut = exportsRows.map((x) => ({ ...pick(x, ["version", "sha256", "file_name", "approval_status", "approved_at", "effective_at"]), uploaded_to_cloud2: Boolean(x.drive_file_id) }));

  return {
    kind: SITE_STATUS_KIND,
    version: SITE_STATUS_VERSION,
    note: "Read-only snapshot for Research. No full text, no user data. profile_id = invstock.securities.id. Times are UTC. Location since 2026-12-22: 04_SYNC_REPORTS (same file ID).",
    states: {
      record: "uploaded | published | superseded | withdrawn",
      narrative: "draft | scheduled | schedule_failed | published | superseded | withdrawn",
      article: "draft | scheduled | published | unpublished",
      cloud2_package: "moved (to 00_DATA_INTERFACE/_DA_NHAN) | kept (reason given)",
      intel_run: "received | approved | published | withdrawn | rejected | superseded",
    },
    summary: {
      securities: securities.length,
      records: tally(recordsOut),
      notes: tally(notesOut),
      narratives: tally(narrativesOut),
      articles: tally(articlesOut),
      intel_runs: tally(runsOut),
      registry_stage_packages: stages.length,
    },
    securities,
    records: recordsOut,
    notes: notesOut,
    narratives: narrativesOut,
    articles: articlesOut,
    intel_runs: runsOut,
    cloud2_packages: cloud2 ?? [],
    intel_daily_packages: dailyPackages,
    registry: { exports: exportsOut, stage_packages_recent: stagesOut },
  };
}
