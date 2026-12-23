import { LegalGazetteHTMLTemplates } from '../constants'
import { getAdvertHTMLMarkup } from './base'

type MarkupProps = Parameters<typeof getAdvertHTMLMarkup>[0]

const DATE = '2026-06-10T14:00:00.000Z'

// "&", "<" and quotes in every text field, with a tag per field to find it by
const typed = (field: string) => `${field} & "Vör" <b>`
const shown = (field: string) => `${field} &amp; &quot;Vör&quot; &lt;b&gt;`

const base = {
  additionalText: typed('additionalText'),
  publicationNumber: typed('publicationNumber'),
  signature: {
    date: DATE,
    location: typed('signatureLocation'),
    name: typed('signatureName'),
    onBehalfOf: typed('onBehalfOf'),
  },
  title: typed('title'),
}

const baseFields = [
  'additionalText',
  'publicationNumber',
  'signatureLocation',
  'signatureName',
  'onBehalfOf',
  'title',
]

const settlement = {
  address: typed('address'),
  liquidatorLocation: typed('liquidatorLocation'),
  name: typed('name'),
  nationalId: typed('nationalId'),
  statementType: 'location' as const,
}

const settlementFields = ['address', 'liquidatorLocation', 'name', 'nationalId']

const cases: Array<[string, MarkupProps, Array<string>]> = [
  [
    'common',
    { ...base, templateType: LegalGazetteHTMLTemplates.COMMON },
    baseFields,
  ],
  [
    'recall bankruptcy',
    {
      ...base,
      courtDistrict: typed('courtDistrict'),
      settlement: { ...settlement, meetingLocation: typed('meetingLocation') },
      templateType: LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY,
    },
    [...baseFields, ...settlementFields, 'courtDistrict', 'meetingLocation'],
  ],
  [
    'recall deceased, undivided estate',
    {
      ...base,
      courtDistrict: typed('courtDistrict'),
      settlement: {
        ...settlement,
        partnerDateOfDeath: DATE,
        partnerName: typed('partnerName'),
        partnerNationalId: typed('partnerNationalId'),
        type: 'undivided',
      },
      templateType: LegalGazetteHTMLTemplates.RECALL_DECEASED,
    },
    [
      ...baseFields,
      ...settlementFields,
      'courtDistrict',
      'partnerName',
      'partnerNationalId',
    ],
  ],
  [
    'recall deceased, company owner',
    {
      ...base,
      settlement: {
        ...settlement,
        companies: [
          {
            companyName: typed('companyName'),
            companyNationalId: typed('companyNationalId'),
          },
        ],
        type: 'owner',
      },
      templateType: LegalGazetteHTMLTemplates.RECALL_DECEASED,
    },
    [...baseFields, ...settlementFields, 'companyName', 'companyNationalId'],
  ],
  [
    'foreclosure',
    {
      ...base,
      foreclosure: {
        foreclosureAddress: typed('foreclosureAddress'),
        foreclosureDate: DATE,
        properties: [
          {
            claimant: typed('claimant'),
            name: typed('propertyName'),
            number: typed('propertyNumber'),
            respondent: typed('respondent'),
            totalPrice: 1000,
          },
        ],
      },
      templateType: LegalGazetteHTMLTemplates.FORECLOSURE,
    },
    [
      ...baseFields,
      'foreclosureAddress',
      'claimant',
      'propertyName',
      'propertyNumber',
      'respondent',
    ],
  ],
  [
    'division meeting bankruptcy',
    {
      ...base,
      address: typed('address'),
      meetingDate: DATE,
      meetingLocation: typed('meetingLocation'),
      name: typed('name'),
      nationalId: typed('nationalId'),
      templateType: LegalGazetteHTMLTemplates.DIVISION_MEETING_BANKRUPTCY,
    },
    [...baseFields, 'address', 'meetingLocation', 'name', 'nationalId'],
  ],
  [
    'division meeting deceased',
    {
      ...base,
      meetingDate: DATE,
      meetingLocation: typed('meetingLocation'),
      name: typed('name'),
      nationalId: typed('nationalId'),
      templateType: LegalGazetteHTMLTemplates.DIVISION_MEETING_DECEASED,
    },
    [...baseFields, 'meetingLocation', 'name', 'nationalId'],
  ],
  [
    'division ending bankruptcy',
    {
      ...base,
      courtDistrict: typed('courtDistrict'),
      settlementName: typed('name'),
      settlementNationalId: typed('nationalId'),
      templateType: LegalGazetteHTMLTemplates.DIVISION_ENDING_BANKRUPTCY,
    },
    [...baseFields, 'courtDistrict', 'name', 'nationalId'],
  ],
  [
    'division ending deceased',
    {
      ...base,
      courtDistrict: typed('courtDistrict'),
      settlementName: typed('name'),
      settlementNationalId: typed('nationalId'),
      templateType: LegalGazetteHTMLTemplates.DIVISION_ENDING_DECEASED,
    },
    [...baseFields, 'courtDistrict', 'name', 'nationalId'],
  ],
]

describe('getAdvertHTMLMarkup', () => {
  it.each(cases)('shows text fields as typed: %s', (_name, props, fields) => {
    const html = getAdvertHTMLMarkup(props)

    for (const field of fields) {
      expect(html).toContain(shown(field))
    }
    expect(html).not.toContain('<b>')
  })
  it('shows a value that is stored escaped the same as the typed value', () => {
    const foreclosure = (claimant: string, title: string) =>
      getAdvertHTMLMarkup({
        foreclosure: { foreclosureDate: DATE, properties: [{ claimant }] },
        publicationNumber: '1',
        templateType: LegalGazetteHTMLTemplates.FORECLOSURE,
        title,
      })

    expect(
      foreclosure(
        'Jón &amp; &quot;Vör&quot; ehf.',
        'Nauðungarsölur - A &amp; B',
      ),
    ).toBe(foreclosure('Jón & "Vör" ehf.', 'Nauðungarsölur - A & B'))
  })

  it('keeps the advert content as HTML', () => {
    const content =
      '<p>Skiptum <strong>lauk</strong> &amp; búið er gert upp</p>'

    for (const templateType of [
      LegalGazetteHTMLTemplates.COMMON,
      LegalGazetteHTMLTemplates.DIVISION_MEETING_BANKRUPTCY,
      LegalGazetteHTMLTemplates.DIVISION_MEETING_DECEASED,
      LegalGazetteHTMLTemplates.DIVISION_ENDING_BANKRUPTCY,
      LegalGazetteHTMLTemplates.DIVISION_ENDING_DECEASED,
    ] as const) {
      expect(getAdvertHTMLMarkup({ content, templateType })).toContain(content)
    }
  })

  it('puts the name, national id and address on separate lines', () => {
    expect(
      getAdvertHTMLMarkup({
        settlement: {
          address: 'Laugavegi 1',
          name: 'Jón & synir ehf.',
          nationalId: '1234567890',
          statementType: 'location',
        },
        templateType: LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY,
      }),
    ).toContain(
      '<td>Jón &amp; synir ehf.,<br />kt. 123456-7890,<br />Laugavegi 1</td>',
    )
  })

  it('links a claims website and shows it as typed', () => {
    expect(
      getAdvertHTMLMarkup({
        settlement: {
          customLiquidatorLocation: 'krofur.is/lysa?bu=1&ar=2026',
          statementType: 'url',
        },
        templateType: LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY,
      }),
    ).toContain(
      '<a href="https://krofur.is/lysa?bu=1&amp;ar=2026" target="_blank" rel="noopener noreferrer">krofur.is/lysa?bu=1&amp;ar=2026</a>',
    )
  })
})
