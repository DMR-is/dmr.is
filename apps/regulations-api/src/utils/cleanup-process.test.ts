import { cleanupAllEditorOutputs } from '@dmr.is/regulations-tools/cleanupEditorOutput'

import type { HTMLText, PlainText } from '../routes/types'
import { cleanupInProcess } from './cleanup-process'

const makeInput = (text: string) => ({
  text: text as HTMLText,
  appendixes: [
    { title: ' Fylgiskjal  I ' as PlainText, text: '<p>b</p> ' as HTMLText },
  ],
  comments: '' as HTMLText,
})

const small = makeInput('<p> a  <b>b</b></p>')

describe('cleanupInProcess', () => {
  it('returns the same as cleanupAllEditorOutputs', async () => {
    await expect(cleanupInProcess(small)).resolves.toEqual(
      cleanupAllEditorOutputs(small),
    )
  })

  it('cleans up a large regulation within the time limit', async () => {
    const article =
      '<h3 class="article__title">1. gr. <em class="article__name">Heiti</em></h3>' +
      `<p>${'Ákvæði þessarar <strong>reglugerðar</strong> gilda. '.repeat(10)}</p>` +
      '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>'
    const text = article.repeat(Math.ceil((600 * 1024) / article.length))

    const result = await cleanupInProcess(makeInput(text))

    expect(result.text.match(/<h3/g)).toHaveLength(text.split('<h3').length - 1)
  }, 30_000)

  it('rejects past the time limit and still runs the next job', async () => {
    const late = cleanupInProcess(small, { time: 1 })
    const next = cleanupInProcess(small)

    await expect(late).rejects.toThrow('timed out')
    await expect(next).resolves.toEqual(cleanupAllEditorOutputs(small))
  })

  it('passes on an error from the cleanup, and recovers', async () => {
    const invalid = { ...small, appendixes: null as never }
    const error: Error = await cleanupInProcess(invalid).catch((e) => e)
    expect(error.message).toBe('Regulation cleanup failed')
    expect(error.cause).toBeInstanceOf(Error)
    expect((error.cause as Error).stack).toContain('cleanupEditorOutput.js')
    await expect(cleanupInProcess(small)).resolves.toBeDefined()
  })

  it('passes on an error from starting the process, and recovers', async () => {
    const { execPath } = process
    process.execPath = '/does/not/exist'
    try {
      await expect(cleanupInProcess(small)).rejects.toMatchObject({
        cause: { code: 'ENOENT' },
      })
    } finally {
      process.execPath = execPath
    }
    await expect(cleanupInProcess(small)).resolves.toBeDefined()
  })

  it('keeps to its own memory limit', async () => {
    const nodeOptions = process.env.NODE_OPTIONS
    process.env.NODE_OPTIONS = '--max-old-space-size=4096'
    try {
      const large = makeInput('<p>a</p>'.repeat(50_000))
      await expect(cleanupInProcess(large, { memoryMb: 64 })).rejects.toThrow(
        'without a result',
      )
      await expect(cleanupInProcess(small)).resolves.toBeDefined()
    } finally {
      if (nodeOptions === undefined) {
        delete process.env.NODE_OPTIONS
      } else {
        process.env.NODE_OPTIONS = nodeOptions
      }
    }
  }, 30_000)

  it('rejects when too many jobs are waiting, and recovers', async () => {
    const jobs = Array.from({ length: 13 }, () =>
      cleanupInProcess(small, { time: 1 }),
    )
    const results = await Promise.allSettled(jobs)

    expect(String((results[12] as PromiseRejectedResult).reason)).toContain(
      'Too many',
    )
    await expect(cleanupInProcess(small)).resolves.toBeDefined()
  })
})
