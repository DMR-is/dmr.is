// What a subscription is billed. The TBR claim (subscriber-created.listener)
// and the public subscription-fee endpoint both read these, so the fee the
// public web shows is the fee the payment slip bills
export const SUBSCRIPTION_FEE_CODE =
  process.env.LG_SUBSCRIPTION_FEE_CODE || 'RL401'

// The public web shows the same default when it can't reach this API
// (legal-gazette-public-web, DEFAULT_SUBSCRIPTION_AMOUNT): change the two together
export const SUBSCRIPTION_AMOUNT = parseInt(
  process.env.LG_SUBSCRIPTION_AMOUNT || '4500',
  10,
)
