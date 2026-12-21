import { json, urlencoded } from 'express'

import type { INestApplication } from '@nestjs/common'

/**
 * An advert's HTML is saved whole in one request. A long court publication
 * runs to a few hundred KB of HTML, and application-web stores it base64 in
 * `answers`, a third larger again, so Express's 100 KB default refused it with
 * 413. 8 MB matches official-journal-admin-api and leaves wide headroom.
 */
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024

/**
 * Mounts the JSON and urlencoded parsers with the raised limit. Call it before
 * `app.init()` (which `listen()` runs): at init Nest mounts its own 100 KB
 * `jsonParser` and `urlencodedParser` unless parsers with those names are
 * already on the router, and any mounted after them come too late.
 */
export const applyBodyLimits = (app: INestApplication): void => {
  app.use(json({ limit: MAX_REQUEST_BODY_BYTES }))
  app.use(urlencoded({ extended: true, limit: MAX_REQUEST_BODY_BYTES }))
}
