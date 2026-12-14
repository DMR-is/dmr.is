'use client'

import { useSession } from 'next-auth/react'

import { Button } from '@dmr.is/ui/components/island-is/Button'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'

import { markRenewalConfirmed } from '../../../lib/renewal-confirmation'
import { getSubscriptionState } from '../../../lib/subscription-state'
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
        if (data?.success === false) {
          const refreshed = await update().catch(() => null)
          if (
            !refreshed?.user ||
            getSubscriptionState(refreshed.user) !== 'deactivated'
          ) {
            toast.error(
              'Villa kom upp við skráningu, vinsamlegast hafið samband við þjónustuver',
            )
          }
          return
        }

        const session = await update()
        if (renewal && session?.user.isActive && session.user.subscribedTo) {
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
