# DoE DB Schema

> Visual ER diagram: [`DIAGRAM.md`](./DIAGRAM.md)

## Overview

This database backs the Directorate of Equality (DoE) salary equality reporting system. Every Icelandic company with **50 or more employees** is required by law to submit a salary equality report. DoE reviewers audit each report, approve or reject it, and publish an anonymized summary of every approved report to a public site. Approved reports are valid for **three years**, after which the company must resubmit.

Scope of this schema: the ≥50-employee flow only. Smaller-company flows and edge cases (mergers, exemptions, liquidations) are out of scope for now.

## Report types

`report.type` (`ReportTypeEnum`) splits submissions into two distinct kinds that share the same lifecycle, reviewer flow, and public-snapshot pipeline but differ in payload:

- **`SALARY`** — structured equal-pay report. Uses the full set of demographic, criterion, employee, and aggregate tables (`report_criterion`, `report_sub_criterion`, `report_employee`, `report_result`, etc.). Employee counts and aggregate columns on `report` are populated.
- **`EQUALITY`** — narrative gender-equality plan. Stored as free-form text in `equality_report_content`. The structured child tables and aggregate columns are not populated for this type.

Columns on `report` that are specific to one type (demographic counts, `equality_report_content`) are nullable and should be populated based on `type`.

**Gating rule — equality precedes salary.** Every company must submit an `EQUALITY` report. Only companies flagged by `salary_report_required` must additionally submit a `SALARY` report, and a `SALARY` row cannot be submitted until the company's equality obligation is met — unless the company is a sveitarfélag (see "The exception" below). The dependency is captured on the salary row via `equality_report_id` — a self-FK back to `report` that points to the approved equality the salary was audited against. Snapshot, not tracking: once set it's never rewired, so later supersedes of the equality don't rewrite the salary's audit trail.

Invariants the FK implies (enforce via CHECK + trigger, not by plain FK alone):

- `equality_report_id IS NOT NULL` ⇒ `type = 'SALARY'`.
- Referenced row must have `type = 'EQUALITY'` and must have been `APPROVED` (not just `SUBMITTED`) at the moment the salary row was inserted.

**The one way the obligation is met without an `EQUALITY` row.** At hand-over 1 507 of the 1 753 loaded companies at 25+ held no `report` row, and the Directorate records the equality plan of ~540 of them as in force — on `legacy_report.equality_valid_until`, because the register load mints no `report` rows (see `LegacyReportModel`). An unexpired date there meets the obligation, for the admin register's status column and for the application portal alike. Such a salary report has no report to link, so `equality_source = 'LEGACY'`, `equality_report_id` is null, and `equality_legacy_valid_until` snapshots the certificate's stated expiry as it read at filing — a copy rather than an FK, because the register load replaces `legacy_report` wholesale and this audit trail has to outlive the next re-export. See m-20260916.

- `equality_source = 'LEGACY'` ⇒ `type = 'SALARY'` AND `equality_report_id IS NULL` AND `equality_legacy_valid_until IS NOT NULL`.
- `equality_source = 'REPORT'` ⇒ `equality_legacy_valid_until IS NULL`. This is the default and covers every row written before the legacy basis was accepted.

**The exception: sveitarfélög file without coverage.** A company whose `sector` is `SVEITARFELAG` may file a salary report whatever the state of its equality report. Byggðasamlög are not exempt: they file on their own and are `FYRIRTAEKI` (the register files them so, and `LEGAL_FORM_SECTOR` maps an RSK `byggdasamlag` there). In a group filing the subsidiaries share the parent's exemption, since the filing is judged on the parent alone. Coverage still wins when there is some: a municipality with a plan links it as `REPORT` or `LEGACY`. Only when nothing covers it does the salary row record `equality_source = 'EXEMPT'`, with no link and no date. The sector is read from `company` at filing (`ReportService.resolveSalaryFilingBasis`), never from the submission. The exemption waives the precondition only: the obligation and the `MISSING_EQUALITY_REPORT` status are unchanged. See m-20261015.

- `equality_source = 'EXEMPT'` ⇒ `type = 'SALARY'` AND `equality_report_id IS NULL` AND `equality_legacy_valid_until IS NULL`.

## Actors

- **Company admin** — fills out and submits reports on behalf of a company. In parent/subsidiary groups, one company acts as the parent and reports on its daughter companies in the same submission.
- **DoE reviewer (admin)** — reads submitted reports, denies with reason, approves when valid. Admins also flag a company into the daily-fines process (a company-level flag — see "Fines accrual"). Identified by a row in the `doe_user` table.
- **Public consumer** — browses anonymized aggregates on the public site. Has no access to PII or to denied/draft reports.

## Eligibility

Every company must submit an `EQUALITY` report — no gating column, no exceptions. `company.salary_report_required` gates only the additional `SALARY` submission. A database trigger on `company` insert/update keeps it in sync with the size bucket and sector:

- `employee_count_category = 'LARGE'` (50+) → trigger sets `salary_report_required = true`.
- `sector = 'RADUNEYTI'` (ministry) → trigger sets `salary_report_required = true`, whatever the size.
- Otherwise → trigger sets `salary_report_required = false`.

The flag does not set a deadline. The register load seeds `next_salary_report_due_at` for `LARGE` companies only, so a ministry under 50 (or a company with `salary_report_required_override`) has no salary due date until a DoE admin sets one. Until then it is never overdue and gets no reminders. This is deliberate: the Directorate sets those deadlines by hand.

`salary_report_required_override` marks rows whose flag has been set manually (e.g. institutions that must report regardless of headcount, or any other case where the law-by-headcount rule doesn't apply). When `salary_report_required_override = true`, the trigger skips the row entirely — the manual value stands even as the size bucket crosses the 50-threshold in either direction.

## Industry classification (ÍSAT2008)

Companies carry an industry classification using the Icelandic ÍSAT2008 standard (Hagstofan), stored on `company.isat_category_code` as a FK into the `isat_category` reference table. This is **statistics data** — it powers industry breakdowns of approved reports — and is **not** part of the report-submission or eligibility flow.

How we handle it:

- **Leaf codes only on the company.** `isat_category` is seeded with the 665 leaf (5-digit, two-dot) ÍSAT2008 codes, and a company is always classified at its own leaf — groups and classes are not stored.
- **Section and division are stored on the leaf, for rollup filtering.** `isat_category.division` is the 2-digit prefix (`01110` → `01`), and `isat_category.section` is the ÍSAT bálkur letter (`A`–`U`, or `X`), a FK into the 22-row `isat_section` reference table. Section is _not_ arithmetic on the division but it is a **total function** of it, via the fixed NACE Rev. 2 division→section table encoded in the `isat_section_for_code()` SQL function — the single source of truth used both by the backfill and by `db/seeders/seed-isat-category.js`. A division outside NACE yields NULL and trips the `NOT NULL`, rather than silently misfiling the row. This mirrors `postcode → region`: the rollup is reached by joining and is never denormalized onto the company.
  - **`X` (Óþekkt starfsemi) is the one exception to the division rule.** ÍSAT2008 adds it on the fifth digit and NACE has no equivalent, so division `99` holds both `99.00.0` (extraterritorial organisations → `U`) and `99.99.9` (unknown activity → `X`). `isat_section_for_code()` matches `99999` on the whole code, ahead of the division rules. Mapping it by division instead would file every company of unknown activity under `U` and surface them in the section filter as embassies.
  - Icelandic section names in `isat_section` are verbatim from [Hagstofan's ÍSAT2008 handbook](https://hagstofa.is/media/49171/isat2008.pdf); English names are the official NACE Rev. 2 section titles. Don't reword them.
- **Normalized code is the key.** `isat_category.code` is the normalized 5-digit form (`01110`). The dotted form (`01.11.0`) is kept alongside for display only. Company-level classification is always the normalized code.
- **Admin-owned.** `company.isat_category_code` is set and kept current by DoE admins, in the same spirit as the `salary_report_required*` flags — not supplied by company admins at submission. It is refreshed by a **manual job run once a year** against an admin-uploaded company-info file.
- **Snapshot independence.** `company.isat_category_code` and `company_report.isat_category` are unrelated. The latter is a free-text dotted code frozen at submission (a snapshot is just a snapshot); the former is the live admin-maintained classification. The submission flow never reads from or writes to the company-level value, and `company_report` is never updated when the company's classification changes.

> **Subject to change.** This is an interim design while the feature is in development. The long-term intent is to source classification directly from the RSK API once we have access; until then, the annual admin-uploaded file is the source of truth. The stored format (normalized leaf code) and admin ownership may change when that integration lands.

## Sector (Fyrirtæki / Ráðuneyti / Ríkisaðilar / Sveitarfélög)

ÍSAT says what an entity **does**, not who owns it — a state-owned hospital and a private clinic both sit in `86xxx`, so section `O` (public administration) cannot answer who owns the entity on its own. `company.sector` is that separate axis, an enum of `UNKNOWN | FYRIRTAEKI | RADUNEYTI | RIKISADILI | SVEITARFELAG`, primarily derived from RSK's registered legal form (rekstrarform) — see `RADUNEYTI` below for the one value that isn't.

- **The raw legal form is stored too.** `company.legal_form_id` and `legal_form_name` keep RSK's own values alongside the derived `sector`. The id→sector mapping is currently **inferred, not confirmed against live payloads**; keeping the raw id means a corrected mapping can be re-derived with one local `UPDATE` instead of re-sweeping RSK, which matters because the registry has **no bulk endpoint** — only `GET /{nationalId}`, one call per company.
- **`RADUNEYTI` (ministry) is never inferred, only set by hand.** A ministry's rekstrarform and ÍSAT code look exactly like any other central-government office's, so no automatic path can tell the two apart. It is set via `PATCH /company/:id/sector`, which sets `sector_override` like any other manual classification.
- **`UNKNOWN` is first-class and never collapsed into `FYRIRTAEKI`.** An admin filtering for private companies must not be silently shown companies we merely failed to classify. Unmapped legal-form ids stay `UNKNOWN` and are logged so the real vocabulary surfaces from production traffic.
- **A byggðasamlag is `FYRIRTAEKI`, not `SVEITARFELAG`.** Strætó bs., SORPA bs. and the like file on their own as employers, and the Directorate's register files them as `FYRIRTAEKI`. `SVEITARFELAG` exempts a salary filing from the equality precondition, which byggðasamlög do not get, so `LEGAL_FORM_SECTOR` maps an RSK `byggdasamlag` to `FYRIRTAEKI`. Production held no byggðasamlag in `SVEITARFELAG` when the exemption shipped (checked 19 Oct 2026, by legal form and by a `bs.` name suffix), so no data migration was needed. One that turns up there later is reclassified by an admin via `PATCH /company/:id/sector`.
- **`sector_override` protects manual corrections**, exactly like `salary_report_required_override`: when an admin sets a sector by hand, any backfill must skip that row rather than reset it to `UNKNOWN`.
- **Not owned by the annual import.** Unlike the other authoritative company fields, the annual `.xlsx` carries no legal form, so the company import must leave `sector`, `sector_override`, and both `legal_form_*` columns untouched — this one column set is RSK- and admin-owned, not file-owned. (The separate, one-off production load in `scripts/company-register-to-sql.ts` is the exception: its sheet carries a `Tegund` column and classifies `sector` from it — see that script's `readSector`.)

**How rows actually get classified.** The three creation paths differ, and the difference matters when reading `sector` data:

- `CompanyService.create` (admin creates one company) — classified, from the same RSK call that supplies address/postcode/ÍSAT.
- `getOrCreateByNationalId` / `getOrCreateSubsidiaryReportSnapshotSource` (auto-provision) — classified, via one extra RSK call for the legal form only. These create from the _national_ registry, which carries no legal form. RSK's `status` is deliberately **not** taken here: a deregistered record would create the company `INACTIVE` and block the very submission that triggered the provisioning.
- `CompanyImportService` (annual `.xlsx`) — **not classified.** Rows are born `UNKNOWN`.

Most companies arrive through the import, so most of the register is `UNKNOWN` and stays that way until it is filled deliberately. That is a decision, not a gap: RSK has no bulk endpoint, the workbook carries no legal-form column, and `reconcile` runs for both preview and apply — so per-row lookups would mean thousands of HTTP calls, twice per import. **An automated RSK sweep was considered and ruled out.** Don't add one without revisiting that call.

The backlog is instead planned to be filled by a one-off bulk SQL `UPDATE` (ÍSAT section `O` is the sensible basis: high precision for public administration, low recall — it misses state-owned companies like RÚV ohf. that sit in other sections by activity), with `PATCH /company/:id/sector` covering the tail. Any such pass must skip `sector_override = true`.

## Company import (annual register)

Company records are refreshed from an authoritative `.xlsx` register an admin uploads once a year (columns: kennitala, name, address, postcode, ÍSAT, size bucket). The file is the **source of truth**; the import reconciles `company` against it, matched on `national_id`. Endpoints run **preview → confirm**: `POST /companies/import/preview` returns the diff and writes nothing; `POST /companies/import/apply` commits in one transaction. Both return the same categorized summary so the admin UI can show exactly what happened.

**Upload transport.** The `.xlsx` is **not** posted to the API. The admin first calls `POST /imports/presign` to get a short-lived presigned S3 PUT URL plus an object `key`, uploads the file straight to S3 from the browser, and then passes that `key` (not the bytes) to `preview`/`apply` — both take a JSON `{ key }` body. The API fetches the object from S3, parses it in-memory, and deletes the staged object after `apply` (preview leaves it so the same upload can be applied without re-uploading). Keys are namespaced and validated per guard boundary (`doe-imports/admin/<uuid>.xlsx`); the size cap (20 MB) is enforced after fetch. This keeps large workbooks off the API/Next request path entirely and is shared with the salary-report imports (see [Excel import transport](#excel-import-transport)).

Per company:

- **In file, not in DB** → created (status `ACTIVE`).
- **In file + DB, fields differ** → the differing authoritative fields (`name`, `address`, `postcodeId`, `isat_category_code`, `employee_count_category`) are updated.
- **In file + DB, identical** → unchanged.
- **In DB, absent from file** → **deactivated** (status set to `INACTIVE`). The file is the source of truth: a company that drops out of the register is no longer active. Already-`INACTIVE` companies are left as-is (nothing to change).
- **Reappears in file** after `INACTIVE` → reactivated to `ACTIVE`.
- **Invalid rows** (bad kennitala, unknown ÍSAT code, duplicate kennitala in file) → reported, never applied.

Size comes from the `LAUNAFLOKKUR` column (`50+`→`LARGE`, `25-49`→`MEDIUM`, else→`SMALL`); `salary_report_required` is then derived by the usual DB trigger. ÍSAT codes are normalized to 5 digits and validated against `isat_category`. A postcode that doesn't resolve is a soft note, not a rejection.

Only the status transitions the import performs (`ACTIVE→INACTIVE`, `INACTIVE→ACTIVE`) emit `company_event` rows; field edits are audited via the import summary and a structured log line, not per-company events. (A first-class import-audit table — `system_event` — is a possible future addition.)

> **Subject to change.** Interim design; in development. Same RSK-API caveat as above — the annual upload is expected to be replaced by a direct RSK feed eventually.

## Excel import transport

Every `.xlsx` import in DoE — the company register import and the salary-report imports — uses the **same presigned-S3 upload mechanism** instead of multipart POSTs through the API. The bytes never traverse the API (or the Next.js tRPC server); only an S3 object **key** does.

Flow, for every importer:

1. **Presign** — the client calls the boundary's presign endpoint, which returns `{ url, key }`. `url` is a presigned S3 PUT (1-hour expiry); `key` is `doe-imports/<boundary>/<uuid>.xlsx`, or `doe-imports/application/<companyId>/<uuid>.xlsx` for the `application` boundary.
2. **Upload** — the client PUTs the file directly to `url`.
3. **Import** — the client calls the import endpoint with a JSON `{ key }` body. The API validates the key against the caller's own boundary prefix (and company, for `application`), fetches the object from S3, enforces the 20 MB cap, and parses it in-memory.
4. **Cleanup** — single-shot imports (and `apply`) delete the staged object after parsing; company-import `preview` keeps it so the same upload can be applied without re-uploading. A bucket lifecycle rule is the backstop for anything left behind.

Two **guard boundaries**, two presign endpoints, keys namespaced so a request can only read objects staged for its own audience:

- **`admin`** (`AdminGuard`) — `POST /imports/presign` feeds the admin importers: `POST /admin-report/companies/:companyId/reports/excel/import`, `POST /companies/import/preview`, `POST /companies/import/apply`, and `POST /reports/excel/import`.
- **`application`** (`CompanyResourceGuard`) — `POST /application/reports/excel/presign` feeds the company-admin importer `POST /application/reports/excel/import` and the draft import `POST /application/reports/:providerId/draft/import`.

The presign + fetch + cleanup logic lives in one shared `ImportUploadService`; each controller only binds it to its guard. The bucket is resolved by `getDoeImportsBucket()` (env `AWS_SALARY_ANALYSIS_FILES_BUCKET`).

> **Infra prerequisites.** The bucket needs (a) CORS allowing `PUT` from the web origins, or the browser upload fails, and (b) a lifecycle rule to expire `doe-imports/` objects. `AWS_SALARY_ANALYSIS_FILES_BUCKET` must be set per environment (the resolver throws if it's missing).

### Recording how the data was entered

`report.imported_from_excel` says whether a salary report's scoring content came out of a workbook or was keyed in by hand. Who sets it depends on the flow, because the server can only observe the parser for one of them:

- **Draft flow** (`POST …/application/reports/draft` → `…/draft/import` → `…/draft/submit`) — **server-derived, authoritative.** `createDraft` opens the row `false`; `ReportDraftSeedService.seedFromWorkbook` flips it to `true` once the parser has run and its output is persisted. The sync and per-entity draft endpoints are the portal UI keying data in, and leave it `false`. Submit promotes the same row without touching the column, so the flag the draft carried is the flag the submitted report keeps. Readable back on the draft as `DraftDetailDto.importedFromExcel`.
- **Single-shot submits** (`POST /reports/salary`, `POST /application/reports/salary`, `POST /admin-report/companies/:companyId/reports/salary`) — **client-asserted, unvalidated.** The caller parses via `/excel/import`, then echoes the whole `ParsedReportDto` back on the submit body alongside its own `importedFromExcel`. `parsed` is required either way, so nothing distinguishes a parsed payload from a hand-built one; the server takes the caller's word. Making these authoritative needs `/import` to hand back a receipt the submit must echo — a client change on the island.is side, not done.

The flag is **sticky**: it records the origin of the data, so hand-editing rows after an import does not clear it. A re-import writes `true` again unconditionally, which also keeps `updated_at` moving for the abandoned-draft reaper.

## Report lifecycle

`report.status` drives every transition. Resubmissions are new rows; there is no FK chain back to the prior submission.

```
  DRAFT  ──submit──▶  SUBMITTED  ──pickup──▶  IN_REVIEW
                          ▲                       │
                          │ resolve outliers      │
                          │ (PUT /outliers)       │
                          │                       │
                       POSTPONED       ┌──────────┤
                       (no pickup)     ▼          ▼
                                    DENIED     APPROVED
                                       │          │
                                       │ (denial  │ (3yr later, or on new approval)
                                       │  is      ▼
                                       │  final)  SUPERSEDED
                                       │
                                  (new application = new provider_id = new row)
```

State-by-state:

- **`DRAFT`** — company admin is still editing. Not visible to reviewers. Most columns may be null. Created at "initial contact" from the application portal and built up incrementally through the report-draft CRUD endpoints (or bulk-seeded from a workbook); employee scores and the `report_result` snapshot are not persisted yet (derived on read). Emits no `report_event` rows and has no `company_report` snapshot until submit. The applicant may hard-delete it (permanent — all child data removed); abandoned drafts are pruned after 6 months. Transitions to `SUBMITTED` (or `POSTPONED` for a salary report whose outliers are acknowledged but not yet explained) on submit, which freezes scores + the result snapshot and creates the `company_report` snapshot.
- **`SUBMITTED`** — company finalized the submission. `created_at` is the submission timestamp for the row. Waits in reviewer queue.
- **`POSTPONED`** — applies to `SALARY` reports only. The company submitted with all outliers deferred (`outliers[]` rows persisted with null explanation columns) — deliberately on island.is or by an admin filing on the company's behalf (`outliersPostponed = true`), or automatically on the partner API when outliers were detected and no groups were sent (see "Postponement deadline"). The report is **not pickable** by reviewers — `assign()` rejects this status, `approve()` rejects this status. The applicant resolves the postponement via `PUT /api/v1/application/reports/:providerId/outliers` (or the partner API's `PUT /api/v1/partner/reports/:providerId/outliers`, which delegates to the same `editOutliers`), which fills in the explanation fields and transitions the row to `SUBMITTED` (emitting a `STATUS_CHANGED` + an `EDITED` event). Reviewers can read the report and its content while it sits here, but cannot act on it.
- **`IN_REVIEW`** — a reviewer has picked up the report. (If you want reviewer-assignment tracking, stamp `reviewer_user_id` on pickup; currently it's stamped on the final decision.) In-place applicant edits are allowed in this state via the two PUT endpoints (equality body / outliers), each emitting an `EDITED` event; status is preserved so the reviewer keeps their pickup.
- **`DENIED`** — reviewer rejected the submission. `reviewer_user_id` set on the report. Denial reason is stored on the `STATUS_CHANGED` event (`reason` column) rather than the report row — keeps the audit trail self-contained. **Terminal state.** This denied row stays as audit forever and is never mutated. The company submits afresh via the upstream application portal, which produces a new `provider_id` and a new `report` row.
- **`APPROVED`** — reviewer accepted. `approved_at` set, `valid_until = approved_at + 3 years`. The parent company's matching next-due column is advanced to the same `valid_until` (`next_salary_report_due_at` for a `SALARY` approval, `next_equality_report_due_at` for `EQUALITY`), keeping it the live source of truth for `overdue`, the deadline-reminder task and the register's status column. A `public_report` row is inserted as part of this transition. `approve()` additionally gates on every outlier row having all four explanation fields filled — a belt-and-suspenders check on top of the `POSTPONED → SUBMITTED` resolution flow.
- **`SUPERSEDED`** — a newer report **of the same `type`** from the same company has been approved. "From" means filed by: only the `company_report` row with `parent_company_id = NULL` counts, on both the new and the old report, so approving a group report leaves its subsidiaries' own reports as they are, and the other way around. Old `valid_until` gets stamped to `now()`. This does **not** touch the company's `next_*_report_due_at` — that was already advanced to the new report's `valid_until` by the approval above; the superseded row is no longer the company's current obligation. Only one `APPROVED` report per `(company, type)` pair is "current" at any time — an approved `SALARY` does **not** supersede an approved `EQUALITY` and vice versa, since every company needs both kinds active simultaneously (equality universally, salary for ≥50-employee companies).
- **`WITHDRAWN`** — a report retired before any reviewer acted on it. **Terminal state.** Reached two ways, both before the report became live work:
  - **Auto-withdrawn on sibling resubmission.** When a company submits a new report of a given `type`, `report-create.service.ts` silently withdraws any still-`SUBMITTED` predecessor of the same type for that company (`withdrawInflightSibling()` in `report-finalize.service.ts`): the old row flips to `WITHDRAWN` and a `WITHDRAWN` `report_event` is emitted on it with `related_report_id` pointing at the new replacing report (mirroring `SUPERSEDED`). A prior report in `IN_REVIEW` is **not** auto-withdrawn — a reviewer is mid-workflow — so the new submission is rejected with 409 instead. `POSTPONED` depends on the channel: on island.is it also 409s, since deferring there was the applicant's deliberate choice; the partner API passes `withdrawPostponedSibling`, so a `POSTPONED` sibling **filed through the partner API** is withdrawn and replaced like a `SUBMITTED` one (a vendor correcting a payroll error should not have to explain figures it knows are wrong first). A `POSTPONED` report filed on island.is still 409s a partner filing.
  - **Applicant-withdrawn.** `application.withdraw()` (`POST` on the application surface) sets a report to `WITHDRAWN` when the applicant deleted the originating island.is application upstream, emitting a `STATUS_CHANGED` event. Allowed only before a terminal state (`APPROVED`/`DENIED`/`SUPERSEDED`); idempotent on an already-`WITHDRAWN` report.

## What counts as an outlier (the compliance rule)

Read this before "Outlier deadlines" below — those deadlines hang off the definition here.

**Compliance is decided company-wide, on one figure.** The report's **óskýrður (leiðréttur)
launamunur** — the Oaxaca-Blinder unexplained term on `log(reglulegt tímakaup)`, frozen at submit in
`report_result.wage_gap_decomposition_snapshot.oskyrtPercent` — is compared to the statutory
benchmark in `config.salary_difference_threshold_percent` (3,9%). Above it, the company owes an
**áætlun um úrbætur**. Nothing is ever auto-rejected; every rejection is a human decision.

**The employees that plan must account for are the `lágmarksmengi`:** the _fewest_ underpaid members
of the disadvantaged gender whose correction brings óskýrt under the benchmark. Membership is flagged
per employee in the same snapshot (`employees[].inMinimumSet`) and persisted as
`report_employee_outlier` rows.

Three properties of that set are easy to get wrong:

- **It runs in both directions.** Candidates are everyone whose framlag shares the sign of óskýrt:
  the underpaid on the _disadvantaged_ side and the overpaid on the _advantaged_ side. Both pull the
  gap open. Nothing here proposes cutting anyone's pay — being listed obliges the employer to supply
  a reason and an action, and the counterfactual correction is how the list is chosen rather than a
  payment instruction. `employees[].payStatus` says which direction a given row is, and it must be
  rendered: the two are different questions.
- **It spans both genders**, therefore, where a lift-only set could not. In a mostly-female workforce
  with a few highly-paid men the set is usually mostly those men, because residuals sum to zero
  around the fit and a small advantaged group carries the whole positive side between few people —
  so the list gets SHORTER rather than longer.
- ⚠️ **Membership is a property of the SET, not of the person.** It comes from a greedy walk down the
  correctable employees ordered by their contribution, applying each one's counterfactual correction,
  **refitting**, and stopping once the recomputed gap is under the benchmark. Two employees on near-identical pay and score can land on opposite sides of the cut,
  and the honest answer to _"why me and not my colleague?"_ is "you carried more of the gap and N
  corrections were enough" — not anything about that person alone.

**Compliance is `oskyrtWithinBenchmark`.** Not the size of the set, and not
`minimumSetClosesGap` either — those answer different questions:

| Field                   | Answers                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| `oskyrtWithinBenchmark` | **is this company compliant?**                                          |
| `minimumSetClosesGap`   | would correcting the listed employees land óskýrt inside the benchmark? |
| `minimumSetSize`        | how many employees the úrbótaáætlun must cover                          |

The flag is decided on the unrounded log figure, whereas comparing rounded percentages disagrees at
the boundary (óskýrt of `0,03978087001184605` against a threshold of `0,0397808700118446` is over the
line while the displayed percent rounds to exactly 3,9). Both the auto-review rule and the reviewer UI
read it for that reason.

⚠️ **An empty set does NOT imply a compliant gap.** It did until the walk became two-directional,
because the pool was never empty when óskýrt ≠ 0 (residuals sum to zero, so the disadvantaged cohort
always had a member below the line) and the first candidate was always committed — zero
counterexamples in 20.000 synthetic cohorts. The probe guard changed that: it declines a candidate
whose correction would push the gap further out, and it can decline **every** candidate. Minimal
reproduction, pinned by a spec: four employees on one starfsmatsstig, óskýrt 4,88%, two carriers,
nothing listed.

So an empty set now has three causes and only the first is compliance — already inside the benchmark,
nobody carries the gap, or every candidate overshoots. Read the flag.

### Retiring the ±band

Until 2026-08 compliance was decided **per employee**: fit a gender-blind line through
(starfsmatsstig, tímakaup) and flag anyone further than _half_ the statutory threshold (±1,95%) from
it. That rule is gone, along with `report_result.outlier_analysis_snapshot` which stored its verdicts
and the tolerance corridor both chart renderers used to shade.

Two consequences worth knowing when reading older code or data:

- **It changed _which_ employees are flagged, not just how many — twice.** Follow one
  six-employee cohort (`scenarioWithOutliers`) through all three rules:

  | Rule                          | Flagged                | Because                                                 |
  | ----------------------------- | ---------------------- | ------------------------------------------------------- |
  | ±1,95% band                   | the overpaid man       | he deviated furthest from the line, in either direction |
  | lift-only lágmarksmengi       | two underpaid women    | only the underpaid disadvantaged side was eligible      |
  | two-directional lágmarksmengi | the overpaid man again | he carries more of óskýrt than the two women together   |

  The first and last agree on the person and on nothing else. The band flagged him for a fact about
  him alone and decided nothing; the current rule lists him because the company's gap runs through
  him, and asks the employer to account for it. This is why membership is always derived from
  `employees[].inMinimumSet` and never hardcoded in a seeder or a fixture — and the same holds for
  the ábendingar list below, which is derived from the snapshot on read and must likewise never be
  seeded as data.

  ⚠️ Nor are the ábendingar of the next subsection the band returning. The band was a **fixed
  per-person width** that _decided compliance_; ábendingar are measured in the company's own pay
  spread, run only after compliance has already been settled, and oblige the employer to nothing. A
  fixed 20%-off-expected rule would flag 28 of the 120-employee reference cohort and 45 of 100 on richSheet,
  because the spread itself is roughly that wide — that is the band's failure with a bigger
  constant.

- **The set is far smaller, and that is not a proxy for severity.** It is _minimal by construction_,
  so a small set can mean a concentrated problem rather than a mild one. On a 100-employee reference
  cohort the band flagged 100; the lágmarksmengi is 6.

### Ábendingar — a second list, with no obligation

⚠️ **Everything above is the _compliance_ rule. It is not the only list on a salary report.**

`report-statistics/lib/pay-dispersion.ts` derives a second, **informational** list — _ábendingar_ —
answering a different question: not _who carries the company's gender gap_ but _whose pay is far from
what their starfsmatsstig imply_. The employer owes **nothing** for it: no reason, no action, no
signature, no submission, and it can never be a basis for rejection or an auto-review input.

It exists because óskýrt is a difference between the cohorts' **mean** deviations, so deviations that
offset each other inside one cohort cancel exactly. A company can sit well under 3,9% while
individuals are a long way off the line — so "compliant" means _no aggregate gender gap_, not _no
individual pay problems_. Roughly half of any workforce (47 of 120 on the reference cohort) sits in
quadrants the lágmarksmengi structurally cannot reach, because correcting them would widen the very
figure the statute tests.

Selection is `|studentized residual| ≥ 2` — two of the company's **own** pay spreads from the fitted
line, leverage-corrected — with a floor of 12 analysed employees, below which the statistic cannot
fire arithmetically. The `population` field records whether a lágmarksmengi was **withheld**:
`EXCLUDING_MINIMUM_SET` on a company over the benchmark, where its members are held back so nobody
appears in two tables under two framings, and `ALL_EMPLOYEES` otherwise — which covers both a
compliant company **and** one whose gap is not computable at all, since neither has a lágmarksmengi to
withhold. **Only `ALL_EMPLOYEES` rows are rendered today**, but a blocked report renders its
`blockers` reason whatever the population: gate the list, not the section, or a company over the
benchmark and under the 12-employee floor is shown nothing at all.

⚠️ **Withheld on `inMinimumSet`, never on `widensGap`.** The set is only the few carriers the
selection walk picked — the reference company has 73 carriers and 5 in the set, and the other 68 stay
eligible. See [`docs/launagreining.md`](../docs/launagreining.md) §10 for the statistic, the
consequence boundary and the worked example.

**Naming is deliberately unchanged.** `report_employee_outlier`, `report_outlier_group`, the
`/outliers` endpoints and the úrbótaáætlun UI all keep the word "outlier". Renaming the flow would
churn the schema, every endpoint and the web for vocabulary; what changed is the membership rule, not
the plumbing.

## Outlier deadlines

> **Status:** this section describes the intended domain model. It is **subject to change** and largely **not yet implemented** — see "Implementation status" at the end. The single `report.correction_deadline` column exists today but is never written, and the email / fine actions below do not exist yet.

A **`SALARY` report that contains outliers** can carry up to **two** distinct deadline dates. Both are measured from the **report submission date** (`created_at` on the row when it reaches `SUBMITTED`). A salary report with **no** detected outliers needs neither — there is nothing to correct or explain. `EQUALITY` reports are not subject to either deadline.

The column is currently named `correction_deadline`, which is a poor fit because two different concepts are in play. Treat the name as provisional.

### 1. Outlier correction deadline (the "fix the gap" clock)

Every salary report **with outliers** gets a deadline to actually _correct_ the pay gap. This is a fixed policy, not a per-report or reviewer-set value:

- **Default 9 months** from submission. Today this is uniform — every applicable report gets exactly 9 months, with no expectation that the duration will vary per report.
- The intended action: ~9 months after submission the submitter receives an email asking whether they have fixed their outliers, and answers **yes/no**. (This email/follow-up action does not exist yet.)

### 2. Postponement deadline (the "submit your explanations" clock)

Only applies to a report that lands in `POSTPONED` status (see "Report lifecycle"). How it gets there depends on the channel:

- **island.is:** the submitter **opts in** at submit time with `outliersPostponed = true`, having seen the outliers in the preview.
- **Partner API:** there is no required preview, so nobody can opt in honestly. The submission passes `postponeUnexplainedOutliers`: if outliers are detected and no `outlierGroups` were sent, the report is postponed rather than refused, and the response's `status` and `unexplainedOutlierOrdinals` say so. On a replay (same `providerId`), `status` is the earlier report's current status and `unexplainedOutlierOrdinals` is absent — that call ran no detection; recover the set with `GET /api/v1/partner/reports/:providerId/outliers`. A clean payroll files as `SUBMITTED` either way.

Once postponed:

- The submitter then has **3 months** from submission to provide the explanations (via `PUT /api/v1/application/reports/:providerId/outliers`, or `PUT /api/v1/partner/reports/:providerId/outliers` on the partner API — both resolve `POSTPONED → SUBMITTED`).
- If they do not submit within those 3 months, an admin may flag the company into the **daily-fines process** (a company-level flag — see "Fines accrual").
- This 3-month window **does not extend** the 9-month correction deadline. It lives **inside** the 9-month period — the gap-correction clock keeps running regardless of when (or whether) the explanations are submitted.

### Implementation status

- **Today:** only the single nullable `report.correction_deadline` column exists. Nothing writes to it; it is always `null` in practice. Postponement is modeled purely as the `POSTPONED` status with NULL outlier explanation columns — no postponement deadline is persisted.
- **Not yet built:** automatic computation of either deadline at submission and the 9-month follow-up email (yes/no). The daily-fines step is now a manual, company-level admin flag rather than an automatic per-report transition — there is no accrual table or cron (see "Fines accrual").
- **Likely future shape:** the two concepts probably want two separate columns (e.g. an outlier-correction deadline and a postponement deadline) rather than the single overloaded `correction_deadline`. Not decided.

## Resubmission

A resubmission is always a **new row** in `report`. It is never an update of an existing report. There is no FK linking the new row back to the one it replaces — old and new are correlated via `company_report.company_id` + `report.created_at` ordering, not a direct reference. Children (`report_criterion`, `report_employee`, `report_result`, etc.) belong to the new row — old children stay with the old row.

Two resubmission triggers:

1. **Denial** — reviewer denied the current submission. The denied row stays as audit forever and is never mutated. A redo always comes through as a fresh upstream application — new `provider_id` → new `report` row → fresh review queue entry. A future PUT-edit endpoint is planned to allow targeted in-place edits to a denied row after admin/applicant communication, but that is distinct from resubmission; resubmission is always a new row.
2. **Three-year expiry** — approved report is aging out. Companies are notified ~3 months before `valid_until`. A new report is drafted and submitted. On approval, the old report transitions to `SUPERSEDED`.

### Filing early (what it costs, and why nothing stops it)

There is **no timing restriction** on filing a salary report. A company may file whenever it likes. The 6-month renewal window that used to block early filing (`SALARY_RENEWAL_WINDOW_MONTHS`, a 409 on submit and a `RENEWAL_WINDOW_NOT_OPEN` reason on the eligibility route) was removed at the Directorate's request (22 Sept 2026).

What remains is a consequence worth understanding, because it is the reason the endpoint reports more than a yes/no.

**The three years run from approval, not from the deadline being replaced.** `approve()` writes `valid_until = approval date + 3 years` (`computeReportValidUntil`) and mirrors it onto `company.next_salary_report_due_at`. The company's previous due date is not an input, and the two periods do not add up — the new term starts at approval, so whatever was left on the old certificate is absorbed rather than carried over.

A company approved in October 2029 is covered to October 2032. If it files again in April 2032 and is approved that month, its new deadline is April 2035. Had it waited until September 2032 it would have reached September 2035. The six months it still held were spent, not added — five more than if it had waited until September — and the same happens every cycle, so filing at the first opportunity each time compresses an effective 3-year cadence into something shorter.

Note the direction: an early filing never moves the deadline in. The new deadline is always `today + 3 years`, which is no earlier than any deadline derived from a past approval — the same for one approved earlier today, later otherwise. The cost is the unused remainder of the current certificate, measured as `next_salary_report_due_at` minus now — not a deadline moving backwards.

Anchoring the next deadline to the _previous_ deadline instead, so the cadence holds regardless of filing date, was considered and rejected (22 Sept 2026). Approval-date anchoring stands.

**So the API reports it rather than preventing it.** `GET /api/v1/application/reports/salary/eligibility` returns `{ eligible, reason, dueAt, earliestNewDueAt }`:

- `dueAt` — the current deadline (`next_salary_report_due_at`), end-of-day, null for a first-timer.
- `earliestNewDueAt` — what a report filed now would earn _if approved today_. Review latency only pushes the real date later, hence "earliest".

Read together they are the size of the trade. There is deliberately **no** "should we warn" boolean: the obvious one (`earliestNewDueAt < dueAt`) is never true for a deadline an approval set, since that is itself an approval plus three years and so can never be more than three years out — and every seeded launch deadline sat inside three years too (the furthest of 531 was 2029-07-23). Consumers have both dates and the current date, which is all the arithmetic needs.

`reason` now has one member, `MISSING_EQUALITY_REPORT` — a salary report must be filed against an APPROVED, in-force equality report or an unexpired legacy certificate, unless the company's sector is exempt (see "The exception: sveitarfélög file without coverage"). That is the only remaining refusal on the eligibility route, and a 404 on submit.

`earliestNewDueAt` is computed by the same `computeReportValidUntil` that `approve()` uses, deliberately: the portal quotes the figure before submission and the approval is what makes it true, so a second copy of `+ 3 years` is how they would come to disagree.

## Provider correlation

Every report row records who submitted it on the upstream side via the pair `(provider_type, provider_id)`:

- **`provider_type`** (`ReportProviderEnum`) — the upstream system that originated the submission. `ISLAND_IS` for reports forwarded from the island.is application portal, `SYSTEM` for DoE-internal/manual creations, `OTHER` as an escape hatch for any future integration that isn't island.is.
- **`provider_id`** — the upstream system's own ID for this specific submission. For an island.is-originated report this is the application's UUID on their side. Separate from `report.identifier`, which is the DoE-side internal handle and has no relation to the upstream ID.

Each new island.is submission gets its own `provider_id` — the type identifies the channel, the id identifies the individual application on that channel. Once a row exists for a given `(provider_type, provider_id)` tuple, that mapping is permanent: the row is never duplicated, and a future resubmission from the same company comes through as a fresh upstream application with a new `provider_id`. A `SYSTEM` row created without a `provider_id` gets an opaque one (`withReadHandle` in `report-create.service.ts`); the admin web already sends a random id under `SYSTEM`. The provider type is never rewritten, and an `ISLAND_IS` or `OTHER` row is never given an id its channel did not issue. Rows with no `provider_id` (older SYSTEM rows, never backfilled) have no applicant handle and stay off the submissions list — see "Applicant read handles" below.

**Uniqueness.** A partial unique index on `(provider_type, provider_id) WHERE provider_id IS NOT NULL` enforces one-row-per-tuple at the DB level. The application layer in `report-create.service.ts` also short-circuits on replay: if a non-null `(provider_type, provider_id)` already exists _and the submitting company matches the existing row's parent_, the create returns the existing `reportId` instead of inserting. That makes upstream network retries transparent — same payload + same key = same response. Cross-company collisions on the same tuple (an unlikely but theoretically possible "a new provider channel emits an id that an existing channel already used" scenario) are rejected with a 409.

## Scoring model (starfsmat)

A company's criteria tree, the þrep on each sub-criterion, the weights, and which þrep every
job sits at. Stored once against the company in the `scoring_*` tables and **named by a
filing** rather than sent with it.

It exists because the partner API asks a payroll vendor for the payload, and the criteria
tree is not theirs: it is the employer's, it does not change between filings, and
re-transmitting roughly a hundred step descriptions and a job-assignment matrix every year
served nobody. A partner filing sends `scoringModelId` and a flat payroll extract; the
server expands the two into the same `ParsedReportDto` every other channel submits, so
nothing downstream knows a scoring model exists.

**A filing takes a frozen copy.** Submitting materialises the report's own
`report_criterion`, `report_sub_criterion`, `report_sub_criterion_step` and
`report_employee_role` rows from the model, and there is no FK back. That is what lets a
company rework its starfsmat without moving the figures on a report already filed — and why
the model needs no version column.

Two values are **derived, never stored**:

- a criterion's weight is the sum of its own sub-criteria's (`computeStepScore` reads only
  the sub-criterion weight, so a stored one could only disagree with what scores);
- a þrep's score is `(step_order / numSteps) × weight × SCORE_FACTOR`, which normalises
  scales of different lengths so the top þrep is worth the sub-criterion's full weight
  whether the scale has two steps or eight.

A model may be **incomplete**: it is authored over many calls and its weights cannot total
100 until the last sub-criterion lands, so the API accepts partial states and reports
validity on every read and write. The filing is what refuses. island.is has no equivalent —
its drafts still build a tree per report.

## API keys (third-party integration)

Employers reach us through the island.is application system, authenticated by an IdS user
token over X-Road. Payroll and HR vendors submit on their customers' behalf straight from
the internet, where there is no interactive session to authenticate against — so they
carry a machine credential instead, stored in `doe_api_key`.

**Shape.** A key belongs to exactly one company: one-to-many, foreign key on the key row.
A join table was considered and rejected, because it would permit one key to authenticate
as several companies. Several live keys per company is normal rather than exceptional —
rotating a credential without downtime means issuing the replacement before revoking the
incumbent.

**What is stored.** Only an HMAC-SHA256 of the secret half, peppered with a server-side
key (`api-key.crypto.ts` in `@dmr.is/doe-shared`). The plaintext is shown to whoever
issues it exactly once and is unrecoverable afterwards, so a lost key is replaced, never
recovered. A slow KDF would buy nothing here: the secret is 256 bits of `randomBytes`,
not a human-chosen password, so there is no dictionary to grind. The pepper is what makes
a leak of the table alone insufficient to verify a guess.

The key itself is `doe_<env>_<keyId>.<secret>`. `keyId` is the public half and the indexed
lookup into this table; `env` exists so a staging key pasted into production fails on
shape rather than on a hash miss. `keyId` is hex rather than base64url because the
base64url alphabet contains `_`, which is also the field separator.

**Who may issue.** Two paths, and the actor recorded differs between them because
`doe_user` only covers one of them:

- **Self-service**, from an optional screen in the island.is application. There is no
  `doe_user` row for a company's own representative, so the actor is their kennitala,
  taken from the delegation `actor` claim (`user.actor.nationalId` — the person who
  clicked, not the company they act for). Recorded in `created_by_national_id`.
- **DoE admin**, as the fallback when a company has lost its key and has no open
  application to reach the screen from. Recorded in `created_by_user_id`.

`created_via` names the path, and a CHECK constraint ties it to whichever actor column is
populated, so a key cannot exist without an attributable issuer.

**Audit.** Issuance and revocation append `API_KEY_ISSUED` / `API_KEY_REVOKED` to
`company_event`, which puts them on the same company timeline as every other lifecycle
event. Note the convention clash: `company_event.actor_user_id` is a `doe_user` FK and
null there conventionally means "the company did it", which cannot name the human behind a
self-service key — that is why the kennitala lives on the key row, and why a timeline
entry for a self-service issuance should render from `created_by_national_id`.

**Names beside kennitölur.** The person who created a key or granted a delegation is also
recorded by name (`created_by_name` on both key tables, `granted_by_name` on delegations;
`m-20261111-actor-names-on-keys-and-delegations`), so My Pages can say who created a key or
granted access without showing a raw kennitala. Revocations record the kennitala only. The
name is snapshotted from the island.is token when the row is written — `resolveActorName`,
which takes the same branch as `resolveActorNationalId`: the procuration actor's name, or
the company's own on a self-login — and is never looked up from the national registry. The
columns are nullable with no backfill: null means the admin path (named by
`created_by_user_id`) or a row written before names were stored, and readers show a
fallback. A name is display data, not identity: audit still keys on the kennitala.

A revoked row names at most one actor, and may name none: a system-initiated revocation
(company deactivated, for instance) has no human behind it, and the constraint
deliberately allows for that rather than blocking a path that does not exist yet.

## Vendor clients and delegation

`doe_api_key` is one company per key, which suits an employer integrating its own payroll
system and does not suit an accounting firm filing for a book of 100+ employers: that
would be 100 credentials to store and rotate, and 100 employers each copying a secret into
the firm's product. A firm instead gets three kinds of row (plus, before it is approved,
the application described under **Applications** below):

- **`doe_partner_client`** — the firm: _who is calling_. Created by a DoE admin only,
  because approving an intermediary is a commercial decision by Jafnréttisstofa —
  either directly, or by approving a `doe_partner_client_application` the firm sent from
  island.is My Pages. Its `scopes` are the ceiling on what the firm may ever do.
- **`doe_partner_client_key`** — the firm's credentials, several per client for the same
  zero-downtime rotation `doe_api_key` supports. Same hashing, same revocation and expiry
  columns, same actor rules, so one verify path serves both. No scopes of its own: a key
  _is_ the client.
- **`doe_partner_delegation`** — a company allowing the firm to act for it: _on whose
  behalf_. Granted by the company on the self-service web behind island.is login, so it
  records a witnessed act rather than the firm's claim that the employer consented. It
  carries its own `scopes`, and a request's effective permission is the **intersection**
  with the client's. Both are all or nothing: a firm is always approved for every scope
  (`m-20260924-partner-client-full-approval` widened the live firms approved before
  that), and a delegation granted on the self-service web copies the firm's approval.
  Delegations granted before that deploy may still be narrower and are
  deliberately not widened — they are the company's own grant.

**Why credential and delegation are separate objects.** So both revocations exist and each
is one row: revoke the client and the firm is cut off everywhere; revoke a delegation and
one employer has withdrawn. Revoking a single key leaves the client and its delegations
alone.

**Why new tables, not a nullable `doe_api_key.company_id`.** The partner API treats that
column as absolute: a missing company there is a broken foreign key, not a new customer.
Keeping that true of the table that authenticates every request is worth the second
lookup path.

**Lifetimes.** A delegation lasts until the company turns it off; there is no expiry
column. Turning it back on inserts a new row, so the earlier grant stays as audit of who
allowed it and when. A client re-approved after revocation likewise gets a fresh row, and
its companies must consent again, since their delegations name the old client row. Both
rules come from partial unique indexes that constrain only the live row.

**What "live" means.** Revoking a client stamps only the client row; its keys and
delegations keep their own `revoked_at`, as their own audit trail. So a key or a
delegation is live **iff its own `revoked_at` and its client's `revoked_at` are both
NULL**. Every reader either checks both or runs only after the client has been checked —
`IPartnerDelegationService.findLive`, for one, assumes its caller has already refused a
revoked client. "Was this delegation in force at time T" is
therefore `min(delegation.revoked_at, client.revoked_at)`.

**Audit.** Granting and withdrawing a delegation append `PARTNER_DELEGATION_GRANTED` /
`PARTNER_DELEGATION_REVOKED` to `company_event`, with the firm's name and kennitala in
`reason`, so they sit on the company's timeline beside its key events. The person who
granted or withdrew it is on the delegation row (`granted_by_national_id`,
`revoked_by_national_id`), for the same reason self-service keys record theirs there: a
company's own representative has no `doe_user` row. Firm-level operations (approving,
revoking a firm, its keys) emit no event — a firm is not a company in the register and has
no timeline; the actor columns on those rows are the audit.

**Applications.** A firm asks to be approved from island.is My Pages, naming its payroll
system; `doe_partner_client_application` holds the request. The firm's kennitala and the
person who submitted come from the login token, never from the request body; so does its
name, or from the RSK company registry when the token carries none. At most one
application per kennitala is `PENDING`, and a firm comes from at most one application. An
admin approves (which creates the `doe_partner_client` in the same transaction, through the
same rules as a direct approval, and copies `payroll_system_name` onto it) or rejects,
optionally with a reason the applicant sees. The row is its own audit record: a decision
is stamped once, conditionally on the row still being `PENDING`, and never rewritten.
Applying again after a rejection inserts a new row. One `PENDING` row per kennitala, by
partial unique index; a kennitala that is already a live client is refused.

**Decision email.** The firm may also give a `contact_email` when it applies. Once a
decision commits, the decision is emailed there, with the rejection reason if there is
one. The email is best effort: it is sent after the commit, only if the stored decision is
the one that request made, and a failed send is logged with the application id, never
retried and never undoes the decision. The firm also sees the decision on My Pages.
Without an address nothing is sent. `company.quarantined` does not apply: see "Quarantine".

**Provenance.** `report.partner_client_id` names the firm whose credential filed a report.
`(provider_type, provider_id)` records the channel and the caller's id but not the firm,
and "who actually submitted this" is the audit question. Null for every report not filed
under a client key; it cannot be backfilled.

## Mailbox delivery (island.is Pósthólf via OneSystems)

Some notices to a company must reach its island.is Stafrænt pósthólf. We do not talk to
island.is for that: Jafnréttisstofa's case system, One (OneSystems' OneExternalAPI), files
the PDF under a case and delivers it to the mailbox, and One is the Skjalaveita island.is
fetches the document from. So **no PDF is stored here**. One keeps the bytes; the row keeps
a SHA-256 and a size, so what was sent can be recognised if it is re-rendered. One
delivery is up to three calls to One (CreateCase, CreateDocument, SendDocToIslandIs), and
`mailbox_delivery` is the record that lets it resume. The service and the operator
runbook live in `libs/directorate-of-equality/modules/src/mailbox-delivery/` (its
`README.md`).

**Company-register messages.** An admin-authored message from the company view
(`company_email`) uses the editor's chosen channel for all recipients. Mailbox letters
use kind `COMPANY_MESSAGE_SALARY` or `COMPANY_MESSAGE_EQUALITY`, by the report type the
admin chose (`company_email.report_type`), keyed on the message's id. Each kind has its own
One case template (EFTIRLIT-SKYRSLA, EFTIRLIT-J-AAETLUN). The case is left open: One's
CreateCase reuses an open case for the same kennitala and template, so a company's
messages of one type share a case, apart from its reports'. Batches from before 21 Dec 2026
have no `report_type` and keep kind `COMPANY_MESSAGE` (the equality-plan template). Mailbox
letters never fall back to email: the send is refused if any selected company that is not
quarantined has no open mailbox, and a recipient whose mailbox closes after that is
`FAILED`.
`company_email_recipient.channel` records the chosen channel. A confirmed send also
records it on `company_event.channel` for the individual company's timeline.
`MAILBOX_UNCONFIRMED` is the recipient status for a letter One
may hold or have sent but did not confirm; it is not `FAILED`, so nobody resends a letter
that may already be in the mailbox, and its timeline entry is `CUSTOM_EMAIL_UNCONFIRMED`.
`company_email.heartbeat_at` is bumped before every recipient while a batch is sent, so the
resume task can finish a batch whose process died (no heartbeat for 40 minutes, created in
the last 24 hours) under the same delivery keys, rather than leave its rows `PENDING`. It is
also the claim token: each write is conditional on the value the run last wrote, so a run
whose batch the resume task took over stops instead of emailing its rows a second time.

**Why its own table, not `company_event`.** A delivery is state that moves: a row is
written, gains a case id, a document id, a send time, and may fail and resume in between.
`company_event` is insert-only (`ImmutableModel`), so the timeline could say that a notice
went out, but could not hold one that is halfway there. This table is a mutable resume
record.

**Why each id is saved as it arrives.** CreateDocument is not idempotent: repeating it
files a second copy. SendDocToIslandIs is safe to repeat with the same document: island.is
answers a repeat with "Færsla þegar skráð." (OneSystems, 26 Nov 2026). Each id One returns
is written the moment its call returns, and a resume skips every step whose id (or
`sent_at`) is already here, so a retry never files a second document. Just before either
of those two calls, `in_flight_step` is written; still set when the row is next claimed
means the process died mid-call: mid-CreateDocument the row becomes `UNCERTAIN`, mid-send
the send is made again.

**The lease.** `lease_token` / `lease_expires_at` stop two workers resuming one row at
once. A claim is one conditional `UPDATE ... RETURNING` on an unsettled row with no live
lease, compared on the database clock. Not `FOR UPDATE`, which would hold a connection
open across the calls to One.

**UNCERTAIN is terminal.** When the outcome of CreateDocument is unknown (a timeout, a
5xx, a `Success: false`, a process that died mid-call) the row becomes `UNCERTAIN` and no
code path moves it on. A person reconciles it by hand against One, following the runbook
in the module README. Retrying it automatically could file the same statutory notice
twice. A CreateCase failure of any kind, a definitive CreateDocument failure, and **any**
SendDocToIslandIs failure leave the row `FAILED` and retryable instead: `Success: false`
from the send means the mailbox did not take the document, and a resend of the same
document is safe (OneSystems, 26 Nov 2026). island.is's duplicate answer to it
(`Errors: ["Færsla þegar skráð."]` and nothing else) whose `DocumentId` is the document's
own `ItemID` (case aside), with no `ErrorNumber` or `ErrorMessage`, means the document is
already in the mailbox, and the row is `SENT`. A duplicate answer missing any of those is
a rejection like any other, and `FAILED`. Rows from before 26 Nov 2026 may be `UNCERTAIN`
at the send.

**The attempts cap.** A row is claimed at most `MAILBOX_DELIVERY_MAX_ATTEMPTS` (5) times;
every claim adds one to `attempts`. After that the service makes no call and reports the
row as `ATTEMPTS_EXHAUSTED`. CreateCase is retried on any failure on the unconfirmed
assumption that One finds-or-creates the case (TODO(OneSystems)), so without a cap a
permanent rejection would retry forever, and if that assumption is wrong each retry may
leave an orphan case in One. An operator re-arms a row by resetting `attempts` after
fixing the cause. The cap needs no schema: it is a condition in the claim, and
`mailbox_delivery_attempts_chk` only keeps the count non-negative.

**`last_error` is not for display.** It is cut to 500 characters and may hold One's own
`ErrorMessage`, which can echo the recipient's kennitala, name or the subject. Never
surface it unfiltered in a log, a UI or a ticket. `last_error_number` is stored only in the
client's loggable form (`toLoggableErrorNumber`), never raw.

**Company pinning.** `(company_id, national_id)` references `company(id, national_id)`,
reusing the `company_id_national_id_uq` unique constraint added for
`doe_partner_delegation` (#1542). The kennitala the notice went to and the company the row
names cannot disagree. No `ON DELETE`: this records mail that reached a real mailbox, and
deleting the company must not quietly erase it.

**Naming.** Unprefixed on purpose, following `company_email` (outbound email to
companies, also unprefixed); `doe_` is for service-level tables such as `doe_api_key` and
`doe_partner_*`.

| Column                  | Type                                                                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                    | `uuid` PK                                                                                                                                                                                                                                                                                               |
| `company_id`            | `fk → company`                                                                                                                                                                                                                                                                                          |
| `national_id`           | `text` (the recipient's kennitala as sent; pinned to `company_id` by the composite FK)                                                                                                                                                                                                                  |
| `kind`                  | `mailbox_delivery_kind_enum` (`OVERDUE_NOTICE`/`FINES_PRECURSOR`, and `SALARY_`/`EQUALITY_REPORT_` + `SUBMITTED`/`APPROVED`/`DENIED`/`DEADLINE_REMINDER`, and `COMPANY_MESSAGE_SALARY`/`COMPANY_MESSAGE_EQUALITY` for a company-register message; `COMPANY_MESSAGE` on batches from before 21 Dec 2026) |
| `idempotency_key`       | `text` (unique — the caller's key; a repeat call resumes this row)                                                                                                                                                                                                                                      |
| `subject`               | `text` (the document's title in One and in the mailbox)                                                                                                                                                                                                                                                 |
| `status`                | `mailbox_delivery_status_enum` (`PENDING`/`CASE_CREATED`/`DOCUMENT_CREATED`/`SENT`/`FAILED`/`UNCERTAIN`)                                                                                                                                                                                                |
| `in_flight_step`        | `mailbox_delivery_step_enum` (nullable — `CREATE_DOCUMENT`/`SEND_DOC_TO_ISLAND_IS` while in a call)                                                                                                                                                                                                     |
| `one_case_number`       | `text` (nullable — One's human-facing case number)                                                                                                                                                                                                                                                      |
| `one_case_item_id`      | `text` (nullable — the case CreateDocument files under)                                                                                                                                                                                                                                                 |
| `one_document_item_id`  | `text` (nullable — the filed document)                                                                                                                                                                                                                                                                  |
| `island_is_document_id` | `text` (nullable — SendDocToIslandIs's `DocumentId`, which is One's document `ItemId`, not an island.is id; may stay NULL on a SENT row)                                                                                                                                                                |
| `pdf_sha256`            | `text` (nullable — lowercase hex; both or neither with `pdf_size_bytes`)                                                                                                                                                                                                                                |
| `pdf_size_bytes`        | `integer` (nullable)                                                                                                                                                                                                                                                                                    |
| `attempts`              | `integer` (default `0`; claims so far, capped by the service)                                                                                                                                                                                                                                           |
| `last_attempt_at`       | `timestamptz` (nullable)                                                                                                                                                                                                                                                                                |
| `last_error`            | `text` (nullable — may echo recipient details; never surface unfiltered)                                                                                                                                                                                                                                |
| `last_error_number`     | `text` (nullable — loggable form only)                                                                                                                                                                                                                                                                  |
| `lease_token`           | `uuid` (nullable — both or neither with `lease_expires_at`)                                                                                                                                                                                                                                             |
| `lease_expires_at`      | `timestamptz` (nullable)                                                                                                                                                                                                                                                                                |
| `sent_at`               | `timestamptz` (nullable — set means One confirmed the send; the row is then SENT or UNCERTAIN)                                                                                                                                                                                                          |

CHECK constraints keep a forward status from outrunning its ids (`CASE_CREATED` needs the
case, `DOCUMENT_CREATED` the case and document, `SENT` those and `sent_at`), forbid a
marker on a settled row or a send marker without a document, and keep `sent_at` off every
status but `SENT` and `UNCERTAIN`. Indexes: a partial `mailbox_delivery_status_idx`
(`WHERE status <> 'SENT'`) for the retry scan and the operator's UNCERTAIN and exhausted
lists, and `mailbox_delivery_company_id_idx`.

A row settled by island.is's duplicate answer looks like any other `SENT` row: `sent_at` is
when the repeat was confirmed, not when the document first reached the mailbox, and no
column marks it. Only the warn line `Mailbox delivery <id>: island.is already had the document, recording it as sent` does.

## Notice outbox

`notice_outbox` holds the notices a company is owed: its report was submitted
(`REPORT_SUBMITTED`), approved (`REPORT_APPROVED`) or denied (`REPORT_DENIED`). Each row is
written in the same transaction as the change that owes it, so it commits or rolls back
with that change. doe-api's `NoticeOutboxTask` (every minute, under advisory lock
`DOE_TASK_JOB_IDS.noticeOutbox`) sends it afterwards; the logic is
`libs/directorate-of-equality/modules/src/notice-dispatch/`.

**Why an outbox.** The approve/deny emails used to go out from an after-commit hook. A
process that died between the commit and the send left an approved report the company
was never told about, with nothing to retry from. The row closes that: the notice is as
durable as the decision. It also keeps PDF rendering and sending in doe-api only. The
partner API submits reports too, but only writes the row; it has no Chromium and no mail
or OneSystems credentials.

**Channels.** With `ONESYSTEMS_ENABLED` off, approve and deny are emailed as before, and a
submission (which never had an email) waits `PENDING`: it is not picked until the flag is
on, so switching the flag off during a One incident holds receipts instead of dropping
them. With the flag on, every kind goes to the island.is mailbox through One (see "Mailbox
delivery" above) and the row records `channel = MAILBOX`, but only for a filing company on
the `onesystems_mailbox_allowlist` config row. Every other company's rows go as with the
flag off: approvals and denials emailed, receipts not picked. An approval or denial whose
mailbox delivery already got somewhere is not emailed when the flag goes off: one One
sent is recorded `DONE` by mailbox, an UNCERTAIN or interrupted-at-CreateDocument one is `FAILED` for a person,
and one whose document One holds unsent waits `PENDING` for the flag. With the flag on, a
mailbox kind with no case template or island.is classification holds its rows `PENDING`
without counting an attempt.

**Still owed.** A row is sent only while the report has a status its notice is owed in,
checked when it is sent: a receipt while the report is `SUBMITTED`, `POSTPONED` or
`IN_REVIEW`, an approval while it is `APPROVED`, a denial while it is `DENIED`. Otherwise
it is settled `SKIPPED`, `last_error` naming the status. That stops receipts held while
the flag was off from arriving after the decision once it goes on, and a decision held by
a quarantine from going out after the report was superseded. With the flag on, a row whose
mailbox delivery One may already have acted on is `FAILED` for a person instead, and one
whose delivery another worker is still running is held until it finishes. With the flag off,
a receipt is not picked at all, and an approval's or denial's delivery is checked before the
status (see "Channels"): one whose document One holds unsent stays `PENDING` whatever the
report's status. `SKIPPED` rows from before this rule are receipts settled with the flag off.

**Overdue rows.** Every `PENDING` row older than an hour that does not wait by design (a
quarantined company's, or a receipt the mailbox is closed to) is named in doe-api's daily
mailbox alert, `Notice outbox: N notices overdue`, with its `last_error`.

**Failed rows.** Nothing retries a `FAILED` row, so the company has not been told until a
person acts. Every row whose `processed_at` (written by every give-up) is within the last
week (`NOTICE_FAILED_ALERT_WINDOW_MS`) is named in the same daily alert,
`Notice outbox: N notices given up as FAILED and not re-driven`, with its `last_error`. The
window keeps a row someone has looked at and chosen to leave from being raised forever; a
re-driven row is `PENDING` again and drops out, and a fresh give-up starts a new week.

**Before turning the flag on, or adding a company to the allowlist.** Every receipt held
while the mailbox was closed to a company goes out once it opens (the flag on and the
company on `onesystems_mailbox_allowlist`), however old, if its report is still
`SUBMITTED`, `POSTPONED` or `IN_REVIEW`. They go
`NOTICE_DISPATCH_BATCH_SIZE` (20) rows per run, with the approvals and denials, once a
minute. List them first, and settle the ones too old to send `SKIPPED` (the cut-off is a decision for
Jafnréttisstofa, not a constant):

```sql
SELECT n.id, n.report_id, n.created_at, r.status
  FROM notice_outbox n JOIN report r ON r.id = n.report_id
 WHERE n.kind = 'REPORT_SUBMITTED' AND n.status = 'PENDING'
 ORDER BY n.created_at;

UPDATE notice_outbox
   SET status = 'SKIPPED', processed_at = now(),
       last_error = 'receipt held past the cut-off; settled before ONESYSTEMS_ENABLED went on'
 WHERE kind = 'REPORT_SUBMITTED' AND status = 'PENDING'
   AND created_at < '<cut-off>';
```

**Quarantine.** A row whose filing company is quarantined is not picked; it waits
`PENDING` and goes once the quarantine is lifted.

**Retries.** A failed send keeps the row `PENDING`, counts the attempt and waits five
minutes; after five attempts it becomes `FAILED`. A report with no usable contact or admin
email, or a report or denial event that is gone, is `FAILED` at once, because no retry will
change it. Every outcome is written outside the lock's transaction, so a failure later in
the run cannot roll back a row whose mail has already gone.

**Ids only.** The recipient, the text (the denial reason comes from the report's
`STATUS_CHANGED` event) and the documents are read from the report at send time.
`last_error` is the dispatcher's own short message, never a provider response, so unlike
`mailbox_delivery.last_error` it holds nothing personal.

**One row per kind per report.** `notice_outbox_report_kind_uq (report_id, kind)`: a report
is submitted once and decided once (approve is a compare-and-swap from `IN_REVIEW`, deny
from `IN_REVIEW`/`POSTPONED`; `DENIED` is final, and `APPROVED` only ever moves on to
`SUPERSEDED` when a newer report of the type is approved, which owes no notice), so a
second row is a bug, and the constraint fails the transaction that tried instead of mailing twice.
A report that lands `POSTPONED` gets its receipt at submission; the explanations that later
move it to `SUBMITTED` do not owe a second one.

| Column            | Type                                                                             |
| ----------------- | -------------------------------------------------------------------------------- |
| `id`              | `uuid` PK                                                                        |
| `kind`            | `notice_outbox_kind_enum` (`REPORT_SUBMITTED`/`REPORT_APPROVED`/`REPORT_DENIED`) |
| `report_id`       | `fk → report`                                                                    |
| `status`          | `notice_outbox_status_enum` (`PENDING`/`DONE`/`SKIPPED`/`FAILED`)                |
| `channel`         | `notice_outbox_channel_enum` (nullable — `EMAIL`/`MAILBOX`, set only on DONE)    |
| `attempts`        | `integer` (default `0`; sends tried)                                             |
| `last_attempt_at` | `timestamptz` (nullable)                                                         |
| `last_error`      | `text` (nullable — the dispatcher's own message)                                 |
| `processed_at`    | `timestamptz` (nullable — set exactly when the row leaves PENDING)               |

CHECK constraints: `channel` is set if and only if the row is `DONE`, `processed_at` if and
only if it is not `PENDING`, and `attempts` is non-negative. Indexes: partial
`notice_outbox_pending_idx` on `created_at` `WHERE status = 'PENDING'`, which narrows the
dispatcher's pick to the few `PENDING` rows (it orders them by `last_attempt_at` `NULLS FIRST`,
then `created_at`, so a held row, re-stamped on every look, goes to the back); the unique constraint leads with `report_id`, so it also serves the FK check
when a report is deleted.

**Re-driving a FAILED row.** A send is retried five times five minutes apart, so an outage
longer than ~20 minutes (a bad credential shipped and fixed an hour later) leaves its notices
`FAILED`. A re-driven row whose report has moved on since is settled `SKIPPED` rather than sent
(see "Still owed"), so a stale approval is not mailed. The exception is a decision whose document
One holds unsent while the flag is off: it stays `PENDING` until the flag is back on.

The dispatcher reads the row's `mailbox_delivery` row, keyed by the mailbox kind, the filing
company and the report id: with the flag on it resumes it, with it off it checks an approval's
or denial's before emailing (a receipt is not picked while the flag is off). Settle that row first, or the re-driven notice resumes the same
stuck delivery and fails again. The lookup returns the receipt's and the decision's deliveries
for the report, so match `kind` to the row:

```sql
SELECT id, kind, idempotency_key, status, attempts, in_flight_step,
       one_document_item_id, sent_at
  FROM mailbox_delivery
 WHERE idempotency_key LIKE 'mailbox-delivery:v1:%:' || (
         SELECT company_id FROM company_report
          WHERE report_id = '<report id>' AND parent_company_id IS NULL
       ) || ':' || upper('<report id>');
```

- `UNCERTAIN`, or `in_flight_step` = `CREATE_DOCUMENT`: reconcile it first, under
  "Reconciling an UNCERTAIN row" in the mailbox-delivery module README. (A send marker
  needs nothing: the next call sends again.) If One sent it, the row becomes `SENT` and the
  re-driven notice is recorded `DONE` without a second send.
- `attempts` at 5: fix the cause and re-arm it ("Exhausted rows" in the same README).
- No row, or `SENT`: nothing to do first.

Then put the outbox row back to the state it was born in. Three CHECKs tie columns to `status`:
`processed_at` is set exactly when the row is not `PENDING` (`notice_outbox_processed_chk`), and
`channel` exactly when it is `DONE` (`notice_outbox_done_chk`, `notice_outbox_channel_chk`). A
`FAILED` row has no channel, so only `processed_at` needs clearing. `attempts = 0` is what restores
the five retries, and clearing `last_attempt_at` lets the next run pick the row up at once:

```sql
UPDATE notice_outbox
   SET status = 'PENDING', processed_at = NULL, attempts = 0,
       last_attempt_at = NULL, last_error = NULL
 WHERE id = '<notice id>' AND status = 'FAILED';
```

## Report identifier

`report.identifier` is a six-uppercase-letter handle (`KTPQZW`) that exists so a report can be referred to — in a ticket, an email, a phone call — without quoting the company's kennitala. It carries no meaning and is derived from nothing about the report; that is the point. It is also what the admin report search matches on (`report/utils/filters.ts`), and it prints on the equality PDF.

**Who assigns it.** The server, always. No request DTO carries an `identifier` field, and no caller may choose one. `ReportIdentifierService.allocate` mints it: `ReportCreateService` on insert (both the applicant direct-submit and the admin-created paths), `ReportDraftSubmitService` at submit for a draft-born report.

**Why a DRAFT has none.** A draft is invisible to reviewers until it is submitted, and abandoned drafts are reaped after six months — a code handed out at draft-create would be spent on a row that may never exist. So `identifier` is NULL for the whole DRAFT phase and stamped once, at submit.

**Uniqueness.** A partial unique index (`report_identifier_unique_idx`, `WHERE identifier IS NOT NULL`) guarantees no two reports share a code; NULL drafts coexist freely. `allocate` additionally probes with `count` before returning a candidate, which removes the birthday collision against committed rows (~17k reports for a 50% chance of some pair colliding) without ever reaching an error path. The probe cannot close the concurrent window — under the request's CLS transaction it cannot see another request's uncommitted insert at all — so the index is what actually enforces it, rejecting the write rather than storing an identifier the admin search would find twice.

A rejected write is mapped to **503** by `rethrowReportWriteError`, not the 400 that `SequelizeExceptionFilter` gives every `UniqueConstraintError` by default. The distinction matters: the payload was fine and retrying succeeds, so a 400 would tell island.is a good submission was malformed and must not be retried. There is no in-place retry — probe and insert share the request's CLS transaction, so catching the violation leaves it aborted, and a `SAVEPOINT` on every report creation is not worth an event with a ~1-in-309M chance per concurrent pair.

**Release coordination (#1406).** `identifier` used to be a field on every creation payload — `CreateReportDto`, `CreateEqualityReportDto`, `SubmitSalaryReportDto`, `SubmitEqualityReportDto` — and was removed when minting moved server-side. The global `ValidationPipe` runs `whitelist: true` with **no** `forbidNonWhitelisted`, so a caller still sending one gets no error: the field is silently stripped and a different code is minted. That failure is invisible on both sides — if island.is persists or displays the code it sent, the applicant quotes a handle the reviewer's identifier search (`report/utils/filters.ts`) will never match. **The island.is client must stop sending `identifier` and read it back from the report response instead** (`GET /application/reports/:providerId` → `ApplicationService.getReport`). No deploy ordering is required in either direction; the only requirement is that the client is updated.

## Audit timeline (events + comments)

Two parallel streams capture what happens to a report after draft. The admin UI renders them as a unified, per-status-bucket timeline.

- **`report_event`** — immutable, system-generated audit rows. Emitted on state-changing actions: submission, reviewer assignment / unassignment, status transitions, applicant in-place edits (`EDITED`), supersession, withdrawal (`WITHDRAWN` on auto-withdrawal; `STATUS_CHANGED` on applicant withdrawal), and the system auto-review verdict (`SYSTEM_AUTO_REVIEW`; audit-only, see "System auto-review"). Daily fines are tracked on the **company**, not the report, so they emit a `company_event` (`FINES_STARTED` / `FINES_STOPPED`) rather than a `report_event`. Never edited, never deleted.
- **`report_comment`** — human-written messages. Either **internal** (reviewer-to-reviewer, hidden from the company) or **external** (reviewer ↔ company admin, visible to both sides). Company admins can post on external comments only.

### Mutability

- Events are insert-only. No edits, no deletes.
- Comments are **immutable after insert** (no edit flow). Authors may soft-delete their own comment (`deleted_at` stamped); deleted rows are hidden entirely from the rendered thread — no tombstone. Reviewers delete only their own comments; company admins ditto. System events cannot be deleted regardless of actor.

### Author model

- `report_event.actor_user_id` — fk → `doe_user` (nullable). Null means company admin (e.g. `SUBMITTED`) or cron/system.
- `report_comment.author_kind` — `REVIEWER` or `COMPANY`:
  - `REVIEWER` → `author_user_id` points to the reviewer's `doe_user` row.
  - `COMPANY` → `author_user_id` is null; display identity is hydrated from the parent `report.company_admin_*` cached fields. Company admins are intentionally not captured in `doe_user` (see Tables → `doe_user`).

### Visibility

- `report_event` is reviewer-facing only. Company admins don't see the event stream.
- `report_comment.visibility`:
  - `INTERNAL` — reviewer-only. Valid only when `author_kind = REVIEWER`.
  - `EXTERNAL` — visible to reviewers and the company admin. Both sides can post.

Notification / email side effect on `EXTERNAL` insert is a service-layer concern, not modeled in the schema.

### Timeline grouping by status

Both tables carry a `report_status` snapshot stamped at insert time. The admin UI groups the timeline into buckets per lifecycle state (`DRAFT`, `SUBMITTED`, `IN_REVIEW`, …).

- For regular events and all comments, `report_status = report.status` at the moment of insert.
- For `STATUS_CHANGED` events, `report_status = to_status` — the transition row opens the bucket for the new status rather than closing the old one, so each bucket reads top-down starting with "moved to X".

The snapshot never mutates; buckets remain stable as the report moves through later states.

### System auto-review (soft verdict)

On submission a freshly created report is run through the `report-auto-review` module (`ReportAutoReviewService`), which reaches a soft verdict and records it as a `SYSTEM_AUTO_REVIEW` `report_event`. The verdict lives on the event's `system_decision` column (`AutoReviewDecisionEnum`: `AUTO_APPROVE` | `NEEDS_REVIEW`); the human-readable reasoning is stored in the event's `reason` text.

This is **audit-only**: during the soft phase the verdict **never changes the report's status** — the report still waits in the reviewer queue regardless. `system_decision` is a first-class column rather than an overloaded status so "how often would we have auto-approved?" is a direct query. `EQUALITY` reports are narrative and abstain.

## Public snapshot flow

On the `APPROVED` transition, the system inserts a row into `public_report`. This row is:

- **Anonymized** — no company name, no national ID, no personal data. Only `size_bucket`, `isat_category`, and precomputed salary aggregates.
- **Detached** — `source_report_id` exists for internal traceability but is never exposed on the public API.
- **Immutable** — insert-only, no `updated_at`, no `deleted_at`. Once published, it stays as-is.
- **Precomputed** — all six directional `salary_difference_*` permutations are written. The public site does zero math; it just renders.

If a mistake is discovered post-publication, the retraction flow (TBD) kicks in. Until that's designed, assume public rows are permanent.

## Fines accrual

When a company misses its deadline it may be placed into the **daily-fines process**. That process — issuing and tracking the actual fines — is handled **outside this system** (the matter is escalated and dealt with elsewhere). This database only records **that** a company is in the process, not the individual fines.

- Modeled as a single boolean flag, `company.fines_started`, defaulting to `false`.
- An admin toggles it **both ways** (`PATCH /api/v1/companies/:id/fines`). `true` tells admins "this company is being handled in the fines process — don't act on it through the normal flow"; `false` clears it once the matter is resolved.
- The "when" + an optional reason are captured on the emitted `company_event` (`FINES_STARTED` / `FINES_STOPPED`) so the company timeline carries the full audit. The flag itself stores no timestamp.
- The list endpoint exposes a `finesStarted` filter so admins can see exactly which companies are in the process.

No accrual table and no cron: the fines themselves live outside this system, so the earlier per-report `report.fines_started_at` timestamp, the `report_fines_cron_idx` index, and the planned `report_fine` accrual table were all removed.

### Overdue reports (the prompt to act)

So admins know **when** to consider starting the fines process, the company list surfaces overdue obligations. `company.next_equality_report_due_at` / `next_salary_report_due_at` hold each company's next due dates — seeded for the launch cohort, then advanced by the approval flow (`approve()` sets them to the new report's `valid_until`); nullable when there's no obligation. Two derived booleans, `equalityReportOverdue` / `salaryReportOverdue` (computed in SQL on read, not stored), are `true` when the matching due date is in the past. They drive an overdue indicator in the UI plus an `overdue` list filter and a `nextReportDue` sort, so an admin can spot a lapsed company and decide whether to flag it into the fines process.

## Quarantine

`company.quarantined` is an **admin-only halt switch**. While a company is quarantined, the system performs **no outbound report activity** for it: scheduled jobs (eventual crons), emails / notifications, and any other automated touchpoint must skip a quarantined company. It is a hard "leave this company alone" signal, distinct from `fines_started` (which says the company is being handled elsewhere) and from `status` (its lifecycle state) — a company can be any status and still be quarantined.

- **Purely manual.** There is no computed signal that decides quarantine. An admin sets it for a specific, agreed-upon case — typically after direct discussion with the company.
- **Boolean flag**, `quarantined`, defaulting to `false`. An admin toggles it **both ways** (`PATCH /api/v1/companies/:id/quarantine`); `true` halts, `false` lifts.
- The "when" + an optional reason are captured on the emitted `company_event` (`QUARANTINED` / `UNQUARANTINED`) so the company timeline carries the full audit. The flag itself stores no timestamp.
- The list endpoint exposes a `quarantined` filter.

**Enforcement is the caller's responsibility.** This database/flag only records the decision; every outbound code path (mail service, scheduled jobs, notification hooks) must check `company.quarantined` and skip quarantined companies, partner-client applications excepted (below). The gates so far: the deadline-reminder task leaves quarantined companies out of its query; the notice dispatcher does not pick a `notice_outbox` row whose filing company is quarantined, so the receipt, approval or denial waits until it is lifted; and `deliverToMailbox` refuses a quarantined company before it writes anything.

**Not covered: partner-client applications.** Quarantine concerns a company's own
obligations here, such as its reports. Whether a firm may act as a partner client is a
separate question, so a quarantined company can still apply to become one, and the
decision email on its application (see "Decision email") is sent as usual.

## Application-facing reads and writes

The `application` module is the company-admin API surface. It reuses reviewer-side domain services where possible, but applies company-specific ownership and visibility rules at the boundary:

- `GET /api/v1/application/company` resolves the JWT national ID to a live `company` row.
- `GET /api/v1/application/reports/equality/active` returns whatever currently meets the company's equality obligation, and **`source` says which of the two it is** — read it before anything else on the response. `REPORT` is a report filed here: `type = EQUALITY`, `status = APPROVED`, `valid_until > now()`, joined through `company_report.company_id`. If multiple active rows exist, the service orders by `approved_at DESC` and returns the most recently approved row. The response carries `provider_id` alongside `id` and `identifier`, because it is the only one of the three the applicant can read the report back with — `GET /application/reports/:providerId`. `id` resolves only against the admin-only `GET /reports/:id`, and `identifier` is a human-facing display code. For a report that did not originate on island.is, `provider_id` is the prefixed read handle (`partner:…` or `system:…`, below), which opens it on the read routes but not the write ones; with no `provider_id` it has no applicant route. `LEGACY` is an unexpired `legacy_report.equality_valid_until` — the register load mints no `report` row for those (see "Gating rule"), so there is nothing to quote: `id`, `identifier`, `provider_id` and `approved_at` are **all** null and only `valid_until` is populated, as the end of the stated calendar day. Branch on `source`, not on a null `id`. A 404 means neither kind of coverage is in force.
- `GET /api/v1/application/reports/salary/eligibility` returns whether the company may submit a salary report right now, plus what filing early would cost it — see "Filing early". Always 200; `eligible = false` with `reason = MISSING_EQUALITY_REPORT` when nothing covers the company's equality obligation and its sector is not exempt. A plan-less sveitarfélag reads `eligible = true` here while `GET …/equality/active` still 404s for it — the two answer different questions, and a client must not gate the salary submission on the second.
- `POST /api/v1/application/reports/equality` and `POST /api/v1/application/reports/salary` accept application-facing bodies with one explicit `company` object for the authenticated parent and an optional `subsidiaries[]` array containing subsidiary names/national IDs. Missing or empty `subsidiaries` means no subsidiaries. The application service maps that to the internal `companies[]` snapshot shape before delegating to report-create.
- **Applicant read handles.** `GET /api/v1/application/reports` lists every report filed for the company, whichever channel filed it, and its read routes (detail, equality PDF, outliers, comment thread) open each one. The handle depends on the stored tuple: an island.is report is its bare application id, as before; a partner-filed one is `partner:<the firm's own id>`, resolved under `OTHER` with the **token company's** kennitala as the namespace, so another company's partner report cannot be named; a Directorate-entered one is `system:<provider_id>`. Never `report.id`. A report with no `provider_id` has no handle: it is neither listed nor openable. Ownership (`isReportOwnedBy`) is the same rule on the list and every read route. The write routes (equality-content edit, outlier edit, posting a comment, withdraw) still take only the bare island.is id: a report filed through another channel is changed through that channel. The rule lives on the channel (`toReadHandle` / `resolveReadHandle` in `provider-channel.ts`), so the partner API, which shares `ApplicationService`, still reads only what it filed. Each list row carries `submittedVia` (`ISLAND_IS`, `SERVICE_PROVIDER`, `DIRECTORATE`) and `importedFromExcel`.
- `GET /api/v1/application/reports/:providerId` is company-facing detail, not the reviewer detail DTO. Lookup is by the read handle above, never internal `report.id` (the applicant never sees the DoE-side id). The resolved company must own the parent `company_report` row (`parent_company_id IS NULL`). The response includes all participating company snapshots, external comments only, salary result/outlier data for salary reports, the linked equality summary for salary reports, equality narrative content for equality reports, and the latest denial reason when the report is `DENIED`. It does not expose the reviewer event timeline or internal comments.
- `POST /api/v1/application/reports/:providerId/comments` posts an external comment on the applicant's own report.

### Applicant edit endpoints

In-place edits are exposed for the two narrow corrections the applicant flow needs after submission. Both are authenticated against the upstream `(provider_type, provider_id)` tuple (same ownership check as the GET, with `providerType` defaulting to `ISLAND_IS`) and emit an `EDITED` `report_event` row on success.

- `PUT /api/v1/application/reports/:providerId/equality-content` — replaces the narrative body of an `EQUALITY` report. Allowed only when `status = IN_REVIEW` (i.e. the reviewer has picked the report up and asked for changes via comment). Status is preserved on success.
- `PUT /api/v1/application/reports/:providerId/outliers` — replaces outlier explanations on a `SALARY` report. All-or-none: the submitted set must match the lágmarksmengi exactly (read from `report_result.wage_gap_decomposition_snapshot.employees` filtered to `inMinimumSet = true`); duplicates, extras, or missing rows all reject 400. Allowed in two statuses:
  - `POSTPONED` — primary path. The submitted body must include all four explanation fields per row (`reason`, `action`, `signatureName`, `signatureRole`). On success the row's explanation columns are filled and status transitions `POSTPONED → SUBMITTED`, emitting both an `EDITED` and a `STATUS_CHANGED` event.
  - `IN_REVIEW` — correction path. Reviewer asked for outlier-row corrections via comment; the applicant edits without changing status. Only `EDITED` is emitted.

A future endpoint may handle other in-place edits after admin/applicant communication; everything else still requires a fresh upstream submission.

### Equality report attachments (fylgiskjöl)

An equality report has one main plan, stored on `report` (`equality_report_content`, HTML or a verbatim PDF). Next to it a company may send up to **6** supporting files of up to **4 MB** each — `.pdf`, `.docx`, `.xlsx` or `.xls` — because some keep their action plans (aðgerðaáætlanir) in Excel. They live in `report_attachment` (see the table below).

- **Reviewer-only.** Attachments are listed and downloaded in the admin web. They are not merged into the approval PDF, not attached to the approval email and not archived to the company-files bucket.
- **When.** Added or removed while the report is `DRAFT` or `IN_REVIEW` — the same correction window as `PUT …/equality-content` — checked against the status read under a `FOR UPDATE` lock on the report, so a write cannot land on a report a reviewer decided meanwhile. A write on a draft refreshes its `updated_at`, so the stale-draft reaper counts it as activity. A draft's attachments carry through submit, because submit transitions the same `report` row. A change during `IN_REVIEW` marks the thread answered and emits `EDITED`, as a content edit does.
- **Ownership.** A `DRAFT` is owned through `report.company_national_id` (it has no `company_report` snapshot yet), a submitted report through its parent `company_report` row. Both miss with the same 404.
- **Transport.** Never inside a JSON or GraphQL body — island.is's GraphQL gateway caps requests at 350kb. The applicant asks for a presigned PUT (`POST …/equality-attachments/presign`, boundary `doe-imports/equality-attachment/`), uploads the bytes to the DOE imports bucket, then registers the key (`POST …/equality-attachments`). The API reads the object with the 4 MB cap pushed into the download, checks the bytes against the extension (`%PDF-`; zip for `.docx`/`.xlsx`, refusing a `vbaProject.bin` part; OLE for `.xls`), counts under a `FOR UPDATE` lock on the report row and inserts. The staged object is deleted after the request commits, once the row is confirmed to have landed — an error later in the request leaves the upload in place for a retry. The bucket's 24-hour lifecycle rule is the backstop for a delete that fails.
- **Retention.** Attachments live exactly as long as their `report` row. A withdrawn report keeps them (`withdraw` only changes the status), a pruned stale draft loses them by cascade, and a submitted report is never deleted. These are free-form files that may name employees, so this matters more for them than for structured report data; a retention rule for reports would cover them by cascade.
- **Reviewers never see a draft's attachments**: the admin routes 404 for a `DRAFT`, as the admin report detail does.
- **Downloads** (`GET /reports/:id/attachments/:attachmentId`, admin) are always `Content-Disposition: attachment` with `nosniff`, and the content type comes from the stored extension.

Endpoints: `POST /application/reports/:providerId/equality-attachments/presign`, `POST|GET /application/reports/:providerId/equality-attachments`, `DELETE /application/reports/:providerId/equality-attachments/:attachmentId`; admin `GET /reports/:id/attachments` and `GET /reports/:id/attachments/:attachmentId`.

**The main plan's PDF can take the same route.** Inline base64 (`equalityReportPdf`) stops working above ~260 KB behind island.is's 350kb cap, so the applicant may instead presign (`POST …/equality-content/presign`, no body, PDF only), upload, and send the key as `equalityReportPdfKey` on `PATCH …/draft` or `PUT …/equality-content`. The API reads the object with the 4 MB cap, base64-encodes it and hands it to the same `resolveEqualityContent` an inline PDF goes through, so the plan lands in `equality_report_content` byte-for-byte as if it had been sent inline; nothing downstream reads which route it took. The staged object is deleted after commit once the row is confirmed to hold that key's plan (`equality_report_pdf_key` matches); there is never an S3 copy of a stored plan to clean up on replace or draft delete. Keys are scoped to the report, `doe-imports/equality-plan/<reportId>/<uuid>.pdf`, and a key is refused on any other report before anything is read: a stored plan can be downloaded by whoever registered it, so a leaked key must not let another company register and read it. The key that delivered the current plan is kept in `report.equality_report_pdf_key`, so a client that retries after a lost response — resending a key whose object is already gone — gets the success it missed instead of an error; the column is cleared by every other plan write, so a key whose plan has since been replaced is not treated as a retry. It carries through draft submit, as the plan does, so the answer to a resend is the same in every round: 200, the plan untouched, the thread handed back (`RESPONSE_RECEIVED`) and no second `EDITED`. Inline base64 stays supported.

## Daughter companies

Large companies often report on behalf of their corporate group. The `company_report` table captures this — one row per participating company per submission, with the submitted company identity and details (name, national ID, address, headcount, ISAT category) snapshotted so later third-party changes don't rewrite history:

- One row per (company, report) pair.
- `parent_company_id` (nullable) points to the parent company in the group. A row with `parent_company_id = NULL` is the top-level reporter; rows with it set are subsidiaries.
- All employees of all companies in the group are listed on the same `report`. Reviewers see the full company list by reading `company_report` for that report.

Application-side submit receives the parent as `company` and subsidiaries as `subsidiaries[]`. The parent national ID must match the JWT-resolved company; subsidiary national IDs must be unique and cannot be the parent. Subsidiary snapshot details are resolved through the company module, which currently has a placeholder implementation until the external company API is wired in. `average_employee_count_from_rsk` is not accepted in submit payloads; report creation snapshots it from the live `company` row, where it is admin-controlled.

The schema does **not** track which specific company paid which specific employee. Aggregate visibility (the list of participating companies) is sufficient for the audit.

## Salary-data basis

A salary report's figures come from one of two places, and which one it is changes how the numbers should be read — so the submittee declares it rather than us inferring it. `report.salary_data_basis` carries the declaration:

- `MONTH` — the figures are one specific payroll month's. Which month is in `report.salary_data_period`, stored as a `date` on the 1st (the value has month precision; any day a client sends is normalised to the 1st).
- `AVERAGE` — the figures are a twelve-month average. No single month applies, so `salary_data_period` stays `NULL`.

Both columns are nullable at the DB level, because the same table holds `EQUALITY` rows (no salary data at all) and because a `SALARY` row starts as a `DRAFT` that is filled in field by field — the applicant may pick the basis in one PATCH and the month in the next. Requiredness is therefore a **submit-time** rule, enforced identically on all three submit paths (application portal, admin web, draft submit): the basis must be declared, and a `MONTH` basis must name its month, or the submit is rejected with 400. Reports submitted before the field existed are `NULL` on both columns.

Two CHECK constraints hold the invariants that are true at every point in a draft's life, so they never block an in-progress edit: an `AVERAGE` basis never carries a month, and a stored month is always the 1st. Declaring `AVERAGE` clears any month already entered, so a basis switch cannot leave a stale month behind.

## Criteria scoring (how a report is evaluated)

Each report is evaluated against a set of weighted criteria:

- `report_criterion` — top-level buckets (e.g. "equal pay for equal work"). Each has a `weight` and a `type` (`STATIC`, `CONDITION`, `CONTINUOUS`, `PERSONAL`).
- `report_sub_criterion` — sub-buckets within a criterion, also weighted.
- `report_sub_criterion_step` — ordered scoring steps within a sub-criterion. Each step has a `score`, which the server derives from the step's place on its scale and the sub-criterion's weight, on every channel. A draft sync re-derives it whenever sub-criteria or steps change.
- Which steps apply to which role is captured in `report_employee_role_criterion_step`.
- Which steps apply to a specific employee personally is captured in `report_employee_personal_criterion_step`.
- Salary outlier justifications (special circumstances) are grouped in `report_outlier_group` — each group owns the shared `reason`, `action`, and signature fields — with `report_employee_outlier` joining each detected outlier employee to its group.

The final `score` on `report_employee` is derived from the steps that apply to that employee — the sum of `report_sub_criterion_step.score` across the steps reachable via the employee's role (`report_employee_role_criterion_step`) and via their personal assignments (`report_employee_personal_criterion_step`), with steps assigned through both sources counted once. The total is computed at submission and persisted on the row; reviewers read it as-is. While a report is still a `DRAFT` the score is **not** persisted (`report_employee.score` is `NULL`) — it is derived on read for the applicant's preview and only frozen onto the row at submit.

## Results aggregation

`report_result` holds one immutable report-level snapshot of **reglulegt tímakaup** — `(baseSalary + additionalSalary) / paidHours`, where `additionalSalary` is the derived sum of the three FIXED sub-component columns (see `report_employee`). `bonusSalary` is deliberately absent from the numerator: tilfallandi greiðslur stopped counting toward regluleg laun with Excel template 2.0, and `paid_hours` narrowed to match. It is stored as JSONB because the service reads results by `report_id` rather than querying individual metrics in SQL, and it carries report-level totals plus score-bucket breakdowns.

There was previously a _second_ snapshot for base pay alone (`baseSalary / workRatio`). It is gone, and not merely as a simplification: with an **hours** denominator, dividing a base-pay-only numerator by hours that include the overtime which earned the additional and bonus pay is arithmetically incoherent. Under the old full-time-equivalent divisor both variants were coherent; under this one, only the total-pay numerator is. The column is named `salary_snapshot` rather than reusing `base_snapshot` so the name cannot outlive the meaning.

The same row also snapshots the **Oaxaca-Blinder decomposition** (`wage_gap_decomposition_snapshot`): the two displayed gap figures, the pooled fit on `log(tímakaup)`, each employee's contribution to the unexplained term, and the lágmarksmengi derived from it. `oskyrtPercent` there is the figure the statutory benchmark tests — _not_ `salary_snapshot.totals.salaryDifferences.maleFemale`, which is the unadjusted cohort-mean gap; the two land on opposite sides of the line on real data.

There was previously a third snapshot, `outlier_analysis_snapshot`, holding a per-employee ±1,95% verdict against a fitted line plus four level-space regressions. It retired with the band: compliance is decided company-wide now, and the employees an úrbótaáætlun must account for are the lágmarksmengi. Its regression block was read by nothing — the chart computes its own line at request time. `report_role_result` was dropped in the same batch: written by no code path since it was created, and the last holder of the retired base/full pair.

The row is write-once at submission — computed in the same transaction that persists the report, so reviewers can read the aggregates as soon as they pick the report up. It is not edited by humans, and the approval transition does not recompute it. (Contrast with `public_report`, which is published only on the `APPROVED` transition.)

### Three genders (calculation `v5`): kynsegin are their own cohort

Until `v5` `NEUTRAL` was folded into `FEMALE` at aggregation time ("M vs F+N"). Since `v5` there are three genders, every gap is measured against men, and only men vs women is binding:

- `salary_snapshot` keeps `female` (women only) and `neutral` (kynsegin only) apart, in `totals` and in every score bucket's metrics and `counts`.
- The binding decomposition is **men vs women only**: kynsegin rows are removed before the pooled fit, so they can never be in the lágmarksmengi. Its `counts.neutral` is the full kynsegin headcount.
- Men vs kynsegin is computed separately, for information only, into `neutral_comparison_snapshot`.
- Ábendingar are measured against a gender-blind fit over everyone, frozen in `pay_dispersion_basis_snapshot`.

**No backfill.** Rows frozen before `v5` keep their bundled figures (`female` includes kynsegin, `neutral` empty). The live statistics endpoints and the PDF follow each report's `calculation_version`, so a pre-`v5` report still reads as filed — see `report-result/lib/calculation-version.ts`. Methodology and the reasoning: [`docs/launagreining.md` §11](../docs/launagreining.md#11-kynsegin--a-third-gender). The migration's `down` refuses while any `v5` row exists: dropping the two columns then would lose frozen figures that cannot be recomputed.

### Reconstructing the gender-vs-score chart from a stored result

The same chart shape that `buildChartFromEmployeePoints` produces for the application-side preview can be rebuilt from a persisted `report_result` row:

- **Scatter points** — on a `v5` row, `pay_dispersion_basis_snapshot.employees[*]` carries `ordinal`, `score`, `gender` and `hourlyWage` for **every** usable employee, kynsegin included (the API exposes them as `chartPoints`). On older rows use `wage_gap_decomposition_snapshot.employees[*]`, which covered everyone then; since `v5` it holds men and women only, and is empty when the binding gap is blocked.
- **Expected-pay curve** — each employee's `expectedHourlyWage` is `exp(fitted)` from `pooledFit`, so in krónur space the model is a curve rather than a straight line. Both renderers draw that curve: the admin chart samples it, and `report-pdf/lib/salary-chart-svg.ts` does the same.

  ⚠️ The live chart endpoint still returns a `regressionLine` fitted in **level space**, and it is now read by **nothing** — the PDF was its last consumer and was moved to `pooledFit`, because drawing a level line beside a table of log-fit figures let the two contradict each other (they disagree by 45,6% at the bottom of the demo cohort's score range). It remains on the wire only because removing it means touching the DTO and regenerating the client. Do not wire it up again.

- **Score-bucket overlay** — bucket-level aggregates (median, average, gender breakdowns, counts) live in `salary_snapshot.scoreBuckets`. Join on the bucket range when an overlay is needed. Per-employee bucket placement is no longer stored: it existed for the retired band.
- **No tolerance band.** The chart used to shade `predicted × (1 ± allowedDifferencePercent / 100)` and call points outside it outliers. That rule is gone — see "Retiring the ±band" under "What counts as an outlier" — and nothing shades a corridor now, because a corridor that decides nothing while looking exactly as it did would read as a finding.
- **Highlighting** — mark `inMinimumSet` employees if the chart needs to show who the úrbótaáætlun covers.

Bucket placement is informational only, and always was. Compliance is decided by the company-wide óskýrt figure against the benchmark — never by an individual's distance from any line, bucket median or otherwise.

## Enums

| Enum                                 | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GenderEnum`                         | `MALE`, `FEMALE`, `NEUTRAL`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ReportProviderEnum`                 | `SYSTEM`, `ISLAND_IS`, `OTHER`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ReportCriterionTypeEnum`            | `RESPONSIBILITY`, `STRAIN`, `CONDITION`, `COMPETENCE`, `PERSONAL`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ReportStatusEnum`                   | `DRAFT`, `SUBMITTED`, `POSTPONED`, `IN_REVIEW`, `DENIED`, `APPROVED`, `SUPERSEDED`, `WITHDRAWN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ReportTypeEnum`                     | `SALARY`, `EQUALITY`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `SalaryDataBasisEnum`                | `MONTH`, `AVERAGE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ReportEventTypeEnum`                | `SUBMITTED`, `ASSIGNED`, `UNASSIGNED`, `STATUS_CHANGED`, `SUPERSEDED`, `EDITED`, `WITHDRAWN`, `SYSTEM_AUTO_REVIEW`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `AutoReviewDecisionEnum`             | `AUTO_APPROVE`, `NEEDS_REVIEW`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `CompanyStatusEnum`                  | `ACTIVE`, `INACTIVE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `CompanySizeEnum`                    | `UNKNOWN`, `SMALL`, `MEDIUM`, `LARGE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `CompanyEventTypeEnum`               | `CREATED`, `STATUS_CHANGED`, `FINES_STARTED`, `FINES_STOPPED`, `QUARANTINED`, `UNQUARANTINED`, `EQUALITY_REPORT_DEADLINE_REMINDER_SENT`, `SALARY_REPORT_DEADLINE_REMINDER_SENT`, `EQUALITY_REPORT_DEADLINE_REMINDER_NO_EMAIL`, `SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL`, `EQUALITY_REPORT_DEADLINE_REMINDER_UNDELIVERED`, `SALARY_REPORT_DEADLINE_REMINDER_UNDELIVERED`, `EQUALITY_REPORT_DEADLINE_REMINDER_UNCONFIRMED`, `SALARY_REPORT_DEADLINE_REMINDER_UNCONFIRMED`, `API_KEY_ISSUED`, `API_KEY_REVOKED`, `PARTNER_DELEGATION_GRANTED`, `PARTNER_DELEGATION_REVOKED`, `CUSTOM_EMAIL_SENT`, `CUSTOM_EMAIL_FAILED`, `CUSTOM_EMAIL_SKIPPED`, `CUSTOM_EMAIL_UNCONFIRMED`, `EQUALITY_REPORT_DUE_DATE_CHANGED`, `SALARY_REPORT_DUE_DATE_CHANGED`, `SECTOR_CHANGED` |
| `ApiKeyOriginEnum`                   | `ISLAND_IS`, `ADMIN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `PartnerClientApplicationStatusEnum` | `PENDING`, `APPROVED`, `REJECTED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ApiKeyScopeEnum`                    | `salary:submit`, `equality:submit`, `report:read`, `scoring:write`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `CompanyReminderTierEnum`            | `SIX_MONTHS`, `TWO_MONTHS`, `TWO_WEEKS`, `DUE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `CompanyEmailRecipientStatusEnum`    | `PENDING`, `SENT`, `FAILED`, `SKIPPED_NO_EMAIL`, `SKIPPED_QUARANTINED`, `MAILBOX_UNCONFIRMED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `CompanyEmailChannelEnum`            | `EMAIL`, `MAILBOX`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `CommentVisibilityEnum`              | `INTERNAL`, `EXTERNAL`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `CommentAuthorKindEnum`              | `REVIEWER`, `COMPANY`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Naming conventions

- **Singular table names** (`report`, `company`, `report_employee`, ...). One row = one entity, which maps 1:1 to the ORM class name (`ReportModel` ↔ `report`) and avoids the mental flip when reading code vs. SQL.
- **No app-level prefix** (e.g. no `doe_` in front of every table). The schema lives in its own DB namespace for this service — cross-app collisions aren't a concern here. **Exception:** `doe_user` is prefixed because `user` is a reserved word in Postgres.
- **FK columns use `<referenced_table>_id`** (e.g. `report_id`, `report_criterion_id`, `reviewer_user_id` points to `doe_user`). For `doe_user`, FK columns drop the `doe_` prefix (`reviewer_user_id`, not `reviewer_doe_user_id`) since `user_id` is unambiguous in context.
- **Join tables are also singular**, named after both sides or their relationship (e.g. `company_report`, `report_employee_role_criterion_step`).
- **Latin plurals normalized to singular** — `criteria` → `criterion`, `results` → `result`. Even when awkward to English ear, consistency wins.
- **Enums named in PascalCase with `Enum` suffix** (`GenderEnum`, `ReportStatusEnum`). This doc keeps enum casing as-is (not singularized).

Repo-wide context: other DMR apps (Legal Gazette, Official Journal) have historically mixed singular and plural table names. DoE chose strict singular for this service — no retroactive renames expected in the other schemas.

## Common columns

Default (most tables):

| Column       | Type        |
| ------------ | ----------- |
| `created_at` | `timestamp` |
| `updated_at` | `timestamp` |

No `deleted_at`. Report lifecycle handled via `report.status` enum — children filtered via parent report status, never soft-deleted independently.

Exceptions:

- **Join tables** (`company_report`, `report_employee_role_criterion_step`, `report_employee_personal_criterion_step`, `scoring_role_step`): only `created_at`. Join rows don't mutate — existence is the state, and re-assigning deletes and re-inserts.
- **`public_report`**: insert-only, `created_at` only. No `updated_at`. Retraction flow deferred (see Notes).
- **`report_event`**: insert-only, `created_at` only. Immutable audit row — never edited, never deleted.
- **`report_comment`**: `created_at` + `updated_at` + `deleted_at`. Comments are immutable after insert in application logic (no edit endpoint) — `updated_at` is present only to fit the `ParanoidModel` base shape. Soft-delete hides the row from the rendered thread (no tombstone).

## Tables

### `doe_user`

DoE staff (reviewers). Matches convention used by other apps in the repo (e.g. `legal-gazette-api/users`). Company admins are **not** captured here — their identity is cached as raw fields on `report` at submission time.

| Column        | Type                       |
| ------------- | -------------------------- |
| `id`          | `uuid` PK                  |
| `national_id` | `text` (unique)            |
| `first_name`  | `text`                     |
| `last_name`   | `text`                     |
| `email`       | `text` (unique)            |
| `phone`       | `text` (nullable)          |
| `is_active`   | `boolean` (default `true`) |

### `doe_api_key`

Machine credential for the third-party integration API. See **API keys** above for why it
exists and what is stored. Prefixed `doe_` for the same reason `doe_user` is — it is not a
domain entity of the equality register but a service-level concern.

| Column                   | Type                                                                                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | `uuid` PK                                                                                                                                                                                            |
| `company_id`             | `fk → company`                                                                                                                                                                                       |
| `company_national_id`    | `text` (denormalised from `company.national_id` — see below)                                                                                                                                         |
| `key_id`                 | `text` (unique — public half of the credential, the lookup key)                                                                                                                                      |
| `secret_hash`            | `text` (HMAC-SHA256 of the secret under a server-side pepper)                                                                                                                                        |
| `label`                  | `text` (nullable — free text set by the issuer)                                                                                                                                                      |
| `scopes`                 | `text[]` (`ApiKeyScopeEnum`: `report:read`, `salary:submit`, `equality:submit`, `scoring:write`; never empty. All four are the default set — access is all or nothing, and no screen names a subset) |
| `created_via`            | `doe_api_key_origin_enum` (`ApiKeyOriginEnum`)                                                                                                                                                       |
| `created_by_user_id`     | `fk → doe_user` (nullable — set on the `ADMIN` path)                                                                                                                                                 |
| `created_by_national_id` | `text` (nullable — set on the `ISLAND_IS` path)                                                                                                                                                      |
| `expires_at`             | `timestamptz` (nullable — null means no expiry)                                                                                                                                                      |
| `last_used_at`           | `timestamptz` (nullable — activity indicator, written at most once a minute per key)                                                                                                                 |
| `revoked_at`             | `timestamptz` (nullable)                                                                                                                                                                             |
| `revoked_by_user_id`     | `fk → doe_user` (nullable)                                                                                                                                                                           |
| `revoked_by_national_id` | `text` (nullable)                                                                                                                                                                                    |
| `revoked_reason`         | `text` (nullable)                                                                                                                                                                                    |

Invariants (enforced via CHECK):

- `created_via = 'ADMIN'` ⇒ `created_by_user_id IS NOT NULL AND created_by_national_id IS NULL`
- `created_via = 'ISLAND_IS'` ⇒ `created_by_national_id IS NOT NULL AND created_by_user_id IS NULL`
- `revoked_at IS NULL` ⇒ no revocation metadata at all; otherwise **at most one** revoker column is set (none = system-initiated)
- `cardinality(scopes) > 0` — a key that grants nothing would authenticate and then fail every scope check, which reads as a server bug from the outside

**No declared association.** `ApiKeyModel` (in `@dmr.is/doe-shared`, so both APIs can
register it) declares no Sequelize `belongsTo`. The partner API registers this model and
nothing else, and an association would drag `CompanyModel` and everything it reaches into a
service that only needs to check a credential. The FKs are still real and still enforced —
an FK constraint does not require an association. `company_national_id` is denormalised for
the same reason: it lets the partner API resolve the tenant from one indexed read on this
table. Safe to copy because a kennitala _is_ the company's identity and does not change, so
the two columns cannot drift.

### `doe_partner_client`

An intermediary firm approved to file for the companies that delegate to it. See **Vendor
clients and delegation** above.

| Column                | Type                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `id`                  | `uuid` PK                                                                                |
| `national_id`         | `text` (the firm's kennitala; unique among live rows — not a `company` FK)               |
| `name`                | `text`                                                                                   |
| `payroll_system_name` | `text` (nullable; copied from the approved application, null for direct approvals)       |
| `scopes`              | `text[]` (`ApiKeyScopeEnum`; never empty — the ceiling for every delegation to the firm) |
| `created_by_user_id`  | `fk → doe_user` (the admin who approved the firm)                                        |
| `revoked_at`          | `timestamptz` (nullable)                                                                 |
| `revoked_by_user_id`  | `fk → doe_user` (nullable)                                                               |
| `revoked_reason`      | `text` (nullable)                                                                        |

Invariants:

- Unique `national_id` `WHERE revoked_at IS NULL` — one live client per firm
- `revoked_at IS NULL` ⇒ no revocation metadata; a revoked row may name no actor (system-initiated)
- `cardinality(scopes) > 0`
- Every live row holds all four scopes. Not a constraint — enforced by
  `PartnerClientService.create`, which takes no scopes, and established for older rows
  by `m-20260924-partner-client-full-approval`

`national_id` is not a `company` FK because the firm is recorded as an intermediary,
whether or not it is also an employer in the register. A firm filing for itself does so
through a self-delegation row, which does reference its `company`.

### `doe_partner_client_application`

An organisation's request to become a partner client, sent from island.is My Pages. See
**Applications** under **Vendor clients and delegation** above.

| Column                     | Type                                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| `id`                       | `uuid` PK                                                            |
| `national_id`              | `text` (the applying organisation, from the token's subject)         |
| `name`                     | `text` (its name, from the token or else RSK, at submission)         |
| `payroll_system_name`      | `text` (never blank)                                                 |
| `submitted_by_national_id` | `text` (the actor under procuration, else the organisation)          |
| `submitted_by_name`        | `text` (nullable; snapshotted from the token)                        |
| `contact_email`            | `text` (nullable; where the decision is emailed, if given)           |
| `status`                   | `PartnerClientApplicationStatusEnum` (default `PENDING`)             |
| `decided_at`               | `timestamptz` (nullable)                                             |
| `decided_by_user_id`       | `fk → doe_user` (nullable; the admin who approved or rejected)       |
| `rejection_reason`         | `text` (nullable; `REJECTED` only)                                   |
| `partner_client_id`        | `fk → doe_partner_client` (nullable; the client an approval created) |

Invariants:

- Unique `national_id` `WHERE status = 'PENDING'` — one open application per organisation
- `PENDING` ⇔ no `decided_at` / `decided_by_user_id`
- `APPROVED` ⇔ `partner_client_id` set
- Unique `partner_client_id` — a firm comes from at most one application
- `rejection_reason` only on `REJECTED`

### `doe_partner_client_key`

A credential belonging to a `doe_partner_client`. The vendor-side twin of `doe_api_key`.

| Column                   | Type                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `id`                     | `uuid` PK                                                                             |
| `partner_client_id`      | `fk → doe_partner_client`                                                             |
| `key_id`                 | `text` (unique — public half of the credential, the lookup key)                       |
| `secret_hash`            | `text` (HMAC-SHA256 of the secret under the same server-side pepper as `doe_api_key`) |
| `label`                  | `text` (nullable)                                                                     |
| `created_via`            | `doe_api_key_origin_enum` (`ApiKeyOriginEnum`)                                        |
| `created_by_user_id`     | `fk → doe_user` (nullable — set on the `ADMIN` path)                                  |
| `created_by_national_id` | `text` (nullable — set on the `ISLAND_IS` path, the firm signed in as itself)         |
| `expires_at`             | `timestamptz` (nullable — null means no expiry)                                       |
| `last_used_at`           | `timestamptz` (nullable — written at most once a minute per key)                      |
| `revoked_at`             | `timestamptz` (nullable)                                                              |
| `revoked_by_user_id`     | `fk → doe_user` (nullable)                                                            |
| `revoked_by_national_id` | `text` (nullable)                                                                     |
| `revoked_reason`         | `text` (nullable)                                                                     |

Invariants: the same created-actor and revocation CHECKs as `doe_api_key`. No `scopes`
column — the client's scopes are the ones that count.

### `doe_partner_delegation`

A company allowing a `doe_partner_client` to act for it.

| Column                   | Type                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `id`                     | `uuid` PK                                                                                     |
| `partner_client_id`      | `fk → doe_partner_client`                                                                     |
| `company_id`             | `fk → company`                                                                                |
| `company_national_id`    | `text` (denormalised; pinned to `company_id` by a composite FK to `company(id, national_id)`) |
| `scopes`                 | `text[]` (`ApiKeyScopeEnum`; never empty — what this employer allowed)                        |
| `granted_by_national_id` | `text` (the person who granted it; `created_at` is the grant time)                            |
| `revoked_at`             | `timestamptz` (nullable — set when the company turns the delegation off)                      |
| `revoked_by_user_id`     | `fk → doe_user` (nullable)                                                                    |
| `revoked_by_national_id` | `text` (nullable)                                                                             |

Invariants:

- `(company_id, company_national_id)` references `company(id, national_id)`, via
  `company_id_national_id_uq`, so the column the guard looks up by and the column the
  consent screens scope by cannot name different companies
- Unique `(partner_client_id, company_national_id)` `WHERE revoked_at IS NULL` — one live
  delegation per firm and company. It is also the partner API's lookup: client from the
  credential, kennitala from the `X-Company-National-Id` header.
- `revoked_at IS NULL` ⇒ no revocation metadata; otherwise at most one revoker column
- `cardinality(scopes) > 0`

`company_national_id` is denormalised so the delegation resolves from the request header
in one indexed read with no join. Safe to copy because a kennitala _is_ the company's
identity and does not change.

### `scoring_model`

A company's **starfsmat**: the criteria a salary report is scored against, stored once and
named by a filing rather than re-transmitted with it. Written only by the partner API — see
**API keys** above for the surface, and the _Scoring model_ section for why the criteria
tree stopped being part of a submission.

It has **no FK from `report`**, deliberately. Submitting materialises the report's own
`report_criterion` / `report_sub_criterion` / `report_employee_role` rows from the model,
so a company can rework its starfsmat without moving the figures on a report already filed.
That frozen copy is also why this table carries no version column.

| Column        | Type              |
| ------------- | ----------------- |
| `id`          | `uuid` PK         |
| `company_id`  | `fk → company`    |
| `name`        | `text`            |
| `external_id` | `text` (nullable) |

`external_id` is the caller's own id, accepted wherever the partner API takes ours. The other
scoring tables carry one too, each with a partial unique index (`WHERE external_id IS NOT NULL`):

| Table                        | Unique on                                 |
| ---------------------------- | ----------------------------------------- |
| `scoring_model`              | `(company_id, external_id)`               |
| `scoring_criterion`          | `(scoring_model_id, external_id)`         |
| `scoring_sub_criterion`      | `(scoring_model_id, external_id)`         |
| `scoring_sub_criterion_step` | `(scoring_sub_criterion_id, external_id)` |
| `scoring_role`               | `(scoring_model_id, external_id)`         |

### `scoring_criterion`

One criterion (viðmið) in a model. **No `weight` column**: a criterion's weight is the sum
of its own sub-criteria's and is derived on read. `computeStepScore` reads only the
sub-criterion weight, so a stored criterion weight would reach no score and could only
disagree with the figures that do.

`type` reuses `report_criterion_type_enum` — the same five values with the same meaning as
on a filed report.

| Column             | Type                           |
| ------------------ | ------------------------------ |
| `id`               | `uuid` PK                      |
| `scoring_model_id` | `fk → scoring_model` (cascade) |
| `type`             | `report_criterion_type_enum`   |
| `title`            | `text`                         |
| `description`      | `text`                         |
| `external_id`      | `text` (nullable)              |

A valid model holds at least one criterion of each of the four job-based **types** and at
most one `PERSONAL`. Two criteria of the same type are allowed.

### `scoring_sub_criterion`

One sub-criterion (undirviðmið), and the only place a weight is stored. Every
sub-criterion weight **across the whole model** sums to 100 — not per criterion. This is
the one weight that reaches a score.

| Column                 | Type                                       |
| ---------------------- | ------------------------------------------ |
| `id`                   | `uuid` PK                                  |
| `scoring_criterion_id` | part of the composite fk below             |
| `scoring_model_id`     | part of the composite fk below             |
| `title`                | `text`                                     |
| `description`          | `text`                                     |
| `weight`               | `numeric(7,4)` (0–100, bounded on the DTO) |
| `external_id`          | `text` (nullable)                          |

`scoring_model_id` is copied from the criterion so that `external_id` can be unique across the
model. `(scoring_criterion_id, scoring_model_id)` references `scoring_criterion (id,
scoring_model_id)` (cascade), which keeps the copy in agreement and is why `scoring_criterion` has
`UNIQUE (id, scoring_model_id)`.

No two sub-criteria may share both their own title and their parent's: the submission
pipeline keys on `(criterionTitle, subTitle)` and would collapse them onto one row.

### `scoring_sub_criterion_step`

One þrep on a sub-criterion's scale. **No `score` column** — a step's score is
`(step_order / numSteps) × weight × SCORE_FACTOR`, derived at expansion, so a report filed
through the partner API sits on the same stig scale as one filed through any other.

| Column                     | Type                                   |
| -------------------------- | -------------------------------------- |
| `id`                       | `uuid` PK                              |
| `scoring_sub_criterion_id` | `fk → scoring_sub_criterion` (cascade) |
| `step_order`               | `integer`                              |
| `description`              | `text`                                 |
| `external_id`              | `text` (nullable)                      |

`UNIQUE (scoring_sub_criterion_id, step_order)`. Orders run 1..n with no gaps — a gap would
put the top step above the scale's own maximum — and a scale holds between `MIN_STEPS` (2)
and `MAX_STEPS` (8) þrep, the same bounds the filing enforces.

Also `UNIQUE (id, scoring_sub_criterion_id)`. Redundant as a uniqueness claim, since `id` is
already the primary key; it exists because Postgres will only let a foreign key reference a
column list that carries a unique index, and `scoring_role_step` references exactly that pair
— see below.

### `scoring_role`

A job (starf) in the model. A role owns the job-based criteria: every employee holding it
scores from the role's assignments, and carries þrep of their own only for the personal
criterion.

| Column             | Type                           |
| ------------------ | ------------------------------ |
| `id`               | `uuid` PK                      |
| `scoring_model_id` | `fk → scoring_model` (cascade) |
| `title`            | `text`                         |
| `external_id`      | `text` (nullable)              |

### `scoring_role_step`

Which þrep a job sits at for one sub-criterion. Row existence is the assignment, so there is
nothing to mutate and **no `updated_at`** — re-assigning deletes and re-inserts, the same
shape `report_employee_role_criterion_step` uses.

| Column                          | Type                                   |
| ------------------------------- | -------------------------------------- |
| `id`                            | `uuid` PK                              |
| `scoring_role_id`               | `fk → scoring_role` (cascade)          |
| `scoring_sub_criterion_id`      | `fk → scoring_sub_criterion` (cascade) |
| `scoring_sub_criterion_step_id` | part of the composite fk below         |

`UNIQUE (scoring_role_id, scoring_sub_criterion_id)` — at most one assignment per job per
sub-criterion. `scoring_sub_criterion_id` is denormalised from the step's own parent so that
uniqueness can be a table constraint.

The two step columns are **one composite foreign key**, not two single-column ones:

```sql
FOREIGN KEY (scoring_sub_criterion_step_id, scoring_sub_criterion_id)
  REFERENCES scoring_sub_criterion_step (id, scoring_sub_criterion_id) ON DELETE CASCADE
```

A pair of single-column FKs would each resolve on its own, so a row naming þrep X — which
belongs to sub-criterion A — alongside sub-criterion B satisfied both, and the expansion
would emit B at X's order: a silently wrong score. Referencing the pair makes that
unrepresentable rather than merely caught. The service and the expander both refuse it too,
but neither is the table's own guarantee.

Both cascading columns are indexed — `scoring_role_step_step_id_idx` and
`scoring_role_step_sub_id_idx`. The second is not covered by the UNIQUE above, where
`scoring_sub_criterion_id` is the trailing column and so unusable as a btree prefix, and
deleting a sub-criterion cascades through exactly it.

Completeness — every job assigned on every job-based sub-criterion — is a validation
concern, not one the table can hold.

### `company`

| Column                            | Type                                                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                              | `uuid` PK                                                                                                                                                              |
| `name`                            | `text`                                                                                                                                                                 |
| `employee_count_category`         | `company_size_enum` (`UNKNOWN`/`SMALL`/`MEDIUM`/`LARGE`)                                                                                                               |
| `national_id`                     | `text` (unique)                                                                                                                                                        |
| `status`                          | `company_status_enum` (`ACTIVE`/`INACTIVE`)                                                                                                                            |
| `email`                           | `text` (nullable — admin-set contact email; read by the report-deadline-reminder task)                                                                                 |
| `address`                         | `text` (nullable)                                                                                                                                                      |
| `postcode_id`                     | `fk → postcode` (nullable)                                                                                                                                             |
| `salary_report_required`          | `boolean`                                                                                                                                                              |
| `salary_report_required_override` | `boolean`                                                                                                                                                              |
| `fines_started`                   | `boolean` (default `false`)                                                                                                                                            |
| `quarantined`                     | `boolean` (default `false`)                                                                                                                                            |
| `next_equality_report_due_at`     | `timestamptz` (nullable — seeded, then advanced to `valid_until` on each EQUALITY approval)                                                                            |
| `next_salary_report_due_at`       | `timestamptz` (nullable — seeded, then advanced to `valid_until` on each SALARY approval; drives `overdue`, the deadline-reminder task and the register status column) |
| `isat_category_code`              | `text` `fk → isat_category(code)` (nullable)                                                                                                                           |

`status` is `ACTIVE` while a company is in the authoritative register and `INACTIVE`
once it is not. It is set to `INACTIVE` either deliberately by an admin (bankruptcy,
merger) or automatically by the company import when a company we hold is absent from
the latest register, and flips back to `ACTIVE` if it reappears
(see [Company import](#company-import-annual-register)).

`fines_started` flags a company as being in the daily-fines process, which is handled
outside this system (see [Fines accrual](#fines-accrual)). `quarantined` is an admin
halt switch (see [Quarantine](#quarantine)). `next_*_report_due_at` are the company's
next due dates; admins act on them via the derived `equalityReportOverdue` /
`salaryReportOverdue` read-only flags.

### `company_event`

Immutable, append-only timeline of company-lifecycle events. Mirrors `report_event` but scoped to the company. Insert-only (`created_at` only). Carries `CREATED` (registration), `STATUS_CHANGED` (`ACTIVE`/`INACTIVE` move, with `from_status`/`to_status`), the fines/quarantine toggles (`FINES_STARTED`/`FINES_STOPPED`/`QUARANTINED`/`UNQUARANTINED`, each with an optional `reason` and no status move), the eight deadline-reminder outcomes emitted by the report-deadline-reminder task (`…_SENT`, `…_NO_EMAIL` when no usable email is on file, `…_UNDELIVERED` when a mailbox delivery ran out of attempts without being sent, added in `m-20261015-company-event-reminder-undelivered`, and `…_UNCONFIRMED` when whether One sent it is unknown — UNCERTAIN or interrupted mid-call — added in `m-20261015-company-event-reminder-unconfirmed`), `API_KEY_ISSUED`/`API_KEY_REVOKED` for the third-party integration credentials, and `PARTNER_DELEGATION_GRANTED`/`PARTNER_DELEGATION_REVOKED` when the company allows a vendor client to act for it or withdraws that (the firm named in `reason`), and `EQUALITY_REPORT_DUE_DATE_CHANGED`/`SALARY_REPORT_DUE_DATE_CHANGED` when an admin moves a next-due date by hand (old and new date in `from_due_at`/`to_due_at`; `from_due_at` is null when there was none), and `SECTOR_CHANGED` when an admin reclassifies the sector by hand (old and new value in `from_sector`/`to_sector`), and every other letter or email the company is sent, added in `m-20261210-company-event-report-sends`: `REPORT_NOTICE_SENT`/`REPORT_NOTICE_FAILED` when the notice outbox settles a receipt, approval or denial (`notice_kind`, `report_id`, and `channel` on a send; the failure's `NoticeReasonEnum` code in `reason`), and `COMMENT_NOTIFICATION_SENT`/`_FAILED`/`_SKIPPED` for the email telling a report's contact about a reviewer's comment (`_SKIPPED` when the report has no usable address). These are written autocommitted, outside the caller's transaction, because the send they record cannot be rolled back. For reminder events, `reason` holds the ISO due date being reminded about and `reminder_tier` records which milestone fired — together they form the idempotency key (one row per company per report-kind per tier per due date).

| Column          | Type                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`            | `uuid` PK                                                                                                            |
| `company_id`    | `fk → company`                                                                                                       |
| `event_type`    | `CompanyEventTypeEnum`                                                                                               |
| `actor_user_id` | `fk → doe_user` (nullable — null for cron/system; set for admin actions)                                             |
| `status`        | `company_status_enum` (snapshot of the company status at insert)                                                     |
| `from_status`   | `company_status_enum` (nullable — set on `STATUS_CHANGED`)                                                           |
| `to_status`     | `company_status_enum` (nullable — set on `STATUS_CHANGED`)                                                           |
| `reason`        | `text` (nullable — optional reason; for reminder events holds the ISO due date)                                      |
| `reminder_tier` | `company_reminder_tier_enum` (`CompanyReminderTierEnum`; nullable — set only on deadline-reminder events)            |
| `from_sector`   | `company_sector_enum` (nullable — set on `SECTOR_CHANGED`)                                                           |
| `to_sector`     | `company_sector_enum` (nullable — set on `SECTOR_CHANGED`)                                                           |
| `report_id`     | `fk → report` (nullable, `ON DELETE SET NULL` — set on `REPORT_NOTICE_*` and `COMMENT_NOTIFICATION_*`)               |
| `notice_kind`   | `notice_outbox_kind_enum` (nullable — set on `REPORT_NOTICE_*`)                                                      |
| `channel`       | `notice_outbox_channel_enum` (nullable — for `REPORT_NOTICE_SENT`, `COMMENT_NOTIFICATION_SENT`, `CUSTOM_EMAIL_SENT`) |

Invariant (enforced via CHECK):

- `event_type = 'STATUS_CHANGED'` ⇒ `from_status IS NOT NULL AND to_status IS NOT NULL AND status = to_status`.
- `event_type = 'SECTOR_CHANGED'` ⇒ `from_sector IS NOT NULL AND to_sector IS NOT NULL`.
- `event_type IN ('REPORT_NOTICE_SENT', 'REPORT_NOTICE_FAILED')` ⇒ `notice_kind IS NOT NULL` (`company_event_report_notice_kind_chk`). `report_id` has no such rule: it is nulled when the report is deleted, and the entry outlives it.

### `company_comment`

Internal, admin-authored note attached to a company. Unlike `report_comment` there is **no** visibility/author-kind dimension — company comments are reviewer-internal only (companies never see them); the author is always an admin `doe_user`. Soft-deletable so the timeline stays auditable; deleted rows are hidden from the rendered thread.

| Column           | Type                                           |
| ---------------- | ---------------------------------------------- |
| `id`             | `uuid` PK                                      |
| `company_id`     | `fk → company`                                 |
| `author_user_id` | `fk → doe_user` (nullable)                     |
| `body`           | `text`                                         |
| `deleted_at`     | `timestamp` (nullable — soft delete by author) |

### `isat_category`

Reference table of ÍSAT2008 industry classifications, seeded from `ISAT_2008.json` (665 leaf codes — see [Industry classification](#industry-classification-ísat2008)). Read-only at runtime; refreshed only when the standard changes. `company.isat_category_code` FKs into `code`.

| Column           | Type                                  |
| ---------------- | ------------------------------------- |
| `code`           | `text` PK (normalized, e.g. `01110`)  |
| `code_dotted`    | `text` (display form, e.g. `01.11.0`) |
| `description`    | `text` (Icelandic)                    |
| `description_en` | `text` (English)                      |

### `company_report`

Submission-time snapshot of a company participating in a report. `company_id` points to the current (mutable) row in `company`; all submitted identity and detail fields are frozen at submission so audits reflect the company data supplied then, not later third-party values. `parent_company_id` allows a parent company to be linked alongside a subsidiary. The `salary_report_required*` flags are admin/gating state, not historical data, and are intentionally not snapshotted — read them off `company`. `sector` is snapshotted from the live `company` row, never the payload, because it decides whether a salary report may be filed without equality coverage (`equality_source = EXEMPT`) and `company.sector` can change afterwards; rows filed before m-20261019 hold null.

| Column                            | Type                                                                     |
| --------------------------------- | ------------------------------------------------------------------------ |
| `id`                              | `uuid` PK                                                                |
| `company_id`                      | `fk → company`                                                           |
| `report_id`                       | `fk → report`                                                            |
| `parent_company_id`               | `fk → company` (nullable)                                                |
| `name`                            | `text` (snapshot at submission)                                          |
| `national_id`                     | `text` (snapshot at submission)                                          |
| `address`                         | `text` (snapshot at submission)                                          |
| `city`                            | `text` (snapshot at submission)                                          |
| `postcode`                        | `text` (snapshot at submission)                                          |
| `average_employee_count_from_rsk` | `int` (snapshot at submission)                                           |
| `isat_category`                   | `text` (snapshot at submission)                                          |
| `sector`                          | `company_sector_enum` (nullable; snapshot at submission, from `company`) |

### `report`

| Column                           | Type                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                             | `uuid` PK                                                                                                                                                                 |
| `type`                           | `ReportTypeEnum`                                                                                                                                                          |
| `company_admin_name`             | `text`                                                                                                                                                                    |
| `company_admin_title`            | `text` (nullable; job title of the company executive)                                                                                                                     |
| `company_admin_email`            | `text`                                                                                                                                                                    |
| `company_admin_gender`           | `GenderEnum`                                                                                                                                                              |
| `contact_name`                   | `text`                                                                                                                                                                    |
| `contact_title`                  | `text` (nullable; job title of the company contact)                                                                                                                       |
| `company_national_id`            | `text` (nullable; cached submitter/company national ID when supplied)                                                                                                     |
| `contact_email`                  | `text`                                                                                                                                                                    |
| `contact_phone`                  | `text`                                                                                                                                                                    |
| `average_employee_male_count`    | `decimal(10, 2)`                                                                                                                                                          |
| `average_employee_female_count`  | `decimal(10, 2)`                                                                                                                                                          |
| `average_employee_neutral_count` | `decimal(10, 2)`                                                                                                                                                          |
| `salary_data_basis`              | `SalaryDataBasisEnum` (nullable — see "Salary-data basis")                                                                                                                |
| `salary_data_period`             | `date` (nullable — the payroll month, always the 1st; set only when `salary_data_basis = MONTH`)                                                                          |
| `provider_type`                  | `ReportProviderEnum` (upstream channel — see "Provider correlation")                                                                                                      |
| `provider_id`                    | `text` (nullable; upstream submission ID — see "Provider correlation". Unique with `provider_type` when not null.)                                                        |
| `partner_client_id`              | `fk → doe_partner_client` (nullable; the vendor client whose credential filed the report — see "Vendor clients and delegation")                                           |
| `imported_from_excel`            | `boolean` (server-set — see "Excel import transport" → "Recording how the data was entered")                                                                              |
| `identifier`                     | `text` (nullable; minted server-side, unique among non-null values — see "Report identifier")                                                                             |
| `status`                         | `ReportStatusEnum` (a salary report submitted with all outliers deferred lands on `POSTPONED`; see "Report lifecycle")                                                    |
| `equality_report_id`             | `fk → report` (nullable — set on `type = SALARY` rows, points to the approved equality report this salary was audited against; null on any `LEGACY` or `EXEMPT` row)      |
| `equality_source`                | `'REPORT' \| 'LEGACY' \| 'EXEMPT'` (not null, default `REPORT` — what met the obligation; see "Gating rule")                                                              |
| `equality_legacy_valid_until`    | `date` (nullable — the legacy certificate's stated expiry, snapshotted at filing; non-null exactly when `equality_source = LEGACY`)                                       |
| `reviewer_user_id`               | `fk → doe_user` (nullable)                                                                                                                                                |
| `approved_at`                    | `timestamp` (nullable)                                                                                                                                                    |
| `valid_until`                    | `timestamp` (nullable — approved_at + 3y; stamped `now()` on supersede)                                                                                                   |
| `correction_deadline`            | `timestamp` (nullable — provisional name; never written today. See "Outlier deadlines")                                                                                   |
| `equality_report_content`        | `text` (nullable — narrative body for `type = EQUALITY`)                                                                                                                  |
| `equality_report_pdf_key`        | `text` (nullable — staged upload key that delivered the current plan PDF; set only by the plan resolver, cleared by every other plan write; not enforced by a constraint) |

### `report_criterion`

| Column        | Type                      |
| ------------- | ------------------------- |
| `id`          | `uuid` PK                 |
| `title`       | `text`                    |
| `weight`      | `decimal(6, 4)`           |
| `description` | `text`                    |
| `type`        | `ReportCriterionTypeEnum` |
| `report_id`   | `fk → report`             |

### `report_sub_criterion`

| Column                | Type                    |
| --------------------- | ----------------------- |
| `id`                  | `uuid` PK               |
| `title`               | `text`                  |
| `description`         | `text`                  |
| `weight`              | `decimal(6, 4)`         |
| `report_criterion_id` | `fk → report_criterion` |

### `report_sub_criterion_step`

| Column                    | Type                        |
| ------------------------- | --------------------------- |
| `id`                      | `uuid` PK                   |
| `order`                   | `int`                       |
| `description`             | `text`                      |
| `report_sub_criterion_id` | `fk → report_sub_criterion` |
| `score`                   | `decimal(6, 2)`             |

### `report_employee`

| Column                           | Type                                   |
| -------------------------------- | -------------------------------------- |
| `id`                             | `uuid` PK                              |
| `ordinal`                        | `int`                                  |
| `field`                          | `text`                                 |
| `department`                     | `text`                                 |
| `start_date`                     | `date`                                 |
| `paid_hours`                     | `decimal(6, 2)` CHECK > 0              |
| `base_salary`                    | `decimal(14, 2)`                       |
| `additional_fixed_overtime`      | `decimal(14, 2)` (nullable)            |
| `additional_fixed_car_allowance` | `decimal(14, 2)` (nullable)            |
| `additional_fixed_other`         | `decimal(14, 2)` (nullable)            |
| `bonus_occasional_overtime`      | `decimal(14, 2)` (nullable)            |
| `bonus_occasional_car_allowance` | `decimal(14, 2)` (nullable)            |
| `bonus_other`                    | `decimal(14, 2)` (nullable)            |
| `gender`                         | `GenderEnum`                           |
| `report_employee_role_id`        | `fk → report_employee_role`            |
| `report_id`                      | `fk → report`                          |
| `score`                          | `decimal(6, 2)` (nullable — see below) |

`score` is **nullable**. It is derived from step assignments and is only
computed and frozen when the report is submitted, so it is `NULL` while the
report is a `DRAFT` (the applicant is still building it up); submitted reports
always carry a score. (Migration `m-20260630-report-employee-score-nullable`.)

The six pay children split into two bands, matching Launagögn columns J–O in
Excel template 2.0. The two parent salary concepts are **derived, not stored** —
each is the sum of its band, with a `NULL` child treated as `0`:

- **viðbótarlaun** (`additionalSalary`) — _fastar greiðslur aðrar en grunnlaun_
  = `additional_fixed_overtime` + `additional_fixed_car_allowance` + `additional_fixed_other`
- **aukagreiðslur** (`bonusSalary`) — _tilfallandi greiðslur_
  = `bonus_occasional_overtime` + `bonus_occasional_car_allowance` + `bonus_other`

`ReportEmployeeModel` exposes both as computed getters and the API returns them
alongside the raw children. A `NULL` child means "not entered", distinct from an
entered `0` — only stored children carry that distinction; the derived parents
never do.

⚠️ **Only viðbótarlaun feeds regluleg laun.** `regluleg laun = base_salary + additionalSalary`; aukagreiðslur are reported on their own and excluded from
every tímakaup figure. `paid_hours` is scoped to match — fixed overtime hours
included, incidental hours excluded — so numerator and denominator cover the
same ground. See [`docs/launagreining.md`](../docs/launagreining.md).

Two columns changed with template 2.0 (migration
`m-20260908-report-employee-fixed-other`): `additional_fixed_other` was added
for the reassigned column L, and `bonus_payments` was **merged into
`bonus_other` and dropped** — `Bónusgreiðslur` no longer exists as a field, and
bonuses now belong in _Aðrar tilfallandi greiðslur / hlunnindi_. The merge left
every historic aukagreiðslur total unchanged (both columns summed into it with
equal weight); only the per-component split of pre-2.0 rows was lost, and it is
not recoverable from the migration's `down`.

### `report_employee_role`

Report-scoped: each role belongs to exactly one report (`report_id`), so a
report's roles can be listed, CRUD-ed, and cascade-deleted directly. (The FK was
added by migration `m-20260630-report-employee-role-report-id`, backfilled from
the report each role's employees belonged to.)

| Column      | Type          |
| ----------- | ------------- |
| `id`        | `uuid` PK     |
| `title`     | `text`        |
| `report_id` | `fk → report` |

### `report_outlier_group`

Owns the improvement-plan explanation (`reason` / `action` / `signature_name` / `signature_role`) shared by the detected outliers assigned to it. A salary report can have multiple groups; each detected outlier belongs to exactly one group, and the explanation is written once per group. The four explanation columns moved here from `report_employee_outlier` (migration `m-20260616-outlier-groups.js`).

Every report with detected outliers always has at least one group. When a salary report is submitted with outliers postponed (parent `status = POSTPONED`), a single default group is created covering every detected outlier with its explanation columns left NULL; the applicant fills them in (or replaces the grouping) on resolve via `PUT …/reports/:providerId/outliers` on the channel the report was filed on (`/api/v1/application/…` or `/api/v1/partner/…`). The reviewer cannot pick up a `POSTPONED` report (the resolve happens applicant-side); see "Outlier deadlines". `name` is always set.

| Column           | Type                                                      |
| ---------------- | --------------------------------------------------------- |
| `id`             | `uuid` PK                                                 |
| `report_id`      | `fk → report`                                             |
| `name`           | `text`                                                    |
| `reason`         | `text` (nullable — null while postponed / not yet filled) |
| `action`         | `text` (nullable — null while postponed / not yet filled) |
| `signature_name` | `text` (nullable — null while postponed / not yet filled) |
| `signature_role` | `text` (nullable — null while postponed / not yet filled) |

Invariant (enforced via CHECK):

- The four explanation columns are either ALL NULL (postponed / not yet filled) or ALL non-null and non-empty (explained) — no half-filled groups. `name` is always non-null.

### `report_employee_outlier`

A thin join row pairing a detected outlier employee with its outlier group — one row per outlier the company has acknowledged at submission. ⚠️ **Only the lágmarksmengi ever produces rows here.** Ábendingar never do: this table means _the company has acknowledged this outlier at submission_, and an advisory has nothing to acknowledge. The explanation/signature fields no longer live here (they moved up to `report_outlier_group`); this table is now just `report_employee_id` + `group_id`. `group_id` is `NOT NULL` — every outlier always belongs to a group.

Postponement is all-or-none across the report — encoded in `report.status` (`POSTPONED` ⇔ the default group's explanation columns are NULL). The submit-side outlier guard requires every detected outlier to have a row here; extras (rows for non-outliers) are rejected. The applicant resolves postponement via the outliers edit endpoint, which atomically fills the group explanations and flips status `POSTPONED → SUBMITTED`.

| Column               | Type                        |
| -------------------- | --------------------------- |
| `id`                 | `uuid` PK                   |
| `report_employee_id` | `fk → report_employee`      |
| `group_id`           | `fk → report_outlier_group` |

### `report_employee_role_criterion_step`

Join: which sub-criteria steps apply to a given role.

| Column                         | Type                             |
| ------------------------------ | -------------------------------- |
| `id`                           | `uuid` PK                        |
| `report_employee_role_id`      | `fk → report_employee_role`      |
| `report_sub_criterion_step_id` | `fk → report_sub_criterion_step` |

### `report_employee_personal_criterion_step`

Join: which sub-criteria steps apply to a given employee personally.

| Column                         | Type                             |
| ------------------------------ | -------------------------------- |
| `id`                           | `uuid` PK                        |
| `report_employee_id`           | `fk → report_employee`           |
| `report_sub_criterion_step_id` | `fk → report_sub_criterion_step` |

### `report_result`

Aggregated per-report salary stats. Stored as an immutable calculation snapshot.

| Column                                | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                  | `uuid` PK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `report_id`                           | `fk → report` (unique)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `salary_difference_threshold_percent` | `decimal(5, 2)` nullable threshold snapshot from `config` at time of creation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `calculation_version`                 | `text` (column default `v1`, but every row written by `ReportResultService` is stamped `v5` explicitly — the default only applies to a hand-written insert. `v5` made kynsegin a third gender (see "Three genders" above): men vs women binding, kynsegin compared separately, two new snapshot columns. `v4` dropped aukagreiðslur from regluleg laun (template 2.0); the snapshot SHAPE is identical to `v3`, so a v3 row deserialises perfectly and is simply not comparable — anyone with incidental pay reads lower under v4. `v3` had a two-directional lágmarksmengi; `v2` had a lift-only one plus `isCorrectable`/`correctableCount`; `v1` evaluated FTE-adjusted monthly pay. None are comparable with each other) |
| `salary_snapshot`                     | `jsonb` reglulegt tímakaup aggregate snapshot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `wage_gap_decomposition_snapshot`     | `jsonb` Oaxaca-Blinder decomposition, NOT NULL. Men vs women only since `v5`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `neutral_comparison_snapshot`         | `jsonb` nullable. Men vs kynsegin (`v5`), for information only: same method over a pairwise men + kynsegin fit, no verdict, no lágmarksmengi. NULL when the report has no kynsegin, and on every row frozen before `v5`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pay_dispersion_basis_snapshot`       | `jsonb` nullable. The gender-blind fit over every employee that ábendingar are measured against, with each employee's residual (`v5`); also the source of the chart's points. NULL before `v5`, where ábendingar read the decomposition's own fit                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

`salary_snapshot` holds:

- `totals`
  - `overall`, `male`, `female`, `neutral` — each contains `average`, `median`, `minimum`, `maximum`. Since `v5` `female` is women only and `neutral` kynsegin only; on older rows `female` includes kynsegin and `neutral` is always empty — see "Three genders" under Results aggregation.
  - `salaryDifferences` — contains `maleFemale`, `maleNeutral`, `femaleMale`, `femaleNeutral`, `neutralMale`, `neutralFemale`. Since `v5` the neutral pairs are populated when kynsegin exist; on older rows they are always `null`. These are unadjusted cohort-mean differences; the figures with meaning are in the two decomposition snapshots.
- `scoreBuckets[]`
  - `rangeFrom`, `rangeTo`
  - `totals` with the same aggregate shape as above
  - `counts` for `overall`, `male`, `female`, `neutral` (`neutral` always `0` before `v5`)

`wage_gap_decomposition_snapshot` stores the output of the launagreining. For the methodology behind it — what the 3,9% test actually is, how the lágmarksmengi is picked, and what happens on a lopsided or single-gender workforce — see [`docs/launagreining.md`](../docs/launagreining.md).

⚠️ **Ábendingar are NOT stored.** Since `v5` they are derived on read from `pay_dispersion_basis_snapshot` (the gender-blind fit over everyone); on older rows from this snapshot — `employees[].residualLog`,
`employees[].score` and `pooledFit.{sampleCount,xMean,xSumSquares}` — by
`report-statistics/lib/pay-dispersion.ts`, and surfaced as `ReportResultDto.payDispersion`, a sibling
of `wageGapDecomposition` rather than a field inside it. Deliberate on three counts: an advisory rule
must stay tunable without rewriting published history (a regulatory figure must not); it therefore
needed no migration and no `calculation_version` bump, and works on every row already frozen; and it
is reproducible by anyone holding the published JSON. The DTO for `wageGapDecomposition` _is_ the
stored JSONB verbatim, so derived data inside it would break the identity the audit trail rests on.

`wage_gap_decomposition_snapshot` stores:

- `method` and `pooledReferenceMode` — `OAXACA_BLINDER_LOG_REGULAR_HOURLY_WAGE_BY_SCORE` under the pooled-OLS (Neumark) reference.
- `rawGapAvailable` / `oskyrtAvailable` with `rawGapBlockers` / `oskyrtBlockers` / `warnings` — enum codes only, no Icelandic. `counts` is always real numbers even when the figures are not computable, because "you have 4 women" is the actionable part of the message.
- `rawGapPercent` — **óleiðréttur**, on arithmetic means, so it reproduces from the two `meanHourlyWage*` figures printed beside it. Informational; no compliance role.
- `oskyrtPercent` — **leiðréttur**, the Oaxaca unexplained term. **This is the figure the statutory benchmark tests.** Direction is carried separately (`oskyrtDirection`) so the test stays direction-agnostic; percentages are magnitudes.
- `pooledFit` — the fit on `log(tímakaup)` vs stig. `xSumSquares` is the identifiability test, not `slope !== null`: a degenerate fit returns slope `0`.
- `employees[]` — per ordinal: score, gender, actual and expected tímakaup, deviation, residual, `contributionLog` (sums exactly to `oskyrtLog`), `contributionShare`, `payStatus`, `widensGap`, `inMinimumSet`.
- `gapCarrierCount`, `minimumSetSize`, `oskyrtWithinBenchmark`, `oskyrtLogAfterMinimumSet`, `oskyrtDirectionAfterMinimumSet`, `minimumSetClosesGap`, `thresholdLog`, `benchmarkPercent` — the **lágmarksmengi**: the fewest employees carrying óskýrt whose correction would bring it under the benchmark. This set — not any per-employee tolerance — is what the úrbótaáætlun must account for. `gapCarrierCount` is the pool it was selected from and is **not** a compliance signal; `oskyrtWithinBenchmark` is.

  **It is a selection device, not a prescription.** The counterfactual raise is how the list is chosen; nobody is being told to give it. The company files a reason and an action per listed employee, and improvement is demonstrated at company level at the next report. Which is why the wording around it stays remedy-neutral — the UI says the listed employees' pay is lower than their starfsmatsstig imply and asks for ástæður og aðgerðir, and deliberately does not name a fix.

  `oskyrtLogAfterMinimumSet` is **recomputed by refitting** with the set's lifts applied, not `|óskýrt| − Σ|framlag|`. The earlier subtraction held the pooled fit fixed, but β\*₁ is estimated from the very wages the counterfactual changes, so lifting anyone moves the line and every other residual with it. It was wrong in both directions — claiming compliance for cohorts still over the benchmark, and elsewhere padding the set with members it did not need.

  The lift targets are each employee's `expectedHourlyWage` **as published in `employees[]`**, so the figure is reproducible: take the set, raise each member to the printed `Væntanlegt tímakaup`, re-run the engine, land on `oskyrtLogAfterMinimumSet`.

  ⚠️ **Read `oskyrtWithinBenchmark` for compliance.** Neither `minimumSetSize === 0` nor `minimumSetClosesGap` is that fact — see the outlier section above for why an empty set no longer implies a compliant gap. What the size genuinely cannot tell you is _why_ the walk stopped: reaching the benchmark, exhausting the pool, and declining every candidate as an overshoot all produce sets that look alike.

  ⚠️ **The meaning of `closesGap: false` inverted with the two-directional set.** It used to mean the walk ran out of people to lift, the rest of the gap sitting with an advantaged group it could not reach. It now means the opposite problem: correcting the carriers OVERSHOOTS, carrying óskýrt past the benchmark in the other direction, so no prefix of the ordered pool lands inside it. Exhausting the pool lands at `−N − Δβ·(x̄_M − x̄_W)` where `N` is the offsetting mass, not at zero. Read `oskyrtDirectionAfterMinimumSet` for which way the residual gap runs — `oskyrtLogAfterMinimumSet` is a magnitude and cannot say.

  It remains a normal category of report rather than an error state, and it is not rare at small cohort sizes with wide pay dispersion.

Missing cohorts are represented as `null` in the relevant nested metrics, not `0`.

### `public_report`

Insert-only snapshot published when a private report is approved. No PII, no FK to `company`. Anonymized aggregate shown on public site. Immutable by design.

| Column             | Type                                                      |
| ------------------ | --------------------------------------------------------- |
| `id`               | `uuid` PK                                                 |
| `source_report_id` | `fk → report` (internal trace only, not exposed publicly) |
| `size_bucket`      | `text` (company size bracket, e.g. `50-99`, `100+`)       |
| `isat_category`    | `text` (industry field)                                   |
| `published_at`     | `timestamp`                                               |
| `valid_until`      | `timestamp`                                               |

Full six permutations precomputed — public consumer does no math. Exact aggregate column set still TBD — minimum/maximum/median and role-level breakdown probably omitted, confirm with stakeholders.

### `report_event`

Immutable audit row emitted on state-changing actions. Insert-only. See "Audit timeline" for semantics.

| Column              | Type                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | `uuid` PK                                                                                                                             |
| `report_id`         | `fk → report`                                                                                                                         |
| `event_type`        | `ReportEventTypeEnum`                                                                                                                 |
| `actor_user_id`     | `fk → doe_user` (nullable — null for company admin, cron, or system)                                                                  |
| `report_status`     | `ReportStatusEnum` (snapshot at insert; `= to_status` on `STATUS_CHANGED`)                                                            |
| `from_status`       | `ReportStatusEnum` (nullable — set on `STATUS_CHANGED`)                                                                               |
| `to_status`         | `ReportStatusEnum` (nullable — set on `STATUS_CHANGED`)                                                                               |
| `assigned_user_id`  | `fk → doe_user` (nullable — set on `ASSIGNED`)                                                                                        |
| `reason`            | `text` (nullable — set on `STATUS_CHANGED` → `DENIED`; carries the denial reason)                                                     |
| `related_report_id` | `fk → report` (nullable — set on `SUPERSEDED`; points to the newly approved report that triggered supersession)                       |
| `company_id`        | `fk → company` (nullable — set on `SUBMITTED`; identifies the submitting company for audit purposes)                                  |
| `system_decision`   | `report_event_system_decision_enum` (`AutoReviewDecisionEnum`; nullable — set only on `SYSTEM_AUTO_REVIEW`; see "System auto-review") |

Invariants (enforce via CHECK):

- `event_type = 'STATUS_CHANGED'` ⇒ `from_status IS NOT NULL AND to_status IS NOT NULL AND report_status = to_status`.
- `event_type = 'ASSIGNED'` ⇒ `assigned_user_id IS NOT NULL`.
- `event_type = 'SUPERSEDED'` ⇒ `related_report_id IS NOT NULL`.
- `event_type = 'SUBMITTED'` ⇒ `company_id IS NOT NULL`.

A `WITHDRAWN` event (auto-withdrawal on sibling resubmission) carries `related_report_id` pointing at the replacing report, mirroring `SUPERSEDED`; applicant-initiated withdrawal is recorded as a `STATUS_CHANGED` event instead (see "Report lifecycle"). `system_decision` is set only on `SYSTEM_AUTO_REVIEW` events. These are application-layer conventions, not DB CHECK constraints.

### `report_comment`

Human-written message on a report. Immutable after insert (no edit). Soft-deletable by author; deleted rows hidden from the rendered thread.

| Column           | Type                                                           |
| ---------------- | -------------------------------------------------------------- |
| `id`             | `uuid` PK                                                      |
| `report_id`      | `fk → report`                                                  |
| `author_kind`    | `CommentAuthorKindEnum` (`REVIEWER` or `COMPANY`)              |
| `author_user_id` | `fk → doe_user` (nullable — set when `author_kind = REVIEWER`) |
| `visibility`     | `CommentVisibilityEnum`                                        |
| `body`           | `text`                                                         |
| `report_status`  | `ReportStatusEnum` (snapshot at insert)                        |
| `deleted_at`     | `timestamp` (nullable — soft delete by author)                 |

Invariants (enforce via CHECK):

- `author_kind = 'REVIEWER'` ⇒ `author_user_id IS NOT NULL`.
- `author_kind = 'COMPANY'` ⇒ `author_user_id IS NULL AND visibility = 'EXTERNAL'` (company admins cannot post internal comments).

### `report_attachment`

A supporting file (fylgiskjal) sent with an equality report — see "Equality report attachments". Insert-and-delete only, so no `updated_at`. The bytes are stored here rather than in S3: volume is small (at most 6 × 4 MB per report, few reports carry any), and keeping them in Postgres puts them behind the API's own authorization, in the same backups and under the same delete as the report. The model's default scope leaves `content` out; only the download reads it.

| Column       | Type                                                             |
| ------------ | ---------------------------------------------------------------- |
| `id`         | `uuid` PK                                                        |
| `report_id`  | `fk → report`, `ON DELETE CASCADE`                               |
| `filename`   | `text` (as uploaded; 1–255 characters)                           |
| `extension`  | `text` (`pdf`, `docx`, `xlsx`, `xls`; checked against the bytes) |
| `size_bytes` | `integer` (`> 0`, `≤ 4194304`)                                   |
| `content`    | `bytea`                                                          |
| `created_at` | `timestamptz`                                                    |

Invariants: the three CHECKs above (m-20261109). The 6-per-report cap is enforced in `ReportAttachmentService` under a row lock on `report`; a CHECK cannot count rows.

### `config`

Generic key-value configuration table for admin-managed settings that change infrequently (e.g. once a year) but should not require a code deploy to update. New keys are added via migration/seed; admins update values via API.

Updates are **supersede-and-insert**: the old row gets `superseded_at` stamped and a new row is inserted. This preserves a full history of every value a key has held. A partial unique index (`config_active_key_idx`) ensures at most one active (non-superseded) entry per key.

| Column          | Type          | Notes                                          |
| --------------- | ------------- | ---------------------------------------------- |
| `id`            | `uuid` PK     |                                                |
| `key`           | `text`        | NOT NULL — machine-readable config key         |
| `value`         | `text`        | NOT NULL — stored as text, parsed in app layer |
| `description`   | `text`        | Nullable — human-readable explanation          |
| `superseded_at` | `timestamptz` | Nullable — null = current active entry         |

Current entries:

| key                                   | value  | description                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `salary_difference_threshold_percent` | `3.9`  | Annual gender salary difference threshold (%). Updated each February.                                                                                                                                                                                                                                                                                           |
| `onesystems_mailbox_allowlist`        | `none` | Companies that may receive island.is mailbox letters through One: `none`, `*` (all) or comma-separated kennitölur. Others are treated as with `ONESYSTEMS_ENABLED` off, except for [company-register messages](#mailbox-delivery-islandis-pósthólf-via-onesystems). Validated and normalised on update. Migration `m-20261111-onesystems-mailbox-allowlist.js`. |

No FKs, no relationships. Standalone lookup table.

### `job_runs`

Distributed-lock bookkeeping for cron tasks. Backs `AdvisoryLockService` (`@dmr.is/shared-modules`), which uses it to prevent duplicate task runs across multiple API containers within a cooldown window — currently the report-deadline-reminder task (migration `m-20260623-report-deadline-reminder-task.js`). One row per job type.

| Column         | Type                                                          |
| -------------- | ------------------------------------------------------------- |
| `job_key`      | `integer` PK (job-type id from `DOE_TASK_JOB_IDS`)            |
| `last_run_at`  | `timestamptz` (when the job last ran)                         |
| `container_id` | `text` (nullable — container/pod that ran the job, for debug) |

No FKs, no relationships. Standalone bookkeeping table.

## Relationships (summary)

- `company` ⟷ `report` via `company_report` (per-submission snapshot, with optional parent company).
- `report` 1:N `report_criterion` 1:N `report_sub_criterion` 1:N `report_sub_criterion_step`.
- `report` 1:N `report_employee` N:1 `report_employee_role`.
- `report_employee` 1:N `report_employee_outlier` N:1 `report_outlier_group`; `report` 1:N `report_outlier_group` (the group owns the shared explanation/signature fields).
- `report_employee_role` ⟷ `report_sub_criterion_step` via `report_employee_role_criterion_step`.
- `report_employee` ⟷ `report_sub_criterion_step` via `report_employee_personal_criterion_step`.
- `report` 1:1 `report_result`.
- `report` 1:N `public_report` (one public snapshot per approval; new approvals insert new rows).
- `report` → `report` self-ref via `equality_report_id` (salary row points to the approved equality row it was audited against; absent when `equality_source` is `LEGACY` or `EXEMPT`, where there is no row to point at).
- `report` N:1 `doe_user` via `reviewer_user_id` (DoE reviewer who accepted/denied).
- `report` 1:N `report_event`; `doe_user` 1:N `report_event` via `actor_user_id` (nullable) and `assigned_user_id` (nullable, set on `ASSIGNED`); `company` 1:N `report_event` via `company_id` (nullable, set on `SUBMITTED`).
- `report` 1:N `report_comment`; `doe_user` 1:N `report_comment` via `author_user_id` (nullable, set when `author_kind = REVIEWER`).
- `company` 1:N `company_event`; `doe_user` 1:N `company_event` via `actor_user_id` (nullable).
- `company` 1:N `company_comment`; `doe_user` 1:N `company_comment` via `author_user_id` (nullable).
- `company` 1:N `mailbox_delivery` via `(company_id, national_id)` → `company(id, national_id)`.
- `report` 1:N `notice_outbox` via `report_id` (at most one row per `kind`).
- `company` N:1 `postcode` N:1 `region`; `company` N:1 `isat_category` via `isat_category_code`.
- `job_runs` standalone (no FKs).

## Notes / open questions

- **Retraction flow deferred.** If a critical error surfaces in an already-approved public report, flow TBD. `ReportStatusEnum` is open for a future `RETRACTED` value; `public_report` columns for retraction (e.g. `retracted_at`, `retraction_reason`, `replaced_by_id`) not added yet.
- **Fines.** Daily fines are a company-level flag (`company.fines_started`), toggled by an admin; the fines themselves are handled outside this system. No accrual table, no cron (see [Fines accrual](#fines-accrual)).
- **Scope.** This schema targets companies with ≥50 employees. Smaller-company flows + edge cases (mergers, liquidation, exemptions) TBD.
- **Cascade vs soft-delete.** Postgres `ON DELETE CASCADE` only fires on real `DELETE` rows. Lifecycle here is status-based, not soft-delete — do not add `deleted_at` to children expecting cascade propagation.
- **Outlier-preview endpoint.** Lands as `POST /api/v1/application/reports/salary-analysis` in the `application` module. Takes the unsaved parsed payload, computes employee scores with `report/lib/employee-scores.ts`, and runs `analyzeSalaryPayload()` (`report-statistics/lib/salary-analysis.ts`): one `computeWageGapDecomposition` against the configured benchmark percent, whose lágmarksmengi (`selectMinimumSet`) is the set of employees the company must account for — two-directional, and empty for an already-compliant company. Returns that set plus the gender-vs-score chart so the company can verify before submitting.
- **Submit-side outlier detection.** `report-create.service.ts.createSalary()` recomputes the same lágmarksmengi as the preview (`computeDetectedOutlierOrdinals()` — the same decomposition and benchmark), then `resolveOutlierPostponement()` decides the outcome — one of three cases:

  - `outliersPostponed` set (island.is or an admin filing, after previewing): at least one outlier must be detected — postponing nothing is refused — and the report lands in `POSTPONED`; `outlierGroups` is ignored.
  - outliers detected, no groups, and the channel passed `postponeUnexplainedOutliers` (the partner API): postponed rather than refused. Never an error — that is the point for a caller that sends the payroll once.
  - otherwise: the union of every group's `employeeOrdinals` must cover the detected set exactly — no extras, none missing, no ordinal in two groups.

  The benchmark is re-read from `config` at submission time, so on island.is a small drift between preview and submit is possible — rejection in that case just means "re-run preview". On the partner API there is no required preview: `POST /api/v1/partner/reports/salary-analysis` is an optional dry run with its own rate-limit bucket, and the submission's response carries `status` and `unexplainedOutlierOrdinals`, taken from the set detection just produced. Postponement applies to the whole report; it is resolved later via the outliers edit endpoint **of the channel it was filed on** — each channel's `PUT …/outliers` only finds its own reports, so a `POSTPONED` report from island.is can only be finished on island.is. A report an admin files as `POSTPONED` (`providerType = SYSTEM`) has no such endpoint today: nothing can move it to `SUBMITTED`, and a reviewer can only deny it.
