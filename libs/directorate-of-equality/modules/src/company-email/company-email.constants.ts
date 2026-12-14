/**
 * When `CompanyEmailResumeTask` runs: every five minutes. Here rather than in
 * the task so the service, which sizes its deferral headroom on the interval,
 * reads the same schedule.
 */
const RESUME_EVERY_MINUTES = 5

export const COMPANY_EMAIL_RESUME_CRON = `0 */${RESUME_EVERY_MINUTES} * * * *`

/** The interval `COMPANY_EMAIL_RESUME_CRON` gives. */
export const COMPANY_EMAIL_RESUME_TICK_MS = RESUME_EVERY_MINUTES * 60 * 1000
