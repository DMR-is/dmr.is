'use client'

import { useEffect, useMemo, useState } from 'react'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'

import { CompanyActiveFilters } from '../../components/companies/CompanyActiveFilters'
import {
  CompanyFilter,
  type CompanyFilters,
} from '../../components/companies/CompanyFilter'
import { CompanyImportModal } from '../../components/companies/CompanyImportModal'
import { splitStatusFilter } from '../../components/companies/companyStatus'
import { CompanyTable } from '../../components/companies/CompanyTable'
import { CreateCompanyModal } from '../../components/companies/CreateCompanyModal'
import {
  SendCompanyEmailModal,
  type SendCompanyEmailTarget,
} from '../../components/companies/SendCompanyEmailModal'
import {
  CompanyExpiryFilterEnum,
  CompanyObligationFilterEnum,
  CompanyReportStatusEnum,
  CompanySectorEnum,
  CompanySizeEnum,
  CompanyStatusEnum,
} from '../../gen/fetch'
import { useCompanies } from '../../hooks/useCompanies'
import { useIsTablet } from '../../hooks/useIsTablet'
import { companiesText, serverErrorText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'

export const CompaniesContainer = () => {
  const { isTablet } = useIsTablet()
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isImportOpen, setIsImportOpen] = useState(false)

  /**
   * The filter the email modal pre-selects from, captured when it is opened;
   * non-null is what "open" means.
   *
   * Held here rather than read live inside the modal, so changing the filter
   * behind it cannot change who the message goes to. The modal cannot capture
   * it on mount, because it is always mounted.
   */
  const [emailFilter, setEmailFilter] = useState<
    Extract<SendCompanyEmailTarget, { mode: 'filter' }>['filter'] | null
  >(null)

  const { data, isError, filter, setFilter, resetFilter, recipientFilter } =
    useCompanies({ pageSize: 10 })

  // Retired values an old bookmark may carry. Worked out before the initial
  // state so the panel never shows a filter the mount cleanup below drops.
  // "Staða í skrá" is gone; only the óvirk checkbox's `status` survives.
  const staleStatus = filter.status?.includes(CompanyStatusEnum.ACTIVE) ?? false
  // "Fullnægjandi" is no longer offered.
  const companyStatus = (filter.companyStatus ?? []).filter(
    (s) => s !== CompanyReportStatusEnum.SATISFACTORY,
  )
  const staleCompanyStatus =
    companyStatus.length !== (filter.companyStatus?.length ?? 0)

  const [filters, setFilters] = useState<CompanyFilters>({
    employees: filter.employeeCountCategory ?? [],
    obligation: filter.obligation ?? [],
    status: [...companyStatus, ...(filter.validReport ?? [])],
    expires: (filter.expiresWithin ?? []) as CompanyExpiryFilterEnum[],
    flags: filter.finesStarted ? ['fines'] : [],
    regionCode: filter.regionCode ?? [],
    postcode: filter.postcode ?? [],
    isatCategoryCode: filter.isatCategoryCode ?? [],
    isatSection: filter.isatSection ?? [],
    sector: (filter.sector ?? []) as CompanySectorEnum[],
    visibility: [
      ...(!staleStatus && filter.status?.includes(CompanyStatusEnum.INACTIVE)
        ? ['inactive']
        : []),
      ...(filter.quarantined ? ['quarantined'] : []),
    ],
  })

  // Params the panel no longer offers. An old bookmark carrying one would
  // filter the list with no control or chip to undo it, so drop them once.
  useEffect(() => {
    const retired = [
      filter.overdue,
      filter.neverFiledEquality,
      filter.neverFiledEqualityIncludingLegacy,
      filter.neverFiledSalary,
      filter.neverFiledSalaryIncludingLegacy,
      filter.includeNotObliged,
      filter.includeQuarantined,
      filter.includeInactive,
    ]
    if (
      retired.some((v) => v !== null) ||
      filter.quarantined === false ||
      staleStatus ||
      staleCompanyStatus
    ) {
      setFilter({
        overdue: null,
        neverFiledEquality: null,
        neverFiledEqualityIncludingLegacy: null,
        neverFiledSalary: null,
        neverFiledSalaryIncludingLegacy: null,
        includeNotObliged: null,
        includeQuarantined: null,
        includeInactive: null,
        ...(filter.quarantined === false ? { quarantined: null } : {}),
        ...(staleStatus ? { status: null } : {}),
        ...(staleCompanyStatus
          ? { companyStatus: companyStatus.length ? companyStatus : null }
          : {}),
      })
    }
    // Mount only: this cleans up what the page was opened with.
  }, [])

  const trpc = useTRPC()

  const { data: regionsData } = useQuery(
    trpc.location.regions.queryOptions(undefined, {
      staleTime: 60 * 60_000,
    }),
  )

  // Postcodes are narrowed to the selected region(s) — refetched whenever the
  // region selection changes, so the postcode options only ever show postcodes
  // that belong to the chosen region.
  const { data: postcodesData } = useQuery(
    trpc.location.postcodes.queryOptions(
      {
        regionCode: filters.regionCode.length ? filters.regionCode : undefined,
      },
      { staleTime: 60 * 60_000, placeholderData: (prev) => prev },
    ),
  )

  const regionOptions = useMemo(
    () => (regionsData ?? []).map((r) => ({ value: r.code, label: r.name })),
    [regionsData],
  )

  const postcodeOptions = useMemo(
    () =>
      (postcodesData ?? []).map((p) => ({
        value: p.code,
        label: `${p.code} ${p.place}`,
      })),
    [postcodesData],
  )

  const sorting = filter.sortBy
    ? [{ id: filter.sortBy, desc: filter.direction === 'desc' }]
    : []

  const handleSortingChange = (next: { id: string; desc: boolean }[]) => {
    if (next.length === 0) {
      setFilter({ sortBy: 'name', direction: 'asc', page: 1 })
      return
    }
    const { id, desc } = next[0]
    setFilter({
      sortBy: id as 'name' | 'employeeCount',
      direction: desc ? 'desc' : 'asc',
      page: 1,
    })
  }

  const handleFiltersChange = (key: keyof CompanyFilters, val: string[]) => {
    if (key === 'regionCode') {
      // Region narrows the postcode options; clear the postcode selection so a
      // postcode outside the chosen region can't linger and contradict it.
      setFilters((prev) => ({ ...prev, regionCode: val, postcode: [] }))
      setFilter({ regionCode: val, postcode: null, page: 1 })
      return
    }

    setFilters((prev) => ({ ...prev, [key]: val }))
    if (key === 'status') {
      const { companyStatus, validReport } = splitStatusFilter(val)
      setFilter({
        companyStatus: companyStatus.length ? companyStatus : null,
        validReport: validReport.length ? validReport : null,
        page: 1,
      })
    } else if (key === 'obligation') {
      setFilter({
        obligation: val.length ? (val as CompanyObligationFilterEnum[]) : null,
        page: 1,
      })
    } else if (key === 'employees') {
      // A list since the API was widened: "25–49 and 50+" — everyone the law
      // reaches — is one selection rather than two searches. Empty clears the
      // param, so an unfiltered URL stays unfiltered.
      setFilter({
        employeeCountCategory: val.length ? (val as CompanySizeEnum[]) : null,
        page: 1,
      })
    } else if (key === 'expires') {
      setFilter({ expiresWithin: val as CompanyExpiryFilterEnum[], page: 1 })
    } else if (key === 'visibility') {
      // Both narrow: only óvirk, only í vari. `null` keeps the URL clean.
      setFilter({
        status: val.includes('inactive') ? [CompanyStatusEnum.INACTIVE] : null,
        quarantined: val.includes('quarantined') ? true : null,
        page: 1,
      })
    } else if (key === 'flags') {
      setFilter({
        finesStarted: val.includes('fines') ? true : null,
        page: 1,
      })
    } else if (key === 'postcode') {
      setFilter({ postcode: val, page: 1 })
    } else if (key === 'isatCategoryCode') {
      setFilter({ isatCategoryCode: val, page: 1 })
    } else if (key === 'isatSection') {
      setFilter({ isatSection: val, page: 1 })
    } else if (key === 'sector') {
      setFilter({ sector: val as CompanySectorEnum[], page: 1 })
    } else {
      setFilter({ page: 1 })
    }
  }

  const handleReset = () => {
    resetFilter()
    setFilters({
      employees: [],
      obligation: [],
      status: [],
      expires: [],
      flags: [],
      regionCode: [],
      postcode: [],
      isatCategoryCode: [],
      isatSection: [],
      sector: [],
      visibility: [],
    })
  }

  // All filtering (incl. daily fines + overdue) is server-side via useCompanies.
  const rows = data?.companies ?? []

  /*
   * Every company the filter matches, not the page on screen. The modal
   * pre-selects exactly these (the candidates endpoint runs the list's own
   * query), and the admin can add and remove from there. The confirmation step
   * can still show fewer, listing the ones the chosen channel cannot reach.
   */
  const matchCount = data?.paging?.totalItems ?? 0

  const newButton = (
    <Box display="flex" flexDirection="column" rowGap={1} marginTop={2}>
      <Button
        icon="add"
        iconType="outline"
        onClick={() => setIsModalOpen(true)}
        size="small"
        variant="utility"
        colorScheme="white"
        fluid
      >
        Nýtt fyrirtæki
      </Button>
      <Button
        icon="upload"
        iconType="outline"
        onClick={() => setIsImportOpen(true)}
        size="small"
        variant="utility"
        colorScheme="white"
        fluid
      >
        {companiesText.importModal.button}
      </Button>
      <Button
        icon="mail"
        iconType="outline"
        onClick={() => setEmailFilter(recipientFilter)}
        size="small"
        variant="utility"
        colorScheme="white"
        disabled={matchCount === 0}
        fluid
      >
        {`${companiesText.sendEmail.listButton} (${matchCount})`}
      </Button>
    </Box>
  )
  return (
    <GridContainer>
      <GridRow>
        <GridColumn span={['12/12', '12/12', '12/12', '3/12']}>
          <CompanyFilter
            query={filter.q ?? ''}
            onQueryChange={(val) => setFilter({ q: val, page: 1 })}
            filters={filters}
            onFiltersChange={handleFiltersChange}
            onReset={handleReset}
            regionOptions={regionOptions}
            postcodeOptions={postcodeOptions}
          />
          {!isTablet && newButton}
        </GridColumn>
        <GridColumn span={['12/12', '12/12', '12/12', '9/12']}>
          {isError && (
            <Box marginBottom={3}>
              <AlertMessage
                type="error"
                title={serverErrorText.title}
                message={serverErrorText.message}
              />
            </Box>
          )}
          <CompanyActiveFilters
            query={filter.q ?? ''}
            filters={filters}
            regionOptions={regionOptions}
            postcodeOptions={postcodeOptions}
            onFiltersChange={handleFiltersChange}
            onQueryClear={() => setFilter({ q: null, page: 1 })}
            onReset={handleReset}
          />
          {data?.paging && (
            <CompanyTable
              rows={rows}
              paging={data.paging}
              onPageChange={(p) => setFilter({ page: p })}
              sorting={sorting}
              onSortingChange={handleSortingChange}
            />
          )}
          {isTablet && newButton}
        </GridColumn>
      </GridRow>
      <CreateCompanyModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
      <CompanyImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
      />
      {/*
        Always mounted and toggled through `isOpen`, not conditionally mounted.
        `ModalBase` opens the reakit dialog from a mount effect, and the click
        that mounted it is still in flight while `hideOnClickOutside` arms — so
        reakit hides it again and the modal never opens. The filter snapshot
        conditional mounting was buying is taken in `emailFilter` instead.
      */}
      <SendCompanyEmailModal
        isOpen={emailFilter !== null}
        onClose={() => setEmailFilter(null)}
        target={{ mode: 'filter', filter: emailFilter ?? {} }}
      />
    </GridContainer>
  )
}
