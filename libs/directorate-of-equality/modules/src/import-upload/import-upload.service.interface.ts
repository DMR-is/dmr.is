import { PresignUploadResponseDto } from './dto/presign-upload-response.dto'

/**
 * Guard boundaries that may stage import uploads. Keys are namespaced per
 * boundary so an endpoint can only read objects uploaded for its own audience,
 * keeping the admin/application separation at the object level.
 */
export enum ImportUploadBoundary {
  ADMIN = 'admin',
  /**
   * Salary report workbooks from the application portal. Keys are scoped to the
   * company: `doe-imports/application/<companyId>/<uuid>.xlsx`.
   */
  APPLICATION = 'application',
  /**
   * Files an admin attaches to a custom email. Staging only — the object moves
   * to the company-files bucket once the batch is sent, so nothing outbound is
   * served from this prefix. Its own boundary rather than reusing ADMIN: an
   * attachment and an import workbook are read by different endpoints under
   * different caps.
   */
  MAIL_ATTACHMENT = 'mail-attachment',
  /**
   * Supporting files (fylgiskjöl) a company sends with its equality report
   * from the application portal. Staging only — the API moves the bytes into
   * `report_attachment` and deletes the object. Its own boundary rather than
   * APPLICATION, which is the xlsx-only, parse-gated workbook import.
   */
  EQUALITY_ATTACHMENT = 'equality-attachment',
  /**
   * The equality plan itself (jafnréttisáætlun) when a company uploads it as a
   * PDF from the application portal. Staging only — the API stores the bytes as
   * base64 on `report.equality_report_content`, exactly as an inline base64
   * plan, and deletes the object. PDF only, so it does not share
   * EQUALITY_ATTACHMENT's wider extension set. Keys are scoped to the report:
   * `doe-imports/equality-plan/<reportId>/<uuid>.pdf`.
   */
  EQUALITY_PLAN = 'equality-plan',
}

export interface IImportUploadService {
  /**
   * Generate a namespaced key + presigned PUT URL for an upload.
   *
   * `extension` defaults to `xlsx` — the only kind this served originally — and
   * must be one the service allows; anything else is a 400. The extension ends
   * up in the key, so this is the boundary that decides what may be staged at
   * all.
   *
   * `scope` is required for a scoped boundary (APPLICATION, EQUALITY_PLAN) and
   * refused for any other: the id of the record the upload is for, written into the key so
   * that only that record can register it.
   */
  createUpload(
    boundary: ImportUploadBoundary,
    opts?: { extension?: string; scope?: string },
  ): Promise<PresignUploadResponseDto>

  /**
   * Throw unless `key` sits inside `boundary`'s own prefix — and, given a
   * `scope`, inside that record's own segment of it.
   *
   * For a scoped boundary, call this with the scope before any `try` that ends
   * in {@link cleanupAfter}.
   *
   * Exposed separately from {@link fetchWorkbook} because the parse gate is
   * acquired before the download — a bad key must be rejectable without first
   * taking a slot.
   */
  assertKeyWithinBoundary(
    key: string,
    boundary: ImportUploadBoundary,
    scope?: string,
  ): void

  /**
   * Validate the key against the boundary, fetch the object from S3 and enforce
   * the size cap. Returns the workbook buffer ready to parse.
   *
   * Allocates up to the upload cap, so callers must already hold a parse slot
   * when they call this.
   */
  fetchWorkbook(key: string, boundary: ImportUploadBoundary): Promise<Buffer>

  /**
   * Validate the key against the boundary, fetch the object from S3 and enforce
   * `maxBytes` (defaulting to the workbook cap).
   *
   * The general form of {@link fetchWorkbook}, kept separate because that
   * method's name carries a contract — callers must already hold a parse slot —
   * and a mail attachment takes no slot.
   */
  fetchObject(
    key: string,
    boundary: ImportUploadBoundary,
    maxBytes?: number,
  ): Promise<Buffer>

  /**
   * Best-effort delete of a staged object, but only when `error` says the
   * outcome was terminal for it. Omit `error` to record success.
   *
   * The single entry point for cleanup, so the terminal-vs-transient rule has
   * one definition rather than one per controller. It was six copies of a
   * `finally` before, and five of them were wrong.
   *
   * Takes the boundary because it validates the key itself: the download moved
   * inside the gated service call, so `catch` blocks are now reachable on the
   * invalid-key path and a caller-supplied key must not be trusted here. Never
   * throws — it runs while another error is in flight.
   */
  cleanupAfter(
    key: string,
    boundary: ImportUploadBoundary,
    error?: unknown,
  ): Promise<void>

  /**
   * Local-development only: accept raw workbook bytes and stage them on disk
   * under `key`, standing in for the S3 PUT. Throws when a bucket is configured
   * (i.e. in any deployed environment) so the path is inert outside local dev.
   */
  storeLocalUpload(key: string, data: Buffer): Promise<void>
}

export const IImportUploadService = Symbol('IImportUploadService')
