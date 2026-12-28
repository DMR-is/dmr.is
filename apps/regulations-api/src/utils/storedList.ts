import { FastifyReply } from 'fastify'
import fs from 'fs'

import { JSONFILE_MAXAGE, storeData } from './misc'

import { SECOND } from '@hugsmidjan/qj/time'

type StoredList = {
  /** Path of the stored JSON file, as given to `storeData` */
  path: string
  /** Fetches the list when there is no fresh file */
  build: () => Promise<unknown>
  /** Lets clients and proxies cache the response while the file is fresh */
  publicCache?: boolean
}

const rebuilds = new Map<string, Promise<unknown>>()

/** Opens the stored file if it is fresh. The size and age are read from the
 * open file, so they still match the contents if the file is replaced.
 */
const openFreshFile = (path: string) => {
  let fd: number | undefined
  try {
    fd = fs.openSync(`/tmp/${path}`, 'r')
    const { mtimeMs, size } = fs.fstatSync(fd)
    const msLeft = JSONFILE_MAXAGE - (Date.now() - mtimeMs)
    if (msLeft >= 0) {
      return { fd, size, msLeft }
    }
  } catch {
    // Missing or unreadable: the caller rebuilds the list.
  }
  if (fd !== undefined) {
    fs.closeSync(fd)
  }
}

/** Builds and stores the list. Simultaneous callers share one rebuild. */
const rebuild = ({ path, build }: StoredList) => {
  let pending = rebuilds.get(path)
  if (!pending) {
    pending = build()
      .then((data) => {
        storeData(data, path)
        return data
      })
      .finally(() => rebuilds.delete(path))
    rebuilds.set(path, pending)
  }
  return pending
}

/** Streams a stored JSON list, rebuilding it first when it is missing or old. */
export const sendStoredList = async (res: FastifyReply, list: StoredList) => {
  const setCache = (ms: number) => {
    if (list.publicCache) {
      res.header('Cache-Control', `public, max-age=${Math.floor(ms / SECOND)}`)
    }
  }

  let file = openFreshFile(list.path)
  if (!file) {
    let data: unknown
    try {
      data = await rebuild(list)
    } catch (err) {
      res.log.error({ err, path: list.path }, 'unable to build regulation list')
      return res.status(500).send()
    }
    file = openFreshFile(list.path)
    if (!file) {
      // The file could not be stored, so send the list from memory.
      setCache(JSONFILE_MAXAGE)
      return res.send(data)
    }
  }

  setCache(file.msLeft)
  return res
    .type('application/json; charset=utf-8')
    .header('Content-Length', file.size)
    .send(fs.createReadStream('', { fd: file.fd }))
}
