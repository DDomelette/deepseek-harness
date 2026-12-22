/**
 * MCP server roster tab: settings-managed rows with hot enablement switches
 * plus read-only cordis.yml-declared rows, over the `mcpServers` Remote
 * snapshot. The status dot reports mount lifecycle only — a settled ('ready')
 * mount is not a proven live connection.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  McpServerListEntry, McpServerStatus,
} from '@deepseek-ai/dsh-api-remotes/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconPlusOutlineMedium, IconSearchOutlineMedium, IconSettingsOutlineMedium,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { AddServerForm, type NewServerDraft } from './AddServerForm.tsx'
import { EditServerForm, type ServerPatch } from './EditServerForm.tsx'
import type { McpRosterState, McpServerSettingsEntry } from './mcp-tab-controller.ts'
import type { McpLocaleKey } from './locales.ts'
import css from './McpSettingsTab.module.css'

/** Registration-side face the MCP tab's slot entry injects. */
export interface McpSettingsTabInjected {
  hooks: {
    /** Latest roster read, bound by the renderer as `useRoster`. */
    roster: SnapshotStore<McpRosterState>
  }
  /**
   * Read a current Host roster, containing settings-managed and declarative rows.
   * @param showLoading - Show initial loading feedback while retrying.
   * @returns Settlement of the read and publication of its result.
   */
  load: (showLoading?: boolean) => Promise<void>
  /**
   * Write one settings-managed row's enablement through the settings scope.
   * @param serverName - the row's server name.
   * @param enabled - the target enablement.
   * @returns settlement of the queued settings write.
   */
  setEnabled: (serverName: string, enabled: boolean) => Promise<void>
  /**
   * Persist one new server from a validated form draft.
   * @param draft - the composed entry, secrets included.
   * @returns null on acceptance, otherwise the locale key of the failure.
   */
  addServer: (draft: NewServerDraft) => Promise<McpLocaleKey | null>
  /**
   * Read one settings-managed row's redacted entry for the edit form.
   * @param serverName - the row's server name.
   * @returns the accepted redacted entry, or undefined while the scope holds none.
   */
  readEntry: (serverName: string) => McpServerSettingsEntry | undefined
  /**
   * Apply one incremental patch as per-field path ops; unchanged and blank
   * secret fields keep their stored values.
   * @param serverName - the row's server name.
   * @param patch - the fields the user changed.
   * @returns null after the writes, otherwise the locale key of the failure.
   */
  updateServer: (serverName: string, patch: ServerPatch) => Promise<McpLocaleKey | null>
  /**
   * Remove one settings-managed server entry.
   * @param serverName - the row's server name.
   * @returns settlement of the queued settings clear.
   */
  removeServer: (serverName: string) => Promise<McpLocaleKey | null>
}

/** Full component props assembled by the Settings slot renderer. */
export type McpSettingsTabProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.mcp'>
  & InjectFace<McpSettingsTabInjected>

/** Locale key of each mount-lifecycle status. */
const STATUS_KEYS = {
  connecting: 'connecting',
  ready: 'ready',
  failed: 'failed',
} satisfies Record<McpServerStatus, McpLocaleKey>

/** Whether a roster row matches the local name query. */
function matches(entry: McpServerListEntry, normalizedQuery: string): boolean {
  return normalizedQuery.length === 0
    || entry.serverName.toLocaleLowerCase().includes(normalizedQuery)
}

/** Render the MCP server roster with search, per-row switches, and the add entry. */
export function McpSettingsTab({
  useRoster, load, setEnabled, addServer, readEntry, updateServer, removeServer, t,
}: McpSettingsTabProps): ReactNode {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{
    serverName: string
    entry: McpServerSettingsEntry | undefined
  } | null>(null)
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const state = useRoster(snapshot => snapshot)
  const active = useRef(true)

  useEffect(() => {
    if (state.status === 'idle') void load()
  }, [load, state.status])

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredEntries = useMemo(
    () => state.status === 'ready'
      ? state.snapshot.entries.filter(entry => matches(entry, normalizedQuery))
      : [],
    [normalizedQuery, state],
  )

  const retry = (): void => {
    void load(true)
  }

  const startAdding = useCallback((): void => {
    setAdding(true)
  }, [])

  const cancelAdding = useCallback((): void => {
    setAdding(false)
  }, [])

  const finishAdding = useCallback((): void => {
    setAdding(false)
    void load()
  }, [load])

  const startEditing = useCallback((serverName: string): void => {
    setEditing({ serverName, entry: readEntry(serverName) })
  }, [readEntry])

  const finishEditing = useCallback((): void => {
    setEditing(null)
    void load()
  }, [load])

  const cancelEditing = useCallback((): void => {
    setEditing(null)
  }, [])

  // Flip a row, then re-read the roster either way: the Host answers the new
  // mount lifecycle asynchronously, and the roster is the authority even for
  // a refused write. A failed refresh falls back to the retryable error state.
  const toggle = useCallback((entry: McpServerListEntry): void => {
    setPending(entry.serverName)
    let write: Promise<void>
    try {
      write = Promise.resolve(setEnabled(entry.serverName, !entry.enabled))
    } catch (_synchronousWriteFailure) {
      write = Promise.resolve()
    }
    void write
      .then(() => load(), () => load())
      .then(() => { if (active.current) setPending(null) })
  }, [load, setEnabled])

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      {adding && state.status === 'ready' ? (
        <AddServerForm
          existingNames={state.snapshot.entries.map(entry => entry.serverName)}
          addServer={addServer}
          t={t}
          onDone={finishAdding}
          onCancel={cancelAdding}
        />
      ) : null}
      {!adding && state.status === 'loading' ? <p className={css.status}>{t('loading')}</p> : null}
      {/* jscpd:ignore-start -- Settings plugins own their failure visibility, retry lifecycle, and styling. */}
      {!adding && state.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{t('error')}</p>
          <button type="button" onClick={retry}>{t('retry')}</button>
        </div>
      ) : null}
      {/* jscpd:ignore-end */}
      {!adding && state.status === 'ready' ? (
        <div className={css.catalog}>
          <div className={css.toolbar}>
            <label className={css.search}>
              <IconSearchOutlineMedium aria-hidden="true" />
              <span className={css.visuallyHidden}>{t('search')}</span>
              <input
                type="search"
                value={query}
                placeholder={t('search')}
                aria-label={t('search')}
                onChange={(event) => { setQuery(event.currentTarget.value) }}
              />
            </label>
            <Button
              variant="outline"
              size="sm"
              className={css.addButton}
              icon={<IconPlusOutlineMedium aria-hidden="true" />}
              aria-label={t('addServer')}
              onClick={startAdding}
            />
          </div>
          <div className={css.catalogHeading}>
            <h3>{t('servers')}</h3>
            <span data-server-count={filteredEntries.length}>{filteredEntries.length}</span>
          </div>
          {state.snapshot.entries.length === 0 ? <p className={css.status}>{t('empty')}</p> : null}
          {state.snapshot.entries.length > 0 && filteredEntries.length === 0
            ? <p className={css.status}>{t('emptySearch')}</p>
            : null}
          {filteredEntries.length > 0 ? (
            <ul className={css.cards}>
              {filteredEntries.map((row) => {
                const isEditing = editing?.serverName === row.serverName
                return (
                  <ServerRow
                    key={row.serverName}
                    row={row}
                    isEditing={isEditing}
                    current={isEditing ? editing?.entry : undefined}
                    pending={pending === row.serverName}
                    t={t}
                    updateServer={updateServer}
                    removeServer={removeServer}
                    onStartEdit={startEditing}
                    onToggle={toggle}
                    onEditDone={finishEditing}
                    onEditCancel={cancelEditing}
                  />
                )
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

interface ServerRowProps {
  row: McpServerListEntry
  isEditing: boolean
  current: McpServerSettingsEntry | undefined
  pending: boolean
  t: (key: McpLocaleKey) => string
  updateServer: McpSettingsTabInjected['updateServer']
  removeServer: McpSettingsTabInjected['removeServer']
  onStartEdit: (serverName: string) => void
  onToggle: (entry: McpServerListEntry) => void
  onEditDone: () => void
  onEditCancel: () => void
}

function ServerRow({
  row, isEditing, current, pending, t, updateServer, removeServer, onStartEdit, onToggle, onEditDone, onEditCancel,
}: ServerRowProps): ReactNode {
  const declarative = row.source === 'declarative'
  const status = row.status
  const statusLabel = status === null ? null : t(STATUS_KEYS[status])
  const handleUpdate = useCallback(
    (patch: ServerPatch) => updateServer(row.serverName, patch),
    [row.serverName, updateServer],
  )
  const handleRemove = useCallback(
    () => removeServer(row.serverName),
    [row.serverName, removeServer],
  )

  return (
    <li className={css.card} data-server-name={row.serverName}>
      <div className={css.cardContent}>
        <div className={css.cardMain}>
          <strong className={css.cardTitle} title={row.serverName}>{row.serverName}</strong>
          {status === 'failed' && row.error !== undefined ? (
            <p className={css.errorText}>{row.error}</p>
          ) : null}
        </div>
        <span className={css.cardTrailing}>
          {declarative ? (
            <span className={css.managedTag}>{t('declarativeTag')}</span>
          ) : null}
          {declarative ? (
            <span className={css.configTag} data-enabled={row.enabled ? 'true' : 'false'}>
              {t(row.enabled ? 'enabledTag' : 'disabledTag')}
            </span>
          ) : null}
          {statusLabel !== null ? (
            <span
              className={css.statusDot}
              data-status={status}
              role="img"
              aria-label={statusLabel}
              title={statusLabel}
            />
          ) : null}
          <button
            type="button"
            className={css.gearButton}
            aria-label={t('settings')}
            disabled={declarative}
            {...(declarative ? { title: t('declarativeTag') } : {})}
            onClick={() => { onStartEdit(row.serverName) }}
          >
            <IconSettingsOutlineMedium aria-hidden="true" />
          </button>
          <button
            type="button"
            className={css.switch}
            role="switch"
            aria-checked={row.enabled}
            aria-label={row.serverName}
            disabled={declarative || pending}
            {...(declarative ? { title: t('declarativeTag') } : {})}
            onClick={() => { onToggle(row) }}
          />
        </span>
      </div>
      {isEditing && current === undefined ? <p className={css.editFailure}>{t('loadFailed')}</p> : null}
      {isEditing && current !== undefined ? (
        <div className={css.editArea}>
          <EditServerForm
            serverName={row.serverName}
            entry={current}
            updateServer={handleUpdate}
            removeServer={handleRemove}
            t={t}
            onDone={onEditDone}
            onCancel={onEditCancel}
          />
        </div>
      ) : null}
    </li>
  )
}
