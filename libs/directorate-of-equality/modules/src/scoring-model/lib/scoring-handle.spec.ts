import { UniqueConstraintError } from 'sequelize'

import { ConflictException } from '@nestjs/common'

import { indexByHandle, withExternalIdConflict } from './scoring-handle'

const A = { id: '6ad46057-912c-471d-b66a-bc70da17080d', externalId: 'a' }

describe('indexByHandle', () => {
  it('finds a row by either id', () => {
    const find = indexByHandle([A])

    expect(find(A.id)).toBe(A)
    expect(find('a')).toBe(A)
    expect(find('b')).toBeUndefined()
  })

  it('reads our id in either case, and an externalId exactly', () => {
    const find = indexByHandle([A])

    expect(find(A.id.toUpperCase())).toBe(A)
    expect(find('A')).toBeUndefined()
  })

  it('prefers our id when another row uses the same value', () => {
    const B = { id: 'b', externalId: A.id }

    expect(indexByHandle([B, A])(A.id)).toBe(A)
  })
})

describe('withExternalIdConflict', () => {
  const violation = (constraint: string) =>
    new UniqueConstraintError({
      parent: Object.assign(new Error(), { constraint, sql: '' }),
    })

  it('answers 409 when the externalId is taken', async () => {
    await expect(
      withExternalIdConflict(() =>
        Promise.reject(violation('scoring_role_external_id_idx')),
      ),
    ).rejects.toThrow(ConflictException)
  })

  it('leaves any other failure as it was', async () => {
    const other = violation('some_other_key')

    await expect(
      withExternalIdConflict(() => Promise.reject(other)),
    ).rejects.toBe(other)
  })
})
