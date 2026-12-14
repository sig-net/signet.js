import { EventParser, Program, type Idl } from '@coral-xyz/anchor'
import { hex } from '@scure/base'
import {
  PublicKey,
  type Connection,
  type ConfirmedSignatureInfo,
  type ParsedTransactionWithMeta,
} from '@solana/web3.js'

import { CpiEventParser } from './CpiEventParser'
import { SignatureNotFoundError } from './errors'
import { boundedRpc, HttpPollingLoop } from './HttpPollingLoop'
import IDL from './types/chain_signatures_project.json'
import type {
  ChainSignaturesEvent,
  ChainSignaturesEventName,
  EventData,
} from './types/events'

export interface SolanaEventPollerOptions {
  connection: Connection
  programId: PublicKey | string
  idl?: Idl
  pollIntervalMs?: number
  rpcTimeoutMs?: number
  pageSize?: number
  fetchConcurrency?: number
  maxPendingTransactions?: number
  /**
   * How long a discovered transaction may stay queued while it cannot be
   * fetched, before it is discarded (default: 5 minutes). Set this above the
   * longest wait any caller registers - `sign()` derives its window from
   * `retry.delay * retryCount` - so that an expiry can only discard work no
   * waiter is still expecting.
   */
  maxTransactionAgeMs?: number
  recentEventsLimit?: number
  /**
   * How far behind the cursor each scan re-lists history (default: 2 minutes,
   * 0 to disable). An RPC can index a transaction after a newer one, so a scan
   * that stops at the cursor would never list it. Re-listed transactions that
   * were already handled are skipped without being fetched again.
   */
  rescanWindowMs?: number
}

export interface PollerWaitOptions {
  /**
   * Response deadline, measured from registration. `null` leaves the deadline
   * to the caller, which must then pass `signal`: a caller that registers
   * before submitting its request cannot measure a response window from
   * registration, because submission has not happened yet.
   */
  timeoutMs?: number | null
  signal?: AbortSignal
  /** Initial history boundary when the poller has not started yet. */
  afterSignature?: string
}

// The instructions that answer a request, as Anchor logs them, and the events
// they emit. A response instruction without one of these events means the RPC
// served the transaction incompletely.
const RESPONSE_INSTRUCTION_LOG = 'Program log: Instruction: Respond'
const RESPONSE_EVENTS: ChainSignaturesEventName[] = [
  'signatureRespondedEvent',
  'signatureErrorEvent',
  'respondBidirectionalEvent',
]

interface QueuedTransaction {
  info: ConfirmedSignatureInfo
  /** Stamped once on discovery. Retries rotate the entry but never reset it. */
  firstQueuedAt: number
  /** Served at least once without the logs or events it must carry. */
  incomplete?: boolean
}

interface Waiter {
  resolve: (event: ChainSignaturesEvent['data']) => void
  reject: (error: unknown) => void
  /** Undefined when the caller owns the deadline and cancels through a signal. */
  deadline?: number
  requestId: string
  cleanup: () => void
}

/**
 * One HTTP discovery stream per program. Start before submitting requests;
 * registrations share fetching, decoding and retries for the service lifetime.
 * State survives loop restarts in memory. Process recovery requires replay from
 * application-owned durable job records; this class does not persist jobs.
 */
export class SolanaEventPoller {
  readonly programId: PublicKey
  readonly connection: Connection
  private readonly program: Program<Idl>
  private readonly parser: EventParser
  private readonly loop: HttpPollingLoop
  private readonly waiters = new Map<string, Set<Waiter>>()
  /**
   * Events observed before any waiter registered for them, so that a caller
   * which registers after submitting its request still receives a response the
   * loop already fetched and would otherwise never re-fetch. Bounded by
   * `recentEventsLimit` and scoped to this instance.
   *
   * Keyed by event name and request id only. `getRequestIdRespond` is a pure
   * hash of the request parameters with no nonce, so identical parameters from
   * the same requester collide by construction: an entry here may answer a
   * request other than the caller's. The response event carries no attempt
   * identifier, so that cannot be disambiguated on the client.
   */
  private readonly recent = new Map<string, ChainSignaturesEvent['data']>()
  private readonly queue = new Map<string, QueuedTransaction>()
  private readonly seen = new Set<string>()
  private cursor?: string
  private initialSlot?: number
  private scan?: {
    head?: string
    before?: string
    until?: string
    behindCursor?: boolean
  }
  /**
   * Cursors committed within the rescan window, oldest first, starting from
   * the boundary `start` set. A boundary without a signature is `initialSlot`.
   */
  private trail: { signature?: string; at: number }[] = []
  private ready?: Promise<void>
  private closed = false
  private readonly lifecycle = new AbortController()
  private readonly sweep: ReturnType<typeof setInterval>
  private readonly rpcTimeoutMs: number
  private readonly pageSize: number
  private readonly concurrency: number
  private readonly maxPending: number
  private readonly maxTransactionAgeMs: number
  private readonly recentLimit: number
  private readonly rescanWindowMs: number
  private expired = 0
  private evicted = 0
  private incomplete = 0
  private late = 0

  constructor(options: SolanaEventPollerOptions) {
    this.connection = options.connection
    this.programId = new PublicKey(options.programId)
    this.program = new Program(
      { ...(options.idl ?? IDL), address: this.programId.toString() } as Idl,
      { connection: this.connection }
    )
    this.parser = new EventParser(this.programId, this.program.coder)
    this.rpcTimeoutMs = options.rpcTimeoutMs ?? 15_000
    this.pageSize = options.pageSize ?? 100
    this.concurrency = options.fetchConcurrency ?? 8
    this.maxPending = options.maxPendingTransactions ?? 10_000
    this.maxTransactionAgeMs = options.maxTransactionAgeMs ?? 300_000
    this.recentLimit = options.recentEventsLimit ?? 1_000
    this.rescanWindowMs = options.rescanWindowMs ?? 120_000
    for (const value of [
      this.rpcTimeoutMs,
      this.pageSize,
      this.concurrency,
      this.maxPending,
      this.maxTransactionAgeMs,
      this.recentLimit,
    ]) {
      if (!Number.isInteger(value) || value < 1)
        throw new Error('Poller limits must be positive integers')
    }
    if (!Number.isInteger(this.rescanWindowMs) || this.rescanWindowMs < 0)
      throw new Error('Rescan window must be a non-negative integer')
    if (this.pageSize > 1000 || this.maxPending < this.pageSize)
      throw new Error('Invalid page/queue size')
    this.loop = new HttpPollingLoop(
      (signal) => this.tick(signal),
      options.pollIntervalMs ?? 2_000
    )
    this.sweep = setInterval(() => this.expire(), 250)
  }

  get stats() {
    let pendingWaiters = 0
    for (const entries of this.waiters.values()) pendingWaiters += entries.size
    return {
      running: this.loop.running,
      pendingWaiters,
      pendingTransactions: this.queue.size,
      expiredTransactions: this.expired,
      evictedTransactions: this.evicted,
      /**
       * Transactions the RPC served without the logs, inner instructions or
       * response event they carry. Each is retried until it ages out, so a
       * rising count means the RPC is degraded, not that events were lost.
       */
      incompleteTransactions: this.incomplete,
      /** Transactions listed only after a newer one had moved the cursor. */
      lateTransactions: this.late,
      cursor: this.cursor,
      lastSuccessAt: this.loop.lastSuccessAt,
      lastError: this.loop.lastError,
      restarts: this.loop.restarts,
    }
  }

  /** Establish a boundary before broadcasting any request to be observed. */
  start(afterSignature?: string): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Event poller is closed'))
    this.ready ??= (async () => {
      if (afterSignature) this.cursor = afterSignature
      else
        this.initialSlot = await boundedRpc(
          () => this.connection.getSlot('confirmed'),
          this.lifecycle.signal,
          this.rpcTimeoutMs
        )
      if (this.closed) throw new Error('Event poller is closed')
      this.trail = [{ signature: afterSignature, at: Date.now() }]
      this.loop.start()
    })().catch((error) => {
      this.ready = undefined
      throw error
    })
    return this.ready
  }

  /** Restart observation without discarding waiters, the queue or the cursor. */
  restart(): void {
    if (this.closed) throw new Error('Event poller is closed')
    if (!this.loop.running)
      throw new Error('Start the poller before restarting it')
    this.loop.restart()
  }

  /**
   * Resolve with a matching event for `requestId`.
   *
   * The result is not guaranteed to postdate this call: a matching event
   * observed earlier, while no waiter was registered, is returned immediately.
   * Because request ids collide for identical parameters, a caller that needs
   * evidence of a fresh response must make its request unique - varying the
   * payload is the reliable way - rather than relying on this method to
   * observe one submission in particular.
   */
  waitForEvent<E extends ChainSignaturesEventName>(
    eventName: E,
    requestId: string,
    options: PollerWaitOptions = {}
  ): Promise<EventData<E>> {
    if (this.closed) return Promise.reject(new Error('Event poller is closed'))
    if (options.timeoutMs === null && !options.signal)
      return Promise.reject(
        new Error('A wait without a timeout requires an abort signal')
      )
    if (options.signal?.aborted) return Promise.reject(options.signal.reason)
    const key = `${eventName}:${requestId.toLowerCase()}`
    const cached = this.recent.get(key)
    if (cached) return Promise.resolve(cached as EventData<E>)
    return new Promise<EventData<E>>((resolve, reject) => {
      const set = this.waiters.get(key) ?? new Set<Waiter>()
      this.waiters.set(key, set)
      const remove = (): void => {
        set.delete(waiter)
        if (set.size === 0 && this.waiters.get(key) === set)
          this.waiters.delete(key)
        options.signal?.removeEventListener('abort', abort)
      }
      const abort = (): void => {
        remove()
        reject(options.signal?.reason ?? new Error('Aborted'))
      }
      const waiter: Waiter = {
        resolve: (data) => resolve(data as EventData<E>),
        reject,
        deadline:
          options.timeoutMs === null
            ? undefined
            : Date.now() + (options.timeoutMs ?? 60_000),
        requestId,
        cleanup: remove,
      }
      set.add(waiter)
      options.signal?.addEventListener('abort', abort, { once: true })
      void this.start(options.afterSignature).catch((error) => {
        remove()
        reject(error)
      })
    })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.lifecycle.abort(new Error('Event poller closed'))
    this.loop.stop()
    clearInterval(this.sweep)
    for (const set of this.waiters.values())
      for (const waiter of [...set]) {
        waiter.cleanup()
        waiter.reject(new Error('Event poller closed'))
      }
    this.queue.clear()
    this.recent.clear()
    this.seen.clear()
  }

  private expire(): void {
    for (const set of this.waiters.values())
      for (const waiter of [...set]) {
        if (waiter.deadline !== undefined && Date.now() >= waiter.deadline) {
          waiter.cleanup()
          waiter.reject(new SignatureNotFoundError(waiter.requestId))
        }
      }
  }

  private dispatch(events: ChainSignaturesEvent[]): void {
    for (const event of events) {
      if (!RESPONSE_EVENTS.includes(event.name)) continue
      const key = `${event.name}:0x${hex.encode(new Uint8Array(event.data.requestId))}`
      this.recent.set(key, event.data)
      while (this.recent.size > this.recentLimit)
        this.recent.delete(this.recent.keys().next().value!)
      for (const waiter of [...(this.waiters.get(key) ?? [])]) {
        waiter.cleanup()
        waiter.resolve(event.data)
      }
    }
  }

  /**
   * Discard queued work that can no longer matter, so that transactions the RPC
   * will not serve cannot accumulate. Discovery is never blocked by the retry
   * backlog: advancing the cursor is what keeps the poller correct, and a
   * fresher transaction is likelier to carry a response someone is waiting for
   * than one that has already failed for minutes.
   *
   * This is lossy. An expired or evicted transaction may be the one carrying a
   * response, and its waiter then rejects at its own deadline.
   */
  /**
   * Record a signature as handled so discovery does not queue it again. Every
   * exit from the queue passes through here - processed, expired or evicted -
   * so that the bound holds when fetching fails as persistently as it succeeds.
   */
  private markSeen(signature: string): void {
    this.seen.add(signature)
    while (this.seen.size > this.maxPending * 2)
      this.seen.delete(this.seen.values().next().value!)
  }

  private trimQueue(): void {
    const cutoff = Date.now() - this.maxTransactionAgeMs
    for (const [signature, queued] of this.queue)
      if (queued.firstQueuedAt <= cutoff) {
        this.queue.delete(signature)
        this.markSeen(signature)
        this.expired++
      }
    if (this.queue.size <= this.maxPending) return
    // Rotation reorders the queue, so age has to be sorted for, not assumed.
    const byAge = [...this.queue.entries()].sort(
      (a, b) => a[1].firstQueuedAt - b[1].firstQueuedAt
    )
    for (const [signature] of byAge.slice(
      0,
      this.queue.size - this.maxPending
    )) {
      this.queue.delete(signature)
      this.markSeen(signature)
      this.evicted++
    }
  }

  /** The oldest cursor still within the rescan window, where a scan stops. */
  private scanBoundary(now: number): string | undefined {
    if (this.rescanWindowMs === 0) return this.cursor
    const cutoff = now - this.rescanWindowMs
    while (this.trail.length > 1 && this.trail[0].at < cutoff)
      this.trail.shift()
    return this.trail.length ? this.trail[0].signature : this.cursor
  }

  private commitCursor(head: string | undefined, now: number): void {
    if (!head || head === this.cursor) return
    this.cursor = head
    if (this.rescanWindowMs > 0) this.trail.push({ signature: head, at: now })
  }

  private async discover(signal: AbortSignal): Promise<void> {
    const now = Date.now()
    this.scan ??= { until: this.scanBoundary(now) }
    const scan = this.scan
    const page = await boundedRpc(
      () =>
        this.connection.getSignaturesForAddress(
          this.programId,
          {
            before: scan.before,
            until: scan.until,
            limit: this.pageSize,
          },
          'confirmed'
        ),
      signal,
      this.rpcTimeoutMs
    )
    scan.head ??= page[0]?.signature
    let complete = page.length < this.pageSize
    for (const entry of page) {
      if (
        entry.signature === scan.until ||
        (this.initialSlot !== undefined && entry.slot < this.initialSlot)
      ) {
        complete = true
        break
      }
      if (entry.signature === this.cursor) {
        scan.behindCursor = true
        continue
      }
      if (
        !entry.err &&
        !this.seen.has(entry.signature) &&
        !this.queue.has(entry.signature)
      ) {
        // Listed behind the cursor yet never handled: the RPC indexed it
        // after a newer transaction that an earlier scan already passed.
        if (scan.behindCursor) this.late++
        this.queue.set(entry.signature, { info: entry, firstQueuedAt: now })
      }
    }
    if (complete) {
      this.commitCursor(scan.head, now)
      this.scan = undefined
    } else {
      scan.before = page[page.length - 1].signature
    }
  }

  /**
   * Whether the RPC served a successful transaction without the data its
   * events are decoded from. A complete response always carries log messages
   * and inner instructions, even when empty, and a response instruction always
   * emits a response event.
   */
  private isIncomplete(
    tx: ParsedTransactionWithMeta,
    events: ChainSignaturesEvent[]
  ): boolean {
    const logs = tx.meta?.logMessages
    if (!logs || !tx.meta?.innerInstructions) return true
    return (
      logs.some((log) => log.startsWith(RESPONSE_INSTRUCTION_LOG)) &&
      !events.some((event) => RESPONSE_EVENTS.includes(event.name))
    )
  }

  private async tick(signal: AbortSignal): Promise<void> {
    // Discovery and processing can fail independently; queued work still drains
    // when signature listing fails, and a missing transaction stays queued
    // until it ages out.
    let failure: unknown
    try {
      await this.discover(signal)
    } catch (error) {
      failure = error
    }
    this.trimQueue()
    if (signal.aborted) throw signal.reason
    const batch = [...this.queue.keys()].slice(0, this.pageSize)
    const results: PromiseSettledResult<void>[] = []
    for (let offset = 0; offset < batch.length; offset += this.concurrency) {
      results.push(
        ...(await Promise.allSettled(
          batch
            .slice(offset, offset + this.concurrency)
            .map(async (signature) => {
              const tx = await boundedRpc(
                () =>
                  this.connection.getParsedTransaction(signature, {
                    commitment: 'confirmed',
                    maxSupportedTransactionVersion: 0,
                  }),
                signal,
                this.rpcTimeoutMs
              )
              if (!tx)
                throw new Error(`Transaction ${signature} is not available yet`)
              if (!tx.meta?.err) {
                const events = CpiEventParser.parseCpiEventsFromTransaction(
                  tx,
                  this.programId.toString(),
                  this.program
                )
                if (tx.meta?.logMessages)
                  for (const event of this.parser.parseLogs(
                    tx.meta.logMessages
                  ))
                    events.push(event as ChainSignaturesEvent)
                if (this.isIncomplete(tx, events)) {
                  // Retried like an unavailable transaction: marking it seen
                  // would drop its response for good.
                  const queued = this.queue.get(signature)
                  if (queued && !queued.incomplete) {
                    queued.incomplete = true
                    this.incomplete++
                  }
                  throw new Error(
                    `Transaction ${signature} was served without its logs or events`
                  )
                }
                this.dispatch(events)
              }
              this.queue.delete(signature)
              this.markSeen(signature)
            })
        ))
      )
      if (signal.aborted) throw signal.reason
    }
    if (signal.aborted) throw signal.reason
    for (let i = 0; i < results.length; i++) {
      const result = results[i]
      if (result.status === 'rejected') {
        // Rotate failed work so one unavailable transaction cannot starve others.
        const signature = batch[i]
        const entry = this.queue.get(signature)
        if (entry) {
          this.queue.delete(signature)
          this.queue.set(signature, entry)
        }
        failure ??= result.reason
      }
    }
    if (failure) throw failure
  }
}
