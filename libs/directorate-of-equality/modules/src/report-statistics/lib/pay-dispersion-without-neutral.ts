import { type WageGapDecompositionSnapshot } from '../../report/lib/wage-gap-decomposition'
import { type PayDispersionDto } from '../dto/pay-dispersion.dto'
import { computePayDispersion } from './pay-dispersion'

/**
 * Ábendingar as if kynsegin did not exist: the "Karlar og konur" view on every
 * surface, and the salary PDF. One function, so the screens and the PDF cannot
 * disagree.
 *
 * That is the pre-v5 calculation over the binding men vs women decomposition,
 * which never contains a kynsegin row: measured against its own pooled fit,
 * and blocked (GAP_NOT_COMPUTABLE) when that gap cannot be computed — exactly
 * what a report without kynsegin gets. A men + kynsegin report with no women
 * therefore has no ábendingar in this view, as a men-only report never has.
 */
export function computePayDispersionWithoutNeutral(
  decomposition: WageGapDecompositionSnapshot,
): PayDispersionDto {
  return computePayDispersion(decomposition)
}
