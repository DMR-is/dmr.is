import type { SubscriptionFeeController as Controller } from './subscription-fee.controller'

// The fee is read from the environment when the module loads, as billing
// reads it, so each case loads a fresh copy under its own environment
const loadController = (amount: string | undefined): Controller => {
  const previous = process.env.LG_SUBSCRIPTION_AMOUNT
  if (amount === undefined) {
    delete process.env.LG_SUBSCRIPTION_AMOUNT
  } else {
    process.env.LG_SUBSCRIPTION_AMOUNT = amount
  }

  try {
    let controller: Controller | undefined
    jest.isolateModules(() => {
      const { SubscriptionFeeController } = jest.requireActual<
        typeof import('./subscription-fee.controller')
      >('./subscription-fee.controller')
      controller = new SubscriptionFeeController()
    })
    return controller as Controller
  } finally {
    if (previous === undefined) {
      delete process.env.LG_SUBSCRIPTION_AMOUNT
    } else {
      process.env.LG_SUBSCRIPTION_AMOUNT = previous
    }
  }
}

describe('SubscriptionFeeController', () => {
  it('returns the amount billing is configured with', () => {
    expect(loadController('5100').getSubscriptionFee()).toEqual({
      amount: 5100,
    })
  })

  it('returns 4500 when no amount is configured', () => {
    expect(loadController(undefined).getSubscriptionFee()).toEqual({
      amount: 4500,
    })
  })

  // A malformed amount would otherwise be billed (parseInt gives 4 for
  // "4.500" and NaN for "abc"), so the API refuses to boot instead
  it.each(['', '  '])(
    'returns 4500 when LG_SUBSCRIPTION_AMOUNT is blank (%j)',
    (amount) => {
      expect(loadController(amount).getSubscriptionFee()).toEqual({
        amount: 4500,
      })
    },
  )

  it('ignores whitespace around a configured amount', () => {
    expect(loadController(' 5100\n').getSubscriptionFee()).toEqual({
      amount: 5100,
    })
  })

  it.each([
    'abc',
    '4.500',
    '0',
    '-4500',
    '4500kr',
    '04500',
    '99999999999999999999',
  ])('refuses to load with LG_SUBSCRIPTION_AMOUNT=%s', (amount) => {
    expect(() => loadController(amount)).toThrow('LG_SUBSCRIPTION_AMOUNT')
  })
})
