import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'

import { GetIssuesQuery } from '#src/modules/advert/issues/dto/issues.dto'
import { GetPublicationsQueryDto } from '#src/modules/advert/publications/dto/publication.dto'
import { GetMyApplicationsQueryDto } from '#src/modules/applications/dto/application.dto'

import { LimitedPagingQuery } from './limited-paging.query'

describe.each([
  ['LimitedPagingQuery', LimitedPagingQuery],
  ['GetPublicationsQueryDto', GetPublicationsQueryDto],
  ['GetIssuesQuery', GetIssuesQuery],
  ['GetMyApplicationsQueryDto', GetMyApplicationsQueryDto],
])('page size of %s', (_name, query) => {
  const invalid = (pageSize: number) =>
    validateSync(plainToInstance<object, object>(query, { pageSize })).map(
      (error) => error.property,
    )

  it.each([1, 100])('accepts %s', (pageSize) => {
    expect(invalid(pageSize)).toEqual([])
  })

  it.each([-1, 101])('refuses %s', (pageSize) => {
    expect(invalid(pageSize)).toEqual(['pageSize'])
  })
})
