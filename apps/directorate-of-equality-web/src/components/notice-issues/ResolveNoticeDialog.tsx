'use client'

import { useEffect, useState } from 'react'

import { TextInput } from '@dmr.is/ui/components/Inputs/TextInput'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { LinkV2 } from '@dmr.is/ui/components/island-is/LinkV2'
import { RadioButton } from '@dmr.is/ui/components/island-is/RadioButton'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'
import { Modal } from '@dmr.is/ui/components/Modal/Modal'

import {
  NoticeIssueActionEnum,
  type NoticeIssueRowDto,
} from '../../gen/fetch/types.gen'
import { formatDateIS, NAV_PATHS } from '../../lib/constants'
import { noticeIssuesText, sharedText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'
import { hasNoRecipient } from './noticeReason'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const t = noticeIssuesText

const REMINDER_KINDS = [
  'SALARY_REPORT_DEADLINE_REMINDER',
  'EQUALITY_REPORT_DEADLINE_REMINDER',
]

/** The mailbox tab of Kerfisstillingar, where the allowlist is edited. */
const MAILBOX_SETTINGS_HREF = `${NAV_PATHS.kerfisstillingar.href}?tab=postholf`

/** Kerfisstillingar's mailbox tab, as the app links elsewhere: a text button. */
const MailboxSettingsLink = () => (
  <LinkV2 href={MAILBOX_SETTINGS_HREF}>
    <Button variant="text" size="small" icon="arrowForward" unfocusable>
      {t.mailboxSettingsLink}
    </Button>
  </LinkV2>
)

/** Shown where sending needs the mailbox and it is closed for the company. */
const MailboxClosed = () => (
  <Stack space={1}>
    <AlertMessage
      type="warning"
      title={t.mailboxClosedTitle}
      message={t.mailboxClosed}
    />
    <MailboxSettingsLink />
  </Stack>
)

type Props = {
  row: NoticeIssueRowDto | null
  onClose: () => void
}

/**
 * The one act a row offers, worded for the case at hand:
 *
 * - A FAILED notice is sent again. One that had no address can only go to
 *   the mailbox, so it waits, with a link, until the mailbox is open.
 * - A delivery One confirmed is marked done.
 * - A filed document whose send is in doubt is sent again: island.is answers a
 *   repeat as already sent, so no second letter (mailbox-delivery README).
 * - A document that may or may not have been filed needs a look in One first,
 *   since filing it again would send a second letter. The admin says which,
 *   with no default.
 *
 * Every send through the mailbox is disabled while it is closed for the
 * company, with a link to where it is opened.
 */
export const ResolveNoticeDialog = ({ row, onClose }: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [found, setFound] = useState<boolean | null>(null)
  const [documentItemId, setDocumentItemId] = useState('')
  const [showRequired, setShowRequired] = useState(false)

  useEffect(() => {
    setFound(null)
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
  const mailboxOpen = !!row?.mailboxOpen
  const delivery = row?.delivery ?? null
  const isReconcile = row?.action === NoticeIssueActionEnum.RECONCILE
  const savedDocumentId = delivery?.oneDocumentItemId ?? null
  const sentAt = delivery?.sentAt ?? null
  // A reminder is resent only while the company is in the same tier's band
  // and its due date has not moved, so it carries a note.
  const isReminder = !!row && REMINDER_KINDS.includes(row.kind)
  const typedId = documentItemId.trim()

  const settle = (outcome: 'SENT' | 'NOT_SENT', id?: string) => {
    if (!delivery) return
    reconcile.mutate({ id: delivery.id, outcome, documentItemId: id })
  }

  const submitCreateStep = () => {
    if (found && !typedId) {
      setShowRequired(true)
      return
    }
    settle('NOT_SENT', found ? typedId : undefined)
  }

  const cancel = (
    <Button variant="ghost" size="small" disabled={isPending} onClick={onClose}>
      {sharedText.form.cancel}
    </Button>
  )

  const reminderNote = isReminder && (
    <Text variant="small">{t.reconcile.reminderNote}</Text>
  )

  const body = () => {
    if (!row) return null

    if (!isReconcile) {
      // No address to email: only the mailbox can reach the company, and
      // the kennitala is all it needs. Sending waits until it is open.
      const noRecipient = hasNoRecipient(row)
      return (
        <Stack space={3}>
          {!noRecipient && <Text>{t.retry.body}</Text>}
          {noRecipient && !mailboxOpen && (
            <Stack space={1}>
              <AlertMessage
                type="warning"
                title={t.retry.noRecipientTitle}
                message={t.retry.noRecipientClosed}
              />
              <MailboxSettingsLink />
            </Stack>
          )}
          {noRecipient && mailboxOpen && (
            <AlertMessage
              type="info"
              title={t.retry.noRecipientTitle}
              message={t.retry.noRecipientOpen}
            />
          )}
          <Inline justifyContent="flexEnd" space={2}>
            {cancel}
            <Button
              size="small"
              loading={retry.isPending}
              disabled={noRecipient && !mailboxOpen}
              onClick={() => row.noticeId && retry.mutate({ id: row.noticeId })}
            >
              {t.retry.confirm}
            </Button>
          </Inline>
        </Stack>
      )
    }

    // One confirmed the send after the row went uncertain: it was sent, and
    // the API refuses to send it again.
    if (sentAt) {
      return (
        <Stack space={3}>
          <Text>{t.reconcile.sentConfirmedBody(formatDateIS(sentAt))}</Text>
          <Inline justifyContent="flexEnd" space={2}>
            {cancel}
            <Button
              size="small"
              loading={reconcile.isPending}
              onClick={() => settle('SENT')}
            >
              {t.reconcile.markDoneButton}
            </Button>
          </Inline>
        </Stack>
      )
    }

    if (savedDocumentId) {
      return (
        <Stack space={3}>
          <Text>{t.reconcile.sendStepBody(savedDocumentId)}</Text>
          {reminderNote}
          {!mailboxOpen && <MailboxClosed />}
          <Inline justifyContent="flexEnd" space={2}>
            {cancel}
            <Button
              size="small"
              loading={reconcile.isPending}
              disabled={!mailboxOpen}
              onClick={() => settle('NOT_SENT')}
            >
              {t.reconcile.sendButton}
            </Button>
          </Inline>
        </Stack>
      )
    }

    return (
      <Stack space={3}>
        <Text>{t.reconcile.createStepBody(delivery?.oneCaseNumber)}</Text>
        <AlertMessage type="warning" message={t.reconcile.createStepWarning} />
        <Stack space={2}>
          <RadioButton
            id="resolve-notice-found"
            name="resolve-notice-document"
            label={t.reconcile.foundOption}
            checked={found === true}
            onChange={() => setFound(true)}
          />
          {found && (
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
          )}
          <RadioButton
            id="resolve-notice-not-found"
            name="resolve-notice-document"
            label={t.reconcile.notFoundOption}
            checked={found === false}
            onChange={() => setFound(false)}
          />
        </Stack>
        {reminderNote}
        {!mailboxOpen && <MailboxClosed />}
        <Inline justifyContent="flexEnd" space={2}>
          {cancel}
          <Button
            size="small"
            loading={reconcile.isPending}
            disabled={found === null || !mailboxOpen}
            onClick={submitCreateStep}
          >
            {found === false
              ? t.reconcile.sendNewButton
              : t.reconcile.sendFoundButton}
          </Button>
        </Inline>
      </Stack>
    )
  }

  const title = !isReconcile
    ? t.retry.title
    : sentAt
      ? t.reconcile.sentConfirmedTitle
      : t.reconcile.title

  // Always mounted, with `isVisible` toggled, as the other modals are: the
  // dialog opens on a hidden-to-visible change, so one mounted already
  // visible never opened.
  return (
    <Modal
      baseId="resolve-notice-dialog"
      isVisible={!!row?.action}
      title={title}
      onVisibilityChange={(visible) => {
        if (!visible) onClose()
      }}
      toggleClose={onClose}
      width="small"
    >
      {body()}
    </Modal>
  )
}
