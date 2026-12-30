/**
 * What `providerId` is, as the partner API publishes it. The shared description
 * is written for both channels, and on island.is the value is an application id.
 */
export const PARTNER_PROVIDER_ID_DESCRIPTION = [
  '**Your own id for this submission.** You choose it; we do not issue it. The name does not refer to you as a provider.',
  '',
  '- **It is how you find the report again**: it is the id in `/reports/{providerId}`. The `reportId` in the response cannot be used there.',
  '- **It makes a retry safe**: sending the same one again for the same company returns the report already filed, and the new body is not read.',
  '- **A corrected report needs a new one.** Use a new id each time you mean to file something, and the same id only to retry a call.',
  '',
  'Unique within the company, which includes anyone else filing for it. Any text up to 256 characters, without `/`, `\\` or control characters, and not `.` or `..`. Surrounding whitespace is trimmed.',
].join('\n')
