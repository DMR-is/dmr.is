import { connect, createServer, type Server, type Socket } from 'node:net'

import { deferred } from './request-probe'

type Statement = { pid: number; sql: string }

/** Splits a byte stream into PostgreSQL protocol messages. */
const framer = (typed: boolean, onMessage: (message: Buffer) => void) => {
  let pending = Buffer.alloc(0)
  let hasType = typed

  return (chunk: Buffer) => {
    pending = Buffer.concat([pending, chunk])

    for (;;) {
      const header = hasType ? 1 : 0
      if (pending.length < header + 4) return
      const end = header + pending.readInt32BE(header)
      if (pending.length < end) return
      const message = pending.subarray(0, end)
      pending = pending.subarray(end)
      // Only the very first message a client sends has no type byte.
      hasType = true
      onMessage(message)
    }
  }
}

const sqlOf = (message: Buffer): string | null => {
  const text = (from: number) =>
    message.toString('utf8', from, message.indexOf(0, from))

  switch (String.fromCharCode(message[0])) {
    case 'Q':
      return text(5)
    case 'P':
      return text(message.indexOf(0, 5) + 1)
    default:
      return null
  }
}

/**
 * Sits between the application and PostgreSQL in the integration suites, to
 * record every statement that really reaches a backend and to hold one on the
 * wire.
 */
export class PostgresProxy {
  readonly statements: Array<Statement> = []

  private readonly sockets = new Set<Socket>()
  private held: {
    pattern: RegExp
    reached: () => void
    release: Promise<void>
  } | null = null

  private constructor(
    private readonly server: Server,
    private readonly target: { host: string; port: number },
  ) {}

  static async start(target: { host: string; port: number }) {
    const server = createServer()
    const proxy = new PostgresProxy(server, target)
    server.on('connection', (client) => proxy.accept(client))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return proxy
  }

  get port(): number {
    return (this.server.address() as { port: number }).port
  }

  /** Holds the next statement matching `pattern` before PostgreSQL sees it. */
  hold(pattern: RegExp): { reached: Promise<void>; release: () => void } {
    const reached = deferred()
    const release = deferred()
    this.held = { pattern, reached: reached.resolve, release: release.promise }
    return { reached: reached.promise, release: release.resolve }
  }

  async stop(): Promise<void> {
    this.sockets.forEach((socket) => socket.destroy())
    await new Promise((resolve) => this.server.close(resolve))
  }

  private track(socket: Socket): Socket {
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    return socket
  }

  private accept(client: Socket): void {
    this.track(client)
    let upstream: Socket | null = null
    let pid = 0
    let queue = Promise.resolve()

    const open = () => {
      const socket = this.track(connect(this.target.port, this.target.host))
      const readBackend = framer(true, (message) => {
        // BackendKeyData: which server process this connection talks to.
        if (message[0] === 'K'.charCodeAt(0)) pid = message.readInt32BE(5)
      })
      socket.on('data', (chunk: Buffer) => {
        if (!pid) readBackend(chunk)
        client.write(chunk)
      })
      socket.on('close', () => client.destroy())
      return socket
    }

    const forward = async (message: Buffer) => {
      const sql = sqlOf(message)

      if (sql !== null) {
        if (this.held?.pattern.test(sql)) {
          const { reached, release } = this.held
          this.held = null
          reached()
          await release
        }
        this.statements.push({ pid, sql })
      }

      upstream?.write(message)
    }

    client.on(
      'data',
      framer(false, (message) => {
        upstream ??= open()
        queue = queue.then(() => forward(message))
      }),
    )
    client.on('close', () => upstream?.destroy())
  }
}
