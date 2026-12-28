import { exec } from 'child_process'
import { readFileSync, writeFileSync } from 'fs'

import { asDiv } from '@dmr.is/regulations-tools/_cleanup/serverDOM'

import { fetchModifiedDate, getRegulation } from './Regulation'
import { makeDraftPdf, makePublishedPdf } from './RegulationPdf'

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  exec: jest.fn(),
}))
jest.mock('./Regulation', () => ({
  fetchModifiedDate: jest.fn(),
  getRegulation: jest.fn(),
}))
jest.mock('@aws-sdk/client-s3', () => ({
  GetObjectCommand: jest.fn(),
  PutObjectCommand: jest.fn(),
  S3Client: jest.fn(() => ({
    send: jest.fn().mockRejectedValue({ name: 'NoSuchKey' }),
  })),
}))

const mockExec = exec as unknown as jest.Mock
const mockGetRegulation = getRegulation as jest.Mock
const mockFetchModifiedDate = fetchModifiedDate as jest.Mock

/** The HTML that a render hands to pagedjs-cli. */
let rendered = ''

const draft = async (fields: object) => {
  await makeDraftPdf({ title: 'Titill', text: '<p>Texti</p>', ...fields })
  return asDiv(rendered)
}

const published = async (fields: object) => {
  mockGetRegulation.mockResolvedValue({
    regulation: {
      name: '0001/2020',
      title: 'Titill',
      text: '<p>Texti</p>',
      appendixes: [],
      comments: '',
      publishedDate: '2020-01-01',
      history: [],
      pdfVersion: 'https://example.is/pdf/',
      ...fields,
    },
  })
  await makePublishedPdf('0001-2020/current', {
    name: '0001-2020',
    date: 'current',
  } as Parameters<typeof makePublishedPdf>[1])
  return asDiv(rendered)
}

describe('regulation PDF template', () => {
  beforeEach(() => {
    rendered = ''
    mockFetchModifiedDate.mockResolvedValue('2020-01-01T08:00:00')
    mockExec.mockImplementation((command: string, _options, callback) => {
      const input = /pagedjs-cli (\S+)/.exec(command)?.[1] ?? ''
      const output = /--output (\S+)/.exec(command)?.[1] ?? ''
      rendered = readFileSync(input, 'utf8')
      writeFileSync(output, '%PDF')
      callback(null, '', '')
    })
  })

  it('shows the ministry of a draft as text', async () => {
    const ministry = 'Umhverfis-, orku- & loftslagsráðuneytið <URN>'
    const div = await draft({ ministry })
    expect(div.querySelector('.signature p')?.textContent).toBe(`${ministry},`)
  })

  it('shows titles as text', async () => {
    const title = 'Mörk & magn & <10 tonn'
    const div = await draft({ title, appendixes: [{ title, text: 'x' }] })
    expect(div.querySelector('.regulation__title')?.textContent).toBe(title)
    expect(div.querySelector('.appendix__title')?.textContent).toBe(title)
  })

  it('links to the address of the PDF', async () => {
    const pdfVersion = 'https://example.is/"a"&b/pdf/'
    const link = (await published({ pdfVersion })).querySelector('.pdfurl')
    expect(link?.getAttribute('href')).toBe(pdfVersion)
    expect(link?.textContent).toBe(pdfVersion)
  })

  it('keeps only regulation markup in every part of the text', async () => {
    const html = '<p align="center" title="x">Texti</p>'
    const div = await published({
      text: html,
      appendixes: [{ title: 'Viðauki', text: html }],
      comments: html,
    })
    const paragraphs = [
      '.regulation__text > p',
      '.appendix__text > p',
      '.comments > p',
    ].map((selector) => div.querySelector(selector)?.outerHTML)
    expect(paragraphs).toEqual(Array(3).fill('<p align="center">Texti</p>'))
  })

  it('keeps the marks in diffed titles', async () => {
    const title = 'Reglugerð um <ins class="diffins" title="x">mörk</ins>'
    const div = await published({
      title,
      appendixes: [{ title, text: '<p>x</p>' }],
      showingDiff: { from: '2020-01-01', to: '2020-01-01' },
    })
    const mark = '<ins class="diffins">mörk</ins>'
    expect(div.querySelector('.regulation__title')?.innerHTML).toBe(
      `um ${mark}`,
    )
    expect(div.querySelector('.appendix__title')?.innerHTML).toBe(
      `Reglugerð um ${mark}`,
    )
  })

  it('declares a content security policy before any other content', async () => {
    await draft({})
    const policy =
      /<head>\s*<meta charset="utf-8">\s*<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(
        rendered,
      )?.[1]
    expect(policy?.split('; ')).toEqual(
      expect.arrayContaining([
        "frame-src 'none'",
        "connect-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ]),
    )
  })
})
