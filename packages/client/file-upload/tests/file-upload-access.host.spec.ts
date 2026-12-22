import { Context } from '@deepseek-ai/cordis'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import type { Principal, PrincipalMap } from '@deepseek-ai/dsh-typert-protocol'
import { describe, expect, it, vi } from 'vitest'
import { fileUploadAccess } from '../src/access.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'test-mobile': { readonly kind: 'test-mobile'; readonly device: string }
  }
}

const PHONE: PrincipalMap['test-mobile'] = { kind: 'test-mobile', device: 'phone-1' }

async function mountedPeer(principal: Principal): Promise<{
  readonly peer: Peer
  readonly dispose: () => Promise<void>
}> {
  const ctx = new Context()
  const peer = new Peer(ctx, { principal })
  return { peer, dispose: () => peer.dispose() }
}

function request(sessionId?: string): Request {
  const suffix = sessionId === undefined ? '' : `?sessionId=${sessionId}`
  return new Request(`http://host/api/session/uploadFileBinary${suffix}`, { method: 'POST' })
}

describe('background file upload access', () => {
  it('allows a non-owner Peer when RemoteAccess accepts the Session upload', async () => {
    const { peer, dispose } = await mountedPeer(PHONE)
    const decide = vi.fn(() => ({ kind: 'allow' } as const))

    expect(fileUploadAccess({ decide }, request('s1'), peer)).toBe(true)
    expect(decide).toHaveBeenCalledWith({
      principal: PHONE,
      action: 'fileUploads/upload',
      resources: [{ kind: 'session', id: 's1' }],
    })
    await dispose()
  })

  it('refuses a non-owner Peer when RemoteAccess denies the Session upload', async () => {
    const { peer, dispose } = await mountedPeer(PHONE)
    const decide = vi.fn(() => ({ kind: 'deny', reason: 'no-allow' } as const))

    expect(fileUploadAccess({ decide }, request('s1'), peer)).toBe(false)
    await dispose()
  })

  it('allows the owner even when RemoteAccess is absent', async () => {
    const { peer, dispose } = await mountedPeer({ kind: 'owner' })
    const decide = vi.fn(() => ({ kind: 'deny', reason: 'no-allow' } as const))

    expect(fileUploadAccess(undefined, request('s1'), peer)).toBe(true)
    expect(fileUploadAccess({ decide }, request('s1'), peer)).toBe(true)
    expect(decide).not.toHaveBeenCalled()
    await dispose()
  })

  it('refuses a non-owner without a policy service or a Session id', async () => {
    const { peer, dispose } = await mountedPeer(PHONE)
    const decide = vi.fn(() => ({ kind: 'allow' } as const))

    expect(fileUploadAccess(undefined, request('s1'), peer)).toBe(false)
    expect(fileUploadAccess({ decide }, request(), peer)).toBe(false)
    expect(decide).not.toHaveBeenCalled()
    await dispose()
  })
})
