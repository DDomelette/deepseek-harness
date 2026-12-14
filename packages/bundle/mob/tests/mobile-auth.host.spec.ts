/** Device-cookie authentication for paired phones. */

import { createHash, createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import { PairedDeviceId } from '../src/device-brand.ts'
import { MobileAuth } from '../src/mobile-auth.ts'
import { RecordCredentials } from './browser-credentials.ts'

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const PHONE = PairedDeviceId('phone-1')

function cookieNameFor(authority: string): string {
  return `dsh-auth-${createHash('sha256').update(authority).digest('base64url')}`
}

function signedCookie(
  store: RecordCredentials,
  name: string,
  payload: unknown,
  envelope = 'v2',
): string {
  const record = store.record
  if (record?.kind !== 'grant' || typeof record.payload !== 'object' || record.payload === null) {
    throw new Error('test credential store has no signing secret')
  }
  const secret: unknown = Reflect.get(record.payload, 'secret')
  if (typeof secret !== 'string') throw new Error('test credential record has no string secret')
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const signature = createHmac('sha256', Buffer.from(secret, 'base64url')).update(body).digest('base64url')
  return `${name}=${envelope}.${body}.${signature}`
}

function credentials(store: RecordCredentials): CredentialProvider {
  return store
}

function createAuth(
  store: RecordCredentials,
  deviceLifetimeDays = 30,
  report?: (deviceId: PairedDeviceId, expiresAt: number) => void,
): Promise<MobileAuth> {
  return MobileAuth.create(credentials(store), deviceLifetimeDays, report)
}

function deviceEntry(
  id: string,
  label = id,
  window?: { readonly lifetimeDays: number; readonly expiresAt: number },
): Record<string, unknown> {
  return {
    id,
    label,
    registeredAt: 1_700_000_000_000,
    lastSeenAt: 1_700_000_000_000,
    ...window ?? {},
  }
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';', 1)[0]!
}

function request(authority = '127.0.0.1:3080', cookie?: string): ConnectionTrustRequest {
  return {
    headers: {
      host: authority,
      ...cookie === undefined ? {} : { cookie },
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('MobileAuth device cookies', () => {
  it('mints a v2 cookie bound to the authority and the registry window of its device', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const store = new RecordCredentials()
    const expiresAt = Date.now() + 30 * DAY_MILLISECONDS
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'HUAWEI JAD-AL50', { lifetimeDays: 30, expiresAt })],
    })
    const auth = await createAuth(store)
    const setCookie = auth.issueDeviceCookie('192.168.0.126:3080', PHONE)

    expect(setCookie).toMatch(/; Max-Age=2592000; Path=\/; Expires=.*; HttpOnly; SameSite=Strict$/u)
    const pair = cookiePair(setCookie)
    expect(pair.startsWith('dsh-auth-')).toBe(true)
    expect(pair.split('=')[1]?.startsWith('v2.')).toBe(true)
    expect(auth.deviceIdOf(request('192.168.0.126:3080', pair))).toBe(PHONE)
    expect(auth.deviceIdOf(request('192.168.0.127:3080', pair))).toBeUndefined()
    expect(auth.deviceIdOf(request('192.168.0.126:3080', `${pair}x`))).toBeUndefined()
    expect(auth.deviceIdOf({ headers: { host: '192.168.0.126:3080' } })).toBeUndefined()

    vi.setSystemTime(expiresAt + 1)
    expect(auth.deviceIdOf(request('192.168.0.126:3080', pair))).toBeUndefined()
  })

  it('gives a device the registry does not hold the configured default window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const auth = await createAuth(new RecordCredentials(), 14)

    expect(auth.deviceLifetimeDays).toBe(14)
    expect(auth.issueDeviceCookie('127.0.0.1:3080', PHONE)).toMatch(/; Max-Age=1209600;/u)
  })

  it('takes the registry window as the authority and shortens on the next request', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-24T00:00:00.000Z'))
    const store = new RecordCredentials()
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', {
        lifetimeDays: 30,
        expiresAt: Date.parse('2026-09-23T00:00:00.000Z'),
      })],
    })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie('127.0.0.1:3080', PHONE))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBe(PHONE)

    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', {
        lifetimeDays: 1,
        expiresAt: Date.parse('2026-08-25T00:00:00.000Z'),
      })],
    })
    await auth.refreshPairedDevices()
    vi.setSystemTime(new Date('2026-08-25T00:00:01.000Z'))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBeUndefined()
  })

  it('rejects an unregistered device cookie and a device revoked after activation', async () => {
    const store = new RecordCredentials()
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie('127.0.0.1:3080', PHONE))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBeUndefined()

    store.setPairedDevices({ version: 1, devices: [deviceEntry('phone-1')] })
    await auth.refreshPairedDevices()
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBe(PHONE)

    store.setPairedDevices({ version: 1, devices: [] })
    await auth.refreshPairedDevices()
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBeUndefined()
  })

  it('rejects a binned device cookie and re-admits it on restore', async () => {
    const store = new RecordCredentials()
    store.setPairedDevices({ version: 1, devices: [deviceEntry('phone-1')] })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie('127.0.0.1:3080', PHONE))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBe(PHONE)

    store.setPairedDevices({ version: 1, devices: [{ ...deviceEntry('phone-1'), revokedAt: 1_700_100_000_000 }] })
    await auth.refreshPairedDevices()
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBeUndefined()

    store.setPairedDevices({ version: 1, devices: [deviceEntry('phone-1')] })
    await auth.refreshPairedDevices()
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBe(PHONE)
  })

  it('keeps a legacy entry on the expiry its cookie payload carries', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-24T00:00:00.000Z'))
    const store = new RecordCredentials()
    store.setPairedDevices({ version: 1, devices: [deviceEntry('phone-1')] })
    const auth = await createAuth(store, 180)
    const cookie = cookiePair(auth.issueDeviceCookie('127.0.0.1:3080', PHONE))

    vi.setSystemTime(new Date('2027-02-01T00:00:00.000Z'))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBe(PHONE)
    vi.setSystemTime(new Date('2027-02-21T00:00:00.000Z'))
    expect(auth.deviceIdOf(request('127.0.0.1:3080', cookie))).toBeUndefined()
  })

  it('fails loud on a malformed paired-device registry during activation', async () => {
    const store = new RecordCredentials()
    store.setPairedDevices({ version: 9, devices: [] })
    await expect(createAuth(store)).rejects.toThrow(/paired-devices/u)

    const tooLong = new RecordCredentials()
    tooLong.setPairedDevices({ version: 1, devices: [] })
    await expect(createAuth(tooLong, Number.MAX_SAFE_INTEGER)).rejects.toThrow(/safe timestamp range/u)

    const malformedSecret = new RecordCredentials()
    malformedSecret.record = { kind: 'grant', payload: { version: 1, secret: 'not-a-secret' } }
    await expect(createAuth(malformedSecret)).rejects.toThrow(/invalid secret/u)
  })

  it('stages no refresh for a device whose entry carries no window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const store = new RecordCredentials()
    store.setPairedDevices({ version: 1, devices: [deviceEntry('phone-1')] })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie(authority, PHONE))

    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()
  })

  it('mints a zero-age cookie for a device whose registry window already elapsed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const store = new RecordCredentials()
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', {
        lifetimeDays: 1,
        expiresAt: Date.now() - DAY_MILLISECONDS,
      })],
    })
    const auth = await createAuth(store)
    const setCookie = auth.issueDeviceCookie(authority, PHONE)

    expect(setCookie).toMatch(/; Max-Age=0; Path=\/; Expires=.*; HttpOnly; SameSite=Strict$/u)
    expect(auth.deviceIdOf(request(authority, cookiePair(setCookie)))).toBeUndefined()
  })

  it('refreshes an aligned cookie after an extension and never revives a lapsed one', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const store = new RecordCredentials()
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', {
        lifetimeDays: 30,
        expiresAt: Date.now() + 30 * DAY_MILLISECONDS,
      })],
    })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie(authority, PHONE))

    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()

    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', {
        lifetimeDays: 60,
        expiresAt: Date.now() + 60 * DAY_MILLISECONDS,
      })],
    })
    await auth.refreshPairedDevices()
    const refreshed = auth.renewedDeviceCookie(request(authority, cookie))
    expect(refreshed).toMatch(/; Max-Age=5184000; Path=\/; Expires=.*; HttpOnly; SameSite=Strict$/u)
    expect(auth.deviceIdOf(request(authority, cookiePair(refreshed!)))).toBe(PHONE)

    // The old payload stays bounded until the replacement reaches the phone.
    vi.setSystemTime(Date.now() + 31 * DAY_MILLISECONDS)
    expect(auth.deviceIdOf(request(authority, cookie))).toBeUndefined()
    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()
  })

  it('stages no refresh for a refused, shortened, or aligned credential', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const store = new RecordCredentials()
    const window = (lifetimeDays: number, expiresAt: number): Record<string, unknown> =>
      deviceEntry('phone-1', 'phone-1', { lifetimeDays, expiresAt })
    store.setPairedDevices({ version: 1, devices: [window(1, Date.now() + DAY_MILLISECONDS)] })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie(authority, PHONE))

    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()
    expect(auth.renewedDeviceCookie(request(authority))).toBeUndefined()

    store.setPairedDevices({ version: 1, devices: [window(1, Date.now() + 12 * 60 * 60 * 1000)] })
    await auth.refreshPairedDevices()
    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()

    vi.setSystemTime(Date.now() + 2 * DAY_MILLISECONDS)
    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeUndefined()
  })

  it('reports the expiry of every device cookie it mints, renewals included', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const expiresAt = Date.now() + 30 * DAY_MILLISECONDS
    const store = new RecordCredentials()
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', { lifetimeDays: 30, expiresAt })],
    })
    const issued: { deviceId: PairedDeviceId; expiresAt: number }[] = []
    const auth = await createAuth(store, 30, (deviceId, expiry) => {
      issued.push({ deviceId, expiresAt: expiry })
    })

    const cookie = cookiePair(auth.issueDeviceCookie(authority, PHONE))
    expect(issued).toEqual([{ deviceId: PHONE, expiresAt }])

    const extended = Date.now() + 90 * DAY_MILLISECONDS
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', { lifetimeDays: 90, expiresAt: extended })],
    })
    await auth.refreshPairedDevices()
    expect(auth.renewedDeviceCookie(request(authority, cookie))).toBeDefined()
    expect(issued).toEqual([
      { deviceId: PHONE, expiresAt },
      { deviceId: PHONE, expiresAt: extended },
    ])
  })

  it('names the device an accepted request belongs to and rejects other cookie versions', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T12:00:00.000Z'))
    const authority = '192.168.0.126:3080'
    const store = new RecordCredentials()
    store.setPairedDevices({
      version: 1,
      devices: [deviceEntry('phone-1', 'phone-1', { lifetimeDays: 30, expiresAt: Date.now() + 30 * DAY_MILLISECONDS })],
    })
    const auth = await createAuth(store)
    const cookie = cookiePair(auth.issueDeviceCookie(authority, PHONE))

    expect(auth.deviceIdOf(request(authority, cookie))).toBe(PHONE)
    expect(auth.deviceIdOf(request(authority))).toBeUndefined()

    const apiCookie = signedCookie(store, cookieNameFor(authority), {
      version: 2,
      authority,
      issuedAt: Date.now(),
      expiresAt: Date.now() + DAY_MILLISECONDS,
      id: 'operator-api',
    })
    expect(auth.deviceIdOf(request(authority, apiCookie))).toBeUndefined()

    const launchCookie = signedCookie(store, cookieNameFor(authority), {
      version: 1,
      authority,
      issuedAt: Date.now(),
      expiresAt: Date.now() + DAY_MILLISECONDS,
    }, 'v1')
    expect(auth.deviceIdOf(request(authority, launchCookie))).toBeUndefined()
  })
})
