import { theme } from '@dmr.is/island-ui-theme'

import { style } from '@vanilla-extract/css'

export const list = style({
  // Capped: the selection can be the whole register, and an unbounded list
  // would push the rest of the form, and "Halda áfram", out of reach.
  maxHeight: 280,
  overflowY: 'auto',
  marginBottom: 0,
  listStyle: 'none',
})

export const row = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  columnGap: theme.spacing[2],
  paddingTop: theme.spacing[1],
  paddingBottom: theme.spacing[1],
  borderBottom: `1px solid ${theme.color.blue100}`,
  selectors: {
    '&:last-child': { borderBottom: 'none' },
  },
})

export const name = style({
  // A long company name is often one token; let it break rather than push the
  // remove button off the row.
  overflowWrap: 'anywhere',
  minWidth: 0,
})
