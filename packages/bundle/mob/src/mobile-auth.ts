/**
 * Device-cookie authentication for phones approved through the pairing handshake.
 * The signed v2 cookie shares the operator browser-session secret, so existing
 * paired-device cookies keep their authority, lifetime, and revocation rules.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialProvider, CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { PairedDeviceId } from './device-brand.ts'
import type { PairedDevice } from './device-types.ts'
import { listDevices } from './devices.ts'
import { header, requestAuthority } from './request-authority.ts'

const AUTH_RECORD_KEY = credentialKey('client-connection', 'browser-session')
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const SECRET_BYTES = 32
const COOKIE_PREFIX = 'dsh-auth-'
const COOKIE_PAYLOAD_VERSION = 1
const DEVICE_COOKIE_PAYLOAD_VERSION = 2
const API_COOKIE_PAYLOAD_VERSION = 3
const STORED_SECRET_VERSION = 1
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/

interface StoredSecretPayload {
  readonly version: typeof STORED_SECRET_VERSION
  readonly secret: string
}

interface LaunchCookiePayload {
  readonly version: typeof COOKIE_PAYLOAD_VERSION
  readonly authority: string
  readonly issuedAt: number
  readonly expiresAt: number
}

interface DeviceCookiePayload {
  readonly version: typeof DEVICE_COOKIE_PAYLOAD_VERSION
  readonly authority: string
  readonly issuedAt: number
  readonly expiresAt: number
  /** Registry id of the device this cookie authenticates. */
  readonly deviceId: PairedDeviceId
}

interface ApiCookiePayload extends Omit<LaunchCookiePayload, 'version'> {
  readonly version: typeof API_COOKIE_PAYLOAD_VERSION
  readonly id: string
}

type CookiePayload = LaunchCookiePayload | DeviceCookiePayload | ApiCookiePayload

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function encodeBase64Url(value: Uint8Array): string {
  return Buffer.from(value).toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '')
}

function decodeBase64Url(value: string): Buffer | undefined {
  if (!BASE64URL_PATTERN.test(value) || value.length % 4 === 1) return undefined
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const decoded = Buffer.from(value.replaceAll('-', '+').replaceAll('_', '/') + padding, 'base64')
  return encodeBase64Url(decoded) === value ? decoded : undefined
}

function devicesById(devices: readonly PairedDevice[]): ReadonlyMap<PairedDeviceId, PairedDevice> {
  return new Map(devices.map(device => [device.id, device]))
}

function canonicalSecret(value: unknown): Buffer | undefined {
  if (typeof value !== 'string') return undefined
  const decoded = decodeBase64Url(value)
  if (decoded === undefined || decoded.byteLength !== SECRET_BYTES) return undefined
  return decoded
}

function storedSecret(record: CredentialRecord | undefined): Buffer | undefined {
  if (record === undefined) return undefined
  if (record.kind !== 'grant' || !isRecord(record.payload)
    || record.payload.version !== STORED_SECRET_VERSION) {
    throw new Error('client-connection: browser-session credential record has an unsupported format')
  }
  const secret = canonicalSecret(record.payload.secret)
  if (secret === undefined) {
    throw new Error('client-connection: browser-session credential record has an invalid secret')
  }
  return secret
}

function cookieName(authority: string): string {
  return COOKIE_PREFIX + encodeBase64Url(createHash('sha256').update(authority).digest())
}

/** Read the exact generated cookie without implementing general Cookie parsing. */
function cookieValue(headerValue: string, name: string): string | undefined {
  let found: string | undefined
  for (const segment of headerValue.split(';')) {
    const at = segment.indexOf('=')
    if (at === -1 || segment.slice(0, at).trim() !== name) continue
    if (found !== undefined) return undefined
    found = segment.slice(at + 1).trim()
  }
  return found
}

/** Serialize the fixed browser-session attributes; generated names and values are cookie-safe base64url. */
function sessionCookie(
  name: string,
  value: string,
  expiresAt: number,
  maxAgeSeconds: number,
  secure: boolean,
): string {
  const attributes = `${name}=${value}; Max-Age=${String(maxAgeSeconds)}; Path=/; Expires=${new Date(expiresAt).toUTCString()}; HttpOnly; SameSite=Strict`
  return secure ? `${attributes}; Secure` : attributes
}

function signature(secret: Buffer, body: string): Buffer {
  return createHmac('sha256', secret).update(body).digest()
}

function encodeCookie(payload: CookiePayload, secret: Buffer): string {
  const body = encodeBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'))
  return `v${payload.version}.${body}.${encodeBase64Url(signature(secret, body))}`
}

function decodeCookie(value: string, secret: Buffer): CookiePayload | undefined {
  const parts = value.split('.')
  const [envelope, body, encodedSignature] = parts
  const version = envelope === 'v1'
    ? COOKIE_PAYLOAD_VERSION
    : envelope === 'v2'
      ? DEVICE_COOKIE_PAYLOAD_VERSION
      : envelope === 'v3'
        ? API_COOKIE_PAYLOAD_VERSION
        : undefined
  if (parts.length !== 3 || version === undefined || body === undefined || encodedSignature === undefined) {
    return undefined
  }
  const actualSignature = decodeBase64Url(encodedSignature)
  if (actualSignature === undefined) return undefined
  const expectedSignature = signature(secret, body)
  if (actualSignature.byteLength !== expectedSignature.byteLength
    || !timingSafeEqual(actualSignature, expectedSignature)) return undefined
  let decoded: unknown
  try {
    const bodyBytes = decodeBase64Url(body)
    if (bodyBytes === undefined) return undefined
    decoded = JSON.parse(bodyBytes.toString('utf8'))
  } catch (_invalidJson) {
    return undefined
  }
  if (!isRecord(decoded)
    || decoded.version !== version
    || typeof decoded.authority !== 'string'
    || !Number.isSafeInteger(decoded.issuedAt)
    || !Number.isSafeInteger(decoded.expiresAt)) return undefined
  const authority = decoded.authority
  const issuedAt = decoded.issuedAt as number
  const expiresAt = decoded.expiresAt as number
  if (version === API_COOKIE_PAYLOAD_VERSION) {
    if (typeof decoded.id !== 'string' || decoded.id === '') return undefined
    return { version: API_COOKIE_PAYLOAD_VERSION, authority, id: decoded.id, issuedAt, expiresAt }
  }
  if (version === DEVICE_COOKIE_PAYLOAD_VERSION) {
    if (typeof decoded.deviceId !== 'string' || decoded.deviceId === '') return undefined
    return {
      version: DEVICE_COOKIE_PAYLOAD_VERSION,
      authority,
      deviceId: PairedDeviceId(decoded.deviceId),
      issuedAt,
      expiresAt,
    }
  }
  return { version: COOKIE_PAYLOAD_VERSION, authority, issuedAt, expiresAt }
}

async function initializeSecret(credentials: CredentialProvider): Promise<Buffer> {
  const generated: StoredSecretPayload = {
    version: STORED_SECRET_VERSION,
    secret: encodeBase64Url(randomBytes(SECRET_BYTES)),
  }
  const record = await credentials.modifyRecord(AUTH_RECORD_KEY, (current) => {
    if (current !== undefined) {
      storedSecret(current)
      return Promise.resolve(undefined)
    }
    return Promise.resolve({ kind: 'grant', payload: generated })
  })
  const secret = storedSecret(record)
  if (secret === undefined) {
    throw new Error('client-connection: browser-session credential record was not created')
  }
  return secret
}

/** Read the signed cookie named for this request authority. */
function readAuthorityCookie(
  headers: ConnectionTrustRequest['headers'],
  authority: string | undefined,
  secret: Buffer,
): CookiePayload | undefined {
  if (authority === undefined) return undefined
  const rawCookie = header(headers, 'cookie')
  if (rawCookie === undefined) return undefined
  const value = cookieValue(rawCookie, cookieName(authority))
  if (value === undefined) return undefined
  const payload = decodeCookie(value, secret)
  return payload?.authority === authority ? payload : undefined
}

/** A device-cookie issuer and verifier bound to one browser-session signing secret. */
export class MobileAuth {
  /** Default credential window in days for a legacy or not-yet-windowed device entry. */
  readonly deviceLifetimeDays: number
  private pairedDevices: ReadonlyMap<PairedDeviceId, PairedDevice>

  private constructor(
    private readonly credentials: CredentialProvider,
    private readonly secret: Buffer,
    deviceLifetimeDays: number,
    pairedDevices: ReadonlyMap<PairedDeviceId, PairedDevice>,
    private readonly reportDeviceCookie: (deviceId: PairedDeviceId, expiresAt: number) => void,
  ) {
    const window = deviceLifetimeDays * DAY_MILLISECONDS
    if (!Number.isSafeInteger(deviceLifetimeDays) || deviceLifetimeDays < 1
      || !Number.isSafeInteger(window) || !Number.isSafeInteger(Date.now() + window)) {
      throw new Error('client-connection: device lifetime exceeds the safe timestamp range')
    }
    this.deviceLifetimeDays = deviceLifetimeDays
    this.pairedDevices = pairedDevices
  }

  /**
   * Initialize device authentication from the current browser-session secret and paired-device registry.
   * @param credentials - persistent credential provider for the Web profile.
   * @param deviceLifetimeDays - default window in days for a legacy or not-yet-windowed device entry.
   * @param reportDeviceCookie - receives every device-cookie expiry this activation mints.
   * @returns the initialized device authenticator.
   */
  static async create(
    credentials: CredentialProvider,
    deviceLifetimeDays: number,
    reportDeviceCookie: (deviceId: PairedDeviceId, expiresAt: number) => void = () => {},
  ): Promise<MobileAuth> {
    const secret = await initializeSecret(credentials)
    return new MobileAuth(
      credentials,
      secret,
      deviceLifetimeDays,
      devicesById(await listDevices(credentials)),
      reportDeviceCookie,
    )
  }

  /**
   * Mint a device cookie for one approved device.
   * @param authority - canonical `host:port` the cookie is bound to.
   * @param deviceId - registry id of the approved device.
   * @param secure - whether the listener minting this cookie serves TLS.
   * @returns the complete `Set-Cookie` value.
   */
  issueDeviceCookie(authority: string, deviceId: PairedDeviceId, secure = false): string {
    const issuedAt = Date.now()
    return this.mintDeviceCookie(authority, deviceId, issuedAt, this.deviceWindowEnd(deviceId, issuedAt), secure)
  }

  /**
   * Re-read the paired-device registry so registration, revocation, and lifetime changes reach request checks.
   * @returns nothing; the refreshed registry is installed before it resolves.
   */
  async refreshPairedDevices(): Promise<void> {
    this.pairedDevices = devicesById(await listDevices(this.credentials))
  }

  /**
   * The accepted paired device one request's cookie authenticates.
   * @param request - request headers carrying Host and Cookie.
   * @returns the active device record, or undefined for a missing, refused, revoked, or expired credential.
   */
  deviceOf(request: ConnectionTrustRequest): PairedDevice | undefined {
    const payload = this.acceptedDevicePayload(request)
    return payload === undefined ? undefined : this.pairedDevices.get(payload.deviceId)
  }

  /**
   * The device id one request's accepted cookie names.
   * @param request - request headers carrying Host and Cookie.
   * @returns the device id, or undefined for a missing, refused, revoked, or expired credential.
   */
  deviceIdOf(request: ConnectionTrustRequest): PairedDeviceId | undefined {
    return this.acceptedDevicePayload(request)?.deviceId
  }

  /**
   * A replacement device cookie when the registry window outlives the credential the phone holds.
   * @param request - headers and TCP peer of an authenticated request.
   * @param secure - whether the listener serving this request uses TLS.
   * @returns the replacement `Set-Cookie`, or undefined when the credential is already aligned or refused.
   */
  renewedDeviceCookie(request: ConnectionTrustRequest, secure = false): string | undefined {
    const payload = this.acceptedDevicePayload(request)
    if (payload === undefined) return undefined
    const expiresAt = this.pairedDevices.get(payload.deviceId)?.expiresAt
    if (expiresAt === undefined || expiresAt <= payload.expiresAt) return undefined
    return this.mintDeviceCookie(payload.authority, payload.deviceId, Date.now(), expiresAt, secure)
  }

  /** End of one device's delivery window, defaulting for an entry that carries none. */
  private deviceWindowEnd(deviceId: PairedDeviceId, issuedAt: number): number {
    return this.pairedDevices.get(deviceId)?.expiresAt
      ?? issuedAt + this.deviceLifetimeDays * DAY_MILLISECONDS
  }

  /** One device-cookie `Set-Cookie` value whose payload and attributes end at `expiresAt`. */
  private mintDeviceCookie(
    authority: string,
    deviceId: PairedDeviceId,
    issuedAt: number,
    expiresAt: number,
    secure: boolean,
  ): string {
    const value = encodeCookie({
      version: DEVICE_COOKIE_PAYLOAD_VERSION,
      authority,
      deviceId,
      issuedAt,
      expiresAt,
    }, this.secret)
    this.reportDeviceCookie(deviceId, expiresAt)
    return sessionCookie(
      cookieName(authority), value, expiresAt, Math.max(0, Math.floor((expiresAt - issuedAt) / 1000)), secure,
    )
  }

  /** The decoded payload of the authority-bound cookie this request carries, when it has one. */
  private cookiePayload(request: ConnectionTrustRequest): CookiePayload | undefined {
    const authority = requestAuthority(request.headers)
    return readAuthorityCookie(request.headers, authority, this.secret)
  }

  /** The accepted device payload one request carries, or undefined when its credentials are refused. */
  private acceptedDevicePayload(request: ConnectionTrustRequest): DeviceCookiePayload | undefined {
    const payload = this.cookiePayload(request)
    return payload?.version === DEVICE_COOKIE_PAYLOAD_VERSION && this.accepts(payload) ? payload : undefined
  }

  /** Whether a device cookie is inside its signed lifetime and its registry entry remains active. */
  private accepts(payload: DeviceCookiePayload): boolean {
    const now = Date.now()
    if (!(payload.issuedAt <= now && payload.expiresAt > now && payload.expiresAt > payload.issuedAt)) return false
    const device = this.pairedDevices.get(payload.deviceId)
    return device !== undefined && device.revokedAt === undefined && now < (device.expiresAt ?? payload.expiresAt)
  }
}
