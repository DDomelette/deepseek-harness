/** Access decision for the raw streaming upload route. */

import type { RemoteAccessService } from '@deepseek-ai/dsh-api-remote-access'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'

/**
 * Decide whether a caller may use the raw upload route for one Session.
 * @param remoteAccess - Host policy service; absent leaves the route owner-only.
 * @param request - upload request whose query names the target Session.
 * @param peer - authenticated caller.
 * @returns true for the owner, or when RemoteAccess allows `fileUploads/upload` on the Session.
 */
export function fileUploadAccess(
  remoteAccess: Pick<RemoteAccessService, 'decide'> | undefined,
  request: Request,
  peer: PeerScope,
): boolean {
  if (peer.principal.kind === 'owner') return true
  if (remoteAccess === undefined) return false
  const sessionId = new URL(request.url).searchParams.get('sessionId')
  if (sessionId === null || sessionId === '') return false
  return remoteAccess.decide({
    principal: peer.principal,
    action: 'fileUploads/upload',
    resources: [{ kind: 'session', id: brandString<SessionId>(sessionId) }],
  }).kind === 'allow'
}
