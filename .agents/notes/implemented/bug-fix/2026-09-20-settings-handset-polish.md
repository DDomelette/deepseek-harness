# Agent Note: Settings detail pane handset polish

Status: implemented

English | [中文](2026-09-20-settings-handset-polish.zh.md)

## Problem

The [single-pane handset settings shell](../feature/2026-09-13-settings-single-pane-handset.md) put the settings panel on one breakpoint (`SETTINGS_PANE_BREAKPOINT = 768`, `data-pane="list|detail"`), but three detail-pane layouts were only measured on the desktop panel. At 390×844 touch emulation:

- The detail header held back + section title + the `Open configuration file` pill + close in one bar; the pill took about a third of the width and squeezed the section title against the back control.
- The Appearance preference's three cards stacked into a ~300px tower.
- The Permission row squeezed its title and description into a ~150px column beside the preset selector, wrapping the description a word a line.

## Decision

The handset overrides stay behind `@media (max-width: 767px)` in the owning stylesheets; the desktop layout keeps the labeled document action and the target row geometry. The rows render only inside the settings panel, so the bare media query is the right gate (the list pane never paints section content).

- `SettingsDocumentAction` keeps the action in the header for every section but collapses it to an icon-only button (`IconCodeOutlineRegular`) in single-pane: the button carries `aria-label={t('openDocument')}` and renders the label in a span the media query hides while revealing the glyph. The action opens the whole cordis.yml document, which is not General-specific, so it stays in the shared header rather than moving into one section's content.
- `AppearanceRow.module.css` uses a `container: appearance / inline-size` grid; the handset rule keeps the three cubes in three equal columns and reduces their padding to `12px 6px`, overriding the container query's single-column stack below its stack threshold. The selected look and the `aria-pressed` semantics are untouched.
- `PermissionRow.module.css` keeps the description and selector on the same row; the narrow rule only reduces the text's right gutter from `48px` to `16px` where neither the Windows titlebar nor the macOS platform marker is present. The selector stays beside the description, and the font-size row keeps the same row structure.

## Alternatives considered

- **Move the open-document action into the General section as a content row.** Rejected: the action is registered on the root-scope `settings.action` list slot and shows in every section's header because the document it opens is global; parking it inside General would hide it from the other sections on handsets and would need a second slot registration for the same store.
- **Let the single-pane header wrap to two rows.** Rejected: the shell's grid gives the bar a fixed 60px row, and a taller bar costs every detail pane vertical space for one infrequent action; the icon-only treatment matches the rail and composer icon-button pattern already used elsewhere.
- **Let the Appearance container query stack the three choices on a handset.** Rejected: below its stack threshold the query turns the choice into a vertical tower; the handset rule keeps the three-column row.

## Consequences

- At 390×844 the detail header fits one bar with the title readable, the Appearance choice stays on one compact three-column row, and the Permission description and selector share one row without overlap.
- Desktop (>767px) keeps the labeled document action and the base row layout; the handset overrides are confined to the media query.
- `apps/web/tests/settings-mobile.e2e.ts` measures the handset detail pane: icon-only document action with its accessible name, the three appearance cubes sharing one y, and the Permission selector beside the description; the desktop test guards the labeled pill.
