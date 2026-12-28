import { Box } from '@dmr.is/ui/components/island-is/Box'

import { useCaseContext } from '../../hooks/useCaseContext'
import { AdvertHtml } from '../advert-html/AdvertHtml'
import * as styles from './AdvertDisplay.css'

export const SignatureDislay = () => {
  const { currentCase } = useCaseContext()

  return (
    <Box
      border="standard"
      borderRadius="large"
      padding={[2, 2, 3]}
      className={
        currentCase.hideSignatureDate ? styles.advertSignature : undefined
      }
    >
      <AdvertHtml
        className={styles.bodyText}
        html={currentCase.signature.html}
      />
    </Box>
  )
}
