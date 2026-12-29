import { maxLength } from 'class-validator'

import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common'
import { ApiParam } from '@nestjs/swagger'

import { normaliseProviderId } from '@dmr.is/decorators'
import {
  EXTERNAL_ID_PATTERN,
  MAX_EXTERNAL_ID_LENGTH,
} from '@dmr.is/doe-modules/scoring-model'

/**
 * Accepts a path id in either form: our UUID, or the caller's `externalId`.
 *
 * Trims as the write does, so an id stored without its surrounding whitespace is
 * found when it is sent with it.
 */
@Injectable()
export class ScoringHandleParamPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    const handle = normaliseProviderId(value)

    if (
      typeof handle !== 'string' ||
      // The write's own check: it counts an emoji as one character, `.length` as two.
      !maxLength(handle, MAX_EXTERNAL_ID_LENGTH) ||
      !EXTERNAL_ID_PATTERN.test(handle)
    ) {
      throw new BadRequestException(
        'Expected an id from this API or an externalId of your own',
      )
    }

    return handle
  }
}

export const ApiScoringHandleParam = (name: string) =>
  ApiParam({
    name,
    type: String,
    description: 'Our `id`, or your own `externalId`.',
  })
