/**
 * Browser files retained by fork CI while upstream keeps the complete browser corpus.
 *
 * The upstream browser corpus encodes the upstream client surface and its goldens. Fork CI runs
 * the shared keyless browser snapshots and the fork-owned suites that cover approved D1-D4
 * behavior and retained fork settings. The remaining browser scenarios run only in upstream CI.
 */
/** Environment variable selecting the browser-suite scope. */
export const WEB_SNAPSHOT_SCOPE_ENV = 'DSH_WEB_SNAPSHOT_SCOPE'

/** Files executed by the fork-scoped web browser lane. */
export const WEB_SNAPSHOT_FORK_FILES: readonly string[] = [
  // Keyless browser snapshot adapters shared with upstream.
  'apps/web/tests/chat-preset.snapshot.ts',
  'apps/web/tests/code-language.snapshot.ts',
  'apps/web/tests/message-feedback-protocol.snapshot.ts',
  'apps/web/tests/minimal-preset.snapshot.ts',
  'apps/web/tests/preset-migration.snapshot.ts',
  'apps/web/tests/session-send-message.snapshot.ts',
  'apps/web/tests/sidechat-branch-reminder.snapshot.ts',
  'apps/web/tests/subagent-fork-schedule.snapshot.ts',
  // Fork-owned browser scenarios.
  'apps/web/tests/archived-sessions-settings.e2e.ts',
  'apps/web/tests/legacy-engine.e2e.ts',
  'apps/web/tests/mcp-config.e2e.ts',
  'apps/web/tests/mobile-drawer.e2e.ts',
  'apps/web/tests/notes-refresh.e2e.ts',
  'apps/web/tests/phone-pairing.e2e.ts',
  'apps/web/tests/settings-mobile.e2e.ts',
  'apps/web/tests/skills-settings.e2e.ts',
  // Shared suites guarding approved D1-D4 behavior and the retained fork settings.
  'apps/web/tests/additional-locales.e2e.ts',
  // Seven generic Token/Device Hub cases; its QR, pairing and Remote connection settings cases stay upstream-only.
  'apps/web/tests/browser-device-profiles.e2e.ts',
  'apps/web/tests/agent-preset-authoring.e2e.ts',
  'apps/web/tests/client-plugin-live.e2e.ts',
  'apps/web/tests/deepseek-messages-settings.e2e.ts',
  'apps/web/tests/models-settings.e2e.ts',
  'apps/web/tests/models-settings-recovery.e2e.ts',
  'apps/web/tests/onboarding-deepseek-config.e2e.ts',
  'apps/web/tests/onboarding-native.e2e.ts',
  'apps/web/tests/onboarding-usable-provider.e2e.ts',
  'apps/web/tests/plugin-config.e2e.ts',
  'apps/web/tests/plugin-manager.e2e.ts',
  'apps/web/tests/pwa-manifest.e2e.ts',
  'apps/web/tests/session-archive-active.e2e.ts',
  'apps/web/tests/session-unarchive.e2e.ts',
  'apps/web/tests/settings-chrome.e2e.ts',
  'apps/web/tests/sidebar-drawer.e2e.ts',
  'apps/web/tests/sidebar-right.e2e.ts',
  'apps/web/tests/skill-menu-plugin-change.e2e.ts',
  'apps/web/tests/workspace-management.e2e.ts',
]

/** Which browser inventory a run selects: the complete upstream corpus or the fork's required subset. */
export type WebSnapshotScope = 'upstream' | 'fork'

/**
 * Parse the browser scope from its environment value.
 * @param raw - `DSH_WEB_SNAPSHOT_SCOPE`; unset or empty selects upstream.
 * @returns The selected scope.
 * @throws Error when the value is not `upstream` or `fork`.
 */
export function resolveWebSnapshotScope(raw: string | undefined): WebSnapshotScope {
  if (raw === undefined || raw === '') return 'upstream'
  if (raw === 'upstream' || raw === 'fork') return raw
  throw new Error(`${WEB_SNAPSHOT_SCOPE_ENV} must be upstream or fork, got ${JSON.stringify(raw)}.`)
}
