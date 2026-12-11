'use client'

import { useState } from 'react'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { HTMLReadOnly } from '@dmr.is/ui/components/Editor/HTMLReadOnly'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'

import { reportText } from '../../../lib/text'
import { useTRPC } from '../../../lib/trpc/client/trpc'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const t = reportText.timeline

type Props = {
  companyEmailId: string
  /**
   * Set on a CUSTOM_EMAIL_FAILED entry of the company timeline: the company to
   * send this message to again. The API refuses a row that is no longer
   * FAILED, so an entry already retried answers with its reason.
   */
  retryCompanyId?: string | null
}

/**
 * The "Sjá tölvupóst" toggle on a CUSTOM_EMAIL_* timeline entry.
 *
 * The fetch is gated on `isOpen`, not merely rendered lazily: every recipient of
 * a batch gets one of these entries, so a timeline showing several would fire a
 * request per entry on first paint.
 */
export const CompanyEmailDetail = ({
  companyEmailId,
  retryCompanyId = null,
}: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [isOpen, setIsOpen] = useState(false)

  const retry = useMutation(
    trpc.companyEmail.retryRecipient.mutationOptions({
      onSuccess: () => {
        toast.success(t.customEmailRetried)
        if (!retryCompanyId) return
        // The send runs after the API's commit, so the new entry can land a
        // moment after this answer: read the timeline now and once more.
        const refresh = () =>
          queryClient.invalidateQueries(
            trpc.company.getTimeline.queryFilter({ id: retryCompanyId }),
          )
        refresh()
        setTimeout(refresh, 4000)
      },
      onError: (error) => {
        const translated = error.data?.translatedMessage
        toast.error(
          translated
            ? `${t.customEmailRetryError} - ${translated}`
            : t.customEmailRetryError,
          { autoClose: 6000 },
        )
      },
    }),
  )

  const { data, isLoading, isError } = useQuery(
    trpc.companyEmail.get.queryOptions(
      { id: companyEmailId },
      {
        enabled: isOpen,
        // A sent message never changes, so once it is here it is here.
        staleTime: Infinity,
      },
    ),
  )

  return (
    <Box marginTop={1}>
      <Button
        variant="text"
        size="small"
        icon={isOpen ? 'chevronUp' : 'chevronDown'}
        iconType="outline"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
      >
        {isOpen ? t.customEmailHide : t.customEmailShow}
      </Button>
      {retryCompanyId && (
        <Button
          variant="text"
          size="small"
          icon="reload"
          iconType="outline"
          loading={retry.isPending}
          onClick={() =>
            retry.mutate({ id: companyEmailId, companyId: retryCompanyId })
          }
        >
          {t.customEmailRetry}
        </Button>
      )}

      {isOpen && (
        <Box
          marginTop={1}
          padding={2}
          background="white"
          borderRadius="large"
          border="standard"
        >
          {isLoading && <SkeletonLoader repeat={3} height={20} space={1} />}

          {isError && (
            <Text variant="small" color="red600">
              {t.customEmailError}
            </Text>
          )}

          {data && (
            <>
              <Text variant="eyebrow" color="dark400">
                {t.customEmailSubject}
              </Text>
              <Text fontWeight="semiBold" marginBottom={2}>
                {data.subject}
              </Text>

              {/*
                Rendered as stored, the same way `EqualityReportTab` renders a
                report body: `HTMLReadOnly` is the one place where stored HTML
                meets the DOM, and it sanitises again on the way out.
              */}
              <HTMLReadOnly html={data.bodyHtml} />

              {/*
                Part of the record of what went out: one copy of this message
                also went to this address, which is not a recipient of the batch
                and therefore appears on no company's timeline.
              */}
              {!!data.copyToEmail && (
                <Box marginTop={2}>
                  <Text variant="eyebrow" color="dark400">
                    {t.customEmailCopyTo}
                  </Text>
                  <Text variant="small">{data.copyToEmail}</Text>
                </Box>
              )}

              {data.attachments.length > 0 && (
                <Box marginTop={2}>
                  <Text variant="eyebrow" color="dark400">
                    {t.customEmailAttachments}
                  </Text>
                  {data.attachments.map((attachment) => (
                    <Text key={attachment.id} variant="small">
                      {attachment.filename}
                    </Text>
                  ))}
                </Box>
              )}
            </>
          )}
        </Box>
      )}
    </Box>
  )
}
