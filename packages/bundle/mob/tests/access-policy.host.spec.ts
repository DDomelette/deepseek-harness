/** RemoteAccess policy for a non-owner paired phone. */

import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import RemoteAccessService, { type RemoteAccessAction, type RemoteAccessResource } from '@deepseek-ai/dsh-api-remote-access'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { afterEach, describe, expect, it } from 'vitest'
import { PairedDeviceId } from '../src/device-brand.ts'
import { mobileAccessPolicy } from '../src/access-policy.ts'
import type { MobileAccessFacts } from '../src/access-policy.ts'
import type {} from '../src/device-types.ts'

const PHONE_ID = PairedDeviceId('phone-1')
const PHONE = { kind: 'mobile-device', deviceId: PHONE_ID } as const
const GLOBAL: RemoteAccessResource = { kind: 'global' }
const W1 = brandString<WorkspaceId>('w1')
const W2 = brandString<WorkspaceId>('w2')
const S1 = brandString<SessionId>('s1')
const S2 = brandString<SessionId>('s2')
const S3 = brandString<SessionId>('s3')
const S4 = brandString<SessionId>('s4')
const WORKSPACE = (id: WorkspaceId): RemoteAccessResource => ({ kind: 'workspace', id })
const SESSION = (id: SessionId): RemoteAccessResource => ({ kind: 'session', id })

const FACTS: MobileAccessFacts = {
  workspaces: () => [
    { id: W1, sessionIds: [S1, S2] },
    { id: W2, sessionIds: [S3] },
  ],
}

const roots: Context[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose()))
})

async function setup(): Promise<{ decide: (action: RemoteAccessAction, resources: RemoteAccessResource[]) => boolean }> {
  const ctx = new Context()
  roots.push(ctx)
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccessService)
  ctx.remoteAccess.registerPolicy('mobile-device', mobileAccessPolicy(FACTS))
  return {
    decide: (action, resources) => ctx.remoteAccess.decide({ principal: PHONE, action, resources }).kind === 'allow',
  }
}

describe('mobile device access policy', () => {
  it('allows user-level chat, Session, Workspace, attachment, question, pin, and note actions', async () => {
    const { decide } = await setup()

    expect(decide('session/list', [GLOBAL])).toBe(true)
    expect(decide('session/prompt', [SESSION(S1)])).toBe(true)
    expect(decide('session/delete', [SESSION(S1)])).toBe(true)
    expect(decide('sessionPins/setPinned', [SESSION(S1)])).toBe(true)
    expect(decide('sessionPins/list', [GLOBAL])).toBe(true)
    expect(decide('fileUploads/upload', [SESSION(S1)])).toBe(true)
    expect(decide('userQuestions/answer', [SESSION(S1)])).toBe(true)
    expect(decide('userQuestions/attachWait', [SESSION(S1)])).toBe(true)
    expect(decide('notes/sessionList', [GLOBAL])).toBe(true)
    expect(decide('settings/describe', [GLOBAL])).toBe(true)
    expect(decide('permissionPresets/catalog', [GLOBAL])).toBe(true)
    expect(decide('agentPresets/list', [GLOBAL])).toBe(true)
    expect(decide('agentPresets/select', [GLOBAL])).toBe(true)
    expect(decide('workspace/follow', [GLOBAL])).toBe(true)
    expect(decide('workspace/create', [GLOBAL])).toBe(true)
    expect(decide('workspace/archiveSession', [WORKSPACE(W1)])).toBe(true)
    expect(decide('workspace/pinSession', [WORKSPACE(W1), SESSION(S1)])).toBe(true)
    expect(decide('event:api-session/status', [SESSION(S1)])).toBe(true)
  })

  it('denies host administration, credentials, plugin, terminal, filesystem, and settings writes', async () => {
    const { decide } = await setup()

    expect(decide('settings/update', [GLOBAL])).toBe(false)
    expect(decide('pluginManager/listPlugins', [GLOBAL])).toBe(false)
    expect(decide('pluginMarket/search', [GLOBAL])).toBe(false)
    expect(decide('credentials/describe', [GLOBAL])).toBe(false)
    expect(decide('account/getProfile', [GLOBAL])).toBe(false)
    expect(decide('terminal/list', [GLOBAL])).toBe(false)
    expect(decide('terminal/create', [SESSION(S1)])).toBe(false)
    expect(decide('workspaceFiles/read', [WORKSPACE(W1)])).toBe(false)
    expect(decide('mob/joinUrl', [GLOBAL])).toBe(false)
    expect(decide('liveshareShares/create', [GLOBAL])).toBe(false)
    expect(decide('permissionPresets/set', [GLOBAL])).toBe(false)
    expect(decide('commands/execute', [SESSION(S1)])).toBe(false)
    expect(decide('readAloud/synthesize', [GLOBAL])).toBe(false)
    expect(decide('cuaAccess/requestPermission', [GLOBAL])).toBe(false)
  })

  it('binds only Sessions named by the configured Workspaces', async () => {
    const { decide } = await setup()

    expect(decide('session/prompt', [SESSION(S2)])).toBe(true)
    expect(decide('session/prompt', [SESSION(S3)])).toBe(true)
    expect(decide('session/prompt', [SESSION(S4)])).toBe(false)
    expect(decide('event:api-session/status', [SESSION(S1)])).toBe(true)
    expect(decide('event:api-session/status', [SESSION(S4)])).toBe(false)
    expect(decide('workspace/follow', [WORKSPACE(W2)])).toBe(true)
    expect(decide('workspace/follow', [WORKSPACE(brandString<WorkspaceId>('w3'))])).toBe(false)
  })
})
