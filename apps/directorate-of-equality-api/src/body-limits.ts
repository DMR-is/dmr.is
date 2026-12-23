import { json, raw, urlencoded } from 'express'

import type { INestApplication } from '@nestjs/common'

import { isLocalUploadEnabled } from './modules/import-upload/local-upload'
import { API_VERSION, GLOBAL_PREFIX } from './api-routing'

/**
 * Mounts the body parsers. Call it before `app.init()` (which `listen()` runs):
 * at init Nest mounts its own 100 KB parsers unless these are already there.
 */
export const applyBodyLimits = (app: INestApplication): void => {
  if (isLocalUploadEnabled()) {
    // Local-dev S3 bypass: the workbook is PUT straight to the API as raw bytes
    // (see ImportUploadLocalController). Parse it as a Buffer and allow the full
    // 20MB workbook cap, above the 6mb JSON limit below. Built from the routing
    // constants rather than spelled out, so a prefix change cannot silently stop
    // this from matching and leave the upload parsed as JSON.
    app.use(
      `/${GLOBAL_PREFIX}/${API_VERSION}/imports/local`,
      raw({ type: () => true, limit: '25mb' }),
    )
  }

  app.use(json({ limit: '6mb' }))
  app.use(urlencoded({ extended: true, limit: '6mb' }))
}
