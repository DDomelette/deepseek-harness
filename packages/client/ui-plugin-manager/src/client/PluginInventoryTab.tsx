/** Read-only Host plugin inventory with browser-local presentation groups. */

import {
  useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode,
} from 'react'
import type { PluginInventorySnapshot } from '@deepseek-ai/dsh-api-remotes/client'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import {
  IconChevronDownOutlineRegular, IconCloseOutlineRegular, IconSearchOutlineRegular, Menu, StateDot, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { StateDotState, TagTone } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import { PluginGroupControls, type PluginGroupCandidate } from './PluginGroupControls.tsx'
import {
  ALL_GROUP, createPluginGroupsStore, globalMemberKey, groupIncludes, presetMemberKey,
} from './groups-store.ts'
import type { PluginInventoryLocaleKey } from './locales/inventory.ts'
import css from './PluginInventoryTab.module.css'

type PluginInventoryEntry = PluginInventorySnapshot['entries'][number]
type AgentPresetGroup = NonNullable<PluginInventorySnapshot['agentPresets']>[number]
type AgentPresetRow = AgentPresetGroup['rows'][number]
type PluginFiberPhase = PluginInventoryEntry['fiberPhase']

/** Registration-side Remote face used by the inventory tab. */
export interface PluginInventoryTabInjected {
  /** Resolve local package text in the current Client locale at render time. */
  resolveText: (text: LocalizedText) => string
  /** Read a current Host inventory snapshot. */
  list: () => Promise<PluginInventorySnapshot>
  /**
   * Display name for one preset: shipped presets resolve through the
   * agent-preset dictionaries, user-authored ones keep their own metadata.
   */
  presetName: (preset: AgentPresetGroup) => string
}

/** Full component props assembled by the Plugins page slot renderer. */
export type PluginInventoryTabProps =
  PropsRuntime<'plugins.tab'>
  & PropsLocale<'pluginInventory'>
  & PropsStore<ReturnType<typeof createPluginGroupsStore>>
  & InjectFace<PluginInventoryTabInjected>

type Translate = PluginInventoryTabProps['t']

type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: PluginInventorySnapshot }

const PHASE_KEYS = {
  pending: 'pending',
  loading: 'loadingPhase',
  active: 'active',
  failed: 'failed',
  unloading: 'unloading',
} satisfies Record<Exclude<PluginFiberPhase, null>, PluginInventoryLocaleKey>

/** Placeholder cards the loading skeleton lays out in the cards grid. */
const SKELETON_CARDS = [0, 1, 2, 3] as const

/** Localized accessible label for one root Fiber phase. */
function phaseLabel(phase: PluginFiberPhase, t: Translate): string {
  return phase === null ? t('unobserved') : t(PHASE_KEYS[phase])
}

/** Compact technical names for the inventory without changing their module identity. */
function moduleShortName(moduleName: string): string {
  const unscoped = moduleName.startsWith('@') ? moduleName.slice(moduleName.indexOf('/') + 1) : moduleName
  return unscoped
    .replace(/^cordis:/, '')
    .replace(/^cordis-plugin-/, '')
    .replace(/^dsh-(?:host-|client-)?/, '')
}

/** Display an entry identity without the composition-only `include:` marker. */
function entrySubtitle(entryId: string): string {
  return entryId.replace(/^include:/, '')
}

/** Whether a card shows its entry id: the id exists and, without its `include:` marker, differs from the title. */
function idAddsToTitle(entryId: string | null, title: string): entryId is string {
  return entryId !== null && entrySubtitle(entryId) !== title
}

/** Accessible card name: the title, the complete entry id when the card shows one, then the enablement state. */
function cardLabel(title: string, entryId: string | null, state: string): string {
  return idAddsToTitle(entryId, title) ? `${title}, ${entryId}, ${state}` : `${title}, ${state}`
}

/** Preserve translated titles and shorten literal package or module name fallbacks in the inventory. */
function pluginText(row: PluginInventoryEntry | AgentPresetRow, resolveText: PluginInventoryTabInjected['resolveText']) {
  const title = row.meta?.title
  return {
    title: typeof title === 'object' ? resolveText(title) : moduleShortName(title ?? row.moduleName),
    description: row.meta?.description === undefined ? undefined : resolveText(row.meta.description) || undefined,
  }
}

/** Match translated text alongside the row's technical module and entry identities. */
function matches(row: PluginInventoryEntry | AgentPresetRow, normalizedQuery: string, resolveText: PluginInventoryTabInjected['resolveText']): boolean {
  if (normalizedQuery.length === 0) return true
  const { title, description } = pluginText(row, resolveText)
  return [row.moduleName, row.entryId, title, description]
    .some(value => value?.toLocaleLowerCase().includes(normalizedQuery))
}

/** The roster row shown when the preset switcher has no explicit choice. */
function fallbackPreset(presets: readonly AgentPresetGroup[]): AgentPresetGroup | undefined {
  return presets.find(preset => preset.isDefault) ?? presets[0]
}

/** The switcher's display label for one preset. */
function presetLabel(preset: AgentPresetGroup, t: Translate, presetName: (preset: AgentPresetGroup) => string): string {
  const name = presetName(preset)
  if (preset.broken !== undefined) return t('presetOptionBroken', { name })
  if (preset.isDefault) return t('presetOptionDefault', { name })
  return name
}

/** Seconds per 40px of marquee travel, so long titles scroll at the same pace as short ones. */
const MARQUEE_SPEED_DIVISOR = 40
/** Floor for the marquee round-trip, so a barely-overflowing title does not flicker. */
const MARQUEE_MIN_DURATION_S = 6

/**
 * A grouped card title that scrolls horizontally when it overflows its viewport
 * instead of truncating with an ellipsis. The distance lives in a custom
 * property so one keyframe pair serves every title; reduced-motion users get a
 * static clipped title (the full name stays on the tooltip).
 */
function MarqueeTitle({ title, moduleName }: { readonly title: string; readonly moduleName: string }): ReactNode {
  const viewportRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLElement>(null)
  const [shift, setShift] = useState(0)
  useEffect(() => {
    const viewport = viewportRef.current
    const text = textRef.current
    /* v8 ignore next -- refs attach before effects run; the guard only satisfies the nullable RefObject type. */
    if (viewport === null || text === null) return
    const measure = (): void => {
      setShift(Math.max(0, text.offsetWidth - viewport.clientWidth))
    }
    measure()
    // jsdom (the component unit lane) implements no ResizeObserver; every
    // browser gets the observer so pane resizes re-measure.
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    return () => { observer.disconnect() }
  }, [title])
  const marquee = shift > 0
  const style: CSSProperties | undefined = marquee
    ? {
      '--marquee-shift': `${String(shift)}px`,
      animationDuration: `${String(MARQUEE_MIN_DURATION_S + shift / MARQUEE_SPEED_DIVISOR)}s`,
    } as CSSProperties
    : undefined
  return (
    <span ref={viewportRef} className={css.titleViewport}>
      <strong
        ref={textRef}
        className={css.marqueeTitle}
        title={moduleName}
        data-marquee={marquee ? 'true' : undefined}
        style={style}
      >
        {title}
      </strong>
    </span>
  )
}

/** One expandable plugin card; the caller owns the trailing status content. */
function PluginCard({
  rowKey, moduleName, title, description, metadataError, entryId, trailing, ariaLabel, failed, expanded, onToggle,
  grouped, onRemove, removeLabel, removeLegacy, children,
}: {
  readonly rowKey: string
  readonly moduleName: string
  readonly title: string
  readonly description: string | undefined
  readonly metadataError: string | undefined
  readonly entryId: string | null
  readonly trailing: ReactNode
  readonly ariaLabel: string
  readonly failed: boolean
  readonly expanded: string | null
  readonly onToggle: (key: string) => void
  readonly grouped: boolean
  readonly onRemove: ((key: string, legacy?: string) => void) | undefined
  readonly removeLabel: string
  readonly removeLegacy: string | undefined
  readonly children: ReactNode
}): ReactNode {
  const open = expanded === rowKey
  const detailId = `plugin-details-${encodeURIComponent(rowKey)}`
  const descriptionId = useId()
  return (
    <li
      className={onRemove === undefined ? css.card : `${css.card} ${css.cardRemovable}`}
      data-plugin-entry={entryId ?? undefined}
      data-plugin-key={rowKey}
      data-plugin-module={moduleName}
      data-failed={failed ? 'true' : undefined}
      data-open={open ? 'true' : undefined}
    >
      <button
        className={css.cardContent}
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        aria-label={ariaLabel}
        aria-describedby={description === undefined ? undefined : descriptionId}
        onClick={() => { onToggle(rowKey) }}
      >
        <span className={css.cardMainRow}>
          {grouped
            ? <MarqueeTitle title={title} moduleName={moduleName} />
            : <strong className={css.cardTitle} title={moduleName}>{title}</strong>}
          <span className={css.cardTrailing}>
            {trailing}
            <IconChevronDownOutlineRegular className={css.chevron} size={12} aria-hidden="true" />
          </span>
        </span>
        {description === undefined ? null : <span className={css.cardDescription} id={descriptionId}>{description}</span>}
        {idAddsToTitle(entryId, title) ? (
          <span className={css.cardMeta}>
            <code className={css.cardIdentity} title={entryId}>{entrySubtitle(entryId)}</code>
          </span>
        ) : null}
      </button>
      {onRemove === undefined ? null : (
        <button
          type="button"
          className={css.removeEntry}
          aria-label={removeLabel}
          onClick={() => { onRemove(rowKey, removeLegacy) }}
        >
          <IconCloseOutlineRegular size={12} aria-hidden="true" />
        </button>
      )}
      {metadataError === undefined ? null : <p className={css.brokenNote} role="status" data-package-meta-error>{metadataError}</p>}
      {open ? <div className={css.cardDetails} id={detailId}>{children}</div> : null}
    </li>
  )
}

/** Detail rows shared by every card: the Loader identity, then labeled facts. */
function CardFacts({ moduleName, moduleLabel, entryId, facts }: {
  readonly moduleName: string
  readonly moduleLabel: string
  readonly entryId: string | null
  readonly facts: readonly (readonly [label: string, value: ReactNode])[]
}): ReactNode {
  return (
    <>
      {entryId === null ? null : <code className={css.entryValue} data-loader-entry>{entryId}</code>}
      <dl className={css.details}>
        <div>
          <dt>{moduleLabel}</dt>
          <dd>{moduleName}</dd>
        </div>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

/* `pending` is the only dotted phase with no work under way. `loading` and
 * `unloading` are both live transitions the Host is running — an async
 * disposer can hold `unloading` for a while — so both animate. `active` and
 * `failed` carry no dot: a settled enabled row needs no marker, and a failed
 * row has the failure tag. */
const PHASE_DOT_STATES = {
  pending: 'idle',
  loading: 'ongoing',
  unloading: 'ongoing',
} as const satisfies Partial<Record<NonNullable<PluginFiberPhase>, StateDotState>>

/** A live root-fiber phase the row marks with a dot. */
type DotPhase = keyof typeof PHASE_DOT_STATES

/** Whether a live root-fiber phase carries a dot of its own. */
function showsPhaseDot(phase: PluginFiberPhase): phase is DotPhase {
  return phase === 'pending' || phase === 'loading' || phase === 'unloading'
}

/** Status dot naming a live root-fiber phase; rows without a dotted phase show none. */
function PhaseDot({ phase, t }: { readonly phase: DotPhase; readonly t: Translate }): ReactNode {
  const status = phaseLabel(phase, t)
  /* StateDot is aria-hidden, so the phase name lives on this wrapper. */
  return (
    <span className={css.phaseDot} role="img" aria-label={status} title={status}>
      <StateDot state={PHASE_DOT_STATES[phase]} />
    </span>
  )
}

/** The state a grouped card's single dot carries for one root-fiber phase. */
const GROUP_DOT_STATES = {
  pending: 'idle',
  loading: 'ongoing',
  active: 'done',
  failed: 'error',
  unloading: 'ongoing',
} satisfies Record<Exclude<PluginFiberPhase, null>, StateDotState>

/** The dot-only status a custom group shows in place of the enablement tag. */
function GroupStatusDot({ enabled, phase, label }: {
  readonly enabled: boolean
  readonly phase: PluginFiberPhase
  readonly label: string
}): ReactNode {
  const state = enabled && phase !== null ? GROUP_DOT_STATES[phase] : 'idle'
  return (
    <span className={css.phaseDot} role="img" aria-label={label} title={label} data-phase={enabled && phase !== null ? phase : undefined}>
      <StateDot state={state} />
    </span>
  )
}

/** Enablement states one inventory row can report. */
type EnablementKind = 'enabled' | 'disabled' | 'conditional' | 'preset' | 'failed'

const TAG_TONES = {
  disabled: 'neutral',
  conditional: 'warning',
  preset: 'info',
  failed: 'danger',
} as const satisfies Record<Exclude<EnablementKind, 'enabled'>, TagTone>

/** Enablement tag for the states that depart from the default; a plainly enabled row carries none. */
function StateTag({ kind, label }: { readonly kind: EnablementKind; readonly label: string }): ReactNode {
  return kind === 'enabled' ? null : <Tag tone={TAG_TONES[kind]}>{label}</Tag>
}

/** Build the present membership candidates for the group picker and its counts. */
function groupCandidates(
  snapshot: PluginInventorySnapshot | undefined,
  resolveText: PluginInventoryTabInjected['resolveText'],
  presetName: (preset: AgentPresetGroup) => string,
): PluginGroupCandidate[] {
  if (snapshot === undefined) return []
  const candidates: PluginGroupCandidate[] = []
  for (const entry of snapshot.entries) {
    const { title } = pluginText(entry, resolveText)
    candidates.push({ key: globalMemberKey(entry.entryId), legacy: entry.entryId, label: title })
  }
  for (const preset of snapshot.agentPresets ?? []) {
    const name = presetName(preset)
    for (const [index, row] of preset.rows.entries()) {
      const { title } = pluginText(row, resolveText)
      candidates.push({ key: presetMemberKey(preset.id, index), label: `${title} · ${name}` })
    }
  }
  return [...new Map(candidates.map(candidate => [candidate.key, candidate])).values()]
}

/** Render the read-only Host plugin inventory with browser-local groups. */
export function PluginInventoryTab(
  { list, presetName, resolveText, t, useStore, actions }: PluginInventoryTabProps,
): ReactNode {
  const sectionId = useId()
  const [request, setRequest] = useState(0)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [chosenPreset, setChosenPreset] = useState<string | null>(null)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [presetOpen, setPresetOpen] = useState<boolean | null>(null)
  const [globalOpen, setGlobalOpen] = useState<boolean | null>(null)
  const [state, setState] = useState<ViewState>({ status: 'loading' })
  const groupsState = useStore(snapshot => snapshot)
  const selectedGroup = groupsState.groups.find(group => group.id === groupsState.selection)
  const selectedGroupId = selectedGroup?.id ?? ALL_GROUP

  useEffect(() => {
    let current = true
    void Promise.resolve().then(() => list()).then(
      (snapshot) => { if (current) setState({ status: 'ready', snapshot }) },
      () => { if (current) setState({ status: 'error' }) },
    )
    return () => { current = false }
  }, [list, request])

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const searching = normalizedQuery.length > 0
  const snapshot = state.status === 'ready' ? state.snapshot : undefined
  const presets = snapshot?.agentPresets ?? []
  const selected = presets.find(preset => preset.id === chosenPreset) ?? fallbackPreset(presets)
  const candidates = groupCandidates(snapshot, resolveText, presetName)
  const groupPresentCount = selectedGroup === undefined
    ? 0
    : candidates.filter(candidate => groupIncludes(selectedGroup, candidate)).length

  /** Presets that actually enable a module, keyed by module name. */
  const enabledIn = useMemo(() => {
    const found = new Map<string, [AgentPresetGroup, ...AgentPresetGroup[]]>()
    for (const preset of presets) {
      for (const row of preset.rows) {
        if (row.enabled !== true) continue
        const groups = found.get(row.moduleName)
        if (groups === undefined) found.set(row.moduleName, [preset])
        else if (!groups.includes(preset)) groups.push(preset)
      }
    }
    return found
  }, [presets])

  const entries = snapshot?.entries ?? []
  const failedEntries: PluginInventoryEntry[] = []
  const regularEntries: PluginInventoryEntry[] = []
  for (const entry of entries) {
    if (entry.fiberPhase === 'failed') failedEntries.push(entry)
    else regularEntries.push(entry)
  }
  const inGroup = (key: string, legacy?: string): boolean => selectedGroup === undefined
    || groupIncludes(selectedGroup, legacy === undefined ? { key } : { key, legacy })
  const entryMatch = (entry: PluginInventoryEntry): boolean => matches(entry, normalizedQuery, resolveText)
  const rowMatch = (row: AgentPresetRow): boolean => matches(row, normalizedQuery, resolveText)
  const filteredFailed = failedEntries.filter(entry => inGroup(globalMemberKey(entry.entryId), entry.entryId) && entryMatch(entry))
  const filteredRegular = regularEntries.filter(entry => inGroup(globalMemberKey(entry.entryId), entry.entryId) && entryMatch(entry))
  const globalCount = filteredFailed.length + filteredRegular.length
  const selectedRows = selected === undefined
    ? []
    : selected.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row, index }) => inGroup(presetMemberKey(selected.id, index)) && rowMatch(row))
  const otherPresetMatches = searching
    ? presets.filter(preset => preset !== selected
      && preset.rows.some((row, index) => inGroup(presetMemberKey(preset.id, index)) && rowMatch(row)))
    : []
  const otherMatchCount = otherPresetMatches
    .reduce((total, preset) => total + preset.rows.filter((row, index) =>
      inGroup(presetMemberKey(preset.id, index)) && rowMatch(row)).length, 0)

  // The preset group starts open and the larger global plane folded; a search opens both for as long as it lasts.
  const presetEffectiveOpen = searching || (presetOpen ?? true)
  const globalEffectiveOpen = searching || (globalOpen ?? false)
  const snapshotEmpty = entries.length === 0 && presets.length === 0
  const groupEmpty = selectedGroup !== undefined && groupPresentCount === 0 && !snapshotEmpty
  const nothingMatches = searching && !groupEmpty && globalCount === 0 && selectedRows.length === 0
    && otherPresetMatches.length === 0

  const retry = useCallback((): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }, [])
  const toggleRow = useCallback((key: string): void => {
    setExpanded(current => current === key ? null : key)
  }, [])
  const removeMember = useMemo(() => {
    if (selectedGroup === undefined) return undefined
    return (key: string, legacy?: string): void => {
      actions.removeEntry(selectedGroup.id, key)
      if (legacy !== undefined) actions.removeEntry(selectedGroup.id, legacy)
    }
  }, [actions, selectedGroup])
  const closeSwitcher = useCallback((): void => { setSwitcherOpen(false) }, [])
  const pickPreset = useCallback((id: string): void => {
    setSwitcherOpen(false)
    setChosenPreset(id)
  }, [])
  const toggleSwitcher = useCallback((): void => { setSwitcherOpen(value => !value) }, [])

  /** Trailing status and detail facts for one row of the selected preset. */
  const presetRowCard = (preset: AgentPresetGroup, row: AgentPresetRow, index: number): ReactNode => {
    const key = presetMemberKey(preset.id, index)
    const { title, description } = pluginText(row, resolveText)
    const failed = row.fiberPhase === 'failed'
    const stateText = failed
      ? t('failedTag')
      : row.enabled === true ? t('enabledTag') : row.enabled === false ? t('disabledTag') : t('conditionalTag')
    const kind = failed ? 'failed' : row.enabled === true ? 'enabled' : row.enabled === false ? 'disabled' : 'conditional'
    const groupedLabel = failed
      ? t('failedTag')
      : row.enabled === true ? phaseLabel(row.fiberPhase, t) : row.enabled === false ? t('disabledTag') : t('conditionalTag')
    return (
      <PluginCard
        key={key}
        rowKey={key}
        moduleName={row.moduleName}
        title={title}
        description={description}
        metadataError={row.meta?.error === undefined ? undefined : t('metadataError', { error: row.meta.error })}
        entryId={row.entryId}
        failed={failed}
        expanded={expanded}
        onToggle={toggleRow}
        grouped={selectedGroup !== undefined}
        onRemove={removeMember}
        removeLabel={selectedGroup === undefined ? '' : `${t('removeFromGroup')} ${title}`}
        removeLegacy={undefined}
        ariaLabel={cardLabel(title, row.entryId, stateText)}
        trailing={selectedGroup !== undefined
          ? <GroupStatusDot enabled={row.enabled === true} phase={row.fiberPhase} label={groupedLabel} />
          : (
            <>
              {row.enabled === true && showsPhaseDot(row.fiberPhase)
                ? <PhaseDot phase={row.fiberPhase} t={t} />
                : null}
              <StateTag kind={kind} label={stateText} />
            </>
          )}
      >
        <CardFacts
          moduleName={row.moduleName}
          moduleLabel={t('moduleLabel')}
          entryId={row.entryId}
          facts={[
            [t('fromPreset'), presetName(preset)],
            [t('configuration'), stateText],
            ...row.fiberPhase === null ? [] : [[t('runtime'), phaseLabel(row.fiberPhase, t)] as const],
            ...row.condition === undefined ? [] : [[t('condition'), <code key="condition">{row.condition}</code>] as const],
          ]}
        />
      </PluginCard>
    )
  }

  /** One global-plane row; a preset-provided row carries the presets that enable it. */
  const globalRowCard = (
    entry: PluginInventoryEntry,
    providers?: readonly [AgentPresetGroup, ...AgentPresetGroup[]],
  ): ReactNode => {
    const key = globalMemberKey(entry.entryId)
    const { title, description } = pluginText(entry, resolveText)
    const failed = entry.fiberPhase === 'failed'
    const stateText = failed
      ? t('failedTag')
      : providers !== undefined ? t('presetEnabledTag') : t(entry.enabled ? 'enabledTag' : 'disabledTag')
    const kind = failed ? 'failed' : providers !== undefined ? 'preset' : entry.enabled ? 'enabled' : 'disabled'
    const groupedLabel = entry.enabled ? phaseLabel(entry.fiberPhase, t) : t('disabledTag')
    return (
      <PluginCard
        key={key}
        rowKey={key}
        moduleName={entry.moduleName}
        title={title}
        description={description}
        metadataError={entry.meta?.error === undefined ? undefined : t('metadataError', { error: entry.meta.error })}
        entryId={entry.entryId}
        failed={failed}
        expanded={expanded}
        onToggle={toggleRow}
        grouped={selectedGroup !== undefined}
        onRemove={removeMember}
        removeLabel={selectedGroup === undefined ? '' : `${t('removeFromGroup')} ${title}`}
        removeLegacy={entry.entryId}
        ariaLabel={cardLabel(title, entry.entryId, stateText)}
        trailing={selectedGroup !== undefined
          ? <GroupStatusDot enabled={entry.enabled} phase={entry.fiberPhase} label={groupedLabel} />
          : (
            <>
              {entry.enabled && showsPhaseDot(entry.fiberPhase)
                ? <PhaseDot phase={entry.fiberPhase} t={t} />
                : null}
              <StateTag kind={kind} label={stateText} />
            </>
          )}
      >
        <CardFacts
          moduleName={entry.moduleName}
          moduleLabel={t('moduleLabel')}
          entryId={entry.entryId}
          facts={providers !== undefined
            ? [
              [t('configuration'), t('presetProvidedDetail')],
              [t('enabledIn'), providers.map(preset => presetName(preset)).join(' · ')],
            ]
            : [
              [t('configuration'), t(entry.enabled ? 'enabledTag' : 'disabledTag')],
              ...entry.enabled ? [[t('runtime'), phaseLabel(entry.fiberPhase, t)] as const] : [],
            ]}
        />
      </PluginCard>
    )
  }

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? (
        <div className={css.cards} role="status">
          <span className={css.visuallyHidden}>{t('loading')}</span>
          {SKELETON_CARDS.map(slot => (
            <div key={slot} className={css.skeletonCard} aria-hidden="true">
              <span className={css.skeletonBar} />
              <span className={css.skeletonBar} />
            </div>
          ))}
        </div>
      ) : null}
      {state.status === 'error' ? (
        <div className={css.failure}>
          <p className={css.statusWithDot} role="alert">
            <StateDot state="error" />{t('error')}
          </p>
          <button type="button" onClick={retry}>{t('retry')}</button>
        </div>
      ) : null}
      {snapshot !== undefined ? (
        <div className={css.catalog}>
          <PluginGroupControls
            groups={groupsState.groups}
            selected={selectedGroupId}
            entries={candidates}
            actions={actions}
            t={t}
          />
          <label className={css.search}>
            <IconSearchOutlineRegular aria-hidden="true" />
            <span className={css.visuallyHidden}>{t('search')}</span>
            <input
              type="search"
              value={query}
              placeholder={t('search')}
              aria-label={t('search')}
              onChange={(event) => { setQuery(event.currentTarget.value) }}
            />
          </label>
          {snapshotEmpty ? <p className={css.status}>{t('empty')}</p> : null}
          {groupEmpty ? <p className={css.status}>{t('emptyGroup')}</p> : null}
          {nothingMatches ? <p className={css.status}>{t('emptySearch')}</p> : null}

          {selected !== undefined ? (
            <section className={css.group} data-plugin-scope="preset" data-preset-id={selected.id}>
              <div className={css.groupTitleRow}>
                <button
                  type="button"
                  className={css.groupToggle}
                  aria-expanded={presetEffectiveOpen}
                  aria-controls={`${sectionId}-preset`}
                  onClick={() => { setPresetOpen(!presetEffectiveOpen) }}
                >
                  <IconChevronDownOutlineRegular className={css.chevron} size={12} aria-hidden="true" />
                  <span className={css.groupTitle}>{t('presetTitle')}</span>
                </button>
                <div className={css.headerEnd}>
                  <Menu
                    open={switcherOpen}
                    onClose={closeSwitcher}
                    items={presets.map(preset => ({ id: preset.id, label: presetLabel(preset, t, presetName) }))}
                    selectedId={selected.id}
                    onSelect={pickPreset}
                    align="end"
                    portal
                    anchor={(
                      <button
                        type="button"
                        className={css.switcher}
                        aria-haspopup="menu"
                        aria-expanded={switcherOpen}
                        aria-label={t('switcherLabel')}
                        onClick={toggleSwitcher}
                      >
                        <span className={css.switcherLabel}>{presetLabel(selected, t, presetName)}</span>
                        <IconChevronDownOutlineRegular className={css.chevron} aria-hidden="true" />
                      </button>
                    )}
                  />
                </div>
              </div>
              <p className={css.groupSub}>{t('presetSubtitle')}</p>
              {presetEffectiveOpen ? (
                <div id={`${sectionId}-preset`} className={css.groupBody}>
                  {selected.broken !== undefined ? (
                    <p className={css.brokenNote} role="alert">{selected.broken}</p>
                  ) : null}
                  {selectedRows.length > 0 ? (
                    <ul className={css.cards}>
                      {selectedRows.map(({ row, index }) => presetRowCard(selected, row, index))}
                    </ul>
                  ) : null}
                  {otherMatchCount > 0 ? (
                    <p className={css.hint}>
                      {t('matchesInOtherPresets', { count: String(otherMatchCount) })}
                      {otherPresetMatches.map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          className={css.jumpLink}
                          onClick={() => { setChosenPreset(preset.id) }}
                        >
                          {presetName(preset)}
                        </button>
                      ))}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {entries.length > 0 ? (
            <section className={css.group} data-plugin-scope="global">
              <div className={css.groupTitleRow}>
                <button
                  type="button"
                  className={css.groupToggle}
                  aria-expanded={globalEffectiveOpen}
                  aria-controls={`${sectionId}-global`}
                  onClick={() => { setGlobalOpen(!globalEffectiveOpen) }}
                >
                  <IconChevronDownOutlineRegular className={css.chevron} size={12} aria-hidden="true" />
                  <span className={css.groupTitle}>{t('globalTitle')}</span>
                </button>
              </div>
              <p className={css.groupSub}>{t('globalSubtitle')}</p>
              {globalEffectiveOpen && globalCount > 0 ? (
                <ul className={css.cards} id={`${sectionId}-global`}>
                  {filteredFailed.map(entry => globalRowCard(entry))}
                  {filteredRegular.map(entry => globalRowCard(
                    entry,
                    entry.enabled ? undefined : enabledIn.get(entry.moduleName),
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
