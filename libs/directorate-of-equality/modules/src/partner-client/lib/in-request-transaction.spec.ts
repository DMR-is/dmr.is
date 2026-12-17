import { createNamespace, getNamespace } from 'cls-hooked'

import { CLS_NAMESPACE } from '@dmr.is/constants'

import {
  afterRequestCommit,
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
      work,
    )
  })

  it('opens a transaction of its own outside a request', async () => {
    const sequelize = sequelizeMock()

    await inRequestTransaction(sequelize as never, work)

    expect(sequelize.transaction).toHaveBeenCalledWith(
      { transaction: undefined },
      work,
    )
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
