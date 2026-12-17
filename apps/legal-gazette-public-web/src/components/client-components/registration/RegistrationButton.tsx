'use client'

import { useSession } from 'next-auth/react'

import { Button } from '@dmr.is/ui/components/island-is/Button'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'

import { markRenewalConfirmed } from '../../../lib/renewal-confirmation'
import { useTRPC } from '../../../lib/trpc/client/trpc'

import { useMutation } from '@tanstack/react-query'

export const RegistrationButton = ({
  disabled,
  label = 'Gerast áskrifandi',
  renewal = false,
}: {
  disabled?: boolean
  label?: string
  // A renewal lands on the front page with a confirmation banner
  renewal?: boolean
}) => {
  const { update } = useSession()

  const trpc = useTRPC()

  const { mutate: createRegistration, isPending } = useMutation(
    trpc.createSubscription.mutationOptions({
      onSuccess: async (data) => {
        const failed = data?.success === false
        if (failed) {
          toast.error(
            'Villa kom upp við skráningu, vinsamlegast hafið samband við þjónustuver',
          )
        }
        const session = await update()
        if (
          renewal &&
          !failed &&
          session?.user.isActive &&
          session.user.subscribedTo
        ) {
          markRenewalConfirmed()
        }
        setTimeout(() => {
          window.location.href = '/'
        }, 1000)
      },
    }),
  )
  return (
    <Button
      disabled={disabled}
      icon="arrowForward"
      iconType="outline"
      variant="primary"
      onClick={() => createRegistration()}
      loading={isPending}
    >
      {label}
    </Button>
  )
}
