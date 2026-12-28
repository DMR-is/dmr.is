/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { SummaryStep } from './SummaryStep'

const mockLookUp = jest.fn()
const mockApplication = { applicantNationalId: 'applicant-1' }

let mockSession = { data: {} }

jest.mock('next-auth/react', () => ({ useSession: () => mockSession }))
jest.mock('react-hook-form', () => ({
  useFormContext: () => ({
    getValues: () => ({
      metadata: { applicationId: 'application-1', type: 'COMMON' },
    }),
  }),
}))
jest.mock('#src/lib/trpc/client/trpc', () => ({
  useTRPC: () => ({
    getApplicationById: { queryOptions: () => 'application' },
    getEstimatedPrice: { queryOptions: () => 'price' },
    getEntityByNationalId: { mutationOptions: () => ({}) },
  }),
}))
jest.mock('@dmr.is/trpc/client/trpc', () => ({
  useQuery: (query: string) => ({
    data: query === 'application' ? mockApplication : undefined,
    isPending: false,
  }),
}))
jest.mock('@tanstack/react-query', () => ({
  useMutation: () => ({ mutate: mockLookUp, isPending: false }),
}))
jest.mock('@dmr.is/ui/components/island-is/SkeletonLoader', () => ({
  SkeletonLoader: () => null,
}))
jest.mock('#src/components/form-step/FormStep', () => ({
  FormStep: () => null,
}))
jest.mock('../fields/SummaryFields', () => ({ SummaryFields: () => null }))

describe('SummaryStep', () => {
  it('looks up the invoice recipient once when the session is refreshed', () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const root = createRoot(document.createElement('div'))

    act(() => root.render(<SummaryStep />))
    mockSession = { data: {} }
    act(() => root.render(<SummaryStep />))

    expect(mockLookUp).toHaveBeenCalledTimes(1)
    expect(mockLookUp).toHaveBeenCalledWith(
      { nationalId: 'applicant-1' },
      expect.anything(),
    )
    act(() => root.unmount())
  })
})
