/* eslint-disable no-console */
import fetch, { FetchError, Response } from 'node-fetch'

import { RegName, URLString } from '@dmr.is/regulations-tools/types'

import {
  AWS_BUCKET_NAME,
  DRAFTS_FOLDER,
  FILE_SERVER,
  MEDIA_BUCKET_FOLDER,
  OLD_SERVER,
} from '../constants'
import { detectContentType, getS3Client } from './file-upload'
import {
  AddressCheck,
  isAllowedHost,
  isPublicAddress,
  makeCheckedAgent,
} from './public-address'

import { PutObjectCommand } from '@aws-sdk/client-s3'

const QUERY_REPLACEMENT = '__q__'

// ---------------------------------------------------------------------------

/** The same limit as `/file-upload` has. */
const MAX_FILE_SIZE = 50 * 1024 * 1024

const MAX_REDIRECTS = 5

/** How long the copy of one file may take, from the first request until it is
 * stored. The wait for its turn is not counted. */
const COPY_DEADLINE_MS = 60_000

/** Each file is held in memory while it is copied. */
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
  /** In milliseconds */
  deadline: number
}

const DEFAULT_OPTIONS: CopyOptions = {
  isAllowedAddress: isPublicAddress,
  deadline: COPY_DEADLINE_MS,
}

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
  } catch (error) {
    !silent && console.error({ error })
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

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

const logNotCopied = (url: string, reason: string) =>
  console.error('⚠️  File not copied', { host: hostOf(url), reason })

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

/** Files on our own hosts keep the type they are served with. Files from other
 * hosts have to be images, and get the type that their bytes have. */
const getContentType = async (res: Response, body: Buffer) => {
  // `res.url` is where the file was found, after any redirects.
  if (isOnOwnHost(res.url)) {
    return res.headers.get('content-type') || detectContentType(body)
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

const copyFile = async (fileInfo: FileUrlMapping, options: CopyOptions) => {
  const { fileKey, oldUrlFull } = fileInfo
  const doLog = !!MEDIA_BUCKET_FOLDER || process.env.NODE_ENV !== 'production'

  const controller = new AbortController()
  const { signal } = controller
  let isLate = false
  const timer = setTimeout(() => {
    isLate = true
    controller.abort()
  }, options.deadline)

  try {
    const res = await fetch(oldUrlFull, {
      agent: makeCheckedAgent(options.isAllowedAddress),
      follow: MAX_REDIRECTS,
      size: MAX_FILE_SIZE,
      signal,
    })
    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`)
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
    doLog && console.info('🆗 Uploaded', { oldUrl: oldUrlFull, key: fileKey })
  } catch (error) {
    logNotCopied(oldUrlFull, isLate ? 'TOO_SLOW' : getReason(error))
  } finally {
    clearTimeout(timer)
    // Closes the connection when the file was not read to the end.
    controller.abort()
  }
}

// ---------------------------------------------------------------------------

let copiesRunning = 0
const waitingCopies: Array<() => void> = []

/** Runs the copy when it is its turn. The limit is shared by all requests. */
const copyInTurn = async (fileInfo: FileUrlMapping, options: CopyOptions) => {
  if (copiesRunning < MAX_COPIES_AT_ONCE) {
    copiesRunning++
  } else {
    // The copy that finishes hands its place over.
    await new Promise<void>((resolve) => waitingCopies.push(resolve))
  }
  await copyFile(fileInfo, options)

  const startNext = waitingCopies.shift()
  if (startNext) {
    startNext()
  } else {
    copiesRunning--
  }
}

/** Resolves when every file has been copied or given up on. Never rejects.
 *
 * Export for testing */
export const _copyFiles = (
  files: ReadonlyArray<FileUrlMapping>,
  options: CopyOptions,
) => Promise.all(files.map((file) => copyInTurn(file, options)))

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
