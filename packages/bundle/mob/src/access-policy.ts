/**
 * RemoteAccess policy for one paired phone. The phone is a non-owner principal
 * limited to user-level chat, Session, Workspace, attachment, question, pin,
 * and note actions; host administration and device management remain owner-only.
 */

import type { RemoteAccessAction, RemoteAccessBinding, RemoteAccessPolicy, RemoteAccessRole } from '@deepseek-ai/dsh-api-remote-access/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PrincipalMap } from '@deepseek-ai/dsh-typert-protocol'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type {} from './device-types.ts'

type MobileDevicePrincipal = PrincipalMap['mobile-device']

/** One Workspace projection the policy can bind; archived Sessions are optional until D3 restores them. */
export interface MobileAccessWorkspace {
  readonly id: WorkspaceId
  readonly sessionIds: readonly SessionId[]
  readonly archivedSessionIds?: readonly SessionId[]
}

/** Synchronous Workspace facts read on every binding computation. */
export interface MobileAccessFacts {
  readonly workspaces: () => readonly MobileAccessWorkspace[]
}

const GLOBAL_ACTIONS: readonly RemoteAccessAction[] = [
  // Shared viewer reads.
  'commands/list',
  'llm/listConfigurableProviders',
  'llm/listProviders',
  'desktopFiles/canOpen',
  'session/control',
  'session/list',
  'models/catalog',
  'pluginEvents/follow',
  'productAnalytics/enabled',
  'productAnalytics/report',
  'productAnalytics/watchPolicy',
  'speech/cancelPreparation',
  'speech/catalog',
  'speech/follow',
  'speech/prepare',
  'speech/transcribe',
  'workspace/follow',
  // User-level chat and Workspace reads.
  'session/search',
  'session/create',
  'workspace/create',
  'workspace/initializeDefault',
  'settings/describe',
  'permissionPresets/catalog',
  'agentPresets/composed',
  'agentPresets/list',
  'agentPresets/read',
  'agentPresets/select',
  // Fork-only sidebar and notes capabilities.
  'sessionPins/list',
  'sessionPins/reorderFlat',
  'sessionPins/reorderGroup',
  'sessionPins/setPinned',
  'notes/materialAddImage',
  'notes/materialAddText',
  'notes/materialAnalyze',
  'notes/materialArchive',
  'notes/materialAsk',
  'notes/materialList',
  'notes/materialRemove',
  'notes/materialRename',
  'notes/materialReorder',
  'notes/materialRestore',
  'notes/materialThread',
  'notes/materialUpdate',
  'notes/sessionArchive',
  'notes/sessionCreate',
  'notes/sessionList',
  'notes/sessionRestore',
  'notes/sessionSelect',
  'notes/settingsRead',
  'notes/settingsUpdate',
]

const SESSION_ACTIONS: readonly RemoteAccessAction[] = [
  // Shared reader Session surface.
  'commands/list',
  'fileReferences/list',
  'fileUploads/upload',
  'goals/get',
  'goals/edit',
  'goals/clear',
  'goals/complete',
  'goals/create',
  'goals/pause',
  'goals/resume',
  'job/list',
  'job/follow',
  'session/attachment',
  'session/control',
  'session/events',
  'session/follow',
  'session/list',
  'session/observeEvent',
  'session/observeProjections',
  'session/observeState',
  'session/page',
  'session/projections',
  'session/state',
  'sessionReferenceResolver/candidates',
  'userQuestions/answer',
  'userQuestions/attachWait',
  'session/wait',
  'skills/list',
  'toolResults/watch',
  'workspace/follow',
  'event:api-session/activity',
  'event:api-session/added',
  'event:api-session/error',
  'event:api-session/removed',
  'event:api-session/status',
  // Phone chat and Session management.
  'session/prompt',
  'session/cancel',
  'session/fork',
  'session/rename',
  'session/create',
  'session/selectModel',
  'session/updateQueue',
  'session/delete',
  'job/kill',
  'sessionPins/list',
  'sessionPins/reorderFlat',
  'sessionPins/reorderGroup',
  'sessionPins/setPinned',
  'agentPresets/composed',
  'agentPresets/list',
  'agentPresets/read',
  'agentPresets/select',
  'permissionPresets/catalog',
  'workspace/archiveSession',
  'workspace/unarchiveSession',
  'workspace/insertSessionBefore',
  'workspace/pinSession',
  'workspace/unpinSession',
]

const WORKSPACE_ACTIONS: readonly RemoteAccessAction[] = [
  'workspace/follow',
  'workspace/create',
  'workspace/initializeDefault',
  'workspace/rename',
  'workspace/delete',
  'workspace/insertBefore',
  'workspace/insertSessionBefore',
  'workspace/archiveSession',
  'workspace/unarchiveSession',
  'workspace/archiveAllSessions',
  'workspace/pinSession',
  'workspace/unpinSession',
  'session/create',
]

const GLOBAL_ROLE: RemoteAccessRole<'global'> = {
  name: 'mob:mobile-global',
  resource: 'global',
  actions: GLOBAL_ACTIONS,
}

const SESSION_ROLE: RemoteAccessRole<'session'> = {
  name: 'mob:mobile-session',
  resource: 'session',
  actions: SESSION_ACTIONS,
}

const WORKSPACE_ROLE: RemoteAccessRole<'workspace'> = {
  name: 'mob:mobile-workspace',
  resource: 'workspace',
  actions: WORKSPACE_ACTIONS,
}

/**
 * Build the policy bound to every Workspace and Session the phone can use.
 * @param facts - synchronous Workspace projection read for each binding computation.
 * @returns the policy registered for the `mobile-device` principal kind.
 */
export function mobileAccessPolicy(facts: MobileAccessFacts): RemoteAccessPolicy<MobileDevicePrincipal> {
  return {
    bindings(): readonly RemoteAccessBinding[] {
      const bindings: RemoteAccessBinding[] = [{ role: GLOBAL_ROLE, resource: { kind: 'global' } }]
      const boundSessions = new Set<string>()
      for (const workspace of facts.workspaces()) {
        bindings.push({ role: WORKSPACE_ROLE, resource: { kind: 'workspace', id: workspace.id } })
        for (const sessionId of [...workspace.sessionIds, ...workspace.archivedSessionIds ?? []]) {
          const key = String(sessionId)
          if (boundSessions.has(key)) continue
          boundSessions.add(key)
          bindings.push({ role: SESSION_ROLE, resource: { kind: 'session', id: sessionId } })
        }
      }
      return bindings
    },
  }
}
