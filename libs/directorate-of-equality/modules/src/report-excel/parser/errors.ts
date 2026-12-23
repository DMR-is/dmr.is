/**
 * Collected parse errors with location context.
 *
 * The parser never throws on a single cell problem — it accumulates errors
 * into an `ErrorBag`, attempts to keep parsing everything else, and surfaces
 * the full list to the caller. Users get one round-trip per upload where
 * they see all their mistakes, rather than a whack-a-mole fix-one-find-one
 * experience.
 *
 * The list stops at `MAX_ISSUES`, like `PayloadIssueBag`, and for the reason
 * given there. The two share the closing notice, so a workbook with too many
 * errors gets it once, whichever list filled up first.
 */

import {
  MAX_ISSUES,
  TOO_MANY_ISSUES_MESSAGE,
} from '../../report/lib/parsed-payload-issues'
import { ImportErrorDto } from '../dto/import-error.dto'
import { SHEETS } from '../workbook.schema'

/** Longest piece of cell text quoted in an error message. */
const MAX_QUOTED_LENGTH = 100

/** Shorten cell text for use in an error message. */
export const shorten = (text: string): string =>
  text.length > MAX_QUOTED_LENGTH
    ? `${text.slice(0, MAX_QUOTED_LENGTH)}…`
    : text

export class ErrorBag {
  private readonly errors: ImportErrorDto[] = []
  private full = false

  add(
    sheet: string,
    message: string,
    opts?: { row?: number; column?: string },
  ): void {
    if (this.full) return

    if (this.errors.length >= MAX_ISSUES) {
      this.full = true
      this.errors.push({
        // About the upload as a whole, so it points at the overview sheet.
        sheet: SHEETS.OVERVIEW,
        row: null,
        column: null,
        message: TOO_MANY_ISSUES_MESSAGE,
      })
      return
    }

    this.errors.push({
      sheet,
      row: opts?.row ?? null,
      column: opts?.column ?? null,
      message,
    })
  }

  /** Report a text cell that is longer than the import accepts. */
  addTooLong(
    sheet: string,
    label: string,
    maxLength: number,
    at: { row: number; column: string },
  ): void {
    this.add(
      sheet,
      `Textinn í „${label}“ er of langur; hann má vera að hámarki ${maxLength} stafir`,
      at,
    )
  }

  /** Whether the list is closed. A loop over rows should stop when it is. */
  get isFull(): boolean {
    return this.full
  }

  get hasErrors(): boolean {
    return this.errors.length > 0
  }

  get list(): readonly ImportErrorDto[] {
    return this.errors
  }
}
