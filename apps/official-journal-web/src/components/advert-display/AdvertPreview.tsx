import cn from 'classnames'
import { useId } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { ModalBase } from '@dmr.is/ui/components/island-is/ModalBase'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { useCaseContext } from '../../hooks/useCaseContext'
import { getMostRecentSignature } from '../../lib/utils'
import { AdvertHtml } from '../advert-html/AdvertHtml'
import * as styles from './AdvertDisplay.css'

type Props = {
  disclosure: React.ComponentProps<typeof ModalBase>['disclosure']
}
export const AdvertPreview = ({ disclosure }: Props) => {
  // Both this and its sibling dialog previously hardcoded baseId="myDialog",
  // and CaseFields renders them on the same screen: ModalBase feeds baseId to
  // both the element id and aria-controls, so that was a duplicate DOM id and
  // an ambiguous reference. useId is unique per instance and stable across SSR.
  const baseId = useId()
  const { currentCase } = useCaseContext()
  const { html: signatureHtml } = currentCase.signature

  return (
    <ModalBase baseId={baseId} disclosure={disclosure}>
      {({ closeModal }) => (
        <GridContainer>
          <GridRow>
            <GridColumn span="12/12">
              <Box
                className={cn(styles.modalBackground, {
                  [styles.advertSignature]: currentCase.hideSignatureDate,
                })}
              >
                <Inline justifyContent="flexEnd">
                  <Button
                    onClick={closeModal}
                    icon="close"
                    circle
                    iconType="outline"
                  />
                </Inline>
                <Box className={styles.wrapper}>
                  <Box
                    border="standard"
                    borderColor="purple200"
                    borderRadius="large"
                    padding={[2, 3, 4]}
                    background="white"
                  >
                    <Box display="flex" justifyContent="spaceBetween">
                      <Text variant="eyebrow" color="purple400">
                        Nr. {currentCase.caseNumber}
                      </Text>
                      {currentCase.hideSignatureDate ? null : (
                        <Text variant="eyebrow" color="purple400">
                          {getMostRecentSignature(currentCase.signature, true)}
                        </Text>
                      )}
                    </Box>
                    <Box textAlign="center" marginBottom={[2, 3, 4]}>
                      <Text variant="h3">{currentCase.advertType.title}</Text>
                      <Text variant="h4">{currentCase.advertTitle}</Text>
                    </Box>
                    <AdvertHtml
                      className={styles.bodyText}
                      html={currentCase.html}
                      signatureHtml={signatureHtml}
                    />
                  </Box>
                </Box>
              </Box>
            </GridColumn>
          </GridRow>
        </GridContainer>
      )}
    </ModalBase>
  )
}
