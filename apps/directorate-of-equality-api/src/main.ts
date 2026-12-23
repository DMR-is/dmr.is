import { WinstonModule } from 'nest-winston'

import { Logger, ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'

import { apmInit } from '@dmr.is/apm'
import { logger } from '@dmr.is/logging'

import { AppModule } from './app/app.module'
import { API_VERSION, applyApiRouting, GLOBAL_PREFIX } from './api-routing'
import { applyBodyLimits } from './body-limits'
import { setupSwaggerDocument } from './setupSwaggerDocument'
import { SWAGGER_CONFIG } from './swagger.config'

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: WinstonModule.createLogger({
      instance: logger,
    }),
  })

  applyBodyLimits(app)

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
    }),
  )
  applyApiRouting(app)
  app.enableCors()

  for (const config of SWAGGER_CONFIG) {
    setupSwaggerDocument(app, config)
  }

  apmInit()

  const port = process.env.DIRECTORATE_OF_EQUALITY_API_PORT || 5100
  await app.listen(port)

  const tmpLogger = new Logger('DirectorateofEqualityAPI')

  tmpLogger.log(
    `🚀 Directorate of Equality API is running on: http://localhost:${port}/${GLOBAL_PREFIX}/${API_VERSION}/`,
  )
}

void bootstrap()
