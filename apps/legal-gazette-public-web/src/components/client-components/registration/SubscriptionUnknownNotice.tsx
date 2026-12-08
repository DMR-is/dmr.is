import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { LinkV2 } from '@dmr.is/ui/components/island-is/LinkV2'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'

/**
 * For a session whose subscription dates could not be loaded. Without them a
 * subscriber deactivated mid-term reads as new, so there is no purchase here.
 * The text is the existing sign-up error.
 */
export const SubscriptionUnknownNotice = ({
  className,
}: {
  className?: string
}) => (
  <GridContainer className={className}>
    <GridRow marginTop={[2, 2, 3, 6]}>
      <GridColumn
        offset={['0', '0', '1/12', '2/12', '3/12']}
        span={['12/12', '12/12', '10/12', '8/12', '6/12']}
      >
        <Stack space={3}>
          <AlertMessage
            type="error"
            title="Villa kom upp við skráningu, vinsamlegast hafið samband við þjónustuver"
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
