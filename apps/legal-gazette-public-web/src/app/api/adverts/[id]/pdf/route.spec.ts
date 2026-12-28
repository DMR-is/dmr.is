/** @jest-environment node */
import { getServerClient } from '#src/lib/api/serverClient'

import { GET } from './route'

jest.mock('#src/lib/api/serverClient', () => ({ getServerClient: jest.fn() }))

describe('GET /api/adverts/:id/pdf', () => {
  const download = (error: unknown) => {
    jest.mocked(getServerClient).mockResolvedValue({
      getAdvertPdf: jest.fn().mockRejectedValue(error),
    } as never)
    return GET(new Request('http://localhost/api/adverts/1/pdf'), {
      params: Promise.resolve({ id: '1' }),
    })
  }

  it('asks the visitor to try again when the API answers 503', async () => {
    // Not a global `Response`, like the one the API client throws
    const response = await download({ status: 503, json: jest.fn() })

    expect(response.status).toBe(503)
    await expect(response.text()).resolves.toContain('Reyndu aftur')
  })

  it('answers 500 for other errors', async () => {
    expect((await download({ status: 404, json: jest.fn() })).status).toBe(500)
    expect((await download(new Error('fetch failed'))).status).toBe(500)
  })
})
