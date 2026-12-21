import {
  buildPartnerClientApplicationDecisionHtml,
  buildPartnerClientApplicationDecisionSubject,
  buildPartnerClientApplicationDecisionText,
  PARTNER_CLIENT_INSTRUCTIONS_URL,
} from './partner-client-application-decision.template'

describe('partner client application decision mail', () => {
  const approved = {
    decision: 'APPROVED' as const,
    organisationName: 'Prófun & synir ehf.',
  }
  const rejected = (rejectionReason: string | null) => ({
    decision: 'REJECTED' as const,
    organisationName: 'Prófunarfélag ehf.',
    rejectionReason,
  })

  it('subjects each decision', () => {
    expect(buildPartnerClientApplicationDecisionSubject(approved)).toBe(
      'Umsókn um að gerast þjónustuaðili samþykkt',
    )
    expect(buildPartnerClientApplicationDecisionSubject(rejected(null))).toBe(
      'Umsókn um að gerast þjónustuaðili hafnað',
    )
  })

  it('escapes the organisation name in the HTML', () => {
    const html = buildPartnerClientApplicationDecisionHtml(approved)

    expect(html).toContain('Prófun &amp; synir ehf.')
    expect(html).not.toContain('Prófun & synir')
  })

  it('carries an escaped rejection reason with its line breaks', () => {
    const html = buildPartnerClientApplicationDecisionHtml(
      rejected('Vantar <b>gögn</b>\nog fleira'),
    )

    expect(html).toContain('Vantar &lt;b&gt;gögn&lt;/b&gt;<br/>og fleira')
    expect(
      buildPartnerClientApplicationDecisionText(rejected('Vantar gögn')),
    ).toContain('Ástæða:\nVantar gögn')
  })

  it('leaves the reason out when none was given', () => {
    expect(
      buildPartnerClientApplicationDecisionHtml(rejected(null)),
    ).not.toContain('Ástæðan')
    expect(
      buildPartnerClientApplicationDecisionText(rejected(null)),
    ).not.toContain('Ástæða')
  })

  it('points an approved applicant to the instructions page', () => {
    const url = PARTNER_CLIENT_INSTRUCTIONS_URL

    expect(buildPartnerClientApplicationDecisionHtml(approved)).toContain(
      `<a href="${url}">${url}</a>`,
    )
    expect(buildPartnerClientApplicationDecisionText(approved)).toContain(url)
    expect(
      buildPartnerClientApplicationDecisionHtml(rejected('Vantar gögn')),
    ).not.toContain(url)
    expect(
      buildPartnerClientApplicationDecisionText(rejected(null)),
    ).not.toContain(url)
  })

  it('points a rejected applicant to apply again', () => {
    expect(buildPartnerClientApplicationDecisionText(rejected(null))).toContain(
      'Hægt er að sækja um aftur',
    )
  })
})
