import { ServiceUnavailableException } from '@nestjs/common'

import { type Logger } from '@dmr.is/logging'

import { ApplicationPdfGate } from './application-pdf-gate.service'

const pdf = Buffer.from('pdf')

const deferred = () => {
  let resolve!: (value: Buffer) => void
  const promise = new Promise<Buffer>((r) => (resolve = r))
  return { promise, resolve }
}

describe('ApplicationPdfGate', () => {
  let gate: ApplicationPdfGate

  beforeEach(() => {
    gate = new ApplicationPdfGate({ warn: jest.fn() } as unknown as Logger)
  })

  it('runs 2 renders, lets 10 wait and answers 503 to the next one', async () => {
    const { promise, resolve } = deferred()
    const render = jest.fn(() => promise)

    const accepted = Array.from({ length: 12 }, () => gate.run(render))
    await expect(gate.run(render)).rejects.toThrow(ServiceUnavailableException)
    expect(render).toHaveBeenCalledTimes(2)

    resolve(pdf)
    await expect(Promise.all(accepted)).resolves.toHaveLength(12)
    expect(render).toHaveBeenCalledTimes(12)
  })

  it('gives the place back after a failed render', async () => {
    const failed = jest.fn().mockRejectedValue(new Error('render failed'))
    for (let i = 0; i < 3; i++) {
      await expect(gate.run(failed)).rejects.toThrow('render failed')
    }

    await expect(gate.run(async () => pdf)).resolves.toBe(pdf)
  })
})
