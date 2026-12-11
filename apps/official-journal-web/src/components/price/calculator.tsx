'use client'

import { useSession } from 'next-auth/react'

import { useEffect, useMemo, useState } from 'react'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { Checkbox } from '@dmr.is/ui/components/island-is/Checkbox'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'
import { useBreakpoint } from '@dmr.is/ui/hooks/useBreakpoint'
import { amountFormat } from '@dmr.is/utils-shared/format/number'

import { CaseStatusEnum } from '../../gen/fetch'
import { useCaseContext } from '../../hooks/useCaseContext'
import { getDmrClient } from '../../lib/api/createClient'
import { useTRPC } from '../../lib/trpc/client/trpc'
import { imageTiers } from '../../lib/utils'
import { OJOIInput } from '../select/OJOIInput'
import { OJOISelect } from '../select/OJOISelect'
import * as styles from './Calculator.css'
import { usePriceCalculatorState } from './calculatorContext'
import { PriceCalculatorStatusBox } from './StatusBox'

import { useMutation, useQueryClient } from '@tanstack/react-query'

export const PriceCalculator = () => {
  const {
    currentCase,
    refetch,
    canEdit,
    feeCodeOptions,
    isPublishedOrRejected,
  } = useCaseContext()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const { md } = useBreakpoint()
  const { data: session } = useSession()

  const {
    data: paymentData,
    isPending: isPaymentPending,
    isError: isPaymentError,
    isFetching: isPaymentFetching,
    refetch: refetchPayment,
  } = useQuery({
    ...trpc.getPaymentStatus.queryOptions({ id: currentCase.id }),
    retry: false,
  })

  const invalidatePayment = () => {
    queryClient.invalidateQueries(
      trpc.getPaymentStatus.queryFilter({ id: currentCase.id }),
    )
  }

  // No response yet, and nothing cached from an earlier one.
  const isPaymentUnknown = !paymentData
  // We have a status, but the last attempt to refresh it failed.
  const isPaymentStale = isPaymentError && !isPaymentUnknown
  // A claim must not be created twice, so only offer it on a confirmed status.
  const canSendToTbr = canEdit && !isPaymentError
  // The claim goes to TBR when the case reaches Tilbúið, so from then on the
  // price is read-only here and on the server.
  const isPriceLocked =
    isPublishedOrRejected || currentCase.status.title === CaseStatusEnum.Tilbúið
  const canEditPrice = canEdit && !isPriceLocked

  const retryPaymentButton = (
    <Button
      variant="ghost"
      size="small"
      loading={isPaymentFetching}
      disabled={isPaymentFetching}
      type="button"
      onClick={() => void refetchPayment()}
    >
      Reyna aftur
    </Button>
  )

  const { state, dispatch } = usePriceCalculatorState(currentCase)
  const [prevPrice, setPrevPrice] = useState(currentCase.transaction?.price)
  const [isLocalPaymentLoading, setLocalPaymentLoading] = useState(false)
  const dmrClient = getDmrClient(session?.idToken as string)

  const updatePriceMutation = useMutation(
    trpc.updatePrice.mutationOptions({
      onSuccess: () => {
        refetch()
        const newPrice = currentCase.transaction?.price
        if (newPrice !== prevPrice) {
          toast.success('Verð auglýsingar hefur verið uppfært', {
            toastId: 'price-update',
          })
          setPrevPrice(newPrice)
        }
      },
      onError: () =>
        toast.error('Ekki tókst að uppfæra verð auglýsingar', {
          toastId: 'price-update-error',
        }),
    }),
  )

  const updateAllPrices = () => {
    if (isPriceLocked) {
      return
    }
    setPrevPrice(currentCase.transaction?.price)
    if ('selectedItem' in state) {
      updatePriceMutation.mutate({
        id: currentCase.id,
        imageTier: state.selectedItem?.value,
        customBaseDocumentCount: state.customBaseDocumentCount,
        customBodyLengthCount: state.useCustomInputBase
          ? state.customBodyLengthCount
          : 0,
        customAdditionalDocCount: state.additionalDocuments,
        extraWorkCount: state.extraWorkCount,
        subject: state.subject ?? undefined,
      })
    }
  }

  const unitPrice = useMemo(
    () =>
      feeCodeOptions.find((feeCode) =>
        currentCase.advertDepartment.slug === 'b-deild'
          ? feeCode.feeType === 'BASE_MODIFIER'
          : feeCode.feeType === 'BASE' &&
            feeCode.department === currentCase.advertDepartment.slug,
      )?.value,
    [feeCodeOptions, currentCase.advertDepartment.slug],
  )

  // Read from the fee table, so the label follows the rate the API charges
  const fastTrackPercent = useMemo(() => {
    const fastTrackFee = feeCodeOptions.find(
      (feeCode) =>
        feeCode.feeType === 'FAST_TRACK' &&
        feeCode.department === currentCase.advertDepartment.slug,
    )
    return fastTrackFee ? Math.round((fastTrackFee.value - 1) * 100) : 0
  }, [feeCodeOptions, currentCase.advertDepartment.slug])

  useEffect(() => {
    if (!currentCase.transaction?.price && !isPriceLocked) {
      updatePriceMutation.mutate({
        id: currentCase.id,
        imageTier: state.selectedItem?.value,
        customBaseDocumentCount: state.customBaseDocumentCount,
        customBodyLengthCount: state.useCustomInputBase
          ? state.customBodyLengthCount
          : 0,
        customAdditionalDocCount: state.additionalDocuments,
        extraWorkCount: state.extraWorkCount,
        subject: state.subject ?? undefined,
      })
    }
  }, [])

  useEffect(() => {
    updateAllPrices()
  }, [currentCase.html, currentCase.fastTrack])

  return (
    <>
      <Box marginBottom={1}>
        <Text variant="eyebrow" color="blueberry400">
          Greiðsla
        </Text>
      </Box>
      <Inline alignY="center" space={[2, 4]}>
        <Box style={{ minWidth: md ? '308px' : '254px' }}>
          <OJOIInput
            name="price"
            label="Einingafjöldi"
            type="number"
            disabled={!canEditPrice || !state.useCustomInputBase}
            placeholder="0"
            value={
              currentCase.advertDepartment.slug === 'b-deild'
                ? state.customBodyLengthCount || ''
                : state.customBaseDocumentCount || ''
            }
            onChange={(e) =>
              dispatch({
                type:
                  currentCase.advertDepartment.slug === 'b-deild'
                    ? 'SET_CUSTOM_BODY_LENGTH_COUNT'
                    : 'SET_CUSTOM_BASE_DOC_COUNT',
                payload: Number(e.target.value),
              })
            }
            onBlur={updateAllPrices}
          />
        </Box>
        <Inline alignY="center" space={[2, 4]}>
          <Checkbox
            checked={state.useCustomInputBase}
            disabled={!canEditPrice}
            onChange={() => {
              dispatch({ type: 'TOGGLE_CUSTOM_INPUT_BASE' })
              if (state.useCustomInputBase) {
                dispatch({ type: 'RESET_CUSTOM_INPUT' })
                updateAllPrices()
              } else {
                updateAllPrices()
              }
            }}
            label="Notast við innslegið gildi"
          />
        </Inline>
      </Inline>

      <Box marginBottom={3} style={{ maxWidth: md ? '308px' : '254px' }}>
        <Stack space={2}>
          <Box>
            <Text variant="small" color="blue600">
              Einingarverð: {amountFormat(unitPrice)}
            </Text>
            <Text variant="small" color="blue600">
              Álag vegna hraðbirtingar:{' '}
              {currentCase.fastTrack ? fastTrackPercent : 0}%
            </Text>
          </Box>
          {currentCase.advertDepartment.slug === 'b-deild' ||
          currentCase.advertDepartment.slug === 'a-deild' ? ( // Additional documents & Álag are only for A and B
            <>
              <Box>
                <OJOIInput
                  name="additionalDocuments"
                  label="Fylgiskjöl"
                  placeholder="0"
                  type="number"
                  value={state.additionalDocuments || ''}
                  disabled={!canEditPrice}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_ADDITIONAL_DOCUMENTS',
                      payload: Number(e.target.value),
                    })
                  }
                  onBlur={updateAllPrices}
                />
                <Text variant="small" color="blue600">
                  Einingarverð:{' '}
                  {state.additionalDocuments
                    ? amountFormat(
                        feeCodeOptions.find(
                          (feeCode) =>
                            feeCode.feeType === 'ADDITIONAL_DOC' &&
                            feeCode.department ===
                              currentCase.advertDepartment.slug,
                        )?.value ?? 0,
                      )
                    : 0}
                </Text>
              </Box>
              <Box position="relative">
                <span className={styles.percentage}>%</span>
                <OJOIInput
                  name="extrawork"
                  label="Álag"
                  placeholder="0"
                  type="number"
                  disabled={!canEditPrice}
                  value={state.extraWorkCount || ''}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_EXTRA_WORK_COUNT',
                      payload: Number(e.target.value),
                    })
                  }
                  onBlur={updateAllPrices}
                />
                <Text variant="small" color="blue600">
                  % álag vegna vinnu
                </Text>
              </Box>
            </>
          ) : undefined}
          {currentCase.advertDepartment.slug === 'b-deild' && (
            <Box>
              <OJOISelect
                isDisabled={!canEditPrice}
                label="Myndir"
                placeholder="Veldu myndafjölda"
                options={imageTiers}
                value={state.selectedItem}
                onChange={(opt) => {
                  dispatch({
                    type: 'SET_SELECTED_ITEM',
                    payload: opt || undefined,
                  })
                  setPrevPrice(currentCase.transaction?.price)
                  updatePriceMutation.mutate({
                    id: currentCase.id,
                    imageTier: opt?.value,
                    customBaseDocumentCount: state.customBaseDocumentCount,
                    customBodyLengthCount: state.useCustomInputBase
                      ? state.customBodyLengthCount
                      : 0,
                    customAdditionalDocCount: state.additionalDocuments,
                    extraWorkCount: state.extraWorkCount,
                    subject: state.subject ?? undefined,
                  })
                }}
              />
              <Text variant="small" color="blue600">
                Myndir einingarverð:{' '}
                {amountFormat(
                  feeCodeOptions.find(
                    (feeCode) => feeCode.feeCode === state.selectedItem?.value,
                  )?.value || 0,
                )}
              </Text>
            </Box>
          )}
        </Stack>
      </Box>

      <Inline alignY="center" space={[2, 4]}>
        <Box marginBottom={3} style={{ minWidth: md ? '308px' : '254px' }}>
          <OJOIInput
            name="subject"
            label="Viðfang"
            type="text"
            placeholder="Tilvísun"
            maxLength={16}
            value={state.subject || ''}
            onChange={(e) =>
              dispatch({
                type: 'SET_SUBJECT',
                payload: e.target.value,
              })
            }
            onBlur={updateAllPrices}
            disabled={!canEditPrice}
          />
          <Text variant="small" color="blue600">
            Tilvísun á reikningi
          </Text>
        </Box>
      </Inline>

      <Inline alignY="center" space={[2, 4]}>
        <Box style={{ minWidth: md ? '308px' : '254px' }}>
          <OJOIInput
            readOnly
            name="totalPrice"
            value={amountFormat(currentCase.transaction?.price)}
            label="Samtals"
            type="text"
            loading={updatePriceMutation.isPending}
            onBlur={updateAllPrices}
          />
        </Box>
        {isPublishedOrRejected && paymentData ? (
          <Inline alignY="center" space={1}>
            <PriceCalculatorStatusBox
              text={
                paymentData?.paid ? 'Búið er að greiða' : 'Ekki búið að greiða'
              }
              success={!!paymentData?.paid}
            />
          </Inline>
        ) : undefined}
      </Inline>
      <Box marginTop={2}>
        {isPublishedOrRejected && isPaymentUnknown ? (
          isPaymentPending ? (
            <Text>Sæki greiðslustöðu…</Text>
          ) : (
            <Inline alignY="center" space={2}>
              <Text>Ekki tókst að sækja greiðslustöðu.</Text>
              {retryPaymentButton}
            </Inline>
          )
        ) : isPublishedOrRejected ? (
          <Box>
            {paymentData?.created ? (
              <PriceCalculatorStatusBox
                text={`Auglýsing hefur verið send til TBR, nr: ${currentCase.transaction?.externalReference}`}
                success
              />
            ) : (
              <>
                <Inline alignY="center" space={[2, 4]}>
                  <Box style={{ minWidth: md ? '308px' : '254px' }}>
                    <Text>Auglýsing hefur ekki verið send til TBR.</Text>
                    <Text variant="small">(nr: {currentCase.caseNumber})</Text>
                  </Box>
                  <Button
                    variant="ghost"
                    size="small"
                    icon="arrowForward"
                    disabled={!canSendToTbr}
                    loading={isLocalPaymentLoading}
                    type="button"
                    onClick={async () => {
                      await dmrClient
                        .postExternalPaymentByCaseId({
                          caseId: currentCase.id,
                        })
                        .then(() => {
                          setLocalPaymentLoading(true)
                        })
                        .finally(() => {
                          setTimeout(() => {
                            invalidatePayment()
                            // Posting the claim also stores the claimed price
                            refetch()
                            setLocalPaymentLoading(false)
                          }, 1000)
                        })
                        .catch(() => {
                          setLocalPaymentLoading(false)
                          toast.error(
                            'Ekki tókst að senda auglýsingu til TBR',
                            {
                              toastId: 'external-payment-error',
                            },
                          )
                        })
                    }}
                  >
                    Senda til TBR
                  </Button>
                </Inline>
              </>
            )}
            {isPaymentStale ? (
              <Box marginTop={1}>
                <Inline alignY="center" space={2}>
                  <Text variant="small">
                    Ekki tókst að uppfæra greiðslustöðu, staðan gæti verið
                    úrelt.
                  </Text>
                  {retryPaymentButton}
                </Inline>
              </Box>
            ) : undefined}
          </Box>
        ) : paymentData?.created ? (
          <PriceCalculatorStatusBox
            text={`Auglýsing hefur verið send til TBR, nr: ${currentCase.transaction?.externalReference}`}
            success
          />
        ) : (
          <Text>Auglýsing verður send til TBR við staðfestingu á útgáfu.</Text>
        )}
      </Box>
    </>
  )
}
