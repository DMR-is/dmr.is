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
  CompanyEmailRecipientStatusEnum,
} from '../../gen/fetch'
import { useAllCompanies } from '../../hooks/useAllCompanies'
import { companiesText } from '../../lib/text'
import { formatNationalId } from '../../lib/utils'
import * as styles from './CompanyEmailRecipientPicker.css'

const t = companiesText.sendEmail

const FLAG_FOR_REASON: Partial<
  Record<CompanyEmailRecipientStatusEnum, string>
> = {
  [CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL]: t.flagNoEmail,
  [CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED]: t.flagMailboxClosed,
  [CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED]: t.flagQuarantined,
}

/**
 * Why the chosen channel cannot reach a company, or null when it can.
 *
 * The reasons are the API's own (`classifyForMailbox`/`classifyForEmail`, run
 * by the candidates endpoint), not a copy of its rules here. The one input the
 * server did not see is an address the admin typed for a single company; one
 * of those reaches it unless it is quarantined.
 */
export const unreachableReason = (
  candidate: CompanyEmailCandidateDto,
  channel: CompanyEmailChannelEnum,
  hasTypedAddress = false,
): string | null => {
  const reason =
    channel === CompanyEmailChannelEnum.MAILBOX
      ? candidate.mailboxSkipReason
      : hasTypedAddress &&
          candidate.emailSkipReason ===
            CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL
        ? null
        : candidate.emailSkipReason
  return reason ? (FLAG_FOR_REASON[reason] ?? reason) : null
}

/** Add companies to the list, skipping any already on it. */
export const mergeCandidates = (
  current: CompanyEmailCandidateDto[],
  added: CompanyEmailCandidateDto[],
): CompanyEmailCandidateDto[] => {
  const have = new Set(current.map((c) => c.companyId))
  return [...current, ...added.filter((c) => !have.has(c.companyId))]
}

type Props = {
  selected: CompanyEmailCandidateDto[]
  channel: CompanyEmailChannelEnum
  /** Where the list itself stands: loading on open, or adding one company. */
  state: {
    isLoading: boolean
    /** The API's reason when the list could not be loaded, or null. */
    error: string | null
    isAdding: boolean
  }
  /** Ask for the list again after a failed load. */
  onReload: () => void
  /** The company whose typed addresses count, on the company page's send. */
  typedAddressFor?: string | null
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
  state,
  typedAddressFor = null,
  onReload,
  onRemove,
  onAdd,
}: Props) => {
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

  // Name or kennitala, with or without the dash.
  const needle = search.trim().toLocaleLowerCase('is')
  const digits = needle.replace(/\D/g, '')
  const visible = needle
    ? selected.filter(
        (c) =>
          c.companyName.toLocaleLowerCase('is').includes(needle) ||
          (digits.length > 0 && c.nationalId.includes(digits)),
      )
    : selected

  return (
    <Box>
      <Text variant="eyebrow" color="dark400" marginBottom={1}>
        {t.recipientsLabel} ({selected.length})
      </Text>

      {state.isLoading ? (
        <SkeletonLoader repeat={3} height={24} space={1} />
      ) : (
        <>
          {/*
            Beside the list, not instead of it: companies added by hand after
            a failed load are counted, so they must be shown and removable.
          */}
          {state.error !== null && (
            <Box marginBottom={1}>
              <Text variant="small" color="red600">
                {t.recipientsError}
              </Text>
              {state.error && (
                <Text variant="small" color="red600">
                  {state.error}
                </Text>
              )}
              <Button variant="text" size="small" onClick={onReload}>
                {t.recipientsReload}
              </Button>
            </Box>
          )}
          {selected.length > 0 && (
            <Box marginBottom={1}>
              <Input
                name="recipients-search"
                size="xs"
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
                  candidate.companyId === typedAddressFor,
                )
                return (
                  <li key={candidate.companyId} className={styles.row}>
                    <Box className={styles.name}>
                      <Text variant="small" fontWeight="semiBold">
                        {candidate.companyName}
                      </Text>
                      <Text variant="small" color="dark400">
                        {[
                          formatNationalId(candidate.nationalId),
                          channel === CompanyEmailChannelEnum.EMAIL
                            ? candidate.email
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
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
                        colorScheme="destructive"
                        icon="close"
                        iconType="outline"
                        onClick={() => onRemove(candidate.companyId)}
                      >
                        {t.removeCompany}
                      </Button>
                    </Box>
                  </li>
                )
              })}
            </Box>
          )}
        </>
      )}

      {/*
        Also after a failed load, so the admin can build the list by hand; not
        while loading, where the arriving list would replace her additions.
      */}
      {!state.isLoading && (
        <Box marginTop={2}>
          <Select
            name="add-company"
            label={t.addCompany}
            placeholder={t.addCompanyPlaceholder}
            options={addOptions}
            value={null}
            onChange={(opt) => opt && onAdd(opt.value)}
            isLoading={isLoadingCompanies || state.isAdding}
            isDisabled={state.isAdding}
            size="xs"
            backgroundColor="blue"
            // Name, or kennitala with or without the dash.
            filterConfig={{
              stringify: (option: { label: string }) =>
                `${option.label} ${option.label.replace(/\D/g, '')}`,
            }}
          />
        </Box>
      )}
    </Box>
  )
}
