import { ApiNumber, ApiUUId } from '@dmr.is/decorators'

/**
 * The receipt for a queued send, returned before anything is delivered — these
 * are counts of what was resolved, not of what arrived, so the UI has to say
 * "queued". Per-recipient outcomes land on each company's timeline.
 */
export class SendCompanyEmailResponseDto {
  @ApiUUId({ description: 'The batch, for reading the message back later.' })
  id!: string

  @ApiNumber({
    description:
      'Messages queued. One per company as a rule — but a single-company send may name several addresses, and each is queued as its own message.',
  })
  recipientCount!: number

  @ApiNumber({
    description:
      'Of `recipientCount`, the messages queued for the island.is mailbox; the rest go by email.',
  })
  mailboxCount!: number

  @ApiNumber({
    description:
      'Companies excluded before sending — no address on file, or quarantined.',
  })
  skippedCount!: number
}
