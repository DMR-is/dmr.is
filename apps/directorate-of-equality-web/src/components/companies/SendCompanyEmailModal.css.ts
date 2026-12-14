import { theme } from '@dmr.is/island-ui-theme'

import { style } from '@vanilla-extract/css'

export const channels = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))',
  gap: theme.spacing[2],
})

export const message = style({
  borderTop: `1px solid ${theme.color.blue200}`,
  paddingTop: theme.spacing[3],
})
