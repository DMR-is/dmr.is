import { utilities } from 'nest-winston'
import { createLogger, format, LoggerOptions, transports } from 'winston'

import { maskedJsonFormatter, maskRenderedLineFormatter } from './formatters'

// Check if running in test environment
const isTestEnv = process.env['NODE_ENV'] === 'test'

// Default log settings for debug mode
let logLevel = isTestEnv ? 'silent' : 'debug'
let logFormat = format.combine(
  format.errors({ stack: true }),
  format.timestamp(),
  utilities.format.nestLike('App'),
  maskRenderedLineFormatter(),
)

// Production overrides
if (process.env['NODE_ENV'] === 'production') {
  logLevel = process.env['LOG_LEVEL'] || 'info'
  logFormat = format.combine(
    format.errors({ stack: true }),
    format.timestamp(),
    maskedJsonFormatter(),
  )
}

const logTransports = [new transports.Console()]

export const logger = createLogger({
  level: logLevel,
  format: logFormat,
  transports: logTransports,
  handleExceptions: true,
  exitOnError: true,
  exceptionHandlers: logTransports,
  rejectionHandlers: logTransports,
} as LoggerOptions)

export const getLogger = (category: string) => {
  return logger.child({
    category: category,
    context: category,
  })
}
