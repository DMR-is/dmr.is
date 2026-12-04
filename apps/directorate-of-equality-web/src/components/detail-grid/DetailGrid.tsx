'use client'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { useIsTablet } from '../../hooks/useIsTablet'
import * as styles from './DetailGrid.css'

export type DetailField = { label: string; value: React.ReactNode }

/**
 * The label/value grid of an expanded table row: two columns, one on a
 * tablet, striped so a row reads across. Vinnslusvæði, Staðgreiðsla and
 * Tilkynningar all use it.
 */
export const DetailGrid = ({ fields }: { fields: DetailField[] }) => {
  const { isTablet } = useIsTablet()

  return (
    <div className={styles.grid}>
      {fields.map(({ label, value }, index) => (
        <Box
          key={label}
          background={
            (isTablet ? index % 2 : Math.floor(index / 2) % 2) === 0
              ? 'white'
              : 'blue100'
          }
          paddingX={1}
          paddingY={1}
          className={styles.item}
        >
          <Box display="flex">
            <div className={styles.label}>
              <Text variant="small" fontWeight="semiBold">
                {label}
              </Text>
            </div>
            <Text variant="small">{value}</Text>
          </Box>
        </Box>
      ))}
    </div>
  )
}
