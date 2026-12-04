'use client'

import { useEffect, useState } from 'react'

import { TextInput } from '@dmr.is/ui/components/Inputs/TextInput'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'
import { Modal } from '@dmr.is/ui/components/Modal/Modal'

import {
  NoticeIssueActionEnum,
  type NoticeIssueRowDto,
} from '../../gen/fetch/types.gen'
import { noticeIssuesText, sharedText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const t = noticeIssuesText

type Props = {
  row: NoticeIssueRowDto | null
  onClose: () => void
}

const REMINDER_KINDS = [
  'SALARY_REPORT_DEADLINE_REMINDER',
  'EQUALITY_REPORT_DEADLINE_REMINDER',
]

/**
 * The one act a row offers. A FAILED notice is sent again on confirm. A row
 * that may already have reached One asks what One shows first: two separate
 * answers, so neither is the default and nothing is sent twice by a misclick.
 * The facts behind the question (case number, ItemID, step) are in the row's
 * expanded detail.
 */
export const ResolveNoticeDialog = ({ row, onClose }: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [documentItemId, setDocumentItemId] = useState('')
  const [showRequired, setShowRequired] = useState(false)

  useEffect(() => {
    setDocumentItemId('')
    setShowRequired(false)
  }, [row?.id])

  const done = (message: string) => {
    queryClient.invalidateQueries(trpc.noticeIssues.getIssues.queryFilter())
    toast.success(message)
    onClose()
  }
  const failed =
    (message: string) =>
    (error: { data?: { translatedMessage?: string } | null }) => {
      const translated = error.data?.translatedMessage
      toast.error(translated ? `${message} - ${translated}` : message, {
        autoClose: 5000,
      })
    }

  const retry = useMutation({
    ...trpc.noticeIssues.retryNotice.mutationOptions(),
    onSuccess: () => done(t.retry.success),
    onError: failed(t.retry.error),
  })

  const reconcile = useMutation({
    ...trpc.noticeIssues.reconcileDelivery.mutationOptions(),
    onSuccess: () => done(t.reconcile.success),
    onError: failed(t.reconcile.error),
  })

  const isPending = retry.isPending || reconcile.isPending
  const delivery = row?.delivery ?? null
  const isReconcile = row?.action === NoticeIssueActionEnum.RECONCILE
  const savedDocumentId = delivery?.oneDocumentItemId ?? null
  // One confirmed the send after the row went uncertain: it was sent, and
  // the API refuses NOT_SENT.
  const sentConfirmed = !!delivery?.sentAt
  // A reminder is resent only while the company is in the same tier's band
  // and its due date has not moved, so its button does not promise a resend.
  const isReminder = !!row && REMINDER_KINDS.includes(row.kind)
  const typedId = documentItemId.trim()

  const submitReconcile = (outcome: 'SENT' | 'NOT_SENT') => {
    if (!delivery) return
    if (outcome === 'SENT' && !savedDocumentId && !typedId) {
      setShowRequired(true)
      return
    }
    reconcile.mutate({
      id: delivery.id,
      outcome,
      documentItemId: savedDocumentId ? undefined : typedId || undefined,
    })
  }

  // Always mounted, with `isVisible` toggled, as the other modals are: the
  // dialog opens on a hidden-to-visible change, so one mounted already
  // visible never opened.
  return (
    <Modal
      baseId="resolve-notice-dialog"
      isVisible={!!row?.action}
      title={isReconcile ? t.reconcile.title : t.retry.title}
      onVisibilityChange={(visible) => {
        if (!visible) onClose()
      }}
      toggleClose={onClose}
      width="small"
    >
      {isReconcile ? (
        <Stack space={3}>
          <Text>{t.reconcile.question(delivery?.oneCaseNumber)}</Text>
          {sentConfirmed && (
            <Text variant="small">{t.reconcile.sentConfirmedNote}</Text>
          )}
          {isReminder && (
            <Text variant="small">{t.reconcile.reminderNote}</Text>
          )}
          {!savedDocumentId && (
            <Stack space={1}>
              <TextInput
                name="document-item-id"
                label={t.reconcile.documentIdLabel}
                size="xs"
                value={documentItemId}
                hasError={showRequired && !typedId}
                errorMessage={
                  showRequired && !typedId
                    ? t.reconcile.documentIdRequired
                    : undefined
                }
                onChange={(e) => setDocumentItemId(e.target.value)}
              />
              <Text variant="small">{t.reconcile.documentIdHelp}</Text>
            </Stack>
          )}
          <Inline justifyContent="flexEnd" space={2}>
            <Button
              variant="ghost"
              size="small"
              disabled={isPending}
              onClick={onClose}
            >
              {sharedText.form.cancel}
            </Button>
            <Button
              variant="ghost"
              size="small"
              loading={reconcile.isPending}
              disabled={sentConfirmed}
              onClick={() => submitReconcile('NOT_SENT')}
            >
              {isReminder
                ? t.reconcile.notSentReminderButton
                : t.reconcile.notSentButton}
            </Button>
            <Button
              size="small"
              loading={reconcile.isPending}
              onClick={() => submitReconcile('SENT')}
            >
              {t.reconcile.sentButton}
            </Button>
          </Inline>
        </Stack>
      ) : (
        <Stack space={3}>
          <Text>{t.retry.body}</Text>
          <Inline justifyContent="flexEnd" space={2}>
            <Button
              variant="ghost"
              size="small"
              disabled={isPending}
              onClick={onClose}
            >
              {sharedText.form.cancel}
            </Button>
            <Button
              size="small"
              loading={retry.isPending}
              onClick={() =>
                row?.noticeId && retry.mutate({ id: row.noticeId })
              }
            >
              {t.retry.confirm}
            </Button>
          </Inline>
        </Stack>
      )}
    </Modal>
  )
}
