/**
 * The host half of the phone-access layer: paired-phone authentication and
 * management, the `mob` join-URL namespace, and the `/pair*` handshake routes.
 * Serving on an explicitly named network interface belongs to `dsh-web-app`;
 * this plugin rebinds nothing and writes no terminal output.
 * @module @deepseek-ai/dsh-mob
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { MobJoinController } from './controller.ts'
import { MobileDevices } from './mobile-devices.ts'
import { PairingSessions } from './pairing.ts'
import { registerPairingRoutes } from './routes.ts'

/** Configuration for the paired-phone bundle. */
export interface Config {
  /** Default delivery window in days for a newly paired or legacy device. */
  readonly deviceLifetimeDays: number
}

/** Validated default device lifetime for the paired-phone service. */
export const Config: z<Partial<Config>, Config> = z.object({
  deviceLifetimeDays: z.natural().min(1).max(365).default(1),
})

/** Stable Cordis plugin name. */
export const name = 'mob-join'

/** Services the phone routes read directly; the device service waits for its own dependencies. */
export const inject = ['webServer', 'connection']

/**
 * Mount the paired-phone service, the join-URL namespace, and the handshake routes.
 * @param ctx - plugin context.
 * @param config - validated default device lifetime.
 */
export function apply(ctx: Context, config: Config = Config({})): void {
  ctx.plugin(MobJoinController)
  ctx.plugin(MobileDevices, { deviceLifetimeDays: config.deviceLifetimeDays })
  const pairing = new PairingSessions()
  ctx.inject(['mobileDevices'], (scope) => {
    scope.effect(() => registerPairingRoutes(scope, pairing))
  })
}
