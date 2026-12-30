/* eslint-disable no-console */
import fetch, { FetchError, type Response } from 'node-fetch'
import type { Readable } from 'stream'

import { RegName, URLString } from '@dmr.is/regulations-tools/types'

import {
  AWS_BUCKET_NAME,
  DRAFTS_FOLDER,
  FILE_SERVER,
  MEDIA_BUCKET_FOLDER,
  OLD_SERVER,
} from '../constants'
import { detectContentType, getS3Client, MAX_FILE_SIZE } from './file-upload'
import {
  type AddressCheck,
  isAllowedHost,
  isPublicAddress,
  makeCheckedAgent,
} from './public-address'

import { PutObjectCommand } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'

const QUERY_REPLACEMENT = '__q__'

// ---------------------------------------------------------------------------

const MAX_REDIRECTS = 5

/** How long the copy of one file may take, from the first request until it is
 * stored. The wait for its turn is not counted. */
const COPY_TIMEOUT_MS = 60_000

/** For our own hosts, and as many for all other hosts together. Files from other
 * hosts are held in memory while they are copied. */
const MAX_COPIES_AT_ONCE = 3

/** The file types that are copied from other hosts than our own. */
const IMAGE_TYPES = [
  'image/png',
  // An animated PNG
  'image/apng',
  'image/jpeg',
  'image/gif',
  'image/webp',
]

/** Enough to recognise the types above. */
const TYPE_DETECTION_BYTES = 64 * 1024

type CopyOptions = {
  isAllowedAddress: AddressCheck
  timeoutMs: number
}

const DEFAULT_OPTIONS: CopyOptions = {
  isAllowedAddress: isPublicAddress,
  timeoutMs: COPY_TIMEOUT_MS,
}

// ---------------------------------------------------------------------------

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

const logNotCopied = (url: string, reason: string) =>
  console.error('⚠️  File not copied', { host: hostOf(url), reason })

// ---------------------------------------------------------------------------

const draftsFolderRe = new RegExp('^/' + DRAFTS_FOLDER + '/(?:[^/]+/)?', 'i')

const _makeFileKey = (
  urlStr: string,
  regName: RegName,
  /** Skip logging errors */
  silent?: boolean,
): string | undefined => {
  try {
    const { host, pathname } = new URL(
      // squash queryString into the URL's path
      urlStr.replace(/\?/g, QUERY_REPLACEMENT),
    )
    const isOnFileServer = FILE_SERVER.endsWith('//' + host)
    if (isOnFileServer && !draftsFolderRe.test(pathname)) {
      // file is aleady *published* on the file-server
      return undefined
    }
    const path = isOnFileServer
      ? pathname.replace(draftsFolderRe, '')
      : host + '/' + pathname
    const devFolder = MEDIA_BUCKET_FOLDER || ''

    const fileKey = (devFolder + '/files/' + regName + '/' + path)
      // remove double slashes
      .replace(/\/\/+/g, '/')
      // and leading slash
      .replace(/^\//, '')

    return fileKey
  } catch {
    !silent && logNotCopied(urlStr, 'INVALID_URL')
    return undefined
  }
}

// ---------------------------------------------------------------------------

type FileUrlMapping = {
  oldUrl: string
  oldUrlFull: string
  newUrl: URLString
  fileKey: string
}

const dedupeUrls = (urls: Array<FileUrlMapping>) => {
  const newArray: Array<FileUrlMapping> = []
  const foundArr: Array<string> = []

  urls.forEach((u) => {
    if (!foundArr.includes(u.oldUrlFull)) {
      foundArr.push(u.oldUrlFull)
      newArray.push(u)
    }
  })
  return newArray
}

// ---------------------------------------------------------------------------

/** Why a link can not be copied, as far as its text tells. */
const findLinkProblem = (url: string, isAllowedAddress: AddressCheck) => {
  try {
    const { protocol, hostname } = new URL(url)
    if (protocol !== 'http:' && protocol !== 'https:') {
      return 'NOT_HTTP'
    }
    return isAllowedHost(hostname, isAllowedAddress)
      ? undefined
      : 'ADDRESS_NOT_PUBLIC'
  } catch {
    return 'INVALID_URL'
  }
}

/** Links that can not be copied are left out, so the text keeps them.
 *
 * Export for testing */
export const _fileUrlsMapper = (
  links: ReadonlyArray<string>,
  regName: RegName,
  silent?: boolean,
  isAllowedAddress: AddressCheck = isPublicAddress,
) => {
  const fileUrls: Array<FileUrlMapping> = []

  links.forEach((oldUrl) => {
    const oldUrlFull = /^\//.test(oldUrl) ? OLD_SERVER + oldUrl : oldUrl
    const problem = findLinkProblem(oldUrlFull, isAllowedAddress)
    if (problem) {
      !silent && logNotCopied(oldUrlFull, problem)
      return
    }
    const fileKey = _makeFileKey(oldUrlFull, regName, silent)
    const newUrl = (FILE_SERVER + '/' + fileKey) as URLString

    if (fileKey && oldUrl !== newUrl) {
      fileUrls.push({
        oldUrl,
        oldUrlFull,
        newUrl,
        fileKey,
      })
    }
  })

  return dedupeUrls(fileUrls)
}

// ---------------------------------------------------------------------------

const isOnOwnHost = (url: string) =>
  [FILE_SERVER, OLD_SERVER].some((server) => hostOf(server) === hostOf(url))

/** For files that are not served by our own hosts with a type. Those from other
 * hosts have to be images. */
const getContentType = async (res: Response, body: Buffer) => {
  // `res.url` is where the file was found, after any redirects.
  if (isOnOwnHost(res.url)) {
    return detectContentType(body)
  }
  const type = await detectContentType(body.subarray(0, TYPE_DETECTION_BYTES))
  if (!IMAGE_TYPES.includes(type)) {
    throw new Error('NOT_AN_IMAGE')
  }
  return type
}

/** The messages of `node-fetch` have the whole address in them, which is not
 * logged. */
const getReason = (error: unknown) => {
  if (error instanceof FetchError) {
    return error.code || error.type
  }
  return error instanceof Error ? error.message : String(error)
}

/** Follows redirects here and not in `node-fetch`, so that an address which it
 * can not read is an error that the copy handles.
 *
 * Files on our own hosts can have any size. For other hosts, `size` is checked
 * when the file is read with `buffer()`. */
const fetchFile = async (
  url: string,
  { isAllowedAddress }: CopyOptions,
  signal: AbortSignal,
) => {
  const agent = makeCheckedAgent(isAllowedAddress)
  let nextUrl = url

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const res = await fetch(nextUrl, {
      agent,
      redirect: 'manual',
      size: isOnOwnHost(nextUrl) ? 0 : MAX_FILE_SIZE,
      signal,
    })
    // `node-fetch` stops the request, but not the decompression of what has
    // already arrived.
    signal.addEventListener('abort', () => (res.body as Readable).destroy())

    const location = res.headers.get('location')
    if (!location || !fetch.isRedirect(res.status)) {
      return res
    }
    nextUrl = new URL(location, nextUrl).href
  }
  throw new Error('TOO_MANY_REDIRECTS')
}

const fetchAndStore = async (
  { fileKey, oldUrlFull }: FileUrlMapping,
  options: CopyOptions,
  controller: AbortController,
) => {
  const { signal } = controller
  const res = await fetchFile(oldUrlFull, options, signal)
  if (!res.ok) {
    throw new Error(`HTTP_${res.status}`)
  }

  const servedType = res.headers.get('content-type')
  if (servedType && isOnOwnHost(res.url)) {
    // Sent on in parts as it arrives. S3 puts the parts together at the end, so
    // a file that stops halfway is never stored in part.
    await new Upload({
      client: getS3Client(),
      abortController: controller,
      params: {
        Bucket: AWS_BUCKET_NAME,
        Key: fileKey,
        ContentType: servedType,
        Body: res.body as Readable,
      },
    }).done()
    return
  }

  // The whole file is read before anything is sent, so that a file which is
  // too large or stops halfway is never stored in part.
  const Body = await res.buffer()
  const ContentType = await getContentType(res, Body)

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: AWS_BUCKET_NAME,
      Key: fileKey,
      ContentType,
      Body,
    }),
    { abortSignal: signal },
  )
}

const copyFile = async (fileInfo: FileUrlMapping, options: CopyOptions) => {
  const { fileKey, oldUrlFull } = fileInfo
  const doLog = !!MEDIA_BUCKET_FOLDER || process.env.NODE_ENV !== 'production'

  const controller = new AbortController()
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  // `node-fetch` does not always end a request that is aborted, so the time
  // limit does not depend on it.
  const timeout = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('TOO_SLOW')))
  })

  try {
    await Promise.race([timeout, fetchAndStore(fileInfo, options, controller)])
    doLog && console.info('🆗 Uploaded', { oldUrl: oldUrlFull, key: fileKey })
  } catch (error) {
    logNotCopied(oldUrlFull, getReason(error))
  } finally {
    clearTimeout(timer)
    // Closes what is still open when the file was not read to the end.
    controller.abort()
  }
}

// ---------------------------------------------------------------------------

/** Runs jobs in the order they come, a few at a time. A job must not reject. */
const makeQueue = (maxRunning: number) => {
  let running = 0
  const waiting: Array<() => void> = []

  return async (job: () => Promise<void>) => {
    if (running < maxRunning) {
      running++
    } else {
      // The job that finishes hands its place over.
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
    await job()

    const startNext = waiting.shift()
    if (startNext) {
      startNext()
    } else {
      running--
    }
  }
}

// Shared by all requests. Slow files on other hosts do not hold up our own.
const ownHostQueue = makeQueue(MAX_COPIES_AT_ONCE)
const otherHostsQueue = makeQueue(MAX_COPIES_AT_ONCE)

/** Resolves when every file has been copied or given up on. Never rejects.
 *
 * Export for testing */
export const _copyFiles = (
  files: ReadonlyArray<FileUrlMapping>,
  options: CopyOptions,
) =>
  Promise.all(
    files.map((file) => {
      const queue = isOnOwnHost(file.oldUrlFull)
        ? ownHostQueue
        : otherHostsQueue
      return queue(() => copyFile(file, options))
    }),
  )

export const moveUrlsToFileServer = (
  links: ReadonlyArray<string>,
  regName: RegName,
  options: CopyOptions = DEFAULT_OPTIONS,
) => {
  const fileInfoList = _fileUrlsMapper(
    links,
    regName,
    false,
    options.isAllowedAddress,
  )

  // Nobody waits for the copies, and a file that is not copied stops nothing.
  _copyFiles(fileInfoList, options)

  return fileInfoList.map(({ oldUrl, newUrl }) => ({
    oldUrl,
    newUrl,
  }))
}
