import { cleanupAllEditorOutputs } from '@dmr.is/regulations-tools/cleanupEditorOutput'

import { HTMLText, PlainText } from '../routes/types'
import { cleanupInWorker } from './cleanup-worker'

const makeInput = (text: string) => ({
  text: text as HTMLText,
  appendixes: [
    { title: ' Fylgiskjal  I ' as PlainText, text: '<p>b</p> ' as HTMLText },
  ],
  comments: '' as HTMLText,
})

const small = makeInput('<p> a  <b>b</b></p>')

describe('cleanupInWorker', () => {
  it('returns the same as cleanupAllEditorOutputs', async () => {
    await expect(cleanupInWorker(small)).resolves.toEqual(
      cleanupAllEditorOutputs(small),
    )
  })

  it('cleans up a large regulation within the time limit', async () => {
    const article =
      '<h3 class="article__title">1. gr. <em class="article__name">Heiti</em></h3>' +
      `<p>${'Ákvæði þessarar <strong>reglugerðar</strong> gilda. '.repeat(10)}</p>` +
      '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>'
    const text = article.repeat(Math.ceil((600 * 1024) / article.length))

    const result = await cleanupInWorker(makeInput(text))

    expect(result.text.match(/<h3/g)).toHaveLength(text.split('<h3').length - 1)
  }, 30_000)

  it('rejects past the time limit and still runs the next job', async () => {
    const late = cleanupInWorker(small, 1)
    const next = cleanupInWorker(small)

    await expect(late).rejects.toThrow('timed out')
    await expect(next).resolves.toEqual(cleanupAllEditorOutputs(small))
  })

  it('rejects when too many jobs are waiting, and recovers', async () => {
    const jobs = Array.from({ length: 11 }, () => cleanupInWorker(small, 1))
    const results = await Promise.allSettled(jobs)

    expect(String((results[10] as PromiseRejectedResult).reason)).toContain(
      'Too many',
    )
    await expect(cleanupInWorker(small)).resolves.toBeDefined()
  })
})
