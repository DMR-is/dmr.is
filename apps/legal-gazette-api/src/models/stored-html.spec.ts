import { ApplicationTypeEnum } from '@dmr.is/legal-gazette-schemas'

import { AdvertModel } from './advert.model'
import { ApplicationModel } from './application.model'

const HTML = '<div class="old"><p align="center">Þrotabú</p></div>'
const CLEAN = '<p style="text-align:center">Þrotabú</p>'
const BASE64 = Buffer.from(HTML).toString('base64')

const entity = { title: 'Titill', fromModel: () => ({ title: 'Titill' }) }

const advert = (content: string | null) =>
  ({
    id: 'advert-1',
    category: entity,
    type: entity,
    status: entity,
    publications: [],
    title: 'Auglýsing',
    content,
  }) as unknown as AdvertModel

const application = (answers: unknown, applicationType: ApplicationTypeEnum) =>
  ({ id: 'application-1', applicationType, answers }) as ApplicationModel

const STORED_CONTENT: Array<[string, string | null, string | undefined]> = [
  ['base64 as clean HTML', BASE64, CLEAN],
  ['HTML exactly as stored', HTML, HTML],
  ['plain text exactly as stored', 'Test', 'Test'],
  ['nothing when there is no content', null, undefined],
]

describe('stored advert HTML', () => {
  it.each(STORED_CONTENT)(
    'is returned to staff and external systems: %s',
    (_label, stored, returned) => {
      jest
        .spyOn(AdvertModel, 'fromModel')
        .mockReturnValue({} as ReturnType<typeof AdvertModel.fromModel>)

      expect(AdvertModel.fromModelToDetailed(advert(stored)).content).toBe(
        returned,
      )
      expect(AdvertModel.fromModelToExternal(advert(stored)).content).toBe(
        returned,
      )
    },
  )

  it.each([
    ['base64 as clean HTML', BASE64, CLEAN],
    ['HTML exactly as stored', HTML, HTML],
  ])('is returned in a common draft: %s', (_label, html, returned) => {
    const answers = { additionalText: 'Texti', fields: { caption: 'A', html } }

    expect(
      ApplicationModel.fromModelToDetailedDto(
        application(answers, ApplicationTypeEnum.COMMON),
      ).answers,
    ).toEqual({
      additionalText: 'Texti',
      fields: { caption: 'A', html: returned },
    })
    expect(answers.fields.html).toBe(html)
  })

  it.each([
    [{}, ApplicationTypeEnum.COMMON],
    [{ fields: { caption: 'A' } }, ApplicationTypeEnum.COMMON],
    [
      { fields: { settlementFields: { name: 'Þrotabú ehf.' } } },
      ApplicationTypeEnum.RECALL_BANKRUPTCY,
    ],
  ])('returns a draft without advert HTML as stored: %j', (answers, type) => {
    expect(
      ApplicationModel.fromModelToDetailedDto(application(answers, type))
        .answers,
    ).toEqual(answers)
  })
})
