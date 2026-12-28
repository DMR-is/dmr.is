import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  Semaphore,
  SemaphoreQueueFullError,
} from '@dmr.is/utils-server/semaphore'

import { IPdfDownloadGate } from './pdf-download-gate.service.interface'

const LOGGING_CONTEXT = 'PdfDownloadGate'

/** Each render launches its own Chromium. */
export const MAX_CONCURRENT_PDF_DOWNLOADS = 2

export const MAX_QUEUED_PDF_DOWNLOADS = 10

@Injectable()
export class PdfDownloadGate implements IPdfDownloadGate {
  private readonly semaphore = new Semaphore(
    MAX_CONCURRENT_PDF_DOWNLOADS,
    MAX_QUEUED_PDF_DOWNLOADS,
  )
  private readonly renders = new Map<string, Promise<Buffer>>()

  constructor(@Inject(LOGGER_PROVIDER) private readonly logger: Logger) {}

  run(publicationId: string, render: () => Promise<Buffer>): Promise<Buffer> {
    const running = this.renders.get(publicationId)
    if (running) return running

    const started = this.runWithSlot(render).finally(() => {
      this.renders.delete(publicationId)
    })
    this.renders.set(publicationId, started)
    return started
  }

  private async runWithSlot(render: () => Promise<Buffer>): Promise<Buffer> {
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
        this.logger.warn('PDF download refused, the queue is full', {
          context: LOGGING_CONTEXT,
          activeDownloads: this.semaphore.activeCount,
          queuedDownloads: this.semaphore.queuedCount,
        })
        throw new ServiceUnavailableException(
          'Ekki er hægt að sækja skjalið í augnablikinu. Reyndu aftur eftir smástund.',
        )
      }
      throw error
    }
  }
}
