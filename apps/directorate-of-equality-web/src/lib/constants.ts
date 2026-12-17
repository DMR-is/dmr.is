export type NavPath = {
  title: string
  href: string
  /**
   * Route is ADMIN-only. Read by the nav (`ControlPanel`) to hide the entry and
   * by `requireNavAccess` to refuse the page itself — both halves, so adding an
   * entry here is all that is needed to protect a new admin route.
   */
  adminOnly: boolean
  /**
   * Left out of the nav, reachable only by URL. Not access control: `adminOnly`
   * still decides who may open the page.
   */
  hidden?: boolean
}

export const NAV_PATHS = {
  frontpage: { title: 'Forsíða', href: '/', adminOnly: false },
  heildarlisti: { title: 'Vinnslusvæði', href: '/yfirlit', adminOnly: false },
  fyrirtaeki: { title: 'Fyrirtæki', href: '/fyrirtaeki', adminOnly: false },
  gagnautdrattur: {
    title: 'Gagnaútdráttur',
    href: '/gagnautdrattur',
    adminOnly: false,
  },
  // Readable by every reviewer, like a company's key list; approving a firm and
  // minting its credentials are ADMIN-only in the API itself.
  thjonustuadilar: {
    title: 'Þjónustuaðilar',
    href: '/thjonustuadilar',
    adminOnly: false,
  },
  ritstjorn: { title: 'Ritstjórar', href: '/ritstjorar', adminOnly: true },
  // Notices that did not reach the company. ADMIN-only in the API too.
  tilkynningar: {
    title: 'Tilkynningar',
    href: '/tilkynningar',
    adminOnly: true,
  },
  kerfisstillingar: {
    title: 'Kerfisstillingar',
    href: '/kerfisstillingar',
    adminOnly: true,
  },
  // Temporary: trying Skatturinn's job-count feed before anything consumes it.
  // ADMIN-only in the API too, and kept out of the nav so it is not
  // discoverable — open it by URL.
  skatturinn: {
    title: 'Skatturinn',
    href: '/skatturinn',
    adminOnly: true,
    hidden: true,
  },
} satisfies Record<string, NavPath>

/**
 * Anchor of the Starfsmannafjöldasaga section on a company's Upplýsingar tab,
 * which the report company tab links to. Upplýsingar is the default tab, so
 * landing on the page with this hash is enough to reach the section.
 */
export const EMPLOYEE_COUNT_HISTORY_ANCHOR = 'starfsmannafjoldasaga'

/**
 * Config key holding the annual gender base-salary difference threshold (%).
 * Read-mostly: the Kerfisstillingar page is the only place it is written, and
 * the API only ever lets it be lowered.
 */
export const SALARY_DIFFERENCE_THRESHOLD_CONFIG_KEY =
  'salary_difference_threshold_percent'

/**
 * Config key for the companies that may get notices in their island.is mailbox
 * through OneSystems: `none`, `*` (all), or comma-separated kennitölur. The API
 * validates and normalises it, and reads anything malformed as `none`.
 */
export const MAILBOX_ALLOWLIST_CONFIG_KEY = 'onesystems_mailbox_allowlist'

const IS_MONTHS = [
  'janúar',
  'febrúar',
  'mars',
  'apríl',
  'maí',
  'júní',
  'júlí',
  'ágúst',
  'september',
  'október',
  'nóvember',
  'desember',
]

/** Local clock time as "14:05". */
export const formatTimeIS = (iso: string) =>
  new Date(iso).toLocaleTimeString('is-IS', {
    hour: '2-digit',
    minute: '2-digit',
  })

export const formatDateIS = (dateStr: string) => {
  const d = new Date(dateStr)
  const day = String(d.getDate()).padStart(2, '0')
  return `${day}. ${IS_MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * Calendar-day date as "31. mars 2028", parsed off the string rather than
 * through `new Date()`.
 *
 * For values that name a DAY rather than an instant — `equalityLegacyValidUntil`
 * is `legacy_report.equality_valid_until`, a DATEONLY the API widens to
 * 23:59:59Z so the last stated day still counts as covered. Read through
 * `formatDateIS`, that timestamp renders as the NEXT day anywhere east of
 * Greenwich, because `getDate()` is local. Harmless in Iceland, which is UTC
 * year round, and wrong for a reviewer working from anywhere else.
 *
 * Same reasoning, and the same fix, as `formatMonthYearIS` below. Deliberately
 * a sibling rather than a change to `formatDateIS`, whose other call sites pass
 * real instants and want local rendering.
 */
export const formatCalendarDateIS = (dateStr: string) => {
  const [year, month, day] = dateStr.slice(0, 10).split('-')
  const name = IS_MONTHS[Number(month) - 1]

  return name ? `${day}. ${name} ${year}` : dateStr
}

/**
 * Month-precision date as "mars 2026". Used for values that only ever mean a
 * month (the salary-data period the API returns as `YYYY-MM-01`), so the day is
 * deliberately dropped rather than rendered as a misleading "01.".
 *
 * Parsed off the string rather than through `new Date()`, which would read
 * `YYYY-MM-DD` as UTC midnight and shift the month backwards west of Greenwich.
 */
export const formatMonthYearIS = (dateStr: string) => {
  const [year, month] = dateStr.split('-')
  const name = IS_MONTHS[Number(month) - 1]

  return name ? `${name} ${year}` : dateStr
}

export enum ReportStatusTranslatedEnum {
  SUBMITTED = 'Innsending',
  POSTPONED = 'Frestað',
  DRAFT = 'Drög',
  IN_REVIEW = 'Í vinnslu',
  APPROVED = 'Afgreitt',
  DENIED = 'Hafnað',
  SUPERSEDED = 'Úrelt',
  WITHDRAWN = 'Dregin til baka',
}

export enum CommunicationStatusTranslatedEnum {
  NOT_STARTED = 'Ekki hafin',
  AWAITING_RESPONSE = 'Beðið eftir svörum',
  RESPONSE_RECEIVED = 'Svör hafa borist',
  CLOSED = 'Lokið',
}
import { type ReportStatusEnum } from '../gen/fetch/types.gen'
import { overviewText, reportText, sharedText } from './text'

import { type ColumnDef } from '@tanstack/react-table'

export type Case = {
  id: string
  date: string
  type: string
  company: string
  companyAdmin: string
  companyAdminGender: string
  kennitala: string
  status: string
  /**
   * Untranslated status. `status` is the Icelandic label the table renders, so
   * anything that has to *decide* something off the status (the reviewer cell
   * asking whether the API will accept an assignment) needs the raw enum too.
   */
  rawStatus: ReportStatusEnum
  email: string
  isatCode: string
  reviewer: string
  reviewerId: string | null
  employeeCount: string
  communicationStatus: string
  companyFinesStarted: boolean
  companyQuarantined: boolean
}

export const COLUMNS: ColumnDef<Case>[] = [
  {
    accessorKey: 'date',
    header: overviewText.filter.dateLabel,
    enableSorting: true,
  },
  {
    accessorKey: 'type',
    header: overviewText.filter.typeLabel,
    enableSorting: true,
  },
  {
    accessorKey: 'company',
    header: overviewText.filter.companyLabel,
    enableSorting: true,
  },
]

export const COLUMN_STATUS: ColumnDef<Case> = {
  accessorKey: 'status',
  header: sharedText.statusLabel,
  enableSorting: true,
}

export const COLUMN_REVIEWER: ColumnDef<Case> = {
  accessorKey: 'reviewer',
  header: overviewText.filter.reviewerLabel,
  enableSorting: true,
}

export const DETAIL_FIELDS: Array<{ label: string; key: keyof Case }> = [
  { label: overviewText.filter.companyLabel, key: 'company' },
  { label: sharedText.form.topManagerHeading, key: 'companyAdmin' },
  { label: sharedText.form.kennitalaLabel, key: 'kennitala' },
  { label: sharedText.form.emailLabel, key: 'email' },
  { label: reportText.detailFields.isatCode, key: 'isatCode' },
  {
    label: reportText.detailFields.companyAdminGender,
    key: 'companyAdminGender',
  },
  { label: reportText.detailFields.employeeCount, key: 'employeeCount' },
]
