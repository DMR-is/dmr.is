import { DMRSequelizeConfigService } from './sequelizeConfig.service'

describe('DMRSequelizeConfigService', () => {
  const logger = { debug: jest.fn() }
  const config = {
    username: 'user',
    password: 'password',
    database: 'database',
    host: 'localhost',
  }
  const hooksFor = (clsNamespace?: string) =>
    new DMRSequelizeConfigService(logger as never, {
      ...config,
      clsNamespace,
    }).createSequelizeOptions().hooks

  it('closes and rejects a connection whose server refuses the client check', async () => {
    const refused = new Error('unrecognized configuration parameter')
    const connection = {
      query: jest.fn().mockRejectedValue(refused),
      end: jest.fn().mockRejectedValue(new Error('already closed')),
    }

    await expect(
      hooksFor('namespace')?.afterConnect?.(connection, {}),
    ).rejects.toBe(refused)

    expect(connection.end).toHaveBeenCalledTimes(1)
  })

  it('leaves connections alone in apps without request transactions', () => {
    expect(hooksFor()).toBeUndefined()
  })
})
