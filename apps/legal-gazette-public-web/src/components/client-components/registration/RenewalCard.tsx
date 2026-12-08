'use client'

import addDays from 'date-fns/addDays'
import { useEffect, useState } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Checkbox } from '@dmr.is/ui/components/island-is/Checkbox'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { formatDate } from '../../../lib/utils'
import { RegistrationButton } from './RegistrationButton'

// The API grants 365 days from the payment date (subscriber-created.listener),
// not a calendar year, so the period shown here matches the banner afterwards
const SUBSCRIPTION_DAYS = 365

const SummaryRow = ({ label, value }: { label: string; value: string }) => (
  <Inline space={2} justifyContent="spaceBetween" alignY="center">
    <Text variant="small">{label}</Text>
    <Text variant="small" fontWeight="semiBold">
      {value}
    </Text>
  </Inline>
)

export const RenewalCard = ({
  name,
  subscribedFrom,
  subscribedTo,
  fee,
  className,
}: {
  name: string
  subscribedFrom: string
  subscribedTo: string | null
  // Formatted by formatIsk; null when the fee is unknown, and the row is left out
  fee: string | null
  className?: string
}) => {
  const [termsApproved, setTermsApproved] = useState(false)
  // Dates are formatted only after mount: this client component is also
  // rendered on the server, whose clock and timezone (formatDate uses the
  // runtime's) can give a different date and a hydration error
  const [today, setToday] = useState<Date | null>(null)
  useEffect(() => setToday(new Date()), [])

  const summary = [
    { label: 'Áskrifandi', value: name },
    // When the subscription ran out. Older sessions and subscribers whose
    // end date the API cleared have none, so they see when it started
    subscribedTo
      ? {
          label: 'Áskrift til',
          value: today ? formatDate(subscribedTo) : '',
        }
      : {
          label: 'Áskrifandi frá',
          value: today ? formatDate(subscribedFrom) : '',
        },
    {
      label: 'Nýtt tímabil',
      value: today
        ? `${formatDate(today)} – ${formatDate(addDays(today, SUBSCRIPTION_DAYS))}`
        : '',
    },
    ...(fee ? [{ label: 'Verð', value: `${fee} kr. á ári` }] : []),
    { label: 'Greiðsla', value: 'Greiðsluseðill í heimabanka' },
  ]

  return (
    <GridContainer className={className}>
      <GridRow marginTop={[2, 2, 3, 6]}>
        <GridColumn
          offset={['0', '0', '1/12', '2/12', '3/12']}
          span={['12/12', '12/12', '10/12', '8/12', '6/12']}
        >
          <Box
            background="white"
            border="standard"
            borderRadius="large"
            padding={[3, 4, 6]}
          >
            <Stack space={4}>
              <Stack space={2}>
                <Text variant="eyebrow" color="purple400">
                  Ársáskrift
                </Text>
                <Text variant="h2">Áskriftin þín er runnin út</Text>
                <Text>
                  Áskrift að Lögbirtingablaðinu gildir í eitt ár í senn og er
                  keypt einu sinni á ári. Endurnýjaðu til að opna aðganginn
                  aftur í eitt ár frá deginum í dag.
                </Text>
              </Stack>
              <Stack space={2} dividers>
                {summary.map((row) => (
                  <SummaryRow key={row.label} {...row} />
                ))}
              </Stack>
              <form>
                <Stack space={[2, 3]}>
                  <Checkbox
                    name="approve-terms"
                    onChange={(e) => setTermsApproved(e.target.checked)}
                    checked={termsApproved}
                    label="Ég samþykki að greiðsluseðill verði sendur í heimabanka"
                    labelVariant="small"
                  />
                  <Inline space={2} justifyContent="flexEnd">
                    <RegistrationButton
                      disabled={!termsApproved}
                      label="Endurnýja áskrift"
                      renewal
                    />
                  </Inline>
                </Stack>
              </form>
            </Stack>
          </Box>
        </GridColumn>
      </GridRow>
    </GridContainer>
  )
}
