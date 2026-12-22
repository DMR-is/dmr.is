import { Stack } from '@dmr.is/ui/components/island-is/Stack'

import { CommunicationChannelTable } from '../communication-channel/CommunicationChannelTable'

import { AdvertChannel } from '#lg-web/lib/trpc/types'

type Props = {
  advertId: string
  channels: AdvertChannel[]
}

export const CommunicationChannelFields = ({ advertId, channels }: Props) => {
  return (
    <Stack space={2}>
      <CommunicationChannelTable advertId={advertId} channels={channels} />
    </Stack>
  )
}
