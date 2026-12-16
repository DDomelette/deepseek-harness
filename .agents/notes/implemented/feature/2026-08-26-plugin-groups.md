# Agent Note: Browser-local plugin groups in the inventory tab

Status: implemented

English | [中文](2026-08-26-plugin-groups.zh.md)

## Problem

The Plugin list tab rendered one flat catalog of every Loader entry — over 160 rows in a full deployment. Users could not organize the inventory into named collections; text search was the only navigation.

## Decision

**A browser-local groups store filters the inventory while retaining its global and preset sections.**

- Registration: `ui-plugin-manager` contributes the **Plugin list** tab through `plugins.tab` (`id: 'all'`, `order: 10`) in `packages/client/ui-plugin-manager/src/client/index.ts`, under the page's `pluginManager/listBundles` access guard. The tab uses the `pluginInventory` locale namespace; `createPluginGroupsStore()` in `packages/client/ui-plugin-manager/src/client/groups-store.ts` is the entry's `store`, so the framework owns per-entry identity and rehydration.
- Store: the persisted state is `{ groups: { id, name, entryIds }[], selection }` under `dsh.plugin.groups.v1`; `ALL_GROUP = 'all'` is the reserved selection showing the whole inventory. Membership stores `global:<entryId>` for a global Loader entry (legacy bare ids are still read) and `preset:<presetId>:<composition index>` for one row of a preset's full composition. The caller mints group ids (`randomUUID()` from `dsh-util-crypto` in the component) so actions stay deterministic.
- UI: `PluginGroupControls` sits above the inventory catalog with a group selector, new-group dialog, membership picker, and delete-group action; a custom group also shows a per-card remove action. Membership edits persist immediately and Done closes the picker. The selector filters the global entries and preset rows alongside search while the preset switcher and the global/preset section structure stay intact. Counts include only entries present in the current snapshot; an empty selected group shows its own state instead of a no-match message. **All** keeps the full status tags. A custom group shows a single status dot (phase-colored while enabled, gray while disabled) and horizontally scrolling overflowing titles that respect reduced motion.
- Deleting a group never deletes its members: they reappear under 全部, since grouping is a display overlay. Member ids whose entries are no longer deployed are filtered by presence at render, so a group shrinks silently rather than erroring.

## Alternatives considered

**Host-persisted groups (settings.yaml or the workspace domain).** Rejected with the user: grouping is a personal display preference, and browser-local persistence matches that demand without wire, schema, or settings-document churn.

**Read-only grouping without delete/remove affordances.** Rejected with the user; both delete-group and remove-member ship.

**Computed facets (by source or enablement) instead of user groups.** Rejected: named user collections were the stated need; computed facets remain possible later as additional pseudo-groups.

## Consequences

The inventory is organizable without changing the deployment or model inputs. Groups are local to the browser origin. Store tests cover persistence, mutations, stable keys, and legacy global ids; component and integration tests cover group filtering, original-index preset membership, present-entry counts, empty-group state, and the custom-group presentation.
