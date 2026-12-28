import { PLAIN_VALUE, STYLE_PROPERTIES } from './sanitizeAdvertPdfHtml'

/**
 * Keeps the declarations that the PDF of an advert keeps, as they are written:
 * the editor recognises a centred list by its exact `style`. `isAllowed` can
 * turn down more values.
 */
export const cleanAdvertStyle = (
  style: string,
  isAllowed: (value: string) => boolean = () => true,
): string =>
  style
    .split(';')
    .map((declaration) => {
      const colon = declaration.indexOf(':')
      const property = declaration.slice(0, colon).toLowerCase()
      const value = declaration.slice(colon + 1)
      return STYLE_PROPERTIES.has(property.trim()) &&
        PLAIN_VALUE.test(value.trim()) &&
        isAllowed(value)
        ? `${property}:${value}`
        : ''
    })
    .filter(Boolean)
    .join(';')
    .trim()
