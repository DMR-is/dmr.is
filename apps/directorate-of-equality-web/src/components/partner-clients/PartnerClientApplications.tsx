'use client'

import { useState } from 'react'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { Input } from '@dmr.is/ui/components/island-is/Input'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Tag } from '@dmr.is/ui/components/island-is/Tag'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'
import { Modal } from '@dmr.is/ui/components/Modal/Modal'

import { type PartnerClientApplicationDto } from '../../gen/fetch/types.gen'
import { formatDateIS } from '../../lib/constants'
import { partnerClientsText, serverErrorText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'
import { formatNationalId } from '../../lib/utils'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const t = partnerClientsText.applications

type Decision = {
  application: PartnerClientApplicationDto
  kind: 'approve' | 'reject'
}

const STATUS_TAG = {
  PENDING: { variant: 'blue', label: t.statusPending },
  APPROVED: { variant: 'mint', label: t.statusApproved },
  REJECTED: { variant: 'red', label: t.statusRejected },
} as const

type Props = {
  /** Deciding is ADMIN-only in the API; editors see the list only. */
  isAdmin: boolean
}

/**
 * Applications to become a partner client. Pending ones first, with approve and
 * reject for admins; decided ones behind a toggle as the audit view, with who
 * applied, when it was decided and any rejection reason.
 */
export const PartnerClientApplications = ({ isAdmin }: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  const [decision, setDecision] = useState<Decision | null>(null)
  const [reason, setReason] = useState('')
  const [showDecided, setShowDecided] = useState(false)

  const { data, isLoading, isError } = useQuery(
    trpc.partnerClientApplication.list.queryOptions(),
  )

  const closeDecision = () => {
    setDecision(null)
    setReason('')
  }

  const onDecided = (message: string) => {
    queryClient.invalidateQueries({
      queryKey: trpc.partnerClientApplication.list.queryKey(),
    })
    // Approving creates a firm, so the firm list below changes too.
    queryClient.invalidateQueries({
      queryKey: trpc.partnerClient.list.queryKey(),
    })
    toast.success(message)
    closeDecision()
  }

  const onFailed =
    (message: string) =>
    (error: {
      data?: { translatedMessage?: string; code?: string } | null
    }) => {
      const translated = error.data?.translatedMessage
      toast.error(translated ? `${message} - ${translated}` : message, {
        autoClose: 5000,
      })
      queryClient.invalidateQueries({
        queryKey: trpc.partnerClientApplication.list.queryKey(),
      })
      // Already decided or gone: the refreshed list shows why, and there is
      // nothing left to retry. Anything else may be transient, so the modal
      // stays open with the reason the admin typed.
      if (error.data?.code === 'CONFLICT' || error.data?.code === 'NOT_FOUND') {
        closeDecision()
      }
    }

  const approve = useMutation({
    ...trpc.partnerClientApplication.approve.mutationOptions(),
    onSuccess: () => onDecided(t.approvedToast),
    onError: onFailed(t.approveErrorToast),
  })

  const reject = useMutation({
    ...trpc.partnerClientApplication.reject.mutationOptions(),
    onSuccess: () => onDecided(t.rejectedToast),
    onError: onFailed(t.rejectErrorToast),
  })

  // One decision in flight at a time. Completing one closes the modal, so a
  // second opened meanwhile (after dismissing the first) would lose its draft.
  const isDeciding = approve.isPending || reject.isPending

  const applications = data?.applications ?? []
  const pending = applications.filter((a) => a.status === 'PENDING')
  const decided = applications.filter((a) => a.status !== 'PENDING')

  const renderApplication = (application: PartnerClientApplicationDto) => {
    const tag = STATUS_TAG[application.status]
    const isPending = application.status === 'PENDING'

    return (
      <Box
        key={application.id}
        background="white"
        border="standard"
        borderRadius="large"
        padding={3}
      >
        <Stack space={2}>
          <Inline space={2} justifyContent="spaceBetween" alignY="center">
            <Text variant="h4">{application.name}</Text>
            <Tag variant={tag.variant} disabled>
              {tag.label}
            </Tag>
          </Inline>

          <Text variant="small" color="dark400">
            {partnerClientsText.colNationalId}:{' '}
            {formatNationalId(application.nationalId)} ·{' '}
            {partnerClientsText.colPayrollSystem}:{' '}
            {application.payrollSystemName}
          </Text>

          <Text variant="small" color="dark400">
            {t.colSubmitted}: {formatDateIS(application.createdAt)} ·{' '}
            {t.colSubmittedBy}:{' '}
            {application.submittedByName ??
              formatNationalId(application.submittedByNationalId)}
            {application.contactEmail && (
              <>
                {' · '}
                {t.colContactEmail}: {application.contactEmail}
              </>
            )}
          </Text>

          {application.decidedAt && (
            <Text variant="small" color="dark400">
              {t.colDecided}: {formatDateIS(application.decidedAt)} ·{' '}
              {t.colDecidedBy}: {application.decidedByName ?? t.unknownReviewer}
            </Text>
          )}

          {application.rejectionReason && (
            <Text variant="small">
              {t.colReason}: {application.rejectionReason}
            </Text>
          )}

          {isAdmin && isPending && (
            <Inline space={2} justifyContent="flexEnd">
              <Button
                variant="ghost"
                size="small"
                colorScheme="destructive"
                disabled={isDeciding}
                onClick={() => setDecision({ application, kind: 'reject' })}
              >
                {t.rejectButton}
              </Button>
              <Button
                size="small"
                disabled={isDeciding}
                onClick={() => setDecision({ application, kind: 'approve' })}
              >
                {t.approveButton}
              </Button>
            </Inline>
          )}
        </Stack>
      </Box>
    )
  }

  const isRejecting = decision?.kind === 'reject'

  return (
    <Stack space={3}>
      <Stack space={1}>
        <Text variant="h3">{t.title}</Text>
        <Text variant="small" color="dark400">
          {t.intro}
        </Text>
      </Stack>

      {isLoading && <SkeletonLoader repeat={2} height={96} space={2} />}

      {isError && (
        <AlertMessage
          type="error"
          title={serverErrorText.title}
          message={t.loadError}
        />
      )}

      {!isLoading && !isError && (
        <>
          {pending.length === 0 ? (
            <Text>{t.emptyPending}</Text>
          ) : (
            pending.map(renderApplication)
          )}

          {decided.length > 0 && (
            <Inline justifyContent="flexEnd">
              <Button
                variant="text"
                size="small"
                onClick={() => setShowDecided(!showDecided)}
              >
                {showDecided ? t.hideDecided : t.showDecided}
              </Button>
            </Inline>
          )}

          {showDecided && decided.map(renderApplication)}
        </>
      )}

      <Modal
        baseId="partner-client-application-decision-modal"
        isVisible={decision !== null}
        title={isRejecting ? t.rejectConfirmTitle : t.approveConfirmTitle}
        onVisibilityChange={(visible) => {
          if (!visible) closeDecision()
        }}
        toggleClose={closeDecision}
        width="small"
      >
        <Stack space={3}>
          {decision && (
            <Stack space={1}>
              <Text variant="h5">{decision.application.name}</Text>
              <Text variant="small" color="dark400">
                {partnerClientsText.colNationalId}:{' '}
                {formatNationalId(decision.application.nationalId)} ·{' '}
                {partnerClientsText.colPayrollSystem}:{' '}
                {decision.application.payrollSystemName}
              </Text>
            </Stack>
          )}

          {isRejecting ? (
            <Stack space={1}>
              <Input
                name="partner-client-application-reason"
                label={t.reasonLabel}
                textarea
                rows={4}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <Text variant="small" color="dark400">
                {t.reasonHint}
              </Text>
            </Stack>
          ) : (
            <Text>{t.approveConfirmMessage}</Text>
          )}

          {decision && (
            <Text variant="small" color="dark400">
              {decision.application.contactEmail
                ? t.decisionEmailTo(decision.application.contactEmail)
                : t.decisionEmailNone}
            </Text>
          )}

          <Inline space={2} justifyContent="flexEnd">
            <Button variant="ghost" size="small" onClick={closeDecision}>
              {partnerClientsText.createModal.cancelButton}
            </Button>
            {isRejecting ? (
              <Button
                size="small"
                colorScheme="destructive"
                loading={reject.isPending}
                onClick={() => {
                  if (!decision) return
                  reject.mutate({
                    id: decision.application.id,
                    reason: reason.trim() || null,
                  })
                }}
              >
                {t.rejectButton}
              </Button>
            ) : (
              <Button
                size="small"
                loading={approve.isPending}
                onClick={() => {
                  if (!decision) return
                  approve.mutate({ id: decision.application.id })
                }}
              >
                {t.approveButton}
              </Button>
            )}
          </Inline>
        </Stack>
      </Modal>
    </Stack>
  )
}
