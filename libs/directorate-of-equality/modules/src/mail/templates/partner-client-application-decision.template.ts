import { escapeHtml } from './format'

/**
 * The decision on an application to become a partner client (þjónustuaðili),
 * mailed to the contact address the applicant gave.
 *
 * Like the report denial, a rejection reason the admin wrote IS the
 * explanation: nothing is generated beside it.
 */
export type PartnerClientApplicationDecisionMailInput =
  | { decision: 'APPROVED'; organisationName: string }
  | {
      decision: 'REJECTED'
      organisationName: string
      rejectionReason: string | null
    }

/** Jafnréttisstofa's page on what an approved þjónustuaðili does next. */
export const PARTNER_CLIENT_INSTRUCTIONS_URL =
  'https://island.is/s/jafnrettisstofa/thjonustuadilar-med-launakerfi'

const PARTNER_CLIENT_INSTRUCTIONS_LEAD =
  'Leiðbeiningar um næstu skref eru á vef Jafnréttisstofu:'

export const buildPartnerClientApplicationDecisionSubject = (
  input: PartnerClientApplicationDecisionMailInput,
): string =>
  input.decision === 'APPROVED'
    ? 'Umsókn um að gerast þjónustuaðili samþykkt'
    : 'Umsókn um að gerast þjónustuaðili hafnað'

export const buildPartnerClientApplicationDecisionHtml = (
  input: PartnerClientApplicationDecisionMailInput,
): string => {
  const name = escapeHtml(input.organisationName)

  if (input.decision === 'APPROVED') {
    return [
      '<h2>Umsókn samþykkt</h2>',
      `<p>Jafnréttisstofa hefur samþykkt umsókn ${name} um að gerast þjónustuaðili.</p>`,
      `<p>Fyrirtæki geta nú veitt ${name} umboð til að skila skýrslum fyrir sína hönd.</p>`,
      `<p>${escapeHtml(PARTNER_CLIENT_INSTRUCTIONS_LEAD)} <a href="${escapeHtml(PARTNER_CLIENT_INSTRUCTIONS_URL)}">${escapeHtml(PARTNER_CLIENT_INSTRUCTIONS_URL)}</a></p>`,
    ].join('')
  }

  return [
    '<h2>Umsókn hafnað</h2>',
    `<p>Jafnréttisstofa hefur hafnað umsókn ${name} um að gerast þjónustuaðili.</p>`,
    ...(input.rejectionReason
      ? [
          '<p>Ástæðan er eftirfarandi:</p>',
          '<blockquote style="border-left:3px solid #ccc;padding-left:12px;margin:16px 0;">',
          escapeHtml(input.rejectionReason).replace(/\n/g, '<br/>'),
          '</blockquote>',
        ]
      : []),
    '<p>Hægt er að sækja um aftur á Mínum síðum á Ísland.is.</p>',
  ].join('')
}

export const buildPartnerClientApplicationDecisionText = (
  input: PartnerClientApplicationDecisionMailInput,
): string => {
  if (input.decision === 'APPROVED') {
    return [
      `Jafnréttisstofa hefur samþykkt umsókn ${input.organisationName} um að gerast þjónustuaðili.`,
      '',
      `Fyrirtæki geta nú veitt ${input.organisationName} umboð til að skila skýrslum fyrir sína hönd.`,
      '',
      `${PARTNER_CLIENT_INSTRUCTIONS_LEAD} ${PARTNER_CLIENT_INSTRUCTIONS_URL}`,
    ].join('\n')
  }

  return [
    `Jafnréttisstofa hefur hafnað umsókn ${input.organisationName} um að gerast þjónustuaðili.`,
    ...(input.rejectionReason ? ['', 'Ástæða:', input.rejectionReason] : []),
    '',
    'Hægt er að sækja um aftur á Mínum síðum á Ísland.is.',
  ].join('\n')
}
