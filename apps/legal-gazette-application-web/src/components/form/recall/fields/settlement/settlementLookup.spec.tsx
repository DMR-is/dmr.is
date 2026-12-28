/** @jest-environment jsdom */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form'

import type { RecallApplicationWebSchema } from '@dmr.is/legal-gazette-schemas'

import { RecallBankruptcySettlementFields } from './RecallBankruptcySettlementFields'
import { RecallSettlementDefault } from './RecallSettlementDefault'

type Variables = { nationalId: string }
type LookupOptions = {
  onSuccess: (data: { entity: object }, variables: Variables) => void
  onError: (error: { data: { code: string } }, variables: Variables) => void
}

let mockErrorCode = 'BAD_GATEWAY'
let mockLookupOptions: LookupOptions
const mockFail = (variables: Variables) =>
  mockLookupOptions.onError({ data: { code: mockErrorCode } }, variables)
const mockLookUp = jest.fn(mockFail)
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
    buttons,
  }: Pick<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
    buttons: Array<{ label: string; onClick: () => void }>
  }) => (
    <>
      <input value={value} onChange={onChange} />
      {buttons.map(({ label, onClick }) => (
        <button key={label} onClick={onClick} />
      ))}
    </>
  ),
}))
jest.mock('@dmr.is/ui/components/island-is/ToastContainer', () => ({
  toast: { error: jest.fn() },
}))

const NATIONAL_ID = '0101302399'
const ENTITY = {
  kennitala: NATIONAL_ID,
  nafn: 'Test Estate',
  heimili: 'Prófgata 1',
  postaritun: '101-Reykjavík',
  sveitarfelag: 'Reykjavík',
}
const mockSucceed = (variables: Variables) =>
  mockLookupOptions.onSuccess({ entity: ENTITY }, variables)

describe.each([
  ['RecallSettlementDefault', RecallSettlementDefault],
  ['RecallBankruptcySettlementFields', RecallBankruptcySettlementFields],
])('%s registry lookup', (_name, Fields) => {
  let root: Root
  let container: HTMLElement
  let form: UseFormReturn<RecallApplicationWebSchema>

  const Form = ({
    nationalId,
    showFields = true,
  }: {
    nationalId?: string
    showFields?: boolean
  }) => {
    form = useForm<RecallApplicationWebSchema>({
      defaultValues: {
        metadata: { applicationId: 'application-1' },
        fields: { settlementFields: { nationalId } },
      },
    })
    return <FormProvider {...form}>{showFields && <Fields />}</FormProvider>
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

  const clear = () => act(() => container.querySelector('button')?.click())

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
    typeNationalId(NATIONAL_ID)

    expect(mockLookUp).toHaveBeenCalledTimes(2)
  })

  it('looks a national id kept from an earlier visit up again when it is retyped', () => {
    typeNationalId(NATIONAL_ID)
    act(() => root.render(<Form key="second visit" nationalId={NATIONAL_ID} />))
    expect(mockLookUp).toHaveBeenCalledTimes(1)

    typeNationalId(NATIONAL_ID.slice(0, -1))
    typeNationalId(NATIONAL_ID)

    expect(mockLookUp).toHaveBeenCalledTimes(2)
  })

  it('drops the stored national id when it is edited', () => {
    typeNationalId(NATIONAL_ID)
    typeNationalId(NATIONAL_ID.slice(0, -1))

    expect(form.getValues('fields.settlementFields.nationalId')).toBe('')
    expect(mockUpdateLocalOnly).toHaveBeenLastCalledWith({
      fields: { settlementFields: { nationalId: '' } },
    })
  })

  it.each([
    ['cleared', clear],
    ['edited', () => typeNationalId(NATIONAL_ID.slice(0, -1))],
  ])(
    'ignores a failure that arrives after the input was %s',
    (_how, change) => {
      mockLookUp.mockImplementationOnce(() => undefined)
      typeNationalId(NATIONAL_ID)
      change()

      act(() => mockFail({ nationalId: NATIONAL_ID }))

      expect(form.getValues('fields.settlementFields.nationalId')).toBe('')
      expect(container.querySelector('[role=alert]')).toBeNull()
    },
  )

  it('ignores an answer that arrives after the input was cleared', () => {
    mockLookUp.mockImplementationOnce(() => undefined)
    typeNationalId(NATIONAL_ID)
    clear()

    act(() => mockSucceed({ nationalId: NATIONAL_ID }))

    expect(form.getValues('fields.settlementFields.nationalId')).toBe('')
  })

  it('ignores an answer that arrives after the fields are gone', () => {
    mockLookUp.mockImplementationOnce(() => undefined)
    typeNationalId(NATIONAL_ID)
    act(() => root.render(<Form showFields={false} />))

    act(() => mockSucceed({ nationalId: NATIONAL_ID }))

    expect(form.getValues('fields.settlementFields.nationalId')).toBe('')
    expect(form.getValues('fields.settlementFields.name')).toBeUndefined()
  })

  it('clears the name and address of the last lookup when the national id is edited', () => {
    mockLookUp.mockImplementationOnce(mockSucceed)
    typeNationalId(NATIONAL_ID)
    expect(form.getValues('fields.settlementFields')).toMatchObject({
      name: 'Test Estate',
      address: 'Prófgata 1, 101 Reykjavík',
    })

    typeNationalId(NATIONAL_ID.slice(0, -1))

    const cleared = { nationalId: '', name: '', address: '' }
    expect(form.getValues('fields.settlementFields')).toMatchObject(cleared)
    expect(mockUpdateLocalOnly).toHaveBeenLastCalledWith({
      fields: { settlementFields: cleared },
    })
  })

  it('still clears them after the fields were closed and opened again', () => {
    mockLookUp.mockImplementationOnce(mockSucceed)
    typeNationalId(NATIONAL_ID)
    act(() => root.render(<Form showFields={false} />))
    act(() => root.render(<Form />))

    typeNationalId(NATIONAL_ID.slice(0, -1))

    expect(form.getValues('fields.settlementFields')).toMatchObject({
      name: '',
      address: '',
    })
  })

  it('keeps a name the user typed when the national id is edited', () => {
    mockLookUp.mockImplementationOnce(mockSucceed)
    typeNationalId(NATIONAL_ID)
    form.setValue('fields.settlementFields.name', 'Typed by hand')

    typeNationalId(NATIONAL_ID.slice(0, -1))

    expect(form.getValues('fields.settlementFields')).toMatchObject({
      name: 'Typed by hand',
      address: '',
    })
  })

  it('clears name and address together with the national id', () => {
    form.setValue('fields.settlementFields.name', 'Test Estate')
    form.setValue('fields.settlementFields.address', 'Prófgata 1')

    clear()

    expect(form.getValues('fields.settlementFields')).toMatchObject({
      nationalId: '',
      name: '',
      address: '',
    })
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
