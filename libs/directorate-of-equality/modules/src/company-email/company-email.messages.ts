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

  mailboxUnavailable: (): ErrorMessage => ({
    message: 'Mailbox delivery is not enabled for all selected companies',
    translatedMessage:
      'Ekki er hægt að senda í stafrænt pósthólf fyrir þetta val.',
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
}
