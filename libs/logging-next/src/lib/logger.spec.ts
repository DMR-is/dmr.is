import { createLogger, getLogger } from './logger'
describe('NextLogger', () => {
  let consoleDebugSpy: jest.SpyInstance
  let consoleInfoSpy: jest.SpyInstance
  let consoleWarnSpy: jest.SpyInstance
  let consoleErrorSpy: jest.SpyInstance
  let originalNodeEnv: string | undefined
  let originalLogLevel: string | undefined
  beforeEach(() => {
    consoleDebugSpy = jest.spyOn(console, 'debug').mockImplementation()
    consoleInfoSpy = jest.spyOn(console, 'info').mockImplementation()
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation()
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
    originalNodeEnv = process.env['NODE_ENV']
    originalLogLevel = process.env['LOG_LEVEL']
  })
  afterEach(() => {
    consoleDebugSpy.mockRestore()
    consoleInfoSpy.mockRestore()
    consoleWarnSpy.mockRestore()
    consoleErrorSpy.mockRestore()
    process.env['NODE_ENV'] = originalNodeEnv
    process.env['LOG_LEVEL'] = originalLogLevel
  })
  describe('getLogger', () => {
    it('should create a logger with a category', () => {
      const logger = getLogger('test-category')
      expect(logger).toBeDefined()
      expect(typeof logger.info).toBe('function')
    })
    it('should log info messages with category', () => {
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test-category')
      logger.info('test message')
      expect(consoleInfoSpy).toHaveBeenCalledTimes(1)
      const loggedMessage = consoleInfoSpy.mock.calls[0][0]
      expect(loggedMessage).toContain('[test-category]')
      expect(loggedMessage).toContain('INFO')
      expect(loggedMessage).toContain('test message')
    })
  })
  describe('log levels', () => {
    it('should respect log level filtering', () => {
      process.env['LOG_LEVEL'] = 'warn'
      const logger = createLogger('test')
      logger.debug('debug message')
      logger.info('info message')
      logger.warn('warn message')
      logger.error('error message')
      expect(consoleDebugSpy).not.toHaveBeenCalled()
      expect(consoleInfoSpy).not.toHaveBeenCalled()
      expect(consoleWarnSpy).toHaveBeenCalledTimes(1)
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1)
    })
    it('should default to debug level in development', () => {
      process.env['NODE_ENV'] = 'development'
      delete process.env['LOG_LEVEL']
      const logger = createLogger('test')
      logger.debug('debug message')
      expect(consoleDebugSpy).toHaveBeenCalledTimes(1)
    })
    it('should default to info level in production', () => {
      process.env['NODE_ENV'] = 'production'
      delete process.env['LOG_LEVEL']
      const logger = createLogger('test')
      logger.debug('debug message')
      logger.info('info message')
      expect(consoleDebugSpy).not.toHaveBeenCalled()
      expect(consoleInfoSpy).toHaveBeenCalledTimes(1)
    })
  })
  describe('message formatting', () => {
    it('should format messages with timestamp in development', () => {
      process.env['NODE_ENV'] = 'development'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('test message')
      const loggedMessage = consoleInfoSpy.mock.calls[0][0]
      expect(loggedMessage).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
      expect(loggedMessage).toContain('[test]')
      expect(loggedMessage).toContain('INFO')
      expect(loggedMessage).toContain('test message')
    })
    it('should output JSON in production', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('test message', { key: 'value' })
      const loggedMessage = consoleInfoSpy.mock.calls[0][0]
      const parsed = JSON.parse(loggedMessage)
      expect(parsed.level).toBe('info')
      expect(parsed.message).toBe('test message')
      expect(parsed.category).toBe('test')
      expect(parsed.context).toBe('test')
      expect(parsed.key).toBe('value')
      expect(parsed.timestamp).toBeDefined()
    })
    it('should log an Error with its name, message and stack', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      const cause = new Error('connect ECONNREFUSED')
      const error = Object.assign(new TypeError('fetch failed'), {
        cause,
        code: 'ECONNREFUSED',
      })
      logger.error('Failure authenticating', { error })
      const parsed = JSON.parse(consoleErrorSpy.mock.calls[0][0])
      expect(parsed.error).toMatchObject({
        name: 'TypeError',
        message: 'fetch failed',
        code: 'ECONNREFUSED',
        cause: { name: 'Error', message: 'connect ECONNREFUSED' },
      })
      expect(parsed.error.stack).toContain('TypeError: fetch failed')
    })
    it('should log a cyclic cause chain without throwing', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      const first = new Error('first')
      const second = Object.assign(new Error('second'), { cause: first })
      Object.assign(first, { cause: second })

      expect(() => logger.error('Failure', { error: first })).not.toThrow()
      const parsed = JSON.parse(consoleErrorSpy.mock.calls[0][0])
      expect(parsed.error.message).toBe('first')
      expect(parsed.error.cause.message).toBe('second')
      expect(parsed.error.cause.cause).toBe('[Circular]')
    })
    it('should still log the message when metadata cannot be serialised', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      const cyclic: Record<string, unknown> = {}
      cyclic['self'] = cyclic

      expect(() => logger.error('Failure', { cyclic })).not.toThrow()
      const parsed = JSON.parse(consoleErrorSpy.mock.calls[0][0])
      expect(parsed.message).toBe('Failure')
      expect(parsed.logError).toBe('Log metadata could not be serialised')
    })
    it('should mask national ids in logged errors', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.error('Lookup failed', {
        error: new Error('request to /users/nationalId/0101302399 failed'),
      })
      const parsed = JSON.parse(consoleErrorSpy.mock.calls[0][0])
      expect(parsed.error.message).toBe(
        'request to /users/nationalId/--MASKED-- failed',
      )
      expect(parsed.error.stack).not.toContain('0101302399')
    })
    it('should mask national ids anywhere in the metadata', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.error('Lookup failed', {
        error: 'upstream rejected 010130-2399',
        request: { nationalIds: ['0101302399'] },
      })
      const output = consoleErrorSpy.mock.calls[0][0]
      expect(output).not.toContain('0101302399')
      expect(output).not.toContain('010130-2399')
      const parsed = JSON.parse(output)
      expect(parsed.error).toBe('upstream rejected --MASKED--')
      expect(parsed.request.nationalIds).toEqual(['--MASKED--'])
    })
    it('should mask national ids used as object keys', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Lookups', { results: { '0101302399': 'found' } })
      const parsed = JSON.parse(consoleInfoSpy.mock.calls[0][0])
      expect(parsed.results).toEqual({ '--MASKED--': 'found' })
    })
    it('should mask national ids used as keys of a class instance', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      class Lookups {
        '0101302399' = 'found'
      }
      const logger = getLogger('test')
      logger.info('Lookups', { results: new Lookups() })
      const output = consoleInfoSpy.mock.calls[0][0]
      expect(output).not.toContain('0101302399')
      expect(JSON.parse(output).results).toEqual({ '--MASKED--': 'found' })
    })
    it('should still log the message when an object with a masked key is cyclic', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      const cyclic: Record<string, unknown> = {}
      cyclic['0101302399'] = cyclic

      expect(() => logger.error('Failure', { cyclic })).not.toThrow()
      const output = consoleErrorSpy.mock.calls[0][0]
      expect(output).not.toContain('0101302399')
      expect(JSON.parse(output).logError).toBe(
        'Log metadata could not be serialised',
      )
    })
    it('should leave numbers alone so the line stays valid JSON', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      // Shaped like a national id (day 18, month 01): a Unix time in 2027
      logger.info('Token', { exp: 1801234567 })
      const parsed = JSON.parse(consoleInfoSpy.mock.calls[0][0])
      expect(parsed.exp).toBe(1801234567)
    })
    it('should mask an id-shaped number under a national id field', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Lookup', { nationalId: 1012901234, exp: 1012901234 })
      const parsed = JSON.parse(consoleInfoSpy.mock.calls[0][0])
      expect(parsed.nationalId).toBe('--MASKED--')
      expect(parsed.exp).toBe(1012901234)
    })
    it('should mark each national id once in development output', () => {
      process.env['NODE_ENV'] = 'development'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Looked up 0101302399', { nationalId: '0101302399' })
      const output = consoleInfoSpy.mock.calls[0][0]
      expect(output.match(/\*\*REMOVE_PII: 0101302399\*\*/g)).toHaveLength(2)
      expect(output).not.toContain('REMOVE_PII: **REMOVE_PII')
    })
    it('should mask email addresses anywhere in the metadata', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Contact:\njon@example.is', {
        body: { contactEmail: 'jon@example.is' },
        to: ['anna@example.com'],
        replies: { 'jon@example.is': 1 },
      })
      const output = consoleInfoSpy.mock.calls[0][0]
      expect(output).not.toContain('@example.')
      const parsed = JSON.parse(output)
      expect(parsed.message).toBe('Contact:\n--MASKED--')
      expect(parsed.body.contactEmail).toBe('--MASKED--')
      expect(parsed.to).toEqual(['--MASKED--'])
      expect(parsed.replies).toEqual({ '--MASKED--': 1 })
    })
    it('should mark each email address once in development output', () => {
      process.env['NODE_ENV'] = 'development'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Mailed jon@example.is', { to: 'jon@example.is' })
      const output = consoleInfoSpy.mock.calls[0][0]
      expect(output.match(/\*\*REMOVE_PII: jon@example\.is\*\*/g)).toHaveLength(
        2,
      )
    })
    it('should mask an address whose local part is a national id as a whole', () => {
      process.env['NODE_ENV'] = 'production'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('Mailed', { to: '0101302399@example.is' })
      expect(JSON.parse(consoleInfoSpy.mock.calls[0][0]).to).toBe('--MASKED--')
    })
    it('should include metadata in log output', () => {
      process.env['NODE_ENV'] = 'development'
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('test message', { userId: '123', action: 'login' })
      const loggedMessage = consoleInfoSpy.mock.calls[0][0]
      expect(loggedMessage).toContain('{"userId":"123","action":"login"}')
    })
  })
  describe('child logger', () => {
    it('should create a child logger with new category', () => {
      process.env['LOG_LEVEL'] = 'info'
      const parent = getLogger('parent')
      const child = parent.child({ category: 'child', context: 'child' })
      child.info('child message')
      const loggedMessage = consoleInfoSpy.mock.calls[0][0]
      expect(loggedMessage).toContain('[child]')
      expect(loggedMessage).toContain('child message')
    })
    it('should inherit log level from parent', () => {
      process.env['LOG_LEVEL'] = 'warn'
      const parent = createLogger('parent')
      const child = parent.child({ category: 'child', context: 'child' })
      child.info('should not log')
      child.warn('should log')
      expect(consoleInfoSpy).not.toHaveBeenCalled()
      expect(consoleWarnSpy).toHaveBeenCalledTimes(1)
    })
  })
  describe('all log levels', () => {
    it('should call debug with correct level', () => {
      process.env['LOG_LEVEL'] = 'debug'
      const logger = getLogger('test')
      logger.debug('debug message')
      expect(consoleDebugSpy).toHaveBeenCalledTimes(1)
      const message = consoleDebugSpy.mock.calls[0][0]
      expect(message).toContain('DEBUG')
    })
    it('should call info with correct level', () => {
      process.env['LOG_LEVEL'] = 'info'
      const logger = getLogger('test')
      logger.info('info message')
      expect(consoleInfoSpy).toHaveBeenCalledTimes(1)
      const message = consoleInfoSpy.mock.calls[0][0]
      expect(message).toContain('INFO')
    })
    it('should call warn with correct level', () => {
      process.env['LOG_LEVEL'] = 'warn'
      const logger = getLogger('test')
      logger.warn('warn message')
      expect(consoleWarnSpy).toHaveBeenCalledTimes(1)
      const message = consoleWarnSpy.mock.calls[0][0]
      expect(message).toContain('WARN')
    })
    it('should call error with correct level', () => {
      process.env['LOG_LEVEL'] = 'error'
      const logger = getLogger('test')
      logger.error('error message')
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1)
      const message = consoleErrorSpy.mock.calls[0][0]
      expect(message).toContain('ERROR')
    })
  })
})
