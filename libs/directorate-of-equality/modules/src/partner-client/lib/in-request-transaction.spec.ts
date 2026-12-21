import { createNamespace, getNamespace } from 'cls-hooked'
import { Sequelize as SequelizeBase, Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CLS_NAMESPACE } from '@dmr.is/constants'

import {
  afterRequestCommit,
  endsWithParent,
  inRequestTransaction,
  rootTransaction,
} from './in-request-transaction'

const namespace = getNamespace(CLS_NAMESPACE) ?? createNamespace(CLS_NAMESPACE)

// Never connects: no test here reaches a database. Where SQL would be sent, a
// stub connection stands in and records it.
const sequelize = new Sequelize({ dialect: 'postgres', logging: false })

type State = Transaction & { finished?: string }

afterAll(() => sequelize.close())

describe('inRequestTransaction', () => {
  const work = jest.fn()

  const sequelizeMock = () => ({
    transaction: jest.fn(async (_options, fn) => fn('savepoint')),
  })

  it('nests under the request transaction', async () => {
    const mock = sequelizeMock()
    const parent = { id: 'request' }

    await namespace.runPromise(async () => {
      namespace.set('transaction', parent)
      await inRequestTransaction(mock as never, work)
    })

    expect(mock.transaction).toHaveBeenCalledWith(
      { transaction: parent },
      expect.any(Function),
    )
    expect(work).toHaveBeenCalledWith('savepoint')
  })

  it('hands work a savepoint that ends with the request transaction', async () => {
    const parent: { finished?: string } = {}
    const savepoint = { parent }
    const mock = {
      transaction: jest.fn(async (_options, fn) => fn(savepoint)),
    }
    let given: { finished?: string } | undefined

    await namespace.runPromise(async () => {
      namespace.set('transaction', parent)
      await inRequestTransaction(mock as never, async (transaction) => {
        given = transaction as never
      })
    })

    parent.finished = 'rollback'

    expect(given).toBe(savepoint)
    expect(given?.finished).toBe('rollback')
  })

  it('opens a transaction of its own outside a request', async () => {
    const mock = sequelizeMock()

    await inRequestTransaction(mock as never, work)

    expect(mock.transaction).toHaveBeenCalledWith(
      { transaction: undefined },
      expect.any(Function),
    )
  })
})

describe('endsWithParent', () => {
  const savepointOn = (parent: Transaction) =>
    endsWithParent(
      new Transaction(sequelize, { transaction: parent } as never),
    ) as State

  it('reads as finished once the request transaction is rolled back', () => {
    const root = new Transaction(sequelize, {}) as State
    const savepoint = savepointOn(root)

    expect(savepoint.finished).toBeUndefined()

    root.finished = 'rollback'

    expect(savepoint.finished).toBe('rollback')
  })

  it('follows the parent through nested savepoints', () => {
    const root = new Transaction(sequelize, {}) as State
    const inner = savepointOn(savepointOn(root))

    root.finished = 'rollback'

    expect(inner.finished).toBe('rollback')
  })

  it('keeps its own state once it has one', () => {
    const root = new Transaction(sequelize, {}) as State
    const savepoint = savepointOn(root)

    savepoint.finished = 'commit'
    root.finished = 'rollback'

    expect(savepoint.finished).toBe('commit')
  })

  it('refuses queries on the savepoint after the request rolled back', async () => {
    // Stands in for the connection the savepoint shares with the request.
    const connection = {
      query: jest.fn((_sql: string, done: (e: null, r: object) => void) =>
        done(null, { rows: [] }),
      ),
    }
    const root = new Transaction(sequelize, {}) as State
    const savepoint = savepointOn(root)
    Object.assign(savepoint, { connection })

    root.finished = 'rollback'

    await expect(
      sequelize.query('SELECT 1', { transaction: savepoint }),
    ).rejects.toThrow('rollback has been called on this transaction')
    expect(connection.query).not.toHaveBeenCalled()
  })

  it('refuses to commit the savepoint after the request rolled back', async () => {
    const root = new Transaction(sequelize, {}) as State
    const savepoint = savepointOn(root)

    root.finished = 'rollback'

    await expect(savepoint.commit()).rejects.toThrow(
      'finished with state: rollback',
    )
  })

  it('leaves a top-level transaction as it is', () => {
    const root = new Transaction(sequelize, {})

    expect(endsWithParent(root)).toBe(root)
    expect(Object.getOwnPropertyDescriptor(root, 'finished')?.get).toBe(
      undefined,
    )
  })
})

describe('inRequestTransaction through Sequelize', () => {
  // Real `sequelize.transaction(options, callback)` with CLS on, as in
  // production, on a stub connection that records the SQL it is sent.
  beforeAll(() => {
    Sequelize.useCLS(namespace)
  })

  afterAll(() => {
    ;(SequelizeBase as unknown as { _cls?: unknown })._cls = undefined
  })

  const requestWith = () => {
    const sql: string[] = []
    const connection = {
      query: jest.fn((text: string, done: (e: null, r: object) => void) => {
        sql.push(text)
        done(null, { rows: [], rowCount: 0 })
      }),
    }
    const request = new Transaction(sequelize, {}) as State
    Object.assign(request, { connection })

    const run = <T>(work: (savepoint: Transaction) => Promise<T>) =>
      namespace.runPromise(async () => {
        namespace.set('transaction', request)
        return inRequestTransaction(sequelize as never, work)
      })

    return { request, sql, run }
  }

  it('opens a savepoint, runs the work in it and returns its result', async () => {
    const { sql, run } = requestWith()

    const result = await run(async (savepoint) => {
      await sequelize.query('SELECT 1', { transaction: savepoint })
      return 'done'
    })

    expect(result).toBe('done')
    expect(sql).toEqual([expect.stringMatching(/^SAVEPOINT /), 'SELECT 1'])
  })

  it('rolls back to the savepoint when the work fails', async () => {
    const { sql, run } = requestWith()

    await expect(
      run(async () => {
        throw new Error('work failed')
      }),
    ).rejects.toThrow('work failed')

    expect(sql).toEqual([
      expect.stringMatching(/^SAVEPOINT /),
      expect.stringMatching(/^ROLLBACK TO SAVEPOINT /),
    ])
  })

  it('sends nothing more once the request transaction has ended', async () => {
    const { request, sql, run } = requestWith()

    await expect(
      run(async (savepoint) => {
        request.finished = 'rollback'
        await sequelize.query('SELECT 1', { transaction: savepoint })
      }),
    ).rejects.toThrow('rollback has been called on this transaction')

    expect(sql).toEqual([expect.stringMatching(/^SAVEPOINT /)])
  })

  it('rejects rather than resolves once the request transaction has ended', async () => {
    const { request, sql, run } = requestWith()

    await expect(
      run(async () => {
        request.finished = 'rollback'
      }),
    ).rejects.toThrow('finished with state: rollback')

    expect(sql).toEqual([expect.stringMatching(/^SAVEPOINT /)])
  })

  it('opens no savepoint when the request transaction has already ended', async () => {
    const { request, sql, run } = requestWith()
    const work = jest.fn()

    request.finished = 'rollback'

    const failure = await run(work).catch((error: Error) => error)

    expect(sql).toEqual([])
    expect(work).not.toHaveBeenCalled()
    expect(failure).toEqual(
      new Error('The request transaction has already ended (rollback)'),
    )
  })

  it('runs queries that name no transaction in the savepoint', async () => {
    const { sql, run } = requestWith()

    await run(async () => {
      await sequelize.query('SELECT 1')
    })

    expect(sql).toEqual([expect.stringMatching(/^SAVEPOINT /), 'SELECT 1'])
  })

  it('refuses queries that name no transaction once the request has ended', async () => {
    const { request, sql, run } = requestWith()

    await expect(
      run(async () => {
        request.finished = 'rollback'
        await sequelize.query('SELECT 1')
      }),
    ).rejects.toThrow('rollback has been called on this transaction')

    expect(sql).toEqual([expect.stringMatching(/^SAVEPOINT /)])
  })
})

describe('rootTransaction', () => {
  it('walks savepoints up to the top-level transaction', () => {
    const root = { id: 'root' }
    const savepoint = { parent: { parent: root } }

    expect(rootTransaction(savepoint as never)).toBe(root)
    expect(rootTransaction(root as never)).toBe(root)
  })
})

describe('afterRequestCommit', () => {
  it('waits for the top-level commit, not the savepoint release', () => {
    const root = { afterCommit: jest.fn() }
    const savepoint = { parent: root, afterCommit: jest.fn() }
    const hook = jest.fn()

    afterRequestCommit(savepoint as never, hook)

    expect(savepoint.afterCommit).not.toHaveBeenCalled()
    expect(root.afterCommit).toHaveBeenCalledWith(hook)
    expect(hook).not.toHaveBeenCalled()
  })

  it('runs at once when there is no transaction', () => {
    const hook = jest.fn()

    afterRequestCommit(undefined, hook)

    expect(hook).toHaveBeenCalledTimes(1)
  })
})
