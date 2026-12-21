import { createNamespace, getNamespace } from 'cls-hooked'
import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CLS_NAMESPACE } from '@dmr.is/constants'

import {
  afterRequestCommit,
  endsWithParent,
  inRequestTransaction,
  rootTransaction,
} from './in-request-transaction'

describe('inRequestTransaction', () => {
  const namespace =
    getNamespace(CLS_NAMESPACE) ?? createNamespace(CLS_NAMESPACE)
  const work = jest.fn()

  const sequelizeMock = () => ({
    transaction: jest.fn(async (_options, fn) => fn('savepoint')),
  })

  it('nests under the request transaction', async () => {
    const sequelize = sequelizeMock()
    const parent = { id: 'request' }

    await namespace.runPromise(async () => {
      namespace.set('transaction', parent)
      await inRequestTransaction(sequelize as never, work)
    })

    expect(sequelize.transaction).toHaveBeenCalledWith(
      { transaction: parent },
      expect.any(Function),
    )
    expect(work).toHaveBeenCalledWith('savepoint')
  })

  it('hands work a savepoint that ends with the request transaction', async () => {
    const parent: { finished?: string } = {}
    const savepoint = { parent }
    const sequelize = {
      transaction: jest.fn(async (_options, fn) => fn(savepoint)),
    }
    let given: { finished?: string } | undefined

    await namespace.runPromise(async () => {
      namespace.set('transaction', parent)
      await inRequestTransaction(sequelize as never, async (transaction) => {
        given = transaction as never
      })
    })

    parent.finished = 'rollback'

    expect(given).toBe(savepoint)
    expect(given?.finished).toBe('rollback')
  })

  it('opens a transaction of its own outside a request', async () => {
    const sequelize = sequelizeMock()

    await inRequestTransaction(sequelize as never, work)

    expect(sequelize.transaction).toHaveBeenCalledWith(
      { transaction: undefined },
      expect.any(Function),
    )
  })
})

describe('endsWithParent', () => {
  // Never connects: Sequelize checks the transaction before it takes a
  // connection, which is the check under test.
  const sequelize = new Sequelize({ dialect: 'postgres', logging: false })

  type State = Transaction & { finished?: string }

  const savepointOn = (parent: Transaction) =>
    endsWithParent(
      new Transaction(sequelize, { transaction: parent } as never),
    ) as State

  afterAll(() => sequelize.close())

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

  it('skips the savepoint release after the request rolled back', async () => {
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
  // Real `sequelize.transaction(options, callback)`, as in production, on a
  // stub connection that records the SQL it is sent. No database.
  const sequelize = new Sequelize({ dialect: 'postgres', logging: false })
  const namespace =
    getNamespace(CLS_NAMESPACE) ?? createNamespace(CLS_NAMESPACE)

  type State = Transaction & { finished?: string }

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

  afterAll(() => sequelize.close())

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

  it('skips the savepoint release once the request transaction has ended', async () => {
    const { request, sql, run } = requestWith()

    await expect(
      run(async () => {
        request.finished = 'rollback'
      }),
    ).rejects.toThrow('finished with state: rollback')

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
