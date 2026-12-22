# SITE_STATUS_latest.json (v0.1, 2026-12-18)

Read-only snapshot of the website's internal status, written for Research.

- **Where:** Cloud 2 / `04_SYNC_REPORTS/SITE_STATUS_latest.json` (moved from `00_DATA_INTERFACE` on 2026-12-22, same file ID). There is one file, overwritten in place.
- **When:** the `lib-intel-drive` scanner runs every 10 minutes. It rewrites the file only when its content changes, so `generated_at` is the last time the status changed. `content_sha256` is the SHA-256 of the body without `generated_at` and `content_sha256`.
- **Times:** all times are UTC (ISO 8601).

## What is in the file

| Key | Content |
|---|---|
| `securities[]` | Every ticker in the database. Fields: `ticker`, `exchange`, `profile_id` (= `invstock.securities.id`, the id that manifests and Notes use), company, sector, industry, `icb_code`, record count, `published_record_ids`, `has_manifest`. |
| `records[]` | Research records (R1, R2, …). Fields: `record_id`, `revision`, `cutoff`, `sha256`, `state` (uploaded / published / superseded / withdrawn), publications, manifests (id + sha256). |
| `notes[]` | Note versions (chuyên đề / tác vụ) with `ticker`, `profile_id`, `topic`, `title`, `state`, `requested_visibility`, `sha256`. |
| `narratives[]` | Bài đọc. Fields: `state` (draft / scheduled / schedule_failed / published / superseded / withdrawn), `scheduled_at`, `schedule_error`, `published_at`, `withdrawn_at`, `visibility`, target (record or Note version), `body_sha256`. |
| `articles[]` | Bài viết. Fields: `state` (draft / scheduled / published / unpublished), `scheduled_at`, `published_at`, `slug`, `categories`, `tickers`, `body_sha256`. |
| `intel_runs[]` | Intelligence packages: `state`, `priority`, `sandbox`, `package_sha256`, `hold_until`, `close_reason`. |
| `cloud2_packages[]` | Since version 0.2 (2026-12-22). One row per manifest directly in `00_DATA_INTERFACE`: `state` (moved / kept), `files_total`, `files_accepted`, `files_without_accepted`, and `reason` when the package stays (no receipt, HELD, REJECTED, partial receipt). A package moves to `_DA_NHAN` only when every file in its manifest has an ACCEPTED receipt. |
| `registry` | Metric Registry exports (version, sha256, approval_status) and the 50 most recent `_SANDBOX` stage packages. |
| `summary` | Counts per state. |

## What is never in the file

- Full text: no `body_md`, Intelligence brief/detail, or record or Note payloads.
- People: no email addresses, user ids, member lists, or tokens.
- Approval wording: no approval text or internal review notes.
- Cloud 1 links: no Cloud 1 Drive links.

To check content, compare `body_sha256` or `sha256` with the file you hold.

The file is information only. Changing it on Drive has no effect: the scanner overwrites it on the next change.
