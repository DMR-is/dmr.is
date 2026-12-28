import { useState } from 'react'
import { useFormContext } from 'react-hook-form'

import { RecallApplicationWebSchema } from '@dmr.is/legal-gazette-schemas'

import type { NationalIdLookupResults } from '#src/components/national-id-lookup/NationalIdLookup'

import { useUpdateApplication } from './useUpdateApplication'

type LookupError = {
  title: string
  message: string
} | null

type SettlementFields = {
  nationalId?: string
  name?: string
  address?: string
}

// The name and address the last lookup filled in, per application. Kept outside
// the component so it outlives a change of step or estate type
const lookedUpFields = new Map<string, { name: string; address: string }>()

/**
 * Keeps the national id, name and address of a recall form's settlement in step
 * with its `NationalIdLookup`. Writes go to the form, which the step is
 * validated from, and to localStorage; the server sync happens on navigation.
 */
export const useSettlementLookup = () => {
  const { getValues, setValue } = useFormContext<RecallApplicationWebSchema>()
  const { applicationId } = getValues('metadata')
  const { updateLocalOnly } = useUpdateApplication({
    id: applicationId,
    type: 'RECALL',
  })

  const [lookupError, setLookupError] = useState<LookupError>(null)
  const [typedNationalId, setTypedNationalId] = useState('')

  const saveFields = (fields: SettlementFields) => {
    for (const key of ['nationalId', 'name', 'address'] as const) {
      const value = fields[key]
      if (value !== undefined) {
        setValue(`fields.settlementFields.${key}`, value)
      }
    }
    updateLocalOnly({ fields: { settlementFields: fields } })
  }

  const onChange = (nationalId: string) => {
    setTypedNationalId(nationalId)

    // The national id is set again when the lookup of the new value answers.
    // Name and address belong to the old one, unless the user typed them
    const fields: SettlementFields = { nationalId: '' }
    const lookedUp = lookedUpFields.get(applicationId)
    if (lookedUp) {
      for (const key of ['name', 'address'] as const) {
        if (getValues(`fields.settlementFields.${key}`) === lookedUp[key]) {
          fields[key] = ''
        }
      }
      lookedUpFields.delete(applicationId)
    }
    saveFields(fields)
  }

  const onSuccessfulLookup = (results: NationalIdLookupResults) => {
    const name = results.name
    const address = `${results.address}, ${results.zipCode} ${results.city}`

    lookedUpFields.set(applicationId, { name, address })
    saveFields({ nationalId: results.nationalId, name, address })
  }

  const onError = (error: LookupError) => {
    setLookupError(error)
    if (!error) return

    // Keep the national id even though the lookup failed, so the user can fill
    // in the rest by hand and continue
    saveFields({ nationalId: typedNationalId })
  }

  const onReset = () => {
    lookedUpFields.delete(applicationId)
    saveFields({ nationalId: '', name: '', address: '' })
  }

  return {
    // For the form's other fields, so all writes share one debounced queue
    updateLocalOnly,
    lookupError,
    lookupProps: {
      defaultValue: getValues('fields.settlementFields.nationalId') ?? '',
      onChange,
      onSuccessfulLookup,
      onError,
      onReset,
    },
  }
}
