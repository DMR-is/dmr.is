import { mkdir, rm, stat, truncate, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common'

import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { ImportUploadService } from './import-upload.service'
import { ImportUploadBoundary } from './import-upload.service.interface'

// `readFile` is wrapped (not stubbed) so a test can assert that an oversized
// file is rejected from its `stat` alone, without ever being read into memory.
jest.mock('fs/promises', () => {
  const actual = jest.requireActual('fs/promises')

  return {
    ...actual,
    readFile: jest.fn((...args: Array<unknown>) => actual.readFile(...args)),
  }
})

const BUCKET = 'test-doe-imports'
const ONE_MB = 1024 * 1024
const MAX_UPLOAD_BYTES = ONE_MB * 20

// doe-imports/<boundary>/<uuid>.xlsx
const ADMIN_KEY = 'doe-imports/admin/11111111-2222-3333-4444-555555555555.xlsx'
// doe-imports/application/<companyId>/<uuid>.xlsx
const COMPANY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const APP_KEY = `doe-imports/application/${COMPANY}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.xlsx`

/** Mirrors the staging dir and key flattening in ImportUploadService. */
const { readFile: mockReadFile } = jest.requireMock('fs/promises') as {
  readFile: jest.Mock
}

const LOCAL_UPLOAD_DIR = join(tmpdir(), 'doe-import-uploads')
const localPathFor = (key: string) =>
  join(LOCAL_UPLOAD_DIR, key.replace(/\//g, '_'))

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

/** The shape getObjectBuffer returns when @LogAndHandle caught an HttpException. */
const awsError = (code: number, message: string) =>
  ResultWrapper.err<Buffer, { code: number; message: string }>({
    code,
    message,
  })

/** A buffer of a given logical size without actually allocating it. */
const bufferOfSize = (length: number) => ({ length }) as unknown as Buffer

describe('ImportUploadService', () => {
  let aws: jest.Mocked<
    Pick<IAWSService, 'getPresignedUrl' | 'getObjectBuffer' | 'deleteObject'>
  >
  let service: ImportUploadService

  beforeAll(() => {
    process.env.AWS_SALARY_ANALYSIS_FILES_BUCKET = BUCKET
  })

  afterAll(() => {
    delete process.env.AWS_SALARY_ANALYSIS_FILES_BUCKET
  })

  beforeEach(() => {
    jest.clearAllMocks()
    aws = {
      getPresignedUrl: jest.fn(),
      getObjectBuffer: jest.fn(),
      deleteObject: jest.fn(),
    }
    service = new ImportUploadService(
      mockLogger as never,
      aws as unknown as IAWSService,
    )
  })

  describe('createUpload', () => {
    it('returns a presigned url and a boundary-namespaced key', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )

      const res = await service.createUpload(ImportUploadBoundary.ADMIN)

      expect(res.url).toBe('https://s3/presigned')
      expect(res.key).toMatch(
        /^doe-imports\/admin\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.xlsx$/,
      )
    })

    it('namespaces the key per boundary', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )

      const res = await service.createUpload(ImportUploadBoundary.APPLICATION, {
        scope: COMPANY,
      })

      expect(res.key).toMatch(
        new RegExp(`^doe-imports/application/${COMPANY}/[0-9a-f-]{36}\\.xlsx$`),
      )
    })

    it('defaults to xlsx, so the import path is unaffected by the extension option', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )

      const res = await service.createUpload(ImportUploadBoundary.ADMIN, {})

      expect(res.key.endsWith('.xlsx')).toBe(true)
    })

    it('stages a mail attachment under its own boundary and extension', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )

      const res = await service.createUpload(
        ImportUploadBoundary.MAIL_ATTACHMENT,
        { extension: 'PDF' },
      )

      // Case-insensitive, and a leading dot is tolerated — the caller passes
      // whatever it split off a file name.
      expect(res.key).toMatch(
        /^doe-imports\/mail-attachment\/[0-9a-f-]{36}\.pdf$/,
      )
    })

    it.each([['html'], ['svg'], ['exe'], ['']])(
      'refuses to stage a .%s mail attachment',
      async (extension) => {
        // These objects are handed to recipients outside the Directorate. An
        // attachment the receiving mail client will run is not something an
        // admin should be able to introduce by naming a file.
        await expect(
          service.createUpload(ImportUploadBoundary.MAIL_ATTACHMENT, {
            extension,
          }),
        ).rejects.toBeInstanceOf(BadRequestException)
      },
    )

    describe('equality plan (scoped to its report)', () => {
      const REPORT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      const OTHER_REPORT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

      beforeEach(() => {
        aws.getPresignedUrl.mockResolvedValue(
          ResultWrapper.ok({ url: 'https://s3/presigned' }),
        )
        aws.getObjectBuffer.mockResolvedValue(
          ResultWrapper.ok(bufferOfSize(10)),
        )
      })

      it('mints a PDF key under the report and reads it back', async () => {
        const { key } = await service.createUpload(
          ImportUploadBoundary.EQUALITY_PLAN,
          { extension: 'pdf', scope: REPORT },
        )

        expect(key).toMatch(
          new RegExp(
            `^doe-imports/equality-plan/${REPORT}/[0-9a-f-]{36}\\.pdf$`,
          ),
        )
        expect(() =>
          service.assertKeyWithinBoundary(
            key,
            ImportUploadBoundary.EQUALITY_PLAN,
            REPORT,
          ),
        ).not.toThrow()
        await expect(
          service.fetchObject(key, ImportUploadBoundary.EQUALITY_PLAN),
        ).resolves.toBeDefined()
      })

      it('refuses a key minted for another report, before touching S3', async () => {
        const { key } = await service.createUpload(
          ImportUploadBoundary.EQUALITY_PLAN,
          { extension: 'pdf', scope: OTHER_REPORT },
        )

        expect(() =>
          service.assertKeyWithinBoundary(
            key,
            ImportUploadBoundary.EQUALITY_PLAN,
            REPORT,
          ),
        ).toThrow(BadRequestException)
        expect(aws.getObjectBuffer).not.toHaveBeenCalled()
      })

      it.each([
        [
          'unscoped',
          'doe-imports/equality-plan/11111111-1111-4111-8111-111111111111.pdf',
        ],
        [
          'fylgiskjal',
          `doe-imports/equality-attachment/${REPORT}/11111111-1111-4111-8111-111111111111.pdf`,
        ],
        [
          'nested scope',
          `doe-imports/equality-plan/${REPORT}/${REPORT}/11111111-1111-4111-8111-111111111111.pdf`,
        ],
      ])('refuses a %s key as a plan key', (_label, key) => {
        expect(() =>
          service.assertKeyWithinBoundary(
            key,
            ImportUploadBoundary.EQUALITY_PLAN,
            REPORT,
          ),
        ).toThrow(BadRequestException)
      })

      it('stages PDF only', async () => {
        await expect(
          service.createUpload(ImportUploadBoundary.EQUALITY_PLAN, {
            extension: 'docx',
            scope: REPORT,
          }),
        ).rejects.toBeInstanceOf(BadRequestException)
      })

      it('requires a UUID scope, and refuses one on an unscoped boundary', async () => {
        await expect(
          service.createUpload(ImportUploadBoundary.EQUALITY_PLAN, {
            extension: 'pdf',
          }),
        ).rejects.toThrow('requires a key scope')
        await expect(
          service.createUpload(ImportUploadBoundary.EQUALITY_PLAN, {
            extension: 'pdf',
            scope: '../admin',
          }),
        ).rejects.toThrow('lowercase UUID')
        await expect(
          service.createUpload(ImportUploadBoundary.EQUALITY_ATTACHMENT, {
            extension: 'pdf',
            scope: REPORT,
          }),
        ).rejects.toThrow('does not take a key scope')
      })

      it('logs a hash of the key, never the key', async () => {
        const { key } = await service.createUpload(
          ImportUploadBoundary.EQUALITY_PLAN,
          { extension: 'pdf', scope: REPORT },
        )

        expect(JSON.stringify(mockLogger.debug.mock.calls)).not.toContain(key)
      })
    })

    it('does not let the mail-attachment extensions leak into the import boundaries', async () => {
      // The allow-list is per boundary for this reason: widening it
      // globally would have retired the import path's own extension check,
      // which is what proves an admin import key was minted by this service.
      await expect(
        service.createUpload(ImportUploadBoundary.ADMIN, { extension: 'pdf' }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('presigns against the DOE imports bucket with the generated key', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )

      const res = await service.createUpload(ImportUploadBoundary.ADMIN)

      expect(aws.getPresignedUrl).toHaveBeenCalledWith(res.key, BUCKET)
    })

    it('produces a key that passes its own boundary validation (round-trip)', async () => {
      aws.getPresignedUrl.mockResolvedValue(
        ResultWrapper.ok({ url: 'https://s3/presigned' }),
      )
      aws.getObjectBuffer.mockResolvedValue(ResultWrapper.ok(bufferOfSize(10)))

      const { key } = await service.createUpload(ImportUploadBoundary.ADMIN)

      await expect(
        service.fetchWorkbook(key, ImportUploadBoundary.ADMIN),
      ).resolves.toBeDefined()
    })
  })

  describe('fetchWorkbook', () => {
    it('fetches the object from the DOE imports bucket for a valid key', async () => {
      const buffer = bufferOfSize(1234)
      aws.getObjectBuffer.mockResolvedValue(ResultWrapper.ok(buffer))

      const result = await service.fetchWorkbook(
        ADMIN_KEY,
        ImportUploadBoundary.ADMIN,
      )

      expect(result).toBe(buffer)
      expect(aws.getObjectBuffer).toHaveBeenCalledWith(ADMIN_KEY, BUCKET, {
        maxBytes: MAX_UPLOAD_BYTES,
      })
    })

    it('accepts an application key on the application boundary', async () => {
      aws.getObjectBuffer.mockResolvedValue(ResultWrapper.ok(bufferOfSize(1)))

      await expect(
        service.fetchWorkbook(APP_KEY, ImportUploadBoundary.APPLICATION),
      ).resolves.toBeDefined()
    })

    it('rejects a key from another boundary without touching S3', async () => {
      // An admin-namespaced key presented to the application boundary.
      await expect(
        service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.APPLICATION),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(aws.getObjectBuffer).not.toHaveBeenCalled()
    })

    it.each([
      ['no prefix', '11111111-2222-3333-4444-555555555555.xlsx'],
      ['wrong prefix', 'other/admin/11111111-2222-3333-4444-555555555555.xlsx'],
      ['path traversal', 'doe-imports/admin/../../etc/passwd'],
      ['not a uuid', 'doe-imports/admin/not-a-uuid.xlsx'],
      [
        'wrong extension',
        'doe-imports/admin/11111111-2222-3333-4444-555555555555.csv',
      ],
      [
        'trailing segment',
        'doe-imports/admin/11111111-2222-3333-4444-555555555555.xlsx/x',
      ],
    ])(
      'rejects a malformed key (%s) without touching S3',
      async (_label, key) => {
        await expect(
          service.fetchWorkbook(key, ImportUploadBoundary.ADMIN),
        ).rejects.toBeInstanceOf(BadRequestException)

        expect(aws.getObjectBuffer).not.toHaveBeenCalled()
      },
    )

    it('rejects a workbook over the 20MB cap', async () => {
      aws.getObjectBuffer.mockResolvedValue(
        ResultWrapper.ok(bufferOfSize(MAX_UPLOAD_BYTES + 1)),
      )

      await expect(
        service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN),
      ).rejects.toBeInstanceOf(PayloadTooLargeException)
    })

    it('accepts a workbook exactly at the 20MB cap', async () => {
      aws.getObjectBuffer.mockResolvedValue(
        ResultWrapper.ok(bufferOfSize(MAX_UPLOAD_BYTES)),
      )

      await expect(
        service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN),
      ).resolves.toBeDefined()
    })

    it('deletes the object when the download is rejected as too large', async () => {
      // A 413 out of getObjectBuffer arrives via ResultWrapper.unwrap as a bare
      // HttpException, not a PayloadTooLargeException.
      aws.getObjectBuffer.mockResolvedValue(
        awsError(413, 'Object exceeds the maximum allowed size of 20MB'),
      )
      aws.deleteObject.mockResolvedValue(ResultWrapper.ok())

      let thrown: unknown
      try {
        await service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN)
      } catch (error) {
        thrown = error
      }

      // The caller still sees the original 413 …
      expect(thrown).toBeInstanceOf(HttpException)
      expect((thrown as HttpException).getStatus()).toBe(413)
      // … and the object it refused is gone, so it cannot be used to park data.
      expect(aws.deleteObject).toHaveBeenCalledWith(ADMIN_KEY, BUCKET)
    })

    it('leaves the object in place when the download fails for any other reason', async () => {
      // A transient S3 failure must not destroy the caller's upload.
      aws.getObjectBuffer.mockResolvedValue(awsError(500, 'S3 is having a day'))

      await expect(
        service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN),
      ).rejects.toBeInstanceOf(HttpException)

      expect(aws.deleteObject).not.toHaveBeenCalled()
    })

    it('never deletes on the invalid-key path (arbitrary-object DELETE guard)', async () => {
      // A client-supplied key must never become an arbitrary DELETE in the
      // imports bucket. `cleanup` now validates too (see below), so this is
      // one of two independent guards rather than the only one — keep both.
      await expect(
        service.fetchWorkbook(
          'doe-imports/admin/../../etc/passwd',
          ImportUploadBoundary.ADMIN,
        ),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(aws.deleteObject).not.toHaveBeenCalled()
    })
  })

  describe('cleanup', () => {
    it('deletes the staged object from the DOE imports bucket', async () => {
      aws.deleteObject.mockResolvedValue(ResultWrapper.ok())

      await service.cleanupAfter(ADMIN_KEY, ImportUploadBoundary.ADMIN)

      expect(aws.deleteObject).toHaveBeenCalledWith(ADMIN_KEY, BUCKET)
    })

    /**
     * The controllers reach `cleanup` from `catch`/`finally` blocks that are
     * now entered on the invalid-key path too, because the download moved
     * inside the gated service call. Without this check a malformed key would
     * travel from the request body straight to `deleteObject`.
     */
    it('refuses a key outside the boundary prefix instead of deleting it', async () => {
      await service.cleanupAfter(
        'doe-imports/admin/../../etc/passwd',
        ImportUploadBoundary.ADMIN,
      )

      expect(aws.deleteObject).not.toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalled()
    })

    /** Cross-boundary too: an admin route may not delete an application upload. */
    it('refuses a well-formed key from a different boundary', async () => {
      await service.cleanupAfter(APP_KEY, ImportUploadBoundary.ADMIN)

      expect(aws.deleteObject).not.toHaveBeenCalled()
    })

    /**
     * It runs while another error is in flight, so a throw here would replace
     * the error the client is owed.
     */
    it('does not throw on a refused key', async () => {
      await expect(
        service.cleanupAfter('nope', ImportUploadBoundary.ADMIN),
      ).resolves.toBeUndefined()
    })

    /**
     * Terminal-vs-transient, one case per branch.
     *
     * This is the rule five controllers got wrong with a bare `finally` and the
     * sixth got half-right by exempting `ServiceUnavailableException` alone. It
     * is written as an allow-list of *deletes* so an unrecognised failure keeps
     * the caller's upload; each case below is mutation-checked rather than
     * assumed to discriminate.
     */
    describe('terminal vs transient', () => {
      beforeEach(() => aws.deleteObject.mockResolvedValue(ResultWrapper.ok()))

      it('deletes on success', async () => {
        await service.cleanupAfter(ADMIN_KEY, ImportUploadBoundary.ADMIN)
        expect(aws.deleteObject).toHaveBeenCalled()
      })

      it('deletes on 413 — an oversized upload can never become importable', async () => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new PayloadTooLargeException('too big'),
        )
        expect(aws.deleteObject).toHaveBeenCalled()
      })

      it('deletes on 400 — an unreadable workbook is terminal for this key', async () => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new BadRequestException('unreadable'),
        )
        expect(aws.deleteObject).toHaveBeenCalled()
      })

      /** The shed the 503 tells the caller to retry with. */
      it('keeps on 503', async () => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new ServiceUnavailableException('busy'),
        )
        expect(aws.deleteObject).not.toHaveBeenCalled()
      })

      /**
       * The half that was invisible. A transient S3 failure arrives from
       * `ResultWrapper.unwrap` as a plain `HttpException`, not a 503, so the
       * old "exempt ServiceUnavailableException" rule deleted the upload.
       */
      it('keeps on a non-503 5xx', async () => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new HttpException('S3 unavailable', HttpStatus.INTERNAL_SERVER_ERROR),
        )
        expect(aws.deleteObject).not.toHaveBeenCalled()
      })

      /** A bare Error is a 500 — "we do not know", the worst moment to delete. */
      it('keeps on a non-HTTP error', async () => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new Error('parser blew up'),
        )
        expect(aws.deleteObject).not.toHaveBeenCalled()
      })

      /**
       * The property that makes the allow-list an allow-list.
       *
       * `TERMINAL_STATUSES` is written as a set of *deletes* precisely so a
       * status nobody has considered yet keeps the caller's upload, and the
       * comment there names 429 and 403 as the cases that must land outside
       * it. Nothing enforced that: adding `TOO_MANY_REQUESTS` to the set left
       * the whole suite green. These two are what turn the stated principle
       * into something a maintainer can trip over — which matters, because
       * "the rule was written down and nothing checked it" is exactly how the
       * bug these tests exist for got in.
       */
      it.each([
        [
          '429, retryable and not raised here yet',
          HttpStatus.TOO_MANY_REQUESTS,
        ],
        [
          '403, an authorization failure is not the upload being bad',
          HttpStatus.FORBIDDEN,
        ],
      ])('keeps the upload on %s', async (_label, status) => {
        await service.cleanupAfter(
          ADMIN_KEY,
          ImportUploadBoundary.ADMIN,
          new HttpException('nope', status),
        )
        expect(aws.deleteObject).not.toHaveBeenCalled()
      })

      /**
       * The two guards have to interact, and nothing else pins that they do.
       *
       * An invalid key produces a 400, which the predicate treats as terminal —
       * so the *only* thing standing between a caller-supplied key and
       * `deleteObject` is the pattern re-check inside the delete path. If a
       * future reader decides that re-check is redundant because every caller
       * validates first, this is the test that stops them.
       */
      it('reaches the delete path on an invalid-key 400 and is refused there', async () => {
        await service.cleanupAfter(
          'doe-imports/admin/../../etc/passwd',
          ImportUploadBoundary.ADMIN,
          new BadRequestException('Invalid import upload key'),
        )

        expect(aws.deleteObject).not.toHaveBeenCalled()
        expect(mockLogger.warn).toHaveBeenCalled()
      })
    })

    it('swallows delete failures (best-effort) and logs a warning', async () => {
      aws.deleteObject.mockRejectedValue(new Error('S3 down'))

      await expect(
        service.cleanupAfter(ADMIN_KEY, ImportUploadBoundary.ADMIN),
      ).resolves.toBeUndefined()
      expect(mockLogger.warn).toHaveBeenCalled()
    })
  })

  // With no bucket configured the service bypasses S3 and stages uploads on
  // disk. These tests round-trip through a real temp dir.
  describe('local mode (no bucket configured)', () => {
    beforeEach(() => {
      delete process.env.AWS_SALARY_ANALYSIS_FILES_BUCKET
    })

    afterEach(() => {
      process.env.AWS_SALARY_ANALYSIS_FILES_BUCKET = BUCKET
    })

    it('createUpload returns a local API url and never touches S3', async () => {
      const res = await service.createUpload(ImportUploadBoundary.ADMIN)

      expect(res.url).toContain('/api/v1/imports/local?key=')
      expect(res.url).toContain(encodeURIComponent(res.key))
      expect(aws.getPresignedUrl).not.toHaveBeenCalled()
    })

    it('round-trips a stored workbook through fetchWorkbook without S3', async () => {
      const { key } = await service.createUpload(ImportUploadBoundary.ADMIN)
      const data = Buffer.from('workbook-bytes')

      await service.storeLocalUpload(key, data)
      const fetched = await service.fetchWorkbook(
        key,
        ImportUploadBoundary.ADMIN,
      )

      expect(fetched.equals(data)).toBe(true)
      expect(aws.getObjectBuffer).not.toHaveBeenCalled()

      await service.cleanupAfter(key, ImportUploadBoundary.ADMIN)
      await expect(
        service.fetchWorkbook(key, ImportUploadBoundary.ADMIN),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('storeLocalUpload rejects a malformed key', async () => {
      await expect(
        service.storeLocalUpload('not-a-valid-key', Buffer.from('x')),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('storeLocalUpload rejects a workbook over the 20MB cap', async () => {
      await expect(
        service.storeLocalUpload(ADMIN_KEY, bufferOfSize(MAX_UPLOAD_BYTES + 1)),
      ).rejects.toBeInstanceOf(PayloadTooLargeException)
    })

    it('fetchWorkbook rejects an oversized file already on disk', async () => {
      const path = localPathFor(ADMIN_KEY)
      await mkdir(LOCAL_UPLOAD_DIR, { recursive: true })
      // Sparse: stat() reports the full length without writing 20MB, so this
      // only passes if the size is checked before the file is read.
      await writeFile(path, '')
      await truncate(path, MAX_UPLOAD_BYTES + 1)

      try {
        await expect(
          service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN),
        ).rejects.toBeInstanceOf(PayloadTooLargeException)
        // Rejected from stat() alone — the point is that the bytes are never
        // pulled into memory, which the post-download backstop cannot give us.
        expect(mockReadFile).not.toHaveBeenCalled()
      } finally {
        await rm(path, { force: true })
      }
    })

    it('removes an oversized staged file after rejecting it', async () => {
      const path = localPathFor(ADMIN_KEY)
      await mkdir(LOCAL_UPLOAD_DIR, { recursive: true })
      await writeFile(path, '')
      await truncate(path, MAX_UPLOAD_BYTES + 1)

      try {
        await expect(
          service.fetchWorkbook(ADMIN_KEY, ImportUploadBoundary.ADMIN),
        ).rejects.toBeInstanceOf(PayloadTooLargeException)

        await expect(stat(path)).rejects.toThrow()
      } finally {
        await rm(path, { force: true })
      }
    })
  })

  it('storeLocalUpload is disabled when a bucket is configured', async () => {
    await expect(
      service.storeLocalUpload(ADMIN_KEY, Buffer.from('x')),
    ).rejects.toBeInstanceOf(BadRequestException)
  })
})
