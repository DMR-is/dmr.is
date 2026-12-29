/* eslint-disable no-console */
import _formatDate from 'date-fns/format'
import locale from 'date-fns/locale/is'
import { FastifyReply, FastifyRequest } from 'fastify'
import fs from 'fs'
import { parse } from 'path'

import { ISODate } from '../routes/types'

import { HOUR } from '@hugsmidjan/qj/time'

// ---------------------------------------------------------------------------

export const formatDate = (date: ISODate, format = 'd. MMM yyyy'): string =>
  _formatDate(new Date(date), format, { locale })

// ---------------------------------------------------------------------------

/** Generates URL Params type declaration for Fastify's .get() method */
export type Pms<keys extends string> = {
  Params: { [x in keys]: string }
}
/** Generates Querystring type declaration for Fastify's .get() method */
export type QStr<keys extends string = string> = {
  Querystring: { [x in keys]?: string }
}

// ---------------------------------------------------------------------------

const HOURS = 60 * 60
// Fastify 5 reordered FastifyReply's generics — the first slot is now
// RouteGeneric, not RawServer — so the old `FastifyReply<any>` silently changed
// meaning while still compiling. The bare type is what was always intended.
export const cacheControl = (res: FastifyReply, ttl_hrs: number): void => {
  res.headers({
    'Cache-Control':
      'public, max-age=' + ttl_hrs * HOURS + (ttl_hrs ? ', immutable' : ''),
  })
}

// ---------------------------------------------------------------------------

export const ensureObject = (cand: unknown): Record<string, unknown> => {
  if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
    return cand as Record<string, unknown>
  }
  return {}
}
export const ensureStringArray = (cand: unknown): Array<string> => {
  if (Array.isArray(cand)) {
    return cand.filter(
      (item): item is string => !!item && typeof item === 'string',
    )
  }
  return []
}

// ---------------------------------------------------------------------------

declare const _FileScopeToken__Brand: unique symbol
/** String that's safe to use as a folder/file name */
export type FileScopeToken = string & { [_FileScopeToken__Brand]: true }

/** Longer than any scope in use: draft ids are UUIDs, and regulation slugs are
 * nine characters. */
const MAX_FILE_SCOPE_LENGTH = 128

export const ensureFileScopeToken = (
  cand: unknown,
): FileScopeToken | undefined => {
  if (
    typeof cand === 'string' &&
    cand.length > 1 &&
    cand.length <= MAX_FILE_SCOPE_LENGTH &&
    /^[a-z0-9-]+(?:\.+[a-z0-9-]+)*$/i.test(cand)
  ) {
    return cand as FileScopeToken
  }
}

// ---------------------------------------------------------------------------

const {
  FILE_UPLOAD_KEY_DRAFT,
  FILE_UPLOAD_KEY_PUBLISH,
  FILE_UPLOAD_KEY_PRESIGNED,
} = process.env

export type UploadType = 'draft' | 'publish' | 'presigned'

// The first match wins when two upload types share a key.
const uploadKeys: Array<[key: string | undefined, uploadType: UploadType]> = [
  [FILE_UPLOAD_KEY_PRESIGNED, 'presigned'],
  [FILE_UPLOAD_KEY_PUBLISH, 'publish'],
  [FILE_UPLOAD_KEY_DRAFT, 'draft'],
]

/** Returns the UploadType that the request's X-APIKey header gives access to,
 * or undefined if the header is not a configured key. Route guards must reject
 * undefined.
 */
export const ensureUploadTypeHeader = (
  req: Pick<FastifyRequest, 'headers'>,
): UploadType | undefined => {
  const apiKeyHeader = req.headers['X-APIKey'] || req.headers['x-apikey']
  // An unset or empty key disables its upload type.
  return uploadKeys.find(([key]) => key && key === apiKeyHeader)?.[1]
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

export const JSONFILE_MAXAGE = 6 * HOUR

/* write json data to disk */
export const storeData = (data: unknown, path: string) => {
  console.info('storing data to', path)
  try {
    // Use /tmp for writable storage in containers
    const safePath = `/tmp/${path}`
    console.info('trying to store data to', safePath)
    const dirName = parse(safePath).dir
    if (!fs.existsSync(dirName)) {
      console.info('creating dir', dirName)
      fs.mkdirSync(dirName, { recursive: true })
    }
    console.info('writing file', safePath)
    // Readers stream this file as it is, so replace it in one step. The fixed
    // temporary name means an interrupted write leaves at most one extra file.
    const tempPath = `${safePath}.tmp`
    fs.writeFileSync(tempPath, JSON.stringify(data))
    fs.renameSync(tempPath, safePath)
    console.info('wrote file', safePath)
  } catch (err) {
    console.info('Failed to store data to', path)
    console.error(err)
  }
}

export const loadData = <T>(path: string): T | false => {
  const safePath = `/tmp/${path}`
  if (!fs.existsSync(safePath)) {
    return false
  }
  try {
    const lastModified = fs.statSync(safePath).mtimeMs

    // return file if it's available and fresh
    if (Date.now() - lastModified <= JSONFILE_MAXAGE) {
      const data = fs.readFileSync(safePath, 'utf8')
      return JSON.parse(data)
    }
  } catch (err) {
    console.error(err)
  }
  return false
}
