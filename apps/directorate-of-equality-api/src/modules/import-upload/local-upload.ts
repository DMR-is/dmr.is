/**
 * Whether this API receives workbooks itself, standing in for S3. True only
 * when no bucket is configured, which is local development.
 *
 * `ImportUploadApiModule` registers the upload route on this condition and
 * `applyBodyLimits` mounts the route's raw parser on it, so neither can exist
 * without the other.
 */
export const isLocalUploadEnabled = (): boolean =>
  !process.env.AWS_SALARY_ANALYSIS_FILES_BUCKET
