import { CleaningFailed } from '../advert-html/AdvertHtml'
import { useCleanedHtml } from '../advert-html/useCleanedHtml'
import { HTMLEditor } from './Editor'

/**
 * `HTMLEditor` for stored text, which is cleaned before the editor gets it.
 * The editor saves the text it was given, so this keeps all the markup that
 * adverts and regulations use, unlike `AdvertHtml`, which only shows it.
 */
export const StoredHtmlEditor = ({
  defaultValue = '',
  ...props
}: React.ComponentProps<typeof HTMLEditor>) => {
  const { cleaned, failed } = useCleanedHtml('editor', defaultValue)

  if (failed) {
    return <CleaningFailed />
  }
  // The editor reads its value once, when it starts
  if (cleaned === undefined) {
    return null
  }
  return <HTMLEditor {...props} defaultValue={cleaned} />
}
