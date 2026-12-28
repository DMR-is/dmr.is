import { NextResponse } from 'next/server'

import { getServerClient } from '#src/lib/api/serverClient'

import { TRPCError } from '@trpc/server'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const awaitedParams = await params
  try {
    const client = await getServerClient()
    // get id from param and version from query
    const { searchParams } = new URL(request.url)
    const id = awaitedParams.id
    const version = searchParams.get('version')

    const pdfBuffer = await client.getAdvertPdf({
      id,
      version: version ?? undefined,
    })

    return new NextResponse(pdfBuffer.stream(), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${id}.pdf"`,
      },
    })
  } catch (error) {
    if (error instanceof TRPCError && error.code === 'UNAUTHORIZED') {
      return new NextResponse('Unauthorized', { status: 401 })
    }
    // The client throws the API's response when it is not a success. It is a
    // node-fetch response, so `instanceof Response` does not recognise it
    if ((error as { status?: number } | null)?.status === 503) {
      return new NextResponse(
        'Ekki er hægt að sækja skjalið í augnablikinu. Reyndu aftur eftir smástund.',
        {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        },
      )
    }
    return new NextResponse('Error fetching PDF', { status: 500 })
  }
}
