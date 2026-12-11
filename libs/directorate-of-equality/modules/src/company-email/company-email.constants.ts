/**
 * When `CompanyEmailResumeTask` runs: every five minutes. Here rather than in
 * the task so the service, which sizes its deferral headroom on the interval,
 * reads the same schedule.
 */
export const COMPANY_EMAIL_RESUME_CRON = '0 */5 * * * *'

/** The interval `COMPANY_EMAIL_RESUME_CRON` gives. */
export const COMPANY_EMAIL_RESUME_TICK_MS = 5 * 60 * 1000
