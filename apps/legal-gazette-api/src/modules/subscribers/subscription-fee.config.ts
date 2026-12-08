// What a subscription is billed. The TBR claim (subscriber-created.listener)
// and the public subscription-fee endpoint both read these, so the fee the
// public web shows is the fee the payment slip bills
export const SUBSCRIPTION_FEE_CODE =
  process.env.LG_SUBSCRIPTION_FEE_CODE || 'RL401'

// A whole number of krónur. Anything else throws when the module loads, so the
// API fails to boot instead of billing parseInt's guess ("4.500" gives 4)
const parseAmount = (raw: string | undefined): number => {
  if (raw === undefined || raw === '') {
    // The public web shows the same default when it can't reach this API
    // (legal-gazette-public-web, DEFAULT_SUBSCRIPTION_AMOUNT): change the two
    // together
    return 4500
  }
  // Surrounding whitespace, e.g. from a pasted value, is not a typo, but a
  // value that is only whitespace is: it fails below rather than meaning unset
  const value = raw.trim()
  const amount = Number(value)
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(amount)) {
    throw new Error(
      `LG_SUBSCRIPTION_AMOUNT must be a positive whole number of krónur, got "${raw}"`,
    )
  }
  return amount
}

export const SUBSCRIPTION_AMOUNT = parseAmount(
  process.env.LG_SUBSCRIPTION_AMOUNT,
)
