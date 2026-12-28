import { UserRoleEnum } from '@dmr.is/constants'
import type { Logger } from '@dmr.is/logging'
import type { UserDto } from '@dmr.is/shared-dto'
import { ResultWrapper } from '@dmr.is/types'

import { UserController } from './user.controller'
import type { IUserService } from './user.service.interface'

const userWith = (nationalId: string, role: UserRoleEnum) =>
  ({ id: nationalId, nationalId, role: { title: role } }) as unknown as UserDto

const ADMIN = userWith('0000000001', UserRoleEnum.Admin)
const EDITOR = userWith('0000000002', UserRoleEnum.Editor)

describe('UserController getUserByNationalId', () => {
  const getUserByNationalId: jest.MockedFunction<
    IUserService['getUserByNationalId']
  > = jest.fn()

  const controller = new UserController(
    { info: jest.fn() } as unknown as Logger,
    { getUserByNationalId } as unknown as IUserService,
  )

  beforeEach(() => {
    getUserByNationalId.mockImplementation(async (nationalId) => {
      const user = [ADMIN, EDITOR].find((u) => u.nationalId === nationalId)

      return user
        ? ResultWrapper.ok({ user })
        : ResultWrapper.err({ code: 404, message: 'User not found' })
    })
  })

  it('returns any user to an admin', async () => {
    await expect(
      controller.getUserByNationalId(EDITOR.nationalId, ADMIN),
    ).resolves.toEqual({ user: EDITOR })
  })

  it('answers an admin 404 when there is no account', async () => {
    await expect(
      controller.getUserByNationalId('0000000003', ADMIN),
    ).rejects.toMatchObject({ status: 404, message: 'User not found' })
  })

  it('returns their own record to an editor', async () => {
    await expect(
      controller.getUserByNationalId(EDITOR.nationalId, EDITOR),
    ).resolves.toEqual({ user: EDITOR })
  })
})
