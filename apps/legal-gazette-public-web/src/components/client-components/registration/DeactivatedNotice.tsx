import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { LinkV2 } from '@dmr.is/ui/components/island-is/LinkV2'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'

/**
 * For a subscriber an admin deactivated while their term still runs. There is
 * no purchase here: buying would charge again and reset the end date, so the
 * way back is through support.
 */
export const DeactivatedNotice = ({ className }: { className?: string }) => (
  <GridContainer className={className}>
    <GridRow marginTop={[2, 2, 3, 6]}>
      <GridColumn
        offset={['0', '0', '1/12', '2/12', '3/12']}
        span={['12/12', '12/12', '10/12', '8/12', '6/12']}
      >
        <Stack space={3}>
          <AlertMessage
            type="warning"
            title="Áskriftin þín er óvirk"
            message="Hafið samband við þjónustuver Lögbirtingablaðsins til að virkja hana aftur."
          />
          <LinkV2 href="/">
            <Button preTextIcon="arrowBack" variant="text">
              Fara á forsíðu
            </Button>
          </LinkV2>
        </Stack>
      </GridColumn>
    </GridRow>
  </GridContainer>
)
