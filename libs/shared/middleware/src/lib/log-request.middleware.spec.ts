import type { Request, Response } from 'express'

import type { Logger } from '@dmr.is/logging'

import { LogRequestMiddleware } from './log-request.middleware'

const MARKER = 'body-text-that-stays-out-of-the-log'

describe('LogRequestMiddleware', () => {
  const info = jest.fn()
  const next = jest.fn()
  const middleware = new LogRequestMiddleware({ info } as unknown as Logger)

  const send = (req: Partial<Request>) =>
    middleware.use(
      {
        method: 'POST',
        protocol: 'https',
        originalUrl: '/api/v1/reports?page=2',
        params: { id: '7' },
        query: { page: '2' },
        headers: {},
        ...req,
      } as Request,
      { statusCode: 200 } as Response,
      next,
    )

  // Matched whole, so a field added to the log line has to be added here too.
  const logLine = (contentLength: string | null) => [
    '[POST]: /api/v1/reports?page=2',
    {
      context: 'LoggingMiddleware',
      request: {
        method: 'POST',
        protocol: 'https',
        url: '/api/v1/reports?page=2',
        contentLength,
        params: { id: '7' },
        query: { page: '2' },
        timestamp: expect.any(String),
      },
      response: { statusCode: 200 },
    },
  ]

  beforeEach(() => {
    info.mockClear()
    next.mockClear()
  })

  it('logs the size of a JSON body and none of its keys or values', () => {
    send({
      headers: { 'content-length': '64' },
      body: { [`key-${MARKER}`]: { nested: [`value-${MARKER}`] } },
    })

    expect(info.mock.calls).toEqual([logLine('64')])
    expect(JSON.stringify(info.mock.calls)).not.toContain(MARKER)
    expect(next).toHaveBeenCalledWith()
  })

  it('logs the size of a binary body and none of its bytes', () => {
    const body = Buffer.from(MARKER)

    send({ headers: { 'content-length': '35' }, body })

    expect(info.mock.calls).toEqual([logLine('35')])
    expect(JSON.stringify(info.mock.calls)).not.toContain(
      body.toJSON().data.join(','),
    )
    expect(next).toHaveBeenCalledWith()
  })

  it('logs a null size when the request does not state one', () => {
    send({ body: { text: MARKER } })

    expect(info.mock.calls).toEqual([logLine(null)])
  })
})
