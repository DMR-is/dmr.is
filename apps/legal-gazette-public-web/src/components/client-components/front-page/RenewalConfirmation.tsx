'use client'

import { useEffect, useState } from 'react'

import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'

import { consumeRenewalConfirmed } from '../../../lib/renewal-confirmation'
import { formatDate } from '../../../lib/utils'

/** Shown once, on the first front-page load after a successful renewal */
export const RenewalConfirmation = ({
  subscribedTo,
}: {
  subscribedTo: string
}) => {
  const [show, setShow] = useState(false)

  useEffect(() => {
    // Only ever switch on: StrictMode runs this twice in dev, and the second
    // run finds the flag already consumed
    if (consumeRenewalConfirmed()) {
      setShow(true)
    }
  }, [])

  if (!show) {
    return null
  }

  return (
    <GridContainer>
      <GridRow marginTop={[2, 2, 3]}>
        <GridColumn
          span={['12/12', '12/12', '12/12', '10/12']}
          offset={['0', '0', '0', '1/12']}
        >
          <AlertMessage
            type="success"
            title="Áskriftin hefur verið endurnýjuð"
            message={`Hún gildir til ${formatDate(subscribedTo)}. Greiðsluseðill hefur verið sendur í heimabanka.`}
          />
        </GridColumn>
      </GridRow>
    </GridContainer>
  )
}
