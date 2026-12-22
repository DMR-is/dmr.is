'use client'

import { FilterProvider } from '#lg-web/context/filter-context'

export const Providers = ({ children }: { children: React.ReactNode }) => {
  return <FilterProvider>{children}</FilterProvider>
}
