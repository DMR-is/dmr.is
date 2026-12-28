import { ServiceUnavailableException } from '@nestjs/common'

import { type Logger } from '@dmr.is/logging'

import {
  MAX_CONCURRENT_PDF_DOWNLOADS,
  MAX_QUEUED_PDF_DOWNLOADS,
  PdfDownloadGate,
} from './pdf-download-gate.service'

const pdf = Buffer.from('pdf')

const deferred = () => {
  let resolve!: (value: Buffer) => void
  const promise = new Promise<Buffer>((r) => (resolve = r))
  return { promise, resolve }
}

describe('PdfDownloadGate', () => {
  let gate: PdfDownloadGate

  beforeEach(() => {
    gate = new PdfDownloadGate({ warn: jest.fn() } as unknown as Logger)
  })

  it('shares one render between requests for the same publication', async () => {
    const { promise, resolve } = deferred()
    const render = jest.fn(() => promise)

    const downloads = [gate.run('a', render), gate.run('a', render)]
    resolve(pdf)

    await expect(Promise.all(downloads)).resolves.toEqual([pdf, pdf])
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('renders again after a failed render', async () => {
    const failed = jest.fn().mockRejectedValue(new Error('render failed'))
    await expect(gate.run('a', failed)).rejects.toThrow('render failed')

    await expect(gate.run('a', async () => pdf)).resolves.toBe(pdf)
  })

  it('gives the slot back after a failed render', async () => {
    const failed = jest.fn().mockRejectedValue(new Error('render failed'))
    for (let i = 0; i <= MAX_CONCURRENT_PDF_DOWNLOADS; i++) {
      await expect(gate.run(`publication-${i}`, failed)).rejects.toThrow(
        'render failed',
      )
    }
    expect(failed).toHaveBeenCalledTimes(MAX_CONCURRENT_PDF_DOWNLOADS + 1)
  })

  it('renders again for a request that comes after the shared render', async () => {
    const render = jest.fn(async () => pdf)
    await gate.run('a', render)
    await gate.run('a', render)

    expect(render).toHaveBeenCalledTimes(2)
  })

  it('answers 503 when the queue is full and works through the queue', async () => {
    const { promise, resolve } = deferred()
    const render = jest.fn(() => promise)
    const size = MAX_CONCURRENT_PDF_DOWNLOADS + MAX_QUEUED_PDF_DOWNLOADS

    const accepted = Array.from({ length: size }, (_, i) =>
      gate.run(`publication-${i}`, render),
    )
    await expect(gate.run('one-more', render)).rejects.toThrow(
      ServiceUnavailableException,
    )
    expect(render).toHaveBeenCalledTimes(MAX_CONCURRENT_PDF_DOWNLOADS)

    resolve(pdf)
    await expect(Promise.all(accepted)).resolves.toHaveLength(size)
  })
})
