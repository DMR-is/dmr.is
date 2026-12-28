import type {
  CommonApplicationAnswers,
  RecallBankruptcyApplicationAnswers,
  RecallDeceasedApplicationAnswers,
} from '@dmr.is/legal-gazette-schemas'
import {
  ApplicationRequirementStatementEnum,
  ApplicationTypeEnum,
  commonApplicationAnswers,
  recallBankruptcyAnswers,
  recallDeceasedAnswers,
} from '@dmr.is/legal-gazette-schemas'

import { LegalGazetteHTMLTemplates } from '../constants'
import { sanitizeLegalGazetteHtml } from '../sanitize/sanitizeLegalGazetteHtml'
import { getAdvertHTMLMarkup } from '../templates/base'
import { toPossessiveCourtDistrict } from '../templates/utils'

const mapApplicationTypeToTemplate = (
  applicationType: string,
):
  | LegalGazetteHTMLTemplates.COMMON
  | LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY
  | LegalGazetteHTMLTemplates.RECALL_DECEASED
  | null => {
  switch (applicationType) {
    case ApplicationTypeEnum.COMMON:
      return LegalGazetteHTMLTemplates.COMMON
    case ApplicationTypeEnum.RECALL_BANKRUPTCY:
      return LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY
    case ApplicationTypeEnum.RECALL_DECEASED:
      return LegalGazetteHTMLTemplates.RECALL_DECEASED
    default:
      return null
  }
}
// "custom" | "location" | "email" | "url" | "other".
// Mirrored in apps/legal-gazette-api/src/core/html/advert-html.ts - keep in sync.
const mapStatementType = (statementType: string | null | undefined = '') => {
  switch (statementType) {
    case ApplicationRequirementStatementEnum.CUSTOMLIQUIDATOREMAIL:
      return 'email'
    case ApplicationRequirementStatementEnum.CUSTOMLIQUIDATORURL:
      return 'url'
    case ApplicationRequirementStatementEnum.CUSTOMOTHER:
      return 'other'
    case ApplicationRequirementStatementEnum.CUSTOMLIQUIDATORLOCATION:
      return 'custom'
    case ApplicationRequirementStatementEnum.LIQUIDATORLOCATION:
      return 'location'
    default:
      return 'location'
  }
}

const mapSettlementType = (
  settlementType: string | null | undefined,
): 'default' | 'undivided' | 'owner' => {
  switch (settlementType) {
    case 'UNDIVIDED':
      return 'undivided'
    case 'OWNER':
      return 'owner'
    default:
      return 'default'
  }
}

type ApplicationPreview =
  | {
      html: string
      error: null
    }
  | {
      html: null
      error: string
    }

type ApplicationPreviewAnswers =
  | CommonApplicationAnswers
  | RecallBankruptcyApplicationAnswers
  | RecallDeceasedApplicationAnswers

export const getApplicationPreview = (
  type: string,
  application: ApplicationPreviewAnswers,
): ApplicationPreview => {
  const mappedType = mapApplicationTypeToTemplate(type)
  if (mappedType === null) {
    return {
      html: null,
      error: 'Unsupported application type',
    }
  }

  switch (mappedType) {
    case LegalGazetteHTMLTemplates.COMMON: {
      const parsed = commonApplicationAnswers.safeParse(application)

      if (!parsed.success) {
        return {
          html: null,
          error: 'Failed to parse application answers',
        }
      }

      const answers = parsed.data
      const firstPub = answers.publishingDates?.[0]

      const html = getAdvertHTMLMarkup({
        templateType: LegalGazetteHTMLTemplates.COMMON,
        additionalText: answers.additionalText,
        // The form can hold text that has not been saved yet. Show it as it
        // will be stored.
        content: sanitizeLegalGazetteHtml(answers.fields?.html ?? ''),
        publishDate: firstPub ? new Date(firstPub) : undefined,
        signature: answers.signature,
        title: `${answers.fields?.type?.title}${answers.fields?.caption ? ` - ${answers.fields.caption}` : ''}`,
      })

      return { html, error: null }
    }
    case LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY: {
      const parsed = recallBankruptcyAnswers.safeParse(application)

      if (!parsed.success) {
        return {
          html: null,
          error: 'Failed to parse application answers',
        }
      }

      const answers = parsed.data

      const judgementDate = answers.fields?.courtAndJudgmentFields?.judgmentDate
        ? new Date(answers.fields.courtAndJudgmentFields.judgmentDate)
        : undefined

      const pubDate = answers.publishingDates?.[0]
      const publishDate = pubDate ? new Date(pubDate) : undefined
      const deadlineDate = answers.fields?.settlementFields?.deadlineDate
        ? new Date(answers.fields.settlementFields.deadlineDate)
        : undefined
      const meetingDate = answers.fields?.divisionMeetingFields?.meetingDate
        ? new Date(answers.fields.divisionMeetingFields.meetingDate)
        : undefined

      const html = getAdvertHTMLMarkup({
        templateType: LegalGazetteHTMLTemplates.RECALL_BANKRUPTCY,
        additionalText: answers.additionalText,
        courtDistrict: toPossessiveCourtDistrict(
          answers.fields?.courtAndJudgmentFields?.courtDistrict?.title,
        ),
        judgementDate: judgementDate,
        publishDate: publishDate,
        signature: answers.signature,
        settlement: {
          statementType: mapStatementType(
            answers.fields?.settlementFields?.recallRequirementStatementType,
          ),
          customLiquidatorLocation:
            answers.fields?.settlementFields
              ?.recallRequirementStatementLocation ?? '',
          address: answers.fields?.settlementFields?.address ?? '',
          deadlineDate: deadlineDate,
          liquidatorLocation:
            answers.fields?.settlementFields?.liquidatorLocation ?? '',
          liquidatorName:
            answers.fields?.settlementFields?.liquidatorName ?? '',
          meetingDate: meetingDate,
          meetingLocation:
            answers.fields?.divisionMeetingFields?.meetingLocation ?? '',
          name: answers.fields?.settlementFields?.name ?? '',
          nationalId: answers.fields?.settlementFields?.nationalId ?? '',
        },
        title: `Innköllun þrotabús - ${answers.fields?.settlementFields?.name ?? ''}`,
      })

      return { html, error: null }
    }
    case LegalGazetteHTMLTemplates.RECALL_DECEASED: {
      const parsed = recallDeceasedAnswers.safeParse(application)

      if (!parsed.success) {
        return {
          html: null,
          error: 'Failed to parse application answers',
        }
      }

      const answers = parsed.data

      const pubDate = answers.publishingDates?.[0]
      const publishDate = pubDate ? new Date(pubDate) : undefined
      const dateOfDeath = answers.fields?.settlementFields?.dateOfDeath
        ? new Date(answers.fields.settlementFields.dateOfDeath)
        : undefined
      const partnerDateOfDeath = answers.fields?.settlementFields
        ?.partnerDateOfDeath
        ? new Date(answers.fields.settlementFields.partnerDateOfDeath)
        : undefined

      const html = getAdvertHTMLMarkup({
        templateType: LegalGazetteHTMLTemplates.RECALL_DECEASED,
        additionalText: answers.additionalText,
        publishDate: publishDate,
        signature: answers.signature,
        title: `Innköllun dánarbús - ${answers.fields?.settlementFields?.name ?? ''}`,
        settlement: {
          type: mapSettlementType(answers.fields?.settlementFields?.type),
          statementType: mapStatementType(
            answers.fields?.settlementFields?.recallRequirementStatementType,
          ),
          customLiquidatorLocation:
            answers.fields?.settlementFields
              ?.recallRequirementStatementLocation ?? '',
          address: answers.fields?.settlementFields?.address ?? '',
          dateOfDeath: dateOfDeath,
          liquidatorLocation:
            answers.fields?.settlementFields?.liquidatorLocation ?? '',
          liquidatorName:
            answers.fields?.settlementFields?.liquidatorName ?? '',
          name: answers.fields?.settlementFields?.name ?? '',
          nationalId: answers.fields?.settlementFields?.nationalId ?? '',
          partnerName: answers.fields?.settlementFields?.partnerName ?? '',
          partnerNationalId:
            answers.fields?.settlementFields?.partnerNationalId ?? '',
          partnerDateOfDeath: partnerDateOfDeath,
          companies: answers.fields?.settlementFields?.companies ?? [],
        },
      })

      return { html, error: null }
    }
  }
}
