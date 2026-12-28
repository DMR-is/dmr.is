import { createServer, type RequestListener, type Server } from 'http'
import type { AddressInfo } from 'net'

import type { RegName } from '@dmr.is/regulations-tools/types'

import {
  _copyFiles,
  _fileUrlsMapper,
  moveUrlsToFileServer,
} from './file-upload-urls'

import { S3Client } from '@aws-sdk/client-s3'

/**
 * Copies files between local servers and a stand-in for S3. The servers are on
 * this computer, so the tests pass in their own address check.
 */

const mockHosts = { fileServer: '', oldServer: '' }

jest.mock('../constants', () => ({
  AWS_BUCKET_NAME: 'test-bucket',
  AWS_REGION_NAME: 'eu-west-1',
  DRAFTS_FOLDER: 'admin-drafts',
  MEDIA_BUCKET_FOLDER: '',
  get FILE_SERVER() {
    return mockHosts.fileServer
  },
  get OLD_SERVER() {
    return mockHosts.oldServer
  },
}))

const regName = '0123/2004' as RegName
const MB = 1024 * 1024

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAACXBIWXMAAAPoAAAD6AG1e1Jr' +
    'AAAAEklEQVR4nGP4z8DQgA8zjAwFAJKHX8FJV0QtAAAAAElFTkSuQmCC',
  'base64',
)
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')
const WEBP = Buffer.from(
  'RIFF\x1a\x00\x00\x00WEBPVP8L\x0d\x00\x00\x00',
  'latin1',
)
const PDF = Buffer.from('%PDF-1.4\n%%EOF')
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

type StoredFile = { Key: string; ContentType?: string; Body: Buffer }

let stored: Array<StoredFile> = []
/** Resolves when a file is reported as copied. */
let copied: Promise<void>
let servers: Array<Server> = []

const serve = async (listener: RequestListener) => {
  const server = createServer(listener)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** A server that answers every request with the same file. */
const serveFile = (body: Buffer, contentType?: string) =>
  serve((_, res) => {
    contentType && res.setHeader('content-type', contentType)
    res.end(body)
  })

const copy = (urls: Array<string>, timeoutMs = 10_000) => {
  const options = { isAllowedAddress: () => true, timeoutMs }
  return _copyFiles(
    _fileUrlsMapper(urls, regName, true, options.isAllowedAddress),
    options,
  )
}

beforeEach(async () => {
  stored = []
  servers = []
  mockHosts.fileServer = 'https://files.example.is'
  mockHosts.oldServer = 'https://old.example.is'
  copied = new Promise((resolve) => {
    jest.spyOn(console, 'info').mockImplementation(() => resolve())
  })
  jest.spyOn(console, 'error').mockImplementation()
  jest
    .spyOn(S3Client.prototype, 'send')
    .mockImplementation(async (command: { input: unknown }) => {
      stored.push(command.input as StoredFile)
      return {}
    })
})

afterEach(() => {
  servers.forEach((server) => {
    server.closeAllConnections()
    server.close()
  })
})

// ---------------------------------------------------------------------------

describe('copying a file from another host', () => {
  it.each([
    ['PNG', PNG, 'image/png'],
    ['JPEG', JPEG, 'image/jpeg'],
    ['GIF', GIF, 'image/gif'],
    ['WebP', WEBP, 'image/webp'],
  ])('copies a %s with the type that the bytes have', async (_, body, type) => {
    const host = await serveFile(body, 'application/octet-stream')

    await copy([host + '/image'])

    expect(stored).toEqual([
      {
        Bucket: 'test-bucket',
        Key: `files/${regName}/${host.replace('http://', '')}/image`,
        ContentType: type,
        Body: body,
      },
    ])
  })

  it('copies images and no other files', async () => {
    const image = await serveFile(PNG, 'image/png')
    const document = await serveFile(PDF, 'application/pdf')

    await copy([document + '/a.pdf', image + '/a.png'])

    expect(stored.map((file) => file.ContentType)).toEqual(['image/png'])
  })

  it('follows a redirect to the image', async () => {
    const target = await serveFile(PNG)
    const host = await serve((_, res) => {
      res.writeHead(302, { location: target + '/moved.png' }).end()
    })

    await copy([host + '/image.png'])

    expect(stored).toHaveLength(1)
    expect(stored[0]?.Key).toContain('/image.png')
  })

  it('stops after a few redirects', async () => {
    let requests = 0
    const host = await serve((_, res) => {
      requests++
      res.writeHead(302, { location: '/again' }).end()
    })

    await copy([host + '/image.png'])

    expect(requests).toBe(6)
    expect(stored).toEqual([])
  })

  it('copies a file of exactly 50 MB and not one byte more', async () => {
    const image = (size: number) => Buffer.concat([PNG], size)
    const largest = await serveFile(image(50 * MB))
    const tooLarge = await serveFile(image(50 * MB + 1))

    await copy([largest + '/a.png', tooLarge + '/b.png'])

    expect(stored).toHaveLength(1)
    expect(stored[0]?.Key).toContain('/a.png')
    expect(stored[0]?.Body).toHaveLength(50 * MB)
  })

  it('gives up on a file that does not finish in time', async () => {
    let closed: () => void
    const connectionClosed = new Promise<void>((resolve) => (closed = resolve))
    const host = await serve((_, res) => {
      res.on('close', () => closed())
      res.write(PNG)
    })

    await copy([host + '/image.png'], 100)
    await connectionClosed

    expect(stored).toEqual([])
  })

  it('does not store a file that is cut short', async () => {
    const host = await serve((_, res) => {
      res.setHeader('content-length', PNG.length + 100)
      res.write(PNG, () => res.destroy())
    })

    await copy([host + '/image.png'], 500)

    expect(stored).toEqual([])
  })
})

describe('when connections are reset', () => {
  it('copies the files that come after', async () => {
    const host = await serve((req, res) => {
      if (req.url === '/a.png') {
        res.end(PNG)
        return
      }
      res.setHeader('content-length', PNG.length + 100)
      res.write(PNG, () => setTimeout(() => req.socket.resetAndDestroy(), 20))
    })

    await copy(
      [1, 2, 3].map((i) => `${host}/reset-${i}.png`),
      300,
    )
    await copy([host + '/a.png'])

    expect(stored).toHaveLength(1)
    expect(stored[0]?.Key).toContain('/a.png')
  })
})

describe('copying a file from our own hosts', () => {
  it.each([
    ['image', PNG, 'image/png'],
    ['SVG', SVG, 'image/svg+xml'],
    ['PDF', PDF, 'application/pdf'],
    [
      'Word document',
      Buffer.from('d0cf11e0a1b11ae1', 'hex'),
      'application/msword',
    ],
  ])('copies a draft upload: %s', async (_, body, type) => {
    mockHosts.fileServer = await serveFile(body, type)

    await copy([mockHosts.fileServer + '/admin-drafts/some-draft/files/a'])

    expect(stored).toEqual([
      {
        Bucket: 'test-bucket',
        Key: `files/${regName}/files/a`,
        ContentType: type,
        Body: body,
      },
    ])
  })

  it('copies a document from the old site', async () => {
    mockHosts.oldServer = await serveFile(PDF, 'application/pdf')

    await copy(['/media/a.pdf'])

    expect(stored.map((file) => file.ContentType)).toEqual(['application/pdf'])
  })

  it('takes the type from the bytes when the server names none', async () => {
    mockHosts.oldServer = await serveFile(SVG)

    await copy(['/media/a.svg'])

    expect(stored.map((file) => file.ContentType)).toEqual(['image/svg+xml'])
  })
})

describe('copying many files', () => {
  it('copies three at a time, and all of them', async () => {
    let open = 0
    let mostOpen = 0
    const host = await serve((_, res) => {
      open++
      mostOpen = Math.max(mostOpen, open)
      setTimeout(() => {
        open--
        res.end(PNG)
      }, 20)
    })

    await copy(Array.from({ length: 10 }, (_, i) => `${host}/${i}.png`))

    expect(mostOpen).toBe(3)
    expect(stored).toHaveLength(10)
  })

  it('copies files from our own hosts while other hosts are slow', async () => {
    const slow = await serve(() => undefined)
    mockHosts.oldServer = await serveFile(PDF, 'application/pdf')

    const slowCopies = copy(
      Array.from({ length: 5 }, (_, i) => `${slow}/${i}.png`),
      500,
    )
    await copy(['/media/a.pdf'])

    expect(stored).toHaveLength(1)
    await slowCopies
  })

  it('copies the rest when one file is missing', async () => {
    const host = await serve((req, res) => {
      res.statusCode = req.url === '/missing.png' ? 404 : 200
      res.end(PNG)
    })

    await copy([host + '/missing.png', host + '/a.png'])

    expect(stored).toHaveLength(1)
  })

  it('returns the new addresses before the files are copied', async () => {
    const host = await serveFile(PNG)

    const mapping = moveUrlsToFileServer([host + '/a.png'], regName, {
      isAllowedAddress: () => true,
      timeoutMs: 10_000,
    })

    expect(stored).toEqual([])
    expect(mapping).toEqual([
      {
        oldUrl: host + '/a.png',
        newUrl: `https://files.example.is/files/${regName}/${host.replace('http://', '')}/a.png`,
      },
    ])
    await copied
    expect(stored).toHaveLength(1)
  })
})
