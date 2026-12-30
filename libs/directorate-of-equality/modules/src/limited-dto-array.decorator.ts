import { Type, type TypeHelpOptions } from 'class-transformer'
import { IsObject } from 'class-validator'

import { applyDecorators, BadRequestException } from '@nestjs/common'
import type { ApiPropertyOptions } from '@nestjs/swagger'

import { ApiDtoArray, ApiOptionalDtoArray } from '@dmr.is/decorators'

type ClassConstructor<T = unknown> = new (...args: unknown[]) => T

/** The item type, with the length limit checked where the type is resolved. */
const limitedType = <T>(classRef: ClassConstructor<T>, maxItems: number) =>
  Type((options?: TypeHelpOptions) => {
    const value: unknown = options?.object?.[options.property]

    if (Array.isArray(value) && value.length > maxItems) {
      // An array, so the answer has the shape of any other validation failure.
      throw new BadRequestException([
        `${options?.property} must contain no more than ${maxItems} elements`,
      ])
    }

    return classRef
  })

/** `ApiDtoArray` with a maximum length, where each item is an object. */
export const ApiLimitedDtoArray = <T>(
  classRef: ClassConstructor<T>,
  maxItems: number,
  options?: ApiPropertyOptions,
) =>
  applyDecorators(
    ApiDtoArray(classRef, { ...options, maxItems } as ApiPropertyOptions),
    // After `ApiDtoArray`: the last `@Type` on a property is the one that counts.
    limitedType(classRef, maxItems),
    IsObject({ each: true }),
  )

/** The optional form of {@link ApiLimitedDtoArray}. */
export const ApiOptionalLimitedDtoArray = <T>(
  classRef: ClassConstructor<T>,
  maxItems: number,
  options?: ApiPropertyOptions,
) =>
  applyDecorators(
    ApiOptionalDtoArray(classRef, {
      ...options,
      maxItems,
    } as ApiPropertyOptions),
    limitedType(classRef, maxItems),
    IsObject({ each: true }),
  )
