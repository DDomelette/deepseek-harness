# Agent Note: Handset UI keeps the upstream responsive base and the fork's handset interactions

Status: implemented

English | [中文](2026-12-16-handset-c-hybrid-ui.zh.md)

## Problem

The 0.3.0-rc.2 target rewrites the Web client shell and settings around `ui-responsive`, the sidebar drawer, and `ui-session-panel`; the fork ships handset interactions built on the older shell and settings base. Taking either side whole loses either the target's drawer, responsive hooks, and session panel or the fork's handset controls. The fork's settings sections and browser-local plugin groups also need a defined home in the target plugin architecture.

## Decision

Use the target's `ui-responsive`, sidebar drawer, and `ui-session-panel` as the base. Keep the fork's unique handset interactions as durable exceptions: the floating brand button/overlay and edge swipe, two-line Session headings, single-pane settings, 44px touch targets, and drawer focus handoff. Where target and fork behavior overlap, target base behavior wins; those interactions are the deliberate C-hybrid exception.

`web-app` retains the fork Settings sections `ui-settings-archived`, `ui-settings-skills`, and `ui-settings-mcp`. Plugin groups live in `ui-plugin-manager` rather than a plugin-inventory settings section; the browser-local `dsh.plugin.groups.v1` data is preserved by the port. At handset width the single-pane detail keeps the shared document action icon-only, the Appearance choice on one three-column row, and the Permission selector beside its description ([settings detail pane handset polish](../bug-fix/2026-09-20-settings-handset-polish.md)).

The old `web` profile tuple (`dsh-base` + `dsh-web-app`) migrates to the current template (`dsh-base` + `dsh-web-app` + `dsh-mob`); custom web bundle lists are untouched.

Each retained handset interaction keeps its owning note; this note owns the hybrid rule, the retained Settings sections, and the profile-shape exception.

## Alternatives considered

- **Take the target UI whole.** Rejected: this loses the approved fork handset interactions and the retained fork Settings sections.
- **Keep the fork shell whole.** Rejected: this loses the target drawer, responsive hooks, session panel, and newer target test coverage, and forks the shell again.
- **Keep the plugin-inventory Settings section for plugin groups.** Rejected: target plugin management owns the Plugins page; groups become the built-in Plugin list tab in `ui-plugin-manager`, preserving the group data without a second settings section.
- **Drop target drawer behavior where fork interactions differ.** Rejected: target base behavior wins on overlap; the exceptions are limited to the named handset interactions.

## Consequences

- `ui-responsive`, the sidebar drawer, and `ui-session-panel` remain the target base authority; the listed handset interactions ship only as the documented exceptions.
- The old exact web tuple upgrades to the current template on load; custom bundle lists keep their order.
- The Web profile keeps the archived, skills, and MCP Settings sections; plugin groups live in the Plugins page's Plugin list tab with `dsh.plugin.groups.v1` intact, and the plugin-inventory settings package is retired.
- Merged target and fork test coverage must run for both the target base and the exceptions; browser and handset verification follows the targeted package suites.

## Related

- [Mobile responsive layout, batch A](../feature/2026-09-13-mobile-responsive-batch-a.md)
- [Handset sidebar: floating brand button and edge swipe](../feature/2026-10-07-handset-sidebar-fab-swipe.md)
- [Handset Session header: two-row title layout](../feature/2026-10-09-handset-session-header-two-rows.md)
- [Single-pane settings on a handset](../feature/2026-09-13-settings-single-pane-handset.md)
- [Settings detail pane handset polish](../bug-fix/2026-09-20-settings-handset-polish.md)
- [Mobile follow-ups, batch B](../feature/2026-09-13-mobile-follow-ups-batch-b.md)
- [Restore the handset drawer the upstream merge dropped](../bug-fix/2026-10-18-handset-drawer-restored.md)
- [Browser-local plugin groups in the inventory tab](../feature/2026-08-26-plugin-groups.md)
