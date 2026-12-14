import { Context } from '@deepseek-ai/cordis'
import { CredentialProvider, credentialKey, type CredentialKey, type CredentialRecord, type CredentialRecordEntry } from '@deepseek-ai/dsh-credentials'
import { onTestFinished } from 'vitest'

/** Key of the durable signing secret, as MobileAuth writes it. */
export const BROWSER_SESSION_KEY = credentialKey('client-connection', 'browser-session')
/** Key of the paired-device registry. */
export const PAIRED_DEVICES_KEY = credentialKey('client-connection', 'paired-devices')

/** Mutable credential-record double for device authentication tests. */
export class RecordCredentials extends CredentialProvider {
  /** The browser-session secret record, the key this double was built around. */
  record: CredentialRecord | undefined
  /** Records stored under any other key, addressed by their raw key string. */
  readonly keyed = new Map<string, CredentialRecord>()
  discardWrites = false
  reads = 0
  modifies = 0
  /** Mutations that actually stored a record. */
  writes = 0
  private writeQueue = Promise.resolve()

  constructor() {
    const ctx = new Context()
    super(ctx)
    onTestFinished(() => ctx.fiber.dispose())
  }

  override resolve(): never { throw new Error('Reference resolution is outside this fixture') }
  override describe(): never { throw new Error('Reference description is outside this fixture') }
  override set(): never { throw new Error('Reference writes are outside this fixture') }
  override unset(): never { throw new Error('Reference removal is outside this fixture') }
  override describeRecord(): never { throw new Error('Record description is outside this fixture') }

  override listRecords(): Promise<readonly CredentialRecordEntry[]> {
    const records: CredentialRecordEntry[] = []
    if (this.record !== undefined) records.push({ key: BROWSER_SESSION_KEY, kind: this.record.kind })
    for (const [key, record] of this.keyed) records.push({ key: key as CredentialKey, kind: record.kind })
    return Promise.resolve(records)
  }

  override readRecord(key: CredentialKey): Promise<CredentialRecord | undefined> {
    this.reads += 1
    return Promise.resolve(this.current(key))
  }

  override modifyRecord(
    key: CredentialKey,
    mutate: (current: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>,
  ): Promise<CredentialRecord | undefined> {
    this.modifies += 1
    const saved = this.writeQueue.then(async () => {
      const current = this.current(key)
      const next = await mutate(current)
      if (next === undefined) return current
      if (this.discardWrites) return undefined
      this.write(key, next)
      return this.current(key)
    })
    this.writeQueue = saved.then(() => {}, () => {})
    return saved
  }

  override async deleteRecord(key: CredentialKey = BROWSER_SESSION_KEY): Promise<void> {
    await this.writeQueue
    if (String(key) === String(BROWSER_SESSION_KEY)) this.record = undefined
    else this.keyed.delete(String(key))
  }

  /** Seed the paired-device registry record with a payload. */
  setPairedDevices(payload: unknown): void {
    this.keyed.set(String(PAIRED_DEVICES_KEY), { kind: 'grant', payload })
  }

  private current(key: CredentialKey): CredentialRecord | undefined {
    return String(key) === String(BROWSER_SESSION_KEY) ? this.record : this.keyed.get(String(key))
  }

  private write(key: CredentialKey, next: CredentialRecord): void {
    this.writes += 1
    if (String(key) === String(BROWSER_SESSION_KEY)) this.record = next
    else this.keyed.set(String(key), next)
  }
}
