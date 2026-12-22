import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import { appRouter } from '#lg-web/lib/trpc/server/routers/_app'
import { createTRPCContext } from '#lg-web/lib/trpc/server/trpc'

const handler = async (req: Request) => {
  const response = await fetchRequestHandler({
    endpoint: '/api/trpc',
    req,
    router: appRouter,
    createContext: () => createTRPCContext(),
  })
  return response
}

export { handler as GET, handler as POST }
