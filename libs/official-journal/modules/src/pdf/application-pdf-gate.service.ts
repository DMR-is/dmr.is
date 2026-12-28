import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  Semaphore,
  SemaphoreQueueFullError,
} from '@dmr.is/utils-server/semaphore'

import type { IApplicationPdfGate } from './application-pdf-gate.service.interface'

const LOGGING_CONTEXT = 'ApplicationPdfGate'

/** Each render opens a page in the Chromium that all renders share. */
const MAX_CONCURRENT_APPLICATION_PDFS = 2

const MAX_QUEUED_APPLICATION_PDFS = 10

@Injectable()
export class ApplicationPdfGate implements IApplicationPdfGate {
  private readonly semaphore = new Semaphore(
    MAX_CONCURRENT_APPLICATION_PDFS,
    MAX_QUEUED_APPLICATION_PDFS,
  )

  constructor(@Inject(LOGGER_PROVIDER) private readonly logger: Logger) {}

  async run(render: () => Promise<Buffer>): Promise<Buffer> {
    const release = await this.acquire()
    try {
      return await render()
    } finally {
      release()
    }
  }

  private async acquire(): Promise<() => void> {
    try {
      return await this.semaphore.acquire()
    } catch (error) {
      if (error instanceof SemaphoreQueueFullError) {
        this.logger.warn('Application PDF refused, the queue is full', {
          context: LOGGING_CONTEXT,
          activeRenders: this.semaphore.activeCount,
          queuedRenders: this.semaphore.queuedCount,
        })
        throw new ServiceUnavailableException(
          'Ekki er hægt að sækja skjalið í augnablikinu. Reyndu aftur eftir smástund.',
        )
      }
      throw error
    }
  }
}
