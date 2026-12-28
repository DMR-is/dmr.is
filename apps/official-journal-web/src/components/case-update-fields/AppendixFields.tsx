import { useSession } from 'next-auth/react'

import debounce from 'lodash/debounce'
import { useCallback } from 'react'

import { AccordionItem } from '@dmr.is/ui/components/island-is/AccordionItem'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'

import { useCaseContext } from '../../hooks/useCaseContext'
import { useTRPC } from '../../lib/trpc/client/trpc'
import { useFileUploader } from '../../lib/utils'
import { StoredHtmlEditor } from '../editor/StoredHtmlEditor'
import { OJOIInput } from '../select/OJOIInput'
import * as styles from './AdvertFields.css'

import { useMutation } from '@tanstack/react-query'

type Props = {
  toggle: boolean
  onToggle: () => void
}

const MAX_ADDITIONS_COUNT = 25

export const AppendixFields = ({ toggle, onToggle }: Props) => {
  const { data: session } = useSession()
  const trpc = useTRPC()

  const { currentCase, refetch, canEdit } = useCaseContext()

  const createAppendixMutation = useMutation(
    trpc.createAttachment.mutationOptions({
      onSuccess: () => {
        refetch()
        toast.success('Viðauka bætt við', {
          toastId: 'updateAppendix',
        })
      },
      onError: () => {
        toast.error('Villa við að bæta við viðauka', {
          toastId: 'updateAppendix',
        })
      },
    }),
  )

  const updateAppendixMutation = useMutation(
    trpc.updateAppendix.mutationOptions({
      onSuccess: () => {
        refetch()
        toast.success('Viðauki uppfærður', {
          toastId: 'updateAppendix',
        })
      },
      onError: () => {
        toast.error('Villa við að uppfæra viðauka', {
          toastId: 'updateAppendix',
        })
      },
    }),
  )

  const deleteAppendixMutation = useMutation(
    trpc.deleteAttachment.mutationOptions({
      onSuccess: () => {
        refetch()
        toast.success('Viðauki fjarlægður', {
          toastId: 'updateAppendix',
        })
      },
      onError: () => {
        toast.error('Villa við að eyða viðauka', {
          toastId: 'updateAppendix',
        })
      },
    }),
  )

  const updateAppendix = async (
    id: string,
    body: { content?: string; title?: string; order?: number },
  ) => {
    await updateAppendixMutation.mutateAsync({
      id: currentCase.id,
      updateAdvertAppendixBody: {
        content: body.content ?? null,
        title: body.title ?? null,
        additionId: id,
        order: typeof body.order === 'number' ? body.order.toString() : null,
      },
    })
  }

  const onChangeHandler = useCallback(debounce(updateAppendix, 500), [])

  const fileUploader = useFileUploader(
    currentCase.applicationId ?? 'no-application-id',
    currentCase.id,
    session?.idToken as string,
  )

  return (
    <AccordionItem
      id="AppendixFields"
      expanded={toggle}
      onToggle={onToggle}
      label="Viðaukar/fylgiskjöl"
      labelVariant="h5"
      iconVariant="small"
    >
      <Stack space={4}>
        {currentCase.additions.length === 0 && (
          <Text variant="small" paddingBottom={2}>
            Engir viðaukar skráðir á málið
          </Text>
        )}
        {currentCase.additions.map((addition, additionIndex) => {
          return (
            <Box
              key={addition.id}
              className={styles.fieldBody}
              border="standard"
              borderRadius="standard"
              padding={2}
            >
              <Stack space={2}>
                <OJOIInput
                  label="Titill viðauka"
                  placeholder="Titill viðauka"
                  disabled={!canEdit}
                  name={`additionTitle-${additionIndex}`}
                  defaultValue={addition.title}
                  onBlur={(e) => {
                    onChangeHandler(addition.id, {
                      title: e.target.value,
                      content: addition.html,
                    })
                  }}
                />
                <StoredHtmlEditor
                  readonly={!canEdit}
                  defaultValue={addition.html}
                  onBlur={(val) =>
                    onChangeHandler(addition.id, {
                      content: val,
                      title: addition.title,
                    })
                  }
                  handleUpload={fileUploader()}
                />
                <Box display="flex" justifyContent="spaceBetween">
                  <Button
                    variant="utility"
                    colorScheme="destructive"
                    icon="trash"
                    iconType="outline"
                    size="small"
                    disabled={!canEdit}
                    onClick={() =>
                      deleteAppendixMutation.mutate({
                        id: currentCase.id,
                        additionId: addition.id,
                      })
                    }
                  >
                    Fjarlægja viðauka
                  </Button>
                  <Box display="flex" justifyContent="spaceBetween">
                    <Button
                      variant="ghost"
                      size="small"
                      icon="arrowUp"
                      circle={true}
                      disabled={additionIndex === 0 || !canEdit}
                      onClick={() => {
                        onChangeHandler(addition.id, {
                          order: addition.order - 1,
                        })
                      }}
                    />
                    <Box marginX={1} />
                    <Button
                      variant="ghost"
                      iconType="outline"
                      size="small"
                      icon="arrowDown"
                      circle={true}
                      disabled={
                        additionIndex === currentCase.additions.length - 1 ||
                        !canEdit
                      }
                      onClick={() => {
                        onChangeHandler(addition.id, {
                          order: addition.order + 1,
                        })
                      }}
                    />
                  </Box>
                </Box>
              </Stack>
            </Box>
          )
        })}
        <Inline space={2} flexWrap="wrap">
          <Button
            disabled={
              currentCase.additions.length >= MAX_ADDITIONS_COUNT || !canEdit
            }
            variant="utility"
            icon="add"
            size="small"
            onClick={() =>
              createAppendixMutation.mutate({
                id: currentCase.id,
                createAdvertAppendixBody: {
                  content: '',
                  title: `Viðauki ${currentCase.additions ? currentCase.additions.length + 1 : ''}`,
                },
              })
            }
          >
            Bæta við nýjum viðauka
          </Button>
        </Inline>
      </Stack>
    </AccordionItem>
  )
}
