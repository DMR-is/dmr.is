import { createNamespace } from 'cls-hooked'
import { Sequelize } from 'sequelize-typescript'

import { Inject, Injectable } from '@nestjs/common'
import {
  SequelizeModuleOptions,
  SequelizeOptionsFactory,
} from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { getOptions } from './sequelize'
import {
  type DMRSequelizeConfig,
  IDMRSequelizeConfig,
} from './sequelize.config'

const LOGGING_CONTEXT = 'SequelizeService'

/**
 * How often PostgreSQL checks that the client of a running statement is still
 * connected. Off by default, when a statement waiting for a lock outlives its
 * closed connection and keeps its own locks. A connected client is unaffected,
 * however long its statement takes.
 */
const CLIENT_CHECK_INTERVAL_MS = 1_000

@Injectable()
export class DMRSequelizeConfigService implements SequelizeOptionsFactory {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IDMRSequelizeConfig)
    private readonly config: DMRSequelizeConfig,
  ) {}

  createSequelizeOptions(): SequelizeModuleOptions {
    const { clsNamespace, ...config } = this.config

    if (clsNamespace) {
      const namespace = createNamespace(clsNamespace)
      Sequelize.useCLS(namespace)
    }

    return {
      ...config,
      ...getOptions(),
      // Only apps with request transactions, which rely on it to bound how
      // long an abandoned request holds its locks.
      hooks: clsNamespace
        ? { afterConnect: (connection) => this.checkClient(connection) }
        : undefined,
      dialect: 'postgres',
      logQueryParameters: config.debugLog ? true : false,
      autoLoadModels: config.autoLoadModels ?? true,
      logging: config.debugLog
        ? (sql: string) => {
            const query = sql.split(':')[1]
            this.logger.debug(query, {
              context: LOGGING_CONTEXT,
            })
          }
        : false,
    }
  }

  /**
   * Needs PostgreSQL 14. A connection without it is not usable: a request on it
   * could hold its locks long after its client has gone.
   */
  private async checkClient(connection: unknown): Promise<void> {
    const client = connection as {
      query: (sql: string) => Promise<unknown>
      end: () => Promise<void>
    }

    try {
      await client.query(
        `SET client_connection_check_interval = ${CLIENT_CHECK_INTERVAL_MS}`,
      )
    } catch (error) {
      // Sequelize drops a connection whose hook fails, but does not close it.
      await client.end().catch(() => undefined)
      throw error
    }
  }
}
