/** @jest-environment jsdom */
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'

import { consumeRenewalConfirmed } from '../../../lib/renewal-confirmation'
import { RegistrationButton } from './RegistrationButton'

const mockUpdate = jest.fn()
const mockPurchase = jest.fn()

jest.mock('next-auth/react', () => ({
  useSession: () => ({ update: mockUpdate }),
}))
jest.mock('../../../lib/trpc/client/trpc', () => ({
  useTRPC: () => ({
    createSubscription: { mutationOptions: (options: unknown) => options },
  }),
}))
jest.mock('@tanstack/react-query', () => ({
  useMutation: ({
    onSuccess,
  }: {
    onSuccess: (data: unknown) => Promise<void>
  }) => ({
    mutate: () => mockPurchase().then(onSuccess),
  }),
}))
jest.mock('@dmr.is/ui/components/island-is/Button', () => ({
  Button: ({ onClick }: { onClick: () => void }) => (
    <button onClick={onClick} />
  ),
}))
jest.mock('@dmr.is/ui/components/island-is/ToastContainer', () => ({
  toast: { error: jest.fn() },
}))

const renew = async (success: boolean) => {
  mockPurchase.mockResolvedValue({ success })
  const container = document.createElement('div')
  const root = createRoot(container)
  flushSync(() => root.render(<RegistrationButton renewal />))
  await jest.advanceTimersByTimeAsync(0)
  container.querySelector('button')?.click()
  await jest.advanceTimersByTimeAsync(0)
  root.unmount()
  expect(mockUpdate).toHaveBeenCalledTimes(1)
}

describe('RegistrationButton', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-03-01') })
    sessionStorage.clear()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('stays on registration for the deactivation notice after refresh', async () => {
    mockUpdate.mockResolvedValue({
      user: { isActive: false, subscribedTo: '2026-04-01' },
    })
    await renew(false)
    expect(jest.getTimerCount()).toBe(0)
    expect(consumeRenewalConfirmed()).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    { isActive: false, subscribedTo: '2026-02-01' },
    { isActive: true, subscribedTo: '2027-03-01' },
  ])(
    'shows the error when the refresh does not explain refusal (%o)',
    async (user) => {
      mockUpdate.mockResolvedValue({ user })
      await renew(false)
      expect(toast.error).toHaveBeenCalledTimes(1)
      expect(jest.getTimerCount()).toBe(0)
      expect(consumeRenewalConfirmed()).toBe(false)
    },
  )

  it('shows the error without redirecting if the refresh fails', async () => {
    mockUpdate.mockRejectedValueOnce(new Error('Session unavailable'))
    await renew(false)
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(jest.getTimerCount()).toBe(0)
    expect(consumeRenewalConfirmed()).toBe(false)
  })

  it('confirms a successful renewal and schedules the redirect', async () => {
    mockUpdate.mockResolvedValue({
      user: { isActive: true, subscribedTo: '2027-03-01' },
    })
    await renew(true)
    expect(consumeRenewalConfirmed()).toBe(true)
    expect(jest.getTimerCount()).toBe(1)
  })
})
