import cn from 'classnames'

import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'

import * as styles from './AdvertHtml.css'
import { useCleanedHtml } from './useCleanedHtml'

type Props = {
  html?: string | null
  /** Cleaned on its own and shown right behind `html`, in the same element */
  signatureHtml?: string | null
  className?: string
  /** `regulationDiff` also keeps the marks of a change to a regulation */
  kind?: 'advert' | 'regulationDiff'
}

/**
 * Shows stored HTML: the text of an advert or an appendix, a signature or a
 * change to a regulation. Use it for all of them, so they are cleaned the same
 * way. It shows nothing until the text is ready, and an error if it can't be.
 */
export const AdvertHtml = ({
  html,
  signatureHtml,
  className,
  kind = 'advert',
}: Props) => {
  const { cleaned, failed } = useCleanedHtml(
    kind,
    html ?? '',
    signatureHtml ?? '',
  )

  if (failed) {
    return <CleaningFailed />
  }
  if (cleaned === undefined) {
    return null
  }
  return (
    <div
      className={cn(styles.area, className)}
      dangerouslySetInnerHTML={{ __html: cleaned }}
    />
  )
}

export const CleaningFailed = () => (
  <AlertMessage
    type="error"
    title="Ekki tókst að birta textann"
    message="Endurhlaðið síðunni til að reyna aftur."
  />
)
