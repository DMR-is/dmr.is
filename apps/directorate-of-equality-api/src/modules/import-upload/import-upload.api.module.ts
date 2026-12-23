import { Module } from '@nestjs/common'

import { AuthorizationCoreModule } from '@dmr.is/doe-modules/authorization'
import { ImportUploadCoreModule } from '@dmr.is/doe-modules/import-upload'

import { AdminGuard } from '#src/core/guards/admin/admin.guard'

import { ImportUploadController } from './import-upload.controller'
import { ImportUploadLocalController } from './import-upload-local.controller'
import { isLocalUploadEnabled } from './local-upload'

/**
 * The local upload controller is an unauthenticated 25MB raw-body PUT. It stands
 * in for an S3 presigned URL when no bucket is configured, so outside local
 * development it has no reason to exist — and an unauthenticated write route
 * that merely refuses at the service layer is one env var away from being a
 * real one. Registering it conditionally means production returns 404 because
 * the route is absent, not because something declined to use it.
 */
const localUploadControllers = isLocalUploadEnabled()
  ? [ImportUploadLocalController]
  : []

@Module({
  imports: [ImportUploadCoreModule, AuthorizationCoreModule],
  controllers: [ImportUploadController, ...localUploadControllers],
  providers: [AdminGuard],
})
export class ImportUploadApiModule {}
