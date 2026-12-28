import { escapeHtml } from '@dmr.is/utils-shared/html/escapeHtml'
import { sanitizeAdvertHtml } from '@dmr.is/utils-shared/html/sanitizeAdvertHtml'

type AdvertTemplateProps = {
  type?: string
  title?: string
  content?: string
  signature?: string
  additions?: string
  hiddenSignature?: boolean
  subSignature?: string
  correction?: string
}

/**
 * `title` and `type` are plain text. The other parts are HTML and are cleaned
 * here, so the stored HTML can go in as it is.
 */
export const advertPdfTemplate = ({
  type = '',
  title = '',
  content = '',
  additions = '',
  signature = '',
  hiddenSignature = false,
  subSignature = '',
  correction = '',
}: AdvertTemplateProps) => {
  const titleText = escapeHtml(title)
  const publishedMarkup = sanitizeAdvertHtml(subSignature + correction)
  return `
    <title>${titleText}</title>
    <div class="regulation__prefix">${escapeHtml(type?.toUpperCase())}</div>
    <h1 class="regulation__title">${titleText}</h1>
    <div class="regulation__text">
      ${sanitizeAdvertHtml(content)}
      <section class="regulation__signature${hiddenSignature ? ' hidden' : ''}">
        ${sanitizeAdvertHtml(signature)}
        ${!additions ? publishedMarkup : ''}
      </section>
    </div>
    ${
      additions
        ? `
    <div class="appendixes">
      ${sanitizeAdvertHtml(additions)}
      <section class="regulation__signature${hiddenSignature ? ' hidden' : ''}">
        ${publishedMarkup}
      </section>
    </div>`
        : ''
    }
  `
}
