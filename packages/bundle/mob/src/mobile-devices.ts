/**
 * Paired-phone service: owns the device registry, device-cookie provider,
 * Device Hub association, and the non-owner RemoteAccess policy. The phone
 * authenticates as `mobile-device`; the operator's Token provider remains the
 * only owner path.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-device-hub'
import type { DeviceId, DeviceLoginIdentity } from '@deepseek-ai/dsh-device-hub/types'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-workspace'
import type { ServerResponse } from 'node:http'
import { mobileAccessPolicy, type MobileAccessWorkspace } from './access-policy.ts'
import { PairedDeviceId } from './device-brand.ts'
import type { PairedDevice, RegisterDeviceRequest } from './device-types.ts'
import { listDevices, PAIRED_DEVICES_RECORD_KEY, purgeDevice, recordCredentialExpiry, registerDevice, renameDevice, restoreDevice, revokeDevice, setDeviceLifetime, touchDevice } from './devices.ts'
import { MobileAuth } from './mobile-auth.ts'
import { requestAuthority } from './request-authority.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Paired-phone registry and non-owner device authentication. */
    mobileDevices: MobileDevices
  }
}

/** Configuration for the paired-phone service. */
export interface MobileDevicesConfig {
  /** Default delivery window in days for a newly paired or legacy device. */
  readonly deviceLifetimeDays: number
}

interface DevicePeerEntry {
  readonly peer: PeerScope
  readonly device: PairedDevice
}

/** Registry, authentication provider, and policy for paired phones. */
export class MobileDevices extends Service {
  static inject = ['connection', 'connection.authentication', 'credentials', 'remoteAccess', 'deviceHub']

  private readonly config: MobileDevicesConfig
  private auth!: MobileAuth
  private readonly devicePeers = new Map<PairedDeviceId, DevicePeerEntry>()

  /**
   * @param ctx - plugin context owning the device registry and provider.
   * @param config - validated default device lifetime.
   */
  constructor(ctx: Context, config: MobileDevicesConfig) {
    super(ctx, 'mobileDevices')
    this.config = config
  }

  /** Load the signing secret and registry, then register authentication and access. */
  protected async [Service.init](): Promise<void> {
    this.auth = await MobileAuth.create(
      this.ctx.credentials,
      this.config.deviceLifetimeDays,
      (deviceId, expiresAt) => {
        void recordCredentialExpiry(this.ctx.credentials, deviceId, expiresAt).catch((error: unknown) => {
          this.ctx.logger.warn(
            'mob: could not record the credential expiry of device "%s": %s',
            deviceId,
            String(error),
          )
        })
      },
    )
    this.ctx.effect(() => this.ctx.connection.authentication.register({
      authenticate: request => this.authenticate(request),
    }), 'mob: device authentication provider')
    this.ctx.effect(() => this.ctx.remoteAccess.registerPolicy('mobile-device', mobileAccessPolicy({
      workspaces: () => this.accessWorkspaces(),
    })), 'mob: mobile access policy')
    this.ctx.effect(() => this.ctx.on('credentials/record-updated', (key) => {
      if (key !== PAIRED_DEVICES_RECORD_KEY) return
      void this.reload().catch((error: unknown) => {
        this.ctx.logger.warn('mob: could not re-read the paired-device registry: %s', String(error))
      })
    }), 'mob: paired-device record changes')
    this.ctx.effect(() => this.ctx.on('connection/request', async (request, response, next) => {
      try {
        this.noteRequest(request, response)
      } catch (error: unknown) {
        this.ctx.logger.warn('mob: could not record a device request: %s', String(error))
      }
      await next()
    }), 'mob: device request bookkeeping')
    this.ctx.effect(() => async () => {
      const peers = [...this.devicePeers.values()]
      this.devicePeers.clear()
      await Promise.allSettled(peers.map(entry => entry.peer.dispose()))
    }, 'mob: device peers')
  }

  /**
   * List every paired device, including binned entries.
   * @returns the stored devices in registration order.
   */
  list(): Promise<readonly PairedDevice[]> {
    return listDevices(this.ctx.credentials)
  }

  /**
   * Register one newly approved phone.
   * @param request - operator label and optional hardware fingerprint.
   * @returns the stored device entry.
   */
  async register(request: RegisterDeviceRequest): Promise<PairedDevice> {
    const device = await registerDevice(this.ctx.credentials, request, this.config.deviceLifetimeDays)
    await this.auth.refreshPairedDevices()
    return device
  }

  /**
   * Move one device to the recycle bin and close its live Peer.
   * @param deviceId - id of the device to bin.
   * @returns true when an active device was binned.
   */
  async revoke(deviceId: PairedDeviceId): Promise<boolean> {
    const binned = await revokeDevice(this.ctx.credentials, deviceId)
    if (binned) await this.reload()
    return binned
  }

  /**
   * Restore one binned device and admit its existing cookie again.
   * @param deviceId - id of the device to restore.
   * @returns true when a binned device was restored.
   */
  async restore(deviceId: PairedDeviceId): Promise<boolean> {
    const restored = await restoreDevice(this.ctx.credentials, deviceId)
    if (restored) await this.reload()
    return restored
  }

  /**
   * Remove one binned device permanently.
   * @param deviceId - id of the device to remove.
   * @returns true when a binned device was removed.
   */
  async purge(deviceId: PairedDeviceId): Promise<boolean> {
    const removed = await purgeDevice(this.ctx.credentials, deviceId)
    if (removed) await this.reload()
    return removed
  }

  /**
   * Rename one active or binned device.
   * @param deviceId - id of the device to rename.
   * @param label - new operator-visible label.
   * @returns true when a registered device was renamed.
   */
  async rename(deviceId: PairedDeviceId, label: string): Promise<boolean> {
    const renamed = await renameDevice(this.ctx.credentials, deviceId, label)
    if (renamed) await this.reload()
    return renamed
  }

  /**
   * Set one device's delivery window and restart its countdown.
   * @param deviceId - id of the device to reschedule.
   * @param days - window in days.
   * @returns true when a registered device was rescheduled.
   */
  async setLifetime(deviceId: PairedDeviceId, days: number): Promise<boolean> {
    const updated = await setDeviceLifetime(this.ctx.credentials, deviceId, days)
    if (updated) await this.reload()
    return updated
  }

  /**
   * Record that one device authenticated, subject to the registry's touch throttle.
   * @param deviceId - id of the device that made the request.
   * @returns true when the stored last-seen time advanced.
   */
  touch(deviceId: PairedDeviceId): Promise<boolean> {
    return touchDevice(this.ctx.credentials, deviceId)
  }

  /**
   * Mint the cookie one paired phone receives after approval.
   * @param request - request naming the authority and TLS state.
   * @param deviceId - id of the approved device.
   * @returns the complete `Set-Cookie` value, or undefined when Host cannot identify the authority.
   */
  issueCookie(request: ConnectionTrustRequest, deviceId: PairedDeviceId): string | undefined {
    const authority = requestAuthority(request.headers)
    if (authority === undefined) return undefined
    const secure = this.ctx.get('webServer')?.protocol === 'https:'
    return this.auth.issueDeviceCookie(authority, deviceId, secure)
  }

  /** Admit a request carrying a valid device cookie. */
  private authenticate(request: ConnectionTrustRequest): PeerScope | undefined {
    const device = this.auth.deviceOf(request)
    return device === undefined ? undefined : this.devicePeer(device)
  }

  /** Reuse one live Peer per device, binding it to the Device Hub once. */
  private devicePeer(device: PairedDevice): PeerScope {
    const existing = this.devicePeers.get(device.id)
    if (existing !== undefined) {
      if (!existing.peer.signal.aborted) return existing.peer
      this.devicePeers.delete(device.id)
    }
    const peer = this.ctx.connection.createPeer({
      principal: { kind: 'mobile-device', deviceId: device.id },
      interactions: 'answer',
    })
    const entry: DevicePeerEntry = { peer, device }
    this.devicePeers.set(device.id, entry)
    peer.ctx.effect(() => () => {
      if (this.devicePeers.get(device.id) === entry) this.devicePeers.delete(device.id)
    }, 'mob: device peer lifetime')
    this.bindDeviceHub(peer, device)
    return peer
  }

  /** Attach the admitted device to the directory for the Peer's lifetime. */
  private bindDeviceHub(peer: PeerScope, device: PairedDevice): void {
    const identity: DeviceLoginIdentity = {
      id: brandString<DeviceId>(device.id),
      kind: 'phone',
      secure: this.ctx.get('webServer')?.protocol === 'https:',
      loginAt: device.registeredAt,
    }
    try {
      const dispose = this.ctx.deviceHub.bind(peer, identity)
      peer.ctx.effect(() => dispose, 'mob: device-hub binding')
    } catch (error: unknown) {
      this.ctx.logger.warn('mob: could not bind device "%s" to the device hub: %s', device.id, String(error))
    }
  }

  /** Close one device's live Peer, if any. */
  private async closeDevicePeer(deviceId: PairedDeviceId): Promise<void> {
    const entry = this.devicePeers.get(deviceId)
    if (entry === undefined) return
    this.devicePeers.delete(deviceId)
    await entry.peer.dispose()
  }

  /** Refresh the cookie registry and close Peers whose device is gone, revoked, or expired. */
  private async reload(): Promise<void> {
    await this.auth.refreshPairedDevices()
    const devices = await listDevices(this.ctx.credentials)
    const active = new Set(devices
      .filter(device => device.revokedAt === undefined && (device.expiresAt === undefined || device.expiresAt > Date.now()))
      .map(device => device.id))
    await Promise.all([...this.devicePeers.keys()].filter(id => !active.has(id)).map(id => this.closeDevicePeer(id)))
  }

  /** Stage a renewed cookie and last-seen bookkeeping for an authenticated device request. */
  private noteRequest(request: ConnectionTrustRequest, response: ServerResponse): void {
    const secure = this.ctx.get('webServer')?.protocol === 'https:'
    const renewed = this.auth.renewedDeviceCookie(request, secure)
    if (renewed !== undefined) response.appendHeader('set-cookie', renewed)
    const deviceId = this.auth.deviceIdOf(request)
    if (deviceId === undefined) return
    void this.touch(deviceId).catch((error: unknown) => {
      this.ctx.logger.warn('mob: could not record the last-seen time of device "%s": %s', deviceId, String(error))
    })
  }

  /** Workspace/Session facts read by the access policy. */
  private accessWorkspaces(): readonly MobileAccessWorkspace[] {
    const registry = this.ctx.get('workspaceRegistry')
    if (registry === undefined) return []
    return registry.list().map(workspace => ({
      id: workspace.id,
      sessionIds: workspace.sessionIds,
    }))
  }
}
