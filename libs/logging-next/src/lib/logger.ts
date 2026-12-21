/* eslint-disable no-console */
import { maskEmail } from './maskEmail'
import { maskNationalId } from './maskNationalId'
import type { LogEntry, Logger, LogLevel } from './types'

// Email addresses and national IDs, the personal data a log line may carry.
// Addresses go first, so one whose local part is a national ID is still
// masked whole.
const maskPii = (text: string) => maskNationalId(maskEmail(text))

// Any object JSON.stringify writes with its own keys: plain objects, class
// instances and objects from another realm alike. By the time the replacer
// sees a value, toJSON has already run, so a copy of the own enumerable keys
// serialises the same way the original would.
const isKeyedObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// The JSON.stringify replacer for one log line. It masks national IDs and
// email addresses in every string and object key, at any depth, exactly once each: the development
// marker keeps the digits, so masking a value twice would nest the marker.
// Numbers are left as they are, so the line stays valid JSON.
//
// JSON.stringify drops an Error's message and stack (they aren't enumerable),
// so Errors become plain objects. The replacer tracks errors already written,
// so a cyclic cause chain prints "[Circular]" instead of recursing until it
// overflows.
const serializeForLog = () => {
  const seenErrors = new WeakSet<Error>()
  const maskedKeyCopies = new WeakMap<object, Record<string, unknown>>()

  return (_key: string, value: unknown) => {
    if (typeof value === 'string') return maskPii(value)

    if (value instanceof Error) {
      if (seenErrors.has(value)) return '[Circular]'
      seenErrors.add(value)

      const { code, cause } = value as { code?: unknown; cause?: unknown }
      return {
        name: value.name,
        message: value.message,
        ...(value.stack && { stack: value.stack }),
        ...(code !== undefined && { code }),
        ...(cause !== undefined && { cause }),
      }
    }

    if (isKeyedObject(value)) {
      const keys = Object.keys(value)
      if (keys.every((key) => maskPii(key) === key)) return value

      // Reuse one copy per object, so a cycle still reaches the same object
      // and JSON.stringify reports it instead of recursing forever.
      let copy = maskedKeyCopies.get(value)
      if (!copy) {
        copy = Object.fromEntries(keys.map((key) => [maskPii(key), value[key]]))
        maskedKeyCopies.set(value, copy)
      }
      return copy
    }

    return value
  }
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

class NextLogger implements Logger {
  private category?: string
  private logLevel: LogLevel

  constructor(category?: string, logLevel: LogLevel = 'info') {
    this.category = category
    this.logLevel = logLevel
  }

  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.logLevel]
  }

  private formatMessage(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>,
  ): string {
    const entry: LogEntry = {
      level,
      message,
      timestamp: new Date().toISOString(),
      ...(this.category && {
        category: this.category,
        context: this.category,
      }),
      ...meta,
    }

    // In production, output JSON
    if (process.env['NODE_ENV'] === 'production') {
      return JSON.stringify(entry, serializeForLog())
    }

    // In development, use readable format
    const prefix = this.category ? `[${this.category}]` : ''
    const metaStr = meta ? ` ${JSON.stringify(meta, serializeForLog())}` : ''
    return `${entry.timestamp} ${prefix} ${level.toUpperCase()}: ${maskPii(message)}${metaStr}`
  }

  private log(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>,
  ): void {
    if (!this.shouldLog(level)) return

    let formatted: string
    try {
      formatted = this.formatMessage(level, message, meta)
    } catch {
      // Logging must never throw inside the caller's catch and hide the
      // original failure, so drop metadata that can't be serialised
      formatted = this.formatMessage(level, message, {
        logError: 'Log metadata could not be serialised',
      })
    }

    // Use appropriate console method
    switch (level) {
      case 'debug':
        console.debug(formatted)
        break
      case 'info':
        console.info(formatted)
        break
      case 'warn':
        console.warn(formatted)
        break
      case 'error':
        console.error(formatted)
        break
    }
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.log('debug', message, meta)
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.log('info', message, meta)
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.log('warn', message, meta)
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.log('error', message, meta)
  }

  child(context: { category: string; context: string }): Logger {
    return new NextLogger(context.category, this.logLevel)
  }
}

export const createLogger = (category?: string): Logger => {
  const logLevel =
    (process.env['LOG_LEVEL'] as LogLevel) ||
    (process.env['NODE_ENV'] === 'production' ? 'info' : 'debug')

  return new NextLogger(category, logLevel)
}

export const getLogger = (category: string): Logger => {
  return createLogger(category)
}
