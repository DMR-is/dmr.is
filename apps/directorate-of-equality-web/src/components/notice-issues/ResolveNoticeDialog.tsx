'use client'

import { type ReactNode, useState } from 'react'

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
import { hasNoRecipient, isReminder } from './noticeIssueLabels'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const t = noticeIssuesText

/** The mailbox tab of Kerfisstillingar, where the allowlist is edited. */
const MAILBOX_SETTINGS_HREF = `${NAV_PATHS.kerfisstillingar.href}?tab=postholf`

/**
 * Why a send waits on the company's closed mailbox, then a link to where it
 * is opened, as the app links elsewhere: a text button.
 */
const MailboxClosed = ({
  type = 'warning',
  title = t.mailboxClosedTitle,
  message = t.mailboxClosed,
}: {
  type?: 'warning' | 'info'
  title?: string
  message?: string
}) => (
  <Stack space={1}>
    <AlertMessage type={type} title={title} message={message} />
    <LinkV2 href={MAILBOX_SETTINGS_HREF}>
      <Button variant="text" size="small" icon="arrowForward" unfocusable>
        {t.mailboxSettingsLink}
      </Button>
    </LinkV2>
  </Stack>
)

type Outcome = 'SENT' | 'NOT_SENT'

/** What every case's body needs from the dialog. */
type CaseProps = {
  row: NoticeIssueRowDto
  /** The company's island.is mailbox is closed now. */
  mailboxClosed: boolean
  isPending: boolean
  onClose: () => void
  onRetry: () => void
  onSettle: (outcome: Outcome, documentItemId?: string) => void
}

const Actions = ({
  isPending,
  onClose,
  children,
}: {
  isPending: boolean
  onClose: () => void
  children: ReactNode
}) => (
  <Inline justifyContent="flexEnd" space={2}>
    <Button variant="ghost" size="small" disabled={isPending} onClick={onClose}>
      {sharedText.form.cancel}
    </Button>
    {children}
  </Inline>
)

/**
 * A reminder is resent only while the company is in the same tier's band and
 * its due date has not moved, so it carries a note.
 */
const ReminderNote = ({ row }: { row: NoticeIssueRowDto }) =>
  isReminder(row) ? (
    <Text variant="small">{t.reconcile.reminderNote}</Text>
  ) : null

/**
 * A FAILED notice goes back in the queue. One that had no address to email
 * says so, with a link to open the mailbox: the kennitala is all the mailbox
 * needs. It is not blocked, since an address may have been added since.
 */
const RetryCase = ({
  row,
  mailboxClosed,
  isPending,
  onClose,
  onRetry,
}: CaseProps) => {
  const noRecipient = hasNoRecipient(row)
  // A receipt or a reminder goes only to the mailbox. A notice that had no
  // address is not blocked: one may have been added to the report since,
  // and the dispatcher looks again when it sends.
  const blocked = mailboxClosed && row.mailboxOnly
  return (
    <Stack space={3}>
      {!noRecipient && <Text>{t.retry.body}</Text>}
      {noRecipient && mailboxClosed && (
        <MailboxClosed
          type="info"
          title={t.retry.noRecipientTitle}
          message={t.retry.noRecipientClosed}
        />
      )}
      {noRecipient && !mailboxClosed && (
        <AlertMessage
          type="info"
          title={t.retry.noRecipientTitle}
          message={t.retry.noRecipientOpen}
        />
      )}
      {!noRecipient && blocked && <MailboxClosed />}
      <Actions isPending={isPending} onClose={onClose}>
        <Button
          size="small"
          loading={isPending}
          disabled={blocked}
          onClick={onRetry}
        >
          {t.retry.confirm}
        </Button>
      </Actions>
    </Stack>
  )
}

/** One confirmed the send after the row went uncertain: only mark it done. */
const SentConfirmedCase = ({
  row,
  isPending,
  onClose,
  onSettle,
}: CaseProps) => (
  <Stack space={3}>
    <Text>
      {t.reconcile.sentConfirmedBody(formatDateIS(row.delivery?.sentAt ?? ''))}
    </Text>
    <Actions isPending={isPending} onClose={onClose}>
      <Button size="small" loading={isPending} onClick={() => onSettle('SENT')}>
        {t.reconcile.markDoneButton}
      </Button>
    </Actions>
  </Stack>
)

/**
 * The document is in One, so sending it goes through the mailbox, and only
 * the send is in doubt. Sending it again is
 * safe, since island.is answers a repeat as already sent (mailbox-delivery
 * README). If One shows it sent, it can be marked done instead.
 */
const SendStepCase = ({
  row,
  mailboxClosed,
  isPending,
  onClose,
  onSettle,
}: CaseProps) => (
  <Stack space={3}>
    <Text>
      {t.reconcile.sendStepBody(row.delivery?.oneDocumentItemId ?? '')}
    </Text>
    <Text variant="small">{t.reconcile.sendStepDoneNote}</Text>
    <ReminderNote row={row} />
    {mailboxClosed && <MailboxClosed />}
    <Actions isPending={isPending} onClose={onClose}>
      <Button
        variant="ghost"
        size="small"
        disabled={isPending}
        onClick={() => onSettle('SENT')}
      >
        {t.reconcile.markDoneButton}
      </Button>
      <Button
        size="small"
        loading={isPending}
        disabled={mailboxClosed}
        onClick={() => onSettle('NOT_SENT')}
      >
        {t.reconcile.sendButton}
      </Button>
    </Actions>
  </Stack>
)

/**
 * Unknown whether the document was filed. Filing it again would send a
 * second letter, so the admin looks in One and says which, with no default.
 * A found document goes through the mailbox, or is marked done with its
 * ItemID if One shows it sent; a new one may go by email.
 */
const CreateStepCase = ({
  row,
  mailboxClosed,
  isPending,
  onClose,
  onSettle,
}: CaseProps) => {
  const [documentInOne, setDocumentInOne] = useState<boolean | null>(null)
  const [documentItemId, setDocumentItemId] = useState('')
  const [showRequired, setShowRequired] = useState(false)
  const typedId = documentItemId.trim()
  // Only a document already in One is bound to the mailbox.
  const blocked = mailboxClosed && (!!documentInOne || row.mailboxOnly)

  const submit = (outcome: Outcome) => {
    if (documentInOne && !typedId) {
      setShowRequired(true)
      return
    }
    onSettle(outcome, documentInOne ? typedId : undefined)
  }

  return (
    <Stack space={3}>
      <Text>{t.reconcile.createStepBody(row.delivery?.oneCaseNumber)}</Text>
      <AlertMessage type="warning" message={t.reconcile.createStepWarning} />
      <Stack space={2}>
        <RadioButton
          id="resolve-notice-found"
          name="resolve-notice-document"
          label={t.reconcile.foundOption}
          checked={documentInOne === true}
          onChange={() => setDocumentInOne(true)}
        />
        {documentInOne && (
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
          checked={documentInOne === false}
          onChange={() => setDocumentInOne(false)}
        />
      </Stack>
      {documentInOne && (
        <Text variant="small">{t.reconcile.sendStepDoneNote}</Text>
      )}
      <ReminderNote row={row} />
      {blocked && <MailboxClosed />}
      <Actions isPending={isPending} onClose={onClose}>
        {documentInOne && (
          // Records what One shows; sends nothing, so a closed mailbox
          // does not stop it.
          <Button
            variant="ghost"
            size="small"
            disabled={isPending}
            onClick={() => submit('SENT')}
          >
            {t.reconcile.markDoneButton}
          </Button>
        )}
        <Button
          size="small"
          loading={isPending}
          disabled={documentInOne === null || blocked}
          onClick={() => submit('NOT_SENT')}
        >
          {documentInOne === false
            ? t.reconcile.sendNewButton
            : t.reconcile.sendFoundButton}
        </Button>
      </Actions>
    </Stack>
  )
}

/** Which case a row is in, and the dialog title for it. */
const caseOf = (row: NoticeIssueRowDto) => {
  if (row.action !== NoticeIssueActionEnum.RECONCILE) {
    return { Body: RetryCase, title: t.retry.title }
  }
  if (row.delivery?.sentAt) {
    return { Body: SentConfirmedCase, title: t.reconcile.sentConfirmedTitle }
  }
  if (row.delivery?.oneDocumentItemId) {
    return { Body: SendStepCase, title: t.reconcile.title }
  }
  return { Body: CreateStepCase, title: t.reconcile.title }
}

type Props = {
  row: NoticeIssueRowDto | null
  onClose: () => void
}

/**
 * The one act a row offers, worded for the case at hand: send a FAILED
 * notice again, mark a confirmed send done, send a filed document again, or
 * settle against One whether a document was filed. Sends that need the
 * mailbox are disabled while it is closed for the company, with a link to
 * where it is opened.
 */
export const ResolveNoticeDialog = ({ row, onClose }: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  const onSuccess = (message: string) => () => {
    queryClient.invalidateQueries(trpc.noticeIssues.getIssues.queryFilter())
    toast.success(message)
    onClose()
  }
  const toastError =
    (message: string) =>
    (error: { data?: { translatedMessage?: string } | null }) => {
      const translated = error.data?.translatedMessage
      toast.error(translated ? `${message} - ${translated}` : message, {
        autoClose: 5000,
      })
    }

  const retry = useMutation({
    ...trpc.noticeIssues.retryNotice.mutationOptions(),
    onSuccess: onSuccess(t.retry.success),
    onError: toastError(t.retry.error),
  })

  const reconcile = useMutation({
    ...trpc.noticeIssues.reconcileDelivery.mutationOptions(),
    onSuccess: onSuccess(t.reconcile.success),
    onError: toastError(t.reconcile.error),
  })

  const current = row ? caseOf(row) : null

  // Always mounted, with `isVisible` toggled, as the other modals are: the
  // dialog opens on a hidden-to-visible change, so one mounted already
  // visible never opened.
  return (
    <Modal
      baseId="resolve-notice-dialog"
      isVisible={!!row?.action}
      title={current?.title ?? ''}
      onVisibilityChange={(visible) => {
        if (!visible) onClose()
      }}
      toggleClose={onClose}
      width="small"
    >
      {row && current && (
        // Keyed by row, so a case's own answers start fresh for each row.
        <current.Body
          key={row.id}
          row={row}
          mailboxClosed={!row.mailboxOpen}
          isPending={retry.isPending || reconcile.isPending}
          onClose={onClose}
          onRetry={() => row.noticeId && retry.mutate({ id: row.noticeId })}
          onSettle={(outcome, documentItemId) =>
            row.delivery &&
            reconcile.mutate({
              id: row.delivery.id,
              outcome,
              documentItemId,
            })
          }
        />
      )}
    </Modal>
  )
}
