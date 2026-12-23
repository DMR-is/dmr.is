'use client'

import { Header } from '#src/components/header/Header'

import '#src/styles/global.css'

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <Header />
      {children}
    </>
  )
}
