import { cache } from 'react'

import { apiErrorMiddleware } from '@dmr.is/trpc/utils/errorHandler'

import { getServerClient } from '#src/lib/api/serverClient'

import { initTRPC, TRPCError } from '@trpc/server'

export const createTRPCContext = cache(async () => {
  try {
    return {
      api: await getServerClient(),
    }
  } catch (e) {
    if (e instanceof Error && e.message === 'No session found') {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: e.message })
    }
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    })
  }
})

const t = initTRPC.context<typeof createTRPCContext>().create({
  errorFormatter(opts) {
    const { shape, error } = opts
    const cause = error.cause as
      | { name?: string; details?: string[] }
      | undefined

    return {
      ...shape,
      message: shape.message,
      data: {
        ...shape.data,
        apiErrorName: cause?.name,
        validationErrors: cause?.details,
      },
    }
  },
})

export const createCallerFactory = t.createCallerFactory
export const router = t.router
export const mergeRouters = t.mergeRouters

export const publicProcedure = t.procedure.use(({ ctx, next }) => {
  return next({
    ctx: {
      ...ctx,
    },
  })
})

export const protectedProcedure = publicProcedure
  .use(({ ctx, next }) => {
    if (!ctx.api) {
      throw new TRPCError({ code: 'UNAUTHORIZED' })
    }
    return next({
      ctx: {
        ...ctx,
        api: ctx.api,
      },
    })
  })
  .use(apiErrorMiddleware)
