'use client'

import { useMemo, useState } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Input } from '@dmr.is/ui/components/island-is/Input'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Tag } from '@dmr.is/ui/components/island-is/Tag'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import {
  CompanyEmailCandidateDto,
  CompanyEmailChannelEnum,
} from '#src/gen/fetch/index'
import { useAllCompanies } from '#src/hooks/useAllCompanies'
import { companiesText } from '#src/lib/text'
import { formatNationalId } from '#src/lib/utils'

import * as styles from './CompanyEmailRecipientPicker.css'

const t = companiesText.sendEmail

/**
 * Why the chosen channel cannot reach a company, or null when it can.
 *
 * Use the API's validated contact address, so the warning before "Halda
 * áfram" and the skipped list after it agree. The server still decides.
 */
export const unreachableReason = (
  candidate: CompanyEmailCandidateDto,
  channel: CompanyEmailChannelEnum | null,
  hasAddressOverride: boolean,
): string | null => {
  if (candidate.quarantined) return t.flagQuarantined
  if (
    channel === CompanyEmailChannelEnum.EMAIL &&
    !candidate.email &&
    !hasAddressOverride
  ) {
    return t.flagNoEmail
  }
  return null
}

type Props = {
  selected: CompanyEmailCandidateDto[]
  channel: CompanyEmailChannelEnum | null
  hasAddressOverride: boolean
  isLoading: boolean
  isError: boolean
  isAdding: boolean
  onRemove: (companyId: string) => void
  onAdd: (companyId: string) => void
}

/**
 * Who the message goes to, as an explicit list the admin can edit.
 *
 * Pre-selected by the caller (the register's filter, or the one company on its
 * own page), and sent by company id — so what is listed here is what is sent,
 * whatever the register would hide by default.
 */
export const CompanyEmailRecipientPicker = ({
  selected,
  channel,
  hasAddressOverride,
  isLoading,
  isError,
  isAdding,
  onRemove,
  onAdd,
}: Props) => {
  const [search, setSearch] = useState('')
  const {
    companies,
    isLoading: loadingRegister,
    isError: registerError,
  } = useAllCompanies()
  const nationalIds = useMemo(
    () => new Map(companies.map((c) => [c.id, formatNationalId(c.nationalId)])),
    [companies],
  )
  const selectedIds = useMemo(
    () => new Set(selected.map((c) => c.companyId)),
    [selected],
  )
  const needle = search.trim().toLocaleLowerCase('is')
  const digits = /^[\d\s-]+$/.test(needle) ? needle.replace(/\D/g, '') : ''
  const matches = (id: string, name: string) =>
    name.toLocaleLowerCase('is').includes(needle) ||
    (digits && nationalIds.get(id)?.replace(/-/g, '').includes(digits))

  const visible = needle
    ? selected.filter((c) => matches(c.companyId, c.companyName))
    : selected
  const others = needle
    ? companies.filter((c) => !selectedIds.has(c.id) && matches(c.id, c.name))
    : []

  return (
    <Box>
      <Box marginBottom={2}>
        <Text variant="h4" as="h3">
          {t.recipientsLabel} ({selected.length})
        </Text>
      </Box>
      {isLoading ? (
        <SkeletonLoader repeat={3} height={24} space={1} />
      ) : isError ? (
        <Text variant="small" color="red600">
          {t.recipientsError}
        </Text>
      ) : (
        <>
          <Box marginBottom={1}>
            <Input
              name="recipients-search"
              size="xs"
              aria-label={t.recipientsSearch}
              placeholder={t.recipientsSearch}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              backgroundColor="blue"
              icon={{ name: 'search', type: 'outline' }}
            />
          </Box>

          {needle && visible.length > 0 && (
            <Text variant="small" fontWeight="semiBold" as="h4">
              {t.selectedCompanies} ({visible.length})
            </Text>
          )}
          {visible.length > 0 && (
            <Box
              component="ul"
              role="list"
              className={styles.list}
              background="blue100"
              paddingX={2}
              paddingY={1}
              borderRadius="large"
            >
              {visible.map((candidate) => {
                const reason = unreachableReason(
                  candidate,
                  channel,
                  hasAddressOverride,
                )
                return (
                  <li key={candidate.companyId} className={styles.row}>
                    <Box className={styles.name}>
                      <Text variant="small" fontWeight="semiBold">
                        {candidate.companyName}
                        {needle &&
                          nationalIds.has(candidate.companyId) &&
                          ` (${nationalIds.get(candidate.companyId)})`}
                      </Text>
                      {channel === CompanyEmailChannelEnum.EMAIL &&
                        !hasAddressOverride &&
                        candidate.email && (
                          <Text variant="small" color="dark400">
                            {candidate.email}
                          </Text>
                        )}
                    </Box>
                    <Box display="flex" alignItems="center" columnGap={1}>
                      {reason && (
                        <Tag variant="red" outlined disabled>
                          {reason}
                        </Tag>
                      )}
                      <Button
                        variant="text"
                        size="small"
                        as="button"
                        type="button"
                        aria-label={`${t.removeCompany} ${candidate.companyName}`}
                        title={t.removeCompany}
                        icon="close"
                        iconType="outline"
                        onClick={() => onRemove(candidate.companyId)}
                      >
                        {needle ? t.removeCompany : null}
                      </Button>
                    </Box>
                  </li>
                )
              })}
            </Box>
          )}
          {others.length > 0 && (
            <Box marginTop={2}>
              <Text variant="small" fontWeight="semiBold" as="h4">
                {t.otherCompanies} ({others.length})
              </Text>
              <Box
                component="ul"
                role="list"
                className={styles.list}
                paddingX={2}
                paddingY={1}
              >
                {others.map((company) => (
                  <li key={company.id} className={styles.row}>
                    <Box className={styles.name}>
                      <Text variant="small" fontWeight="semiBold">
                        {company.name} ({nationalIds.get(company.id)})
                      </Text>
                    </Box>
                    <Button
                      variant="text"
                      size="small"
                      as="button"
                      type="button"
                      aria-label={`${t.addCompany} ${company.name}`}
                      preTextIcon="add"
                      disabled={isAdding}
                      onClick={() => onAdd(company.id)}
                    >
                      {t.addCompany}
                    </Button>
                  </li>
                ))}
              </Box>
            </Box>
          )}
          {needle && loadingRegister ? (
            <SkeletonLoader repeat={2} height={24} space={1} />
          ) : needle && registerError ? (
            <Text variant="small" color="red600">
              {t.recipientsError}
            </Text>
          ) : visible.length === 0 && others.length === 0 ? (
            <Text variant="small" color="dark400">
              {needle ? t.recipientsSearchEmpty : t.recipientsNone}
            </Text>
          ) : null}
        </>
      )}
    </Box>
  )
}
