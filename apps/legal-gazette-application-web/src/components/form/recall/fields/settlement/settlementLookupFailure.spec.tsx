/** @jest-environment jsdom */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form'

import type { RecallApplicationWebSchema } from '@dmr.is/legal-gazette-schemas'

import { RecallBankruptcySettlementFields } from './RecallBankruptcySettlementFields'
import { RecallSettlementDefault } from './RecallSettlementDefault'

type LookupOptions = {
  onError: (error: { data: { code: string } }) => void
}

let mockErrorCode = 'BAD_GATEWAY'
let mockLookupOptions: LookupOptions
const mockLookUp = jest.fn(() =>
  mockLookupOptions.onError({ data: { code: mockErrorCode } }),
)
const mockUpdateLocalOnly = jest.fn()

jest.mock('#src/lib/trpc/client/trpc', () => ({
  useTRPC: () => ({
    getEntityByNationalId: { mutationOptions: (options: unknown) => options },
  }),
}))
jest.mock('@tanstack/react-query', () => ({
  useMutation: (options: LookupOptions) => {
    mockLookupOptions = options
    return { mutate: mockLookUp, isPending: false }
  },
}))
jest.mock('#src/hooks/useUpdateApplication', () => ({
  useUpdateApplication: () => ({ updateLocalOnly: mockUpdateLocalOnly }),
}))
jest.mock('#src/components/form/controllers/DatePickerController', () => ({
  DatePickerController: () => null,
}))
jest.mock('#src/components/form/controllers/InputController', () => ({
  InputController: () => null,
}))
jest.mock('@dmr.is/ui/components/island-is/GridRow', () => ({
  GridRow: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
jest.mock('@dmr.is/ui/components/island-is/GridColumn', () => ({
  GridColumn: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
jest.mock('@dmr.is/ui/components/island-is/AlertMessage', () => ({
  AlertMessage: ({ title, message }: { title: string; message: string }) => (
    <div role="alert">
      {title}: {message}
    </div>
  ),
}))
jest.mock('@dmr.is/ui/components/island-is/Input', () => ({
  Input: ({
    value,
    onChange,
  }: Pick<React.ComponentProps<'input'>, 'value' | 'onChange'>) => (
    <input value={value} onChange={onChange} />
  ),
}))
jest.mock('@dmr.is/ui/components/island-is/ToastContainer', () => ({
  toast: { error: jest.fn() },
}))

const NATIONAL_ID = '0101302399'

describe.each([
  ['RecallSettlementDefault', RecallSettlementDefault],
  ['RecallBankruptcySettlementFields', RecallBankruptcySettlementFields],
])('%s when a lookup fails', (_name, Fields) => {
  let root: Root
  let container: HTMLElement
  let form: UseFormReturn<RecallApplicationWebSchema>

  const Form = () => {
    form = useForm<RecallApplicationWebSchema>({
      defaultValues: { metadata: { applicationId: 'application-1' } },
    })
    return (
      <FormProvider {...form}>
        <Fields />
      </FormProvider>
    )
  }

  const typeNationalId = (value: string) => {
    const input = container.querySelector('input') as HTMLInputElement
    // React tracks the value set on the element itself, so set it natively
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(input, value)
    act(() => {
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    mockErrorCode = 'BAD_GATEWAY'
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(<Form />))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('keeps the typed national id in the form', () => {
    typeNationalId(NATIONAL_ID)

    expect(mockLookUp).toHaveBeenCalledTimes(1)
    expect(form.getValues('fields.settlementFields.nationalId')).toBe(
      NATIONAL_ID,
    )
  })

  it('looks the same national id up again when it is retyped', () => {
    typeNationalId(NATIONAL_ID)
    typeNationalId(NATIONAL_ID.slice(0, -1))
    expect(form.getValues('fields.settlementFields.nationalId')).toBe('')

    typeNationalId(NATIONAL_ID)

    expect(mockLookUp).toHaveBeenCalledTimes(2)
  })

  it('asks the user to check the national id', () => {
    typeNationalId(NATIONAL_ID)

    expect(container.querySelector('[role=alert]')?.textContent).toContain(
      'Athugaðu hvort kennitala sé rétt.',
    )
  })

  it('says when the lookup limit is reached', () => {
    mockErrorCode = 'TOO_MANY_REQUESTS'

    typeNationalId(NATIONAL_ID)

    const alert = container.querySelector('[role=alert]')?.textContent
    expect(alert).toContain('Of margar uppflettingar')
    expect(alert).not.toContain('Athugaðu hvort kennitala sé rétt.')
  })
})
