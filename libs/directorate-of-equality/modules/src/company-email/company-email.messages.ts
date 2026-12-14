import type { ErrorMessage } from '../company/company.messages'

const ONE_MB = 1024 * 1024

/**
 * Error messages for the company-email module. Same shape and rules as
 * `companyMessages` — English `message` for logs, Icelandic `translatedMessage`
 * forwarded to the admin UI for direct display.
 */
export const companyEmailMessages = {
  notFound: (id: string): ErrorMessage => ({
    message: `Company email "${id}" not found`,
    translatedMessage: 'Tölvupósturinn fannst ekki',
  }),

  /**
   * Both branches of the exclusive choice share one message: from the admin's
   * side there is one rule — named companies or a filter, not both.
   */
  recipientsNotSpecified: (): ErrorMessage => ({
    message:
      'Exactly one of `companyIds` or `filter` must be provided when sending a company email',
    translatedMessage: 'Velja þarf viðtakendur áður en hægt er að senda',
  }),

  noRecipients: (): ErrorMessage => ({
    message: 'No companies matched the requested recipients',
    translatedMessage: 'Engin fyrirtæki fundust sem hægt er að senda á',
  }),

  /**
   * An address the admin typed, not one read from the register — a 400 rather
   * than the silent skip a bad stored address gets. A typo in the compose field
   * is something the admin can fix, and dropping it quietly would never say why
   * one person did not get the message.
   */
  invalidRecipientEmail: (value: string): ErrorMessage => ({
    message: `"${value}" is not a single valid email address`,
    translatedMessage: `„${value}“ er ekki gilt netfang`,
  }),

  invalidCopyToEmail: (value: string): ErrorMessage => ({
    message: `Copy-to address "${value}" is not a single valid email address`,
    translatedMessage: `Netfangið fyrir afrit („${value}“) er ekki gilt`,
  }),

  tooManyRecipientEmails: (max: number): ErrorMessage => ({
    message: `At most ${max} recipient addresses are allowed on one message`,
    translatedMessage: `Hámark ${max} netföng eru leyfð`,
  }),

  attachmentsTooLarge: (maxBytes: number): ErrorMessage => ({
    message: `Attachments exceed the ${maxBytes / ONE_MB}MB total limit`,
    translatedMessage: `Viðhengi mega samtals ekki vera stærri en ${maxBytes / ONE_MB} MB`,
  }),

  tooManyAttachments: (max: number): ErrorMessage => ({
    message: `At most ${max} attachments are allowed on one message`,
    translatedMessage: `Hámark ${max} viðhengi eru leyfð`,
  }),

  attachmentUnreadable: (filename: string): ErrorMessage => ({
    message: `Staged attachment "${filename}" could not be read`,
    translatedMessage: `Ekki tókst að lesa viðhengið „${filename}“`,
  }),

  /**
   * A PDF that pdf-lib cannot load (encrypted, even with only an owner
   * password, or damaged), refused only when a mailbox letter merges it.
   */
  attachmentNotMergeable: (filename: string): ErrorMessage => ({
    message: `Attachment "${filename}" cannot be merged into a mailbox letter (encrypted or damaged PDF)`,
    translatedMessage: `Ekki er hægt að setja viðhengið „${filename}“ í bréf í stafrænt pósthólf. Skjalið er læst eða skemmt; vistið það aftur sem venjulegt PDF-skjal.`,
  }),

  /**
   * A mailbox letter is one PDF, and attachments are merged into it, so only
   * PDFs are accepted (Jón, 8 Dec 2026). Checked on the bytes, not the name.
   */
  attachmentNotPdf: (filename: string): ErrorMessage => ({
    message: `Attachment "${filename}" is not a PDF`,
    translatedMessage: `Viðhengið „${filename}“ er ekki PDF-skjal. Aðeins PDF-skjöl eru leyfð.`,
  }),

  /** Only a FAILED recipient can be retried: anything else went out, or may have. */
  notRetryable: (): ErrorMessage => ({
    message: 'This company has no failed delivery of the message to retry',
    translatedMessage:
      'Engin misheppnuð sending til fyrirtækisins er eftir. Hún hefur þegar verið reynd aftur eða tókst.',
  }),

  /** The batch is still running, so a retry would race its loop. */
  retryWhileSending: (): ErrorMessage => ({
    message:
      'The company message is still being sent; retry once it has finished',
    translatedMessage:
      'Skilaboðin eru enn í sendingu. Reyndu aftur þegar sendingu er lokið.',
  }),

  /**
   * The batch stopped past the resume window and has not been ended yet; the
   * resume task ends it within a few ticks, and its failed companies can then
   * be retried.
   */
  retryWhileEnding: (): ErrorMessage => ({
    message:
      'The company message stopped before it finished and is being closed; retry in a few minutes',
    translatedMessage:
      'Sending skilaboðanna stöðvaðist og verið er að ljúka henni. Reyndu aftur eftir nokkrar mínútur.',
  }),

  retryInProgress: (): ErrorMessage => ({
    message:
      'A retry of this company is still under way; try again once it has finished',
    translatedMessage:
      'Verið er að reyna sendingu til fyrirtækisins aftur. Reyndu aftur eftir smá stund.',
  }),

  retryMailboxClosed: (): ErrorMessage => ({
    message: 'The island.is mailbox is not open for this company',
    translatedMessage:
      'Stafrænt pósthólf er ekki opið fyrir fyrirtækið. Sendu ný skilaboð í tölvupósti.',
  }),

  /**
   * The batch's mailbox delivery for this company may have reached One (a
   * call cut off, or ended UNCERTAIN). Resending could send a second letter.
   */
  retryNotSafe: (): ErrorMessage => ({
    message:
      'The mailbox delivery may have reached One; check One before sending again',
    translatedMessage:
      'Ekki er víst að sendingin hafi mistekist í One. Athugaðu í One áður en skilaboðin eru send aftur.',
  }),

  recipientEmailsOnMailbox: (): ErrorMessage => ({
    message:
      'recipientEmails apply to an EMAIL send only; a MAILBOX send goes by kennitala',
    translatedMessage:
      'Netföng eiga ekki við þegar sent er í stafrænt pósthólf. Fjarlægðu þau eða sendu í tölvupósti.',
  }),

  retryQuarantined: (): ErrorMessage => ({
    message: 'The company is quarantined; nothing may be sent to it',
    translatedMessage: 'Fyrirtækið er í vari og ekkert má senda á það.',
  }),
}
