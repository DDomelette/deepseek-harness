/** Browser-local group selection and membership editing over the Host inventory. */

import { useCallback, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsStore, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  ALL_GROUP, groupIncludes, type GroupMemberRef, type PluginGroup, type createPluginGroupsStore,
} from './groups-store.ts'
import type { PluginInventoryLocaleKey } from './locales/inventory.ts'
import css from './PluginGroupControls.module.css'

/** One selectable membership candidate: its stable key and display label. */
export interface PluginGroupCandidate extends GroupMemberRef {
  readonly label: string
}

/** The selected group's membership and delete actions. */
function SelectedGroupActions({ group, actions, t, onAdd }: {
  readonly group: PluginGroup
  readonly actions: PropsStore<ReturnType<typeof createPluginGroupsStore>>['actions']
  readonly t: Translate<PluginInventoryLocaleKey>
  readonly onAdd: () => void
}): ReactNode {
  const addPlugins = useCallback((): void => { onAdd() }, [onAdd])
  const deleteGroup = useCallback((): void => { actions.removeGroup(group.id) }, [actions, group.id])
  return (
    <>
      <Button onClick={addPlugins}>{t('addPlugins')}</Button>
      <Button onClick={deleteGroup}>{t('groupDelete')}</Button>
    </>
  )
}

/**
 * Edit persistent presentation groups without changing Host plugin configuration.
 * @param props - present inventory candidates, group state, store actions and translated copy.
 * @returns group toolbar and its name and membership dialogs.
 */
export function PluginGroupControls({ groups, selected, entries, actions, t }: {
  readonly groups: readonly PluginGroup[]
  readonly selected: string
  readonly entries: readonly PluginGroupCandidate[]
  readonly actions: PropsStore<ReturnType<typeof createPluginGroupsStore>>['actions']
  readonly t: Translate<PluginInventoryLocaleKey>
}): ReactNode {
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const group = groups.find(candidate => candidate.id === selected)
  const uniqueEntries = useMemo(
    () => [...new Map(entries.map(entry => [entry.key, entry])).values()],
    [entries],
  )
  const normalized = query.trim().toLocaleLowerCase()
  const available = uniqueEntries.filter(entry => entry.label.toLocaleLowerCase().includes(normalized))

  const openCreate = useCallback((): void => { setName(''); setCreating(true) }, [])
  const closeCreate = useCallback((): void => { setCreating(false) }, [])
  const editName = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setName(event.currentTarget.value) }, [])
  const saveGroup = useCallback((event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed === '') return
    actions.addGroup(randomUUID(), trimmed)
    setCreating(false)
  }, [actions, name])
  const selectGroup = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    actions.select(event.currentTarget.value)
  }, [actions])
  const openEdit = useCallback((): void => { setQuery(''); setEditing(true) }, [])
  const closeEdit = useCallback((): void => { setEditing(false) }, [])
  const editQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setQuery(event.currentTarget.value) }, [])

  return (
    <div className={css.toolbar}>
      <label>
        <span className={css.label}>{t('groups')}</span>
        <select className={css.groupSelect} value={selected} onChange={selectGroup}>
          <option value={ALL_GROUP}>{`${t('groupsAll')} (${String(uniqueEntries.length)})`}</option>
          {groups.map(item => (
            <option key={item.id} value={item.id}>
              {`${item.name} (${String(uniqueEntries.filter(entry => groupIncludes(item, entry)).length)})`}
            </option>
          ))}
        </select>
      </label>
      <Button onClick={openCreate}>{t('groupAdd')}</Button>
      {group === undefined
        ? null
        : <SelectedGroupActions group={group} actions={actions} t={t} onAdd={openEdit} />}
      <Modal title={t('groupDialogTitle')} open={creating} onClose={closeCreate} closeLabel={t('cancel')}>
        <form className={css.dialog} onSubmit={saveGroup}>
          <input autoFocus value={name} aria-label={t('groupNamePlaceholder')}
            placeholder={t('groupNamePlaceholder')} onChange={editName} />
          <Button type="submit" disabled={name.trim() === ''}>{t('save')}</Button>
        </form>
      </Modal>
      <Modal title={t('pickerTitle')} open={editing && group !== undefined} onClose={closeEdit} closeLabel={t('cancel')}>
        <div className={css.dialog}>
          <input type="search" value={query} aria-label={t('search')}
            placeholder={t('search')} onChange={editQuery} />
          <div className={css.members}>
            {available.length === 0 && <p>{t('pickerNoMatch')}</p>}
            {group !== undefined && available.map(entry => (
              <label key={entry.key} className={css.member}>
                <input
                  type="checkbox"
                  checked={groupIncludes(group, entry)}
                  onChange={(event) => {
                    if (event.currentTarget.checked) actions.addEntries(group.id, [entry.key])
                    else {
                      actions.removeEntry(group.id, entry.key)
                      if (entry.legacy !== undefined) actions.removeEntry(group.id, entry.legacy)
                    }
                  }}
                />
                <span>{entry.label}</span>
              </label>
            ))}
          </div>
          <Button onClick={closeEdit}>{t('done')}</Button>
        </div>
      </Modal>
    </div>
  )
}
