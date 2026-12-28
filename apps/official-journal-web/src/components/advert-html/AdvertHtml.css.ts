import { style } from '@vanilla-extract/css'

// Room for the hanging indents that adverts use
const INDENT = '2rem'

/**
 * Keeps an advert inside its own area, whatever its sizes are. Only the right
 * side is open, because a wide table has to be readable there. A clip-path
 * leaves the layout as it is, margins included, which `overflow` would not.
 */
export const area = style({
  clipPath: `inset(0 -100vw 0 -${INDENT})`,

  // The area includes images that float at the end of the text
  '::after': {
    content: '""',
    display: 'block',
    clear: 'both',
  },
})
