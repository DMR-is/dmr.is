import type { FastifyReply } from 'fastify'
import fs from 'fs'

import { JSONFILE_MAXAGE, storeData } from './misc'

import { MINUTE, SECOND } from '@hugsmidjan/qj/time'

type StoredList = {
  /** Path of the stored JSON file, as given to `storeData` */
  path: string
  /** Fetches the list when there is no fresh file */
  build: () => Promise<unknown>
  /** Lets clients and proxies cache the response while the file is fresh */
  publicCache?: boolean
}

/** How long requests wait for a rebuild before a later one can start another */
export const REBUILD_TIMEOUT = 5 * MINUTE

const rebuilds = new Map<string, Promise<unknown>>()

/** Opens the stored file if it is fresh. The size and age are read from the
 * open file, so they still match the contents if the file is replaced.
 */
const openFreshFile = (path: string, log: FastifyReply['log']) => {
  let fd: number | undefined
  try {
    fd = fs.openSync(`/tmp/${path}`, 'r')
    const { mtimeMs, size } = fs.fstatSync(fd)
    const msLeft = JSONFILE_MAXAGE - (Date.now() - mtimeMs)
    if (msLeft >= 0) {
      return { fd, size, msLeft }
    }
  } catch (err) {
    // The caller rebuilds the list. A missing file is expected.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      log.error({ err, path }, 'unable to read stored regulation list')
    }
  }
  if (fd !== undefined) {
    fs.closeSync(fd)
  }
}

/** Builds and stores the list. Simultaneous callers share one rebuild. A build
 * that finishes after the time limit still stores its list.
 */
const rebuild = ({ path, build }: StoredList) => {
  let pending = rebuilds.get(path)
  if (!pending) {
    let timer: NodeJS.Timeout
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('Rebuild timed out')),
        REBUILD_TIMEOUT,
      )
    })
    const stored = build().then((data) => {
      storeData(data, path)
      return data
    })
    pending = Promise.race([stored, timeout]).finally(() => {
      clearTimeout(timer)
      rebuilds.delete(path)
    })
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

  let file = openFreshFile(list.path, res.log)
  if (!file) {
    let data: unknown
    try {
      data = await rebuild(list)
    } catch (err) {
      res.log.error({ err, path: list.path }, 'unable to build regulation list')
      return res.status(500).send()
    }
    file = openFreshFile(list.path, res.log)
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
