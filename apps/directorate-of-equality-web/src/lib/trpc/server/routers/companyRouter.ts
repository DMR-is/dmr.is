import { z } from 'zod'

import {
  zCompanyObligationFilterEnum,
  zCompanySectorEnum,
  zCompanyValidReportFilterEnum,
  zCreateCompanyBody,
  zCreateCompanyCommentBody,
  zCreateCompanyCommentPath,
  zDeleteCompanyCommentPath,
  zGetCompanyCommentsPath,
  zGetCompanyLegacyReportsPath,
  zGetCompanyTimelinePath,
  zGetRskCompanyPreviewPath,
  zUpdateCompanyDueDateBody,
  zUpdateCompanyDueDatePath,
  zUpdateCompanyEmailBody,
  zUpdateCompanyEmailPath,
  zUpdateCompanyFinesBody,
  zUpdateCompanyFinesPath,
  zUpdateCompanyQuarantineBody,
  zUpdateCompanyQuarantinePath,
  zUpdateCompanySectorBody,
  zUpdateCompanySectorPath,
  zUpdateCompanyStatusBody,
  zUpdateCompanyStatusPath,
} from '../../../../gen/fetch/zod.gen'
import { protectedProcedure, router } from '../trpc'

const zGetCompaniesQuery = z.object({
  page: z.number().min(1).optional(),
  pageSize: z.number().min(1).optional(),
  q: z.string().optional(),
  employeeCountCategory: z
    .array(z.enum(['UNKNOWN', 'SMALL', 'MEDIUM', 'LARGE']))
    .optional(),
  companyStatus: z
    .array(
      z.enum([
        'MISSING_EQUALITY_REPORT',
        'MISSING_SALARY_REPORT',
        'MISSING_ACTION_PLAN',
        'SATISFACTORY',
      ]),
    )
    .optional(),
  // "Gild …" and "skylda" filters. Named here because this schema strips
  // anything it does not name.
  validReport: z.array(zCompanyValidReportFilterEnum).optional(),
  obligation: z.array(zCompanyObligationFilterEnum).optional(),
  // Register lifecycle, not compliance — see `companyStatus` directly above.
  // Omitted means both, which is what the list has always shown.
  status: z.array(z.enum(['ACTIVE', 'INACTIVE'])).optional(),
  expiresWithin: z.array(z.enum(['30d', '3m', 'soon'])).optional(),
  finesStarted: z.boolean().optional(),
  quarantined: z.boolean().optional(),
  overdue: z.boolean().optional(),
  // ⚠️ The two default-on hides, as opt-in reveals. This schema is hand-written
  // and strips anything it does not name, so omitting these here would drop
  // them silently — the toggle would appear to do nothing, with no error
  // anywhere. Absent means "hidden", which is the server's default.
  includeNotObliged: z.boolean().optional(),
  includeInactive: z.boolean().optional(),
  includeQuarantined: z.boolean().optional(),
  // The four "aldrei skilað" reveals. Each is its own boolean and they AND
  // together, so selecting both types asks for companies that have filed
  // neither — see `buildCompanyListQuery`.
  neverFiledEquality: z.boolean().optional(),
  neverFiledSalary: z.boolean().optional(),
  neverFiledEqualityIncludingLegacy: z.boolean().optional(),
  neverFiledSalaryIncludingLegacy: z.boolean().optional(),
  isatCategoryCode: z.array(z.string()).optional(),
  isatSection: z.array(z.string()).optional(),
  // From the generated schema, not a literal list: a hand-written copy of the
  // enum would let the next value through as a silently-rejected filter rather
  // than a compile error.
  sector: z.array(zCompanySectorEnum).optional(),
  regionCode: z.array(z.string()).optional(),
  postcode: z.array(z.string()).optional(),
  // ⚠️ Report criteria. They narrow the COMPANY list — a company matches when
  // at least one of its APPROVED filings satisfies all of them. Named here
  // because this schema strips anything it does not name: omitting one makes
  // the control appear to do nothing, with no error anywhere.
  reportType: z.array(z.enum(['SALARY', 'EQUALITY'])).optional(),
  reportCompanyAdminGender: z
    .array(z.enum(['MALE', 'FEMALE', 'NEUTRAL']))
    .optional(),
  reportEqualitySource: z
    .array(z.enum(['REPORT', 'LEGACY', 'EXEMPT']))
    .optional(),
  reportSubmittedFrom: z.string().optional(),
  reportSubmittedTo: z.string().optional(),
  reportApprovedFrom: z.string().optional(),
  reportApprovedTo: z.string().optional(),
  reportValidUntilFrom: z.string().optional(),
  reportValidUntilTo: z.string().optional(),
  reportSalaryDataPeriodFrom: z.string().optional(),
  reportSalaryDataPeriodTo: z.string().optional(),
  reportRawGapPercentFrom: z.number().min(0).optional(),
  reportRawGapPercentTo: z.number().min(0).optional(),
  reportOskyrtPercentFrom: z.number().min(0).optional(),
  reportOskyrtPercentTo: z.number().min(0).optional(),
  reportHasImprovementPlan: z.boolean().optional(),
  sortBy: z.enum(['name', 'employeeCount', 'nextReportDue']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
})

const zSearchIsatCategoriesQuery = z.object({
  q: z.string().optional(),
  codes: z.array(z.string()).optional(),
})

export const companyRouter = router({
  list: protectedProcedure
    .input(zGetCompaniesQuery.optional())
    .query(({ ctx, input }) => ctx.api.getCompanies({ query: input as never })),

  get: protectedProcedure
    .input(z.object({ id: z.string() }))
    .query(({ ctx, input }) =>
      ctx.api.getCompanyById({ path: { id: input.id } }),
    ),

  // Backs the searchable ÍSAT filter: free-text `q` for matches, or `codes` to
  // resolve the labels of an existing selection.
  isatCategories: protectedProcedure
    .input(zSearchIsatCategoriesQuery.optional())
    .query(({ ctx, input }) =>
      ctx.api.searchIsatCategories({ query: input as never }),
    ),

  // Backs the premade industry filter — the 22 ÍSAT sections (bálkar) with
  // labels, so "Opinber stjórnsýsla" is one choice instead of every leaf under
  // division 84. Static reference data, no input.
  isatSections: protectedProcedure.query(({ ctx }) =>
    ctx.api.listIsatSections(),
  ),

  // RSK-backed preview of the fields we auto-map at creation (name, address,
  // postcode, ÍSAT, status), shown read-only on the create screen.
  rskPreview: protectedProcedure
    .input(zGetRskCompanyPreviewPath)
    .query(({ ctx, input }) =>
      ctx.api.getRskCompanyPreview({ path: { nationalId: input.nationalId } }),
    ),

  create: protectedProcedure
    .input(zCreateCompanyBody)
    .mutation(({ ctx, input }) => ctx.api.createCompany({ body: input })),

  getTimeline: protectedProcedure
    .input(zGetCompanyTimelinePath)
    .query(({ ctx, input }) =>
      ctx.api.getCompanyTimeline({ path: { id: input.id } }),
    ),

  // The company's rows from the retired SharePoint register, backing the
  // "Eldri gögn" tab. A list, not a row: a few companies resolved from two
  // sheet rows each.
  legacyReports: protectedProcedure
    .input(zGetCompanyLegacyReportsPath)
    .query(({ ctx, input }) =>
      ctx.api.getCompanyLegacyReports({ path: { id: input.id } }),
    ),

  comments: router({
    list: protectedProcedure
      .input(zGetCompanyCommentsPath)
      .query(({ ctx, input }) =>
        ctx.api.getCompanyComments({ path: { id: input.id } }),
      ),

    create: protectedProcedure
      .input(zCreateCompanyCommentPath.extend(zCreateCompanyCommentBody.shape))
      .mutation(({ ctx, input }) =>
        ctx.api.createCompanyComment({
          path: { id: input.id },
          body: { body: input.body },
        }),
      ),

    delete: protectedProcedure
      .input(zDeleteCompanyCommentPath)
      .mutation(async ({ ctx, input }) => {
        await ctx.api.deleteCompanyComment({
          path: { id: input.id, commentId: input.commentId },
        })
      }),
  }),
  // Annual register import. The client uploads the .xlsx straight to S3 via a
  // presigned URL, then passes the resulting object `key` here. The same key is
  // previewed and then applied (uploaded once). `preview` writes nothing;
  // `apply` commits.
  requestImportUpload: protectedProcedure.mutation(({ ctx }) =>
    ctx.api.presignAdminImportUpload(),
  ),

  // Toggle the daily-fines flag (handled outside this system). `finesStarted`
  // true starts the process, false clears it; `reason` is kept on the company
  // timeline for audit.
  updateFines: protectedProcedure
    .input(zUpdateCompanyFinesPath.extend(zUpdateCompanyFinesBody.shape))
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanyFines({
        path: { id: input.id },
        body: { finesStarted: input.finesStarted, reason: input.reason },
      }),
    ),

  // Manual sector classification — the admin escape hatch for companies
  // automatic RSK classification left UNKNOWN, and the only way RADUNEYTI
  // (ministry) ever gets set. Any classified value pins it (sectorOverride);
  // UNKNOWN hands it back to automatic classification.
  updateSector: protectedProcedure
    .input(zUpdateCompanySectorPath.extend(zUpdateCompanySectorBody.shape))
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanySector({
        path: { id: input.id },
        body: { sector: input.sector },
      }),
    ),

  // Admin-set contact email read by the deadline-reminder task. Empty/null
  // clears it.
  updateEmail: protectedProcedure
    .input(zUpdateCompanyEmailPath.extend(zUpdateCompanyEmailBody.shape))
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanyEmail({
        path: { id: input.id },
        body: { email: input.email },
      }),
    ),

  // Manual next-due date (e.g. an extension), recorded on the company
  // timeline. The next approval overwrites it again.
  updateDueDate: protectedProcedure
    .input(zUpdateCompanyDueDatePath.extend(zUpdateCompanyDueDateBody.shape))
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanyDueDate({
        path: { id: input.id },
        body: {
          reportType: input.reportType,
          dueDate: input.dueDate,
          reason: input.reason,
        },
      }),
    ),

  // Register lifecycle status. INACTIVE means the company is no longer in the
  // authoritative register (bankruptcy, merger, or absent from the latest
  // import); ACTIVE puts it back. Idempotent server-side, and the change is
  // recorded as a STATUS_CHANGED event with `reason` on the company timeline —
  // the status column keeps no history of its own, so that event is the only
  // record of why.
  updateStatus: protectedProcedure
    .input(zUpdateCompanyStatusPath.extend(zUpdateCompanyStatusBody.shape))
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanyStatus({
        path: { id: input.id },
        body: { status: input.status, reason: input.reason },
      }),
    ),

  // Admin halt switch — suspends all outbound report activity for the company.
  // `quarantined` true halts, false lifts; `reason` is kept on the timeline.
  updateQuarantine: protectedProcedure
    .input(
      zUpdateCompanyQuarantinePath.extend(zUpdateCompanyQuarantineBody.shape),
    )
    .mutation(({ ctx, input }) =>
      ctx.api.updateCompanyQuarantine({
        path: { id: input.id },
        body: { quarantined: input.quarantined, reason: input.reason },
      }),
    ),

  // Annual register import. The file arrives base64-encoded (tRPC has no
  // multipart), is rebuilt into a Blob, and forwarded to the multipart API.
  // `preview` writes nothing; `apply` commits. Same input shape for both.
  importPreview: protectedProcedure
    .input(z.object({ key: z.string() }))
    .mutation(({ ctx, input }) =>
      ctx.api.previewCompanyImport({ body: { key: input.key } }),
    ),

  importApply: protectedProcedure
    .input(z.object({ key: z.string() }))
    .mutation(({ ctx, input }) =>
      ctx.api.applyCompanyImport({ body: { key: input.key } }),
    ),
})
