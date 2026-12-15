import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminGuard } from '../../core/guards/admin/admin.guard'
import { RequireAdminRoleGuard } from '../../core/guards/admin-role/require-admin-role.guard'
import { guardChainOf } from '../../core/guards/token-surface/token-surface.testing'
import { PartnerClientApplicationController } from './partner-client-application.controller'

const ADMIN = { id: 'admin-1' } as never
const APPLICATION_ID = '44444444-4444-4444-4444-444444444444'

describe('PartnerClientApplicationController', () => {
  describe('guards', () => {
    it.each([
      'getPartnerClientApplications',
      'approvePartnerClientApplication',
      'rejectPartnerClientApplication',
    ])('%s is staff only', (method) => {
      const chain = guardChainOf(PartnerClientApplicationController, method)

      expect(chain[0]).toBe(TokenJwtAuthGuard)
      expect(chain).toContain(AdminGuard)
    })

    // Approving creates a firm, as POST /partner-clients does.
    it.each([
      'approvePartnerClientApplication',
      'rejectPartnerClientApplication',
    ])('%s requires the ADMIN role', (method) => {
      expect(
        guardChainOf(PartnerClientApplicationController, method),
      ).toContain(RequireAdminRoleGuard)
    })

    it('lets any reviewer read the list', () => {
      expect(
        guardChainOf(
          PartnerClientApplicationController,
          'getPartnerClientApplications',
        ),
      ).not.toContain(RequireAdminRoleGuard)
    })
  })

  let service: { list: jest.Mock; approve: jest.Mock; reject: jest.Mock }
  let controller: PartnerClientApplicationController

  beforeEach(() => {
    service = {
      list: jest.fn().mockResolvedValue([]),
      approve: jest.fn().mockResolvedValue({ id: APPLICATION_ID }),
      reject: jest.fn().mockResolvedValue({ id: APPLICATION_ID }),
    }
    controller = new PartnerClientApplicationController(service as never)
  })

  it('approves as the signed-in admin', async () => {
    await controller.approvePartnerClientApplication(APPLICATION_ID, ADMIN)

    expect(service.approve).toHaveBeenCalledWith({
      id: APPLICATION_ID,
      actorUserId: 'admin-1',
    })
  })

  it('rejects as the signed-in admin with the given reason', async () => {
    await controller.rejectPartnerClientApplication(APPLICATION_ID, ADMIN, {
      reason: 'Vantar upplýsingar',
    })

    expect(service.reject).toHaveBeenCalledWith({
      id: APPLICATION_ID,
      actorUserId: 'admin-1',
      reason: 'Vantar upplýsingar',
    })
  })
})
