import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import {
  itEndsRequestTransactions,
  ProbeController,
} from '@dmr.is/shared-middleware/testing'

import { PublicRoute } from '../core/decorators/public-route.decorator'
import { AppModule } from './app.module'

PublicRoute('integration test probe')(ProbeController)

describe('request transaction on PostgreSQL', () => {
  let app: INestApplication

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile()
    app = module.createNestApplication()
    await app.listen(0, '127.0.0.1')
  }, 60_000)

  afterAll(() => app?.close())

  itEndsRequestTransactions(() => app)
})
