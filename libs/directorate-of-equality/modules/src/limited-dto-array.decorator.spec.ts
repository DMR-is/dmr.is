import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'

import { BadRequestException, ValidationPipe } from '@nestjs/common'

import { SubmitPartnerSalaryReportDto } from './application/dto/submit-partner-salary-report.dto'
import { ParsedReportDto } from './report-excel/dto/parsed-report.dto'
import { MAX_ROLES } from './report-excel/workbook.schema'
import { MAX_OUTLIER_GROUPS } from './constants'

const responseOf = (error: unknown): string[] =>
  ((error as BadRequestException).getResponse() as { message: string[] })
    .message

const pipe = new ValidationPipe({ transform: true, whitelist: true })

const messagesFor = async (
  metatype: new () => object,
  body: unknown,
): Promise<string[]> => {
  try {
    await pipe.transform(body, { type: 'body', metatype })
    return []
  } catch (error) {
    return responseOf(error)
  }
}

const empty = { criteria: [], roles: [], employees: [] }

describe('array limits', () => {
  it('answers through the validation pipe like any other failed field', async () => {
    expect(
      await messagesFor(ParsedReportDto, {
        ...empty,
        roles: Array.from({ length: MAX_ROLES + 1 }, () => ({})),
      }),
    ).toEqual([`roles must contain no more than ${MAX_ROLES} elements`])
  })

  it('converts and validates the items of an array at the limit', async () => {
    const dto = plainToInstance(ParsedReportDto, {
      ...empty,
      roles: Array.from({ length: MAX_ROLES }, (_, i) => ({
        title: `Starf ${i}`,
        stepAssignments: [],
      })),
    })

    expect(await validate(dto)).toEqual([])
    expect(dto.roles).toHaveLength(MAX_ROLES)
  })

  it('still refuses a value that is not an array', async () => {
    expect(
      await messagesFor(ParsedReportDto, { ...empty, roles: 'x' }),
    ).toContain('roles must be an array')
  })

  it('takes only objects as items', async () => {
    expect(
      await messagesFor(ParsedReportDto, { ...empty, roles: [[]] }),
    ).toEqual(['each value in roles must be an object'])
  })

  it('has the same outlier group limit in the partner submission', async () => {
    const messagesWith = (length: number) =>
      messagesFor(SubmitPartnerSalaryReportDto, {
        outlierGroups: Array.from({ length }, () => ({})),
      })
    const limitMessage = `outlierGroups must contain no more than ${MAX_OUTLIER_GROUPS} elements`

    expect(await messagesWith(MAX_OUTLIER_GROUPS + 1)).toEqual([limitMessage])
    expect(await messagesWith(MAX_OUTLIER_GROUPS)).not.toContain(limitMessage)
  })
})

describe('text limits', () => {
  it('refuses a title over 256 characters', async () => {
    const messages = await messagesFor(ParsedReportDto, {
      ...empty,
      roles: [{ title: 'x'.repeat(257), stepAssignments: [] }],
    })

    expect(messages).toEqual([
      'roles.0.title must be shorter than or equal to 256 characters',
    ])
  })
})
