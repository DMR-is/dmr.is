'use client'

import { useMemo, useState } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Input } from '@dmr.is/ui/components/island-is/Input'
import { Select } from '@dmr.is/ui/components/island-is/Select'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Tag } from '@dmr.is/ui/components/island-is/Tag'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import {
  CompanyEmailCandidateDto,
  CompanyEmailChannelEnum,
} from '../../gen/fetch'
import { useAllCompanies } from '../../hooks/useAllCompanies'
import { companiesText } from '../../lib/text'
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
  const [showAdd, setShowAdd] = useState(false)
  const [search, setSearch] = useState('')
  const { options, isLoading: isLoadingCompanies } = useAllCompanies()

  const selectedIds = useMemo(
    () => new Set(selected.map((c) => c.companyId)),
    [selected],
  )
  const addOptions = useMemo(
    () => options.filter((o) => !selectedIds.has(o.value)),
    [options, selectedIds],
  )

  const needle = showAdd ? '' : search.trim().toLocaleLowerCase('is')
  const visible = needle
    ? selected.filter((c) =>
        c.companyName.toLocaleLowerCase('is').includes(needle),
      )
    : selected

  return (
    <Box>
      <Box
        display="flex"
        flexWrap="wrap"
        alignItems="center"
        justifyContent="spaceBetween"
        rowGap={1}
        columnGap={2}
        marginBottom={2}
      >
        <Text variant="h4" as="h3">
          {t.recipientsLabel} ({selected.length})
        </Text>
        <Button
          variant="ghost"
          size="small"
          preTextIcon={showAdd ? 'close' : 'add'}
          aria-expanded={showAdd}
          disabled={isLoading || isError}
          onClick={() => setShowAdd(!showAdd)}
        >
          {showAdd ? t.closeAddCompany : t.addCompany}
        </Button>
      </Box>

      {isLoading ? (
        <SkeletonLoader repeat={3} height={24} space={1} />
      ) : isError ? (
        <Text variant="small" color="red600">
          {t.recipientsError}
        </Text>
      ) : (
        <>
          {showAdd && (
            <Box marginBottom={2}>
              <Select
                name="add-company"
                label={t.addCompany}
                placeholder={t.addCompanyPlaceholder}
                options={addOptions}
                value={null}
                onChange={(opt) => {
                  if (!opt) return
                  setSearch('')
                  onAdd(opt.value)
                }}
                isLoading={isLoadingCompanies || isAdding}
                isDisabled={isAdding}
                size="xs"
                backgroundColor="blue"
              />
            </Box>
          )}
          {!showAdd && (selected.length > 5 || search) && (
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
          )}

          {selected.length === 0 ? (
            <Text variant="small" color="dark400">
              {t.recipientsNone}
            </Text>
          ) : visible.length === 0 ? (
            <Text variant="small" color="dark400">
              {t.recipientsSearchEmpty}
            </Text>
          ) : (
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
                        as="button"
                        type="button"
                        aria-label={`${t.removeCompany} ${candidate.companyName}`}
                        title={t.removeCompany}
                        icon="close"
                        iconType="outline"
                        onClick={() => onRemove(candidate.companyId)}
                      />
                    </Box>
                  </li>
                )
              })}
            </Box>
          )}
        </>
      )}
    </Box>
  )
}
