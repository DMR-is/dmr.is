import { execFile } from 'child_process'
import { chmodSync, readdirSync } from 'fs'
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

import { getRegulation } from './Regulation'
import { makeDraftPdf, makePublishedPdf } from './RegulationPdf'

import { S3Client } from '@aws-sdk/client-s3'

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  execFile: jest.fn(),
}))
jest.mock('../utils/cleanup-process', () => ({
  cleanupInProcess: jest.fn(async (input) => input),
}))
jest.mock('./Regulation', () => ({
  fetchModifiedDate: jest.fn().mockResolvedValue('2020-01-01T08:00:00'),
  getRegulation: jest.fn(),
}))
jest.mock('@aws-sdk/client-s3', () => {
  const send = jest.fn()
  return {
    GetObjectCommand: jest.fn(),
    PutObjectCommand: jest.fn(),
    S3Client: jest.fn(() => ({ send })),
  }
})

const actualExecFile = jest.requireActual('child_process').execFile
const mockExecFile = execFile as unknown as jest.Mock
const mockSend = new S3Client({}).send as jest.Mock

/**
 * Stands in for pagedjs-cli. Like the real one, it starts a browser that leads
 * its own process group. The title of the regulation decides what happens next.
 */
const RENDERER = `#!${process.execPath}
const { spawn } = require('child_process')
const fs = require('fs')
const [htmlFile] = process.argv.slice(2)
const option = (name) => process.argv[process.argv.indexOf(name) + 1]
const html = fs.readFileSync(htmlFile, 'utf8')
const profile = option('--browserArgs').split(',').find((arg) => arg.includes('user-data-dir'))
fs.mkdirSync(profile.split('=')[1])
const browser = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', profile], { detached: true, stdio: 'ignore' })
fs.writeFileSync(option('--output'), '%PDF')
if (html.includes('hangs')) {
  fs.writeFileSync(__dirname + '/pids', process.pid + ' ' + browser.pid)
  setInterval(() => {}, 1000)
} else if (html.includes('fails')) {
  console.log('some output')
  console.error('some error')
  process.exit(3)
} else {
  const wait = setInterval(() => {
    if (html.includes('waits') && !fs.existsSync(__dirname + '/go')) return
    clearInterval(wait)
    process.kill(browser.pid)
    process.exit(0)
  }, 20)
}
`

const PDF_DIR = join(tmpdir(), 'regulations-pdf')
const draft = (title: string) => makeDraftPdf({ title, text: '<p>x</p>' })
const published = (name: string) =>
  makePublishedPdf(`${name}/current`, {
    name,
    date: 'current',
  } as Parameters<typeof makePublishedPdf>[1])

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

describe('rendering a PDF', () => {
  let dir: string
  let consoleError: jest.SpyInstance
  /** Milliseconds a render may take. The real limit is used when not set. */
  let deadline: number | undefined

  const renders = () =>
    mockExecFile.mock.calls.filter(([file]) => file === 'pagedjs-cli')
  const filesLeft = () =>
    readdirSync(PDF_DIR).filter((file) =>
      renders().some(([, [htmlFile]]) =>
        file.startsWith(htmlFile.split('/').pop().replace('.html', '')),
      ),
    )
  const until = async (condition: () => boolean) => {
    while (!condition()) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'renderer-'))
    await writeFile(join(dir, 'pagedjs-cli'), RENDERER)
    chmodSync(join(dir, 'pagedjs-cli'), 0o755)
    deadline = undefined
    mockExecFile.mockImplementation((file, args, options, callback) =>
      file === 'pagedjs-cli'
        ? actualExecFile(
            join(dir, file),
            args,
            { ...options, timeout: deadline ?? options.timeout },
            callback,
          )
        : actualExecFile(file, args, options, callback),
    )
    mockSend.mockRejectedValue({ name: 'NoSuchKey' })
    consoleError = jest.spyOn(console, 'error').mockImplementation()
  })

  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('answers with the PDF and removes its files', async () => {
    const { pdfContents } = await draft('works')

    expect(String(pdfContents)).toBe('%PDF')
    expect(filesLeft()).toEqual([])
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('logs the output of a render that fails, and removes its files', async () => {
    const { pdfContents } = await draft('fails')

    expect(pdfContents).toBe(false)
    expect(consoleError).toHaveBeenCalledWith(
      'pagedjs-cli failed',
      expect.objectContaining({
        code: 3,
        stdout: 'some output\n',
        stderr: 'some error\n',
      }),
    )
    expect(filesLeft()).toEqual([])
  })

  it('ends the renderer and its browser at the deadline', async () => {
    deadline = 1000
    const { pdfContents } = await draft('hangs')

    expect(pdfContents).toBe(false)
    const pids = (await readFile(join(dir, 'pids'), 'utf8')).split(' ')
    await until(() => !pids.some((pid) => isRunning(Number(pid))))
    expect(filesLeft()).toEqual([])
    expect(consoleError).toHaveBeenCalledWith(
      'pagedjs-cli failed',
      expect.objectContaining({ killed: true, signal: 'SIGKILL' }),
    )
  })

  it('gives pagedjs-cli time to reach its own limit first', async () => {
    await draft('works')

    const [, args, options] = renders()[0]
    const ownLimit = Number(args[args.indexOf('--timeout') + 1])
    expect(options.timeout).toBeGreaterThan(ownLimit)
  })

  it('renders two PDFs at a time, drafts and published together', async () => {
    jest.mocked(getRegulation).mockResolvedValue({
      regulation: { title: 'waits', text: '', appendixes: [] } as never,
    })
    const running = [published('0001-2020'), draft('waits')]
    await until(() => renders().length === 2)
    const waiting = draft('waits')

    // A stored PDF needs no render, so it is served meanwhile.
    mockSend.mockResolvedValue({
      Body: { transformToByteArray: async () => Buffer.from('stored') },
      LastModified: new Date('2100-01-01'),
    })
    const stored = await published('0002-2020')
    expect(String(stored.pdfContents)).toBe('stored')
    expect(renders()).toHaveLength(2)

    await writeFile(join(dir, 'go'), '')
    for (const { pdfContents } of await Promise.all([...running, waiting])) {
      expect(String(pdfContents)).toBe('%PDF')
    }
    expect(renders()).toHaveLength(3)
  })
})
