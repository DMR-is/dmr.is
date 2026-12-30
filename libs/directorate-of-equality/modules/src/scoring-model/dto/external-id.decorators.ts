import { Transform } from 'class-transformer'
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator'

import { applyDecorators } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'

import { MAX_PROVIDER_ID_LENGTH, normaliseProviderId } from '@dmr.is/decorators'

export const MAX_EXTERNAL_ID_LENGTH = MAX_PROVIDER_ID_LENGTH

/**
 * One path segment of printable text. The value is part of a URL, which rewrites
 * `/`, `\`, `.` and `..` before routing.
 *
 * Written without regex flags, because the published schema carries only the
 * source.
 */
export const EXTERNAL_ID_PATTERN =
  // eslint-disable-next-line no-control-regex
  /^(?!\.{1,2}$)[^/\\\u0000-\u001f\u007f-\u009f]+$/

const PATTERN_MESSAGE =
  '$property must not contain “/”, “\\” or control characters, and must not be “.” or “..”'

/**
 * The caller's own id for something it creates. `null` clears it on a PATCH and
 * means "none" on a create. `onDuplicate` is the published sentence on a value
 * that is already in use, which steps answer differently.
 */
export function ApiOptionalExternalId(
  scope: string,
  onDuplicate = 'a value already in use is a **409**',
) {
  return applyDecorators(
    ApiProperty({
      type: String,
      required: false,
      nullable: true,
      minLength: 1,
      maxLength: MAX_EXTERNAL_ID_LENGTH,
      pattern: EXTERNAL_ID_PATTERN.source,
      description: `Your own id for this, if you want to use it instead of ours. Any text up to ${MAX_EXTERNAL_ID_LENGTH} characters, without \`/\`, \`\\\` or control characters, and not \`.\` or \`..\`. Surrounding whitespace is trimmed. Unique within ${scope}: ${onDuplicate}. Once set, it is accepted wherever our \`id\` is. Our \`id\` is matched first, so do not use one of our ids as your own. Never a kennitala or a name: it becomes part of the URL.`,
    }),
    Transform(({ value }) => normaliseProviderId(value)),
    IsOptional(),
    IsString(),
    MinLength(1),
    MaxLength(MAX_EXTERNAL_ID_LENGTH),
    Matches(EXTERNAL_ID_PATTERN, { message: PATTERN_MESSAGE }),
  )
}

/** The caller's own id on a response. Always present, `null` when none is set. */
export function ApiExternalId() {
  return ApiProperty({
    type: String,
    nullable: true,
    description: 'Your own id for this, or `null` when none was set.',
  })
}

/** A reference to an existing part of a scoring model, by either id. */
export function ApiScoringHandle(description: string) {
  return applyDecorators(
    ApiProperty({
      type: String,
      minLength: 1,
      maxLength: MAX_EXTERNAL_ID_LENGTH,
      pattern: EXTERNAL_ID_PATTERN.source,
      description: `${description} Our \`id\`, or your own \`externalId\`.`,
    }),
    Transform(({ value }) => normaliseProviderId(value)),
    IsString(),
    MinLength(1),
    MaxLength(MAX_EXTERNAL_ID_LENGTH),
    Matches(EXTERNAL_ID_PATTERN, { message: PATTERN_MESSAGE }),
  )
}
