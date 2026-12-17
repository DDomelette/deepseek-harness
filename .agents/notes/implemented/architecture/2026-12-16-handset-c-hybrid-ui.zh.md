# Agent Note: 手机界面保留上游响应式基础与 fork 手势交互

Status: implemented

[English](2026-12-16-handset-c-hybrid-ui.md) | 中文

## 问题

0.3.0-rc.2 目标围绕 `ui-responsive`、侧边栏抽屉与 `ui-session-panel` 重写了 Web 客户端外壳与设置；fork 的手机交互则建立在旧外壳与旧设置基础上。整体采用任何一侧都会丢掉另一侧的内容：目标侧的抽屉、响应式 hook 与会话面板，或 fork 侧的手机控件。fork 的设置分区与浏览器本地插件分组也需要在目标插件架构中确定归属。

## 决策

采用目标的 `ui-responsive`、侧边栏抽屉与 `ui-session-panel` 作为基础。fork 独有的手机交互作为长期例外保留：悬浮品牌按钮／遮罩与边缘滑动、两行 Session 标题、单窗格设置、44px 触控目标与抽屉焦点交接。目标与 fork 行为重叠处由目标基础行为获胜；这些交互就是有意的 C 混合例外。

`web-app` 保留 fork 设置分区 `ui-settings-archived`、`ui-settings-skills` 与 `ui-settings-mcp`。插件分组位于 `ui-plugin-manager`，不再放在插件清单设置分区；移植保留浏览器本地 `dsh.plugin.groups.v1` 数据。手持端宽度下，单窗格详情保持共享文档操作为纯图标、Appearance 选择为一行三列、Permission 选择器位于描述旁（[设置详情窗格的手持端打磨](../bug-fix/2026-09-20-settings-handset-polish.zh.md)）。

旧的 `web` profile 元组（`dsh-base` + `dsh-web-app`）迁移到当前模板（`dsh-base` + `dsh-web-app` + `dsh-mob`）；自定义 web 组合包列表保持不变。

每项保留的手机交互继续由其所属笔记负责；本笔记负责混合规则、保留的设置分区与 profile 形态例外。

## 曾考虑的替代方案

- **整体采用目标界面。** 否决：会丢掉已批准的 fork 手机交互与保留的 fork 设置分区。
- **整体保留 fork 外壳。** 否决：会丢掉目标抽屉、响应式 hook、会话面板与较新的目标测试覆盖，并再次分叉外壳。
- **为插件分组保留插件清单设置分区。** 否决：目标插件管理拥有 Plugins 页面；分组成为 `ui-plugin-manager` 内置的 Plugin list 标签页，在不增加第二个设置分区的情况下保留分组数据。
- **在 fork 交互与目标抽屉冲突处放弃目标抽屉行为。** 否决：重叠处由目标基础行为获胜；例外仅限上述手机交互。

## 后果

- `ui-responsive`、侧边栏抽屉与 `ui-session-panel` 仍是目标基础权威；列出的手机交互只作为有记录的例外交付。
- 旧的确切 web 元组在加载时升级到当前模板；自定义组合包列表保持顺序。
- Web profile 保留归档、技能与 MCP 设置分区；插件分组位于 Plugins 页面的 Plugin list 标签页并保留 `dsh.plugin.groups.v1` 数据，插件清单设置包退役。
- 合并后的目标与 fork 测试覆盖必须同时覆盖目标基础与例外；浏览器与手机验证沿用相关包套件。

## 相关

- [手机响应式布局，批次 A](../feature/2026-09-13-mobile-responsive-batch-a.zh.md)
- [手机侧边栏：悬浮品牌按钮与边缘滑动](../feature/2026-10-07-handset-sidebar-fab-swipe.zh.md)
- [手机 Session 标题：两行布局](../feature/2026-10-09-handset-session-header-two-rows.zh.md)
- [手机单窗格设置](../feature/2026-09-13-settings-single-pane-handset.zh.md)
- [设置详情窗格的手持端打磨](../bug-fix/2026-09-20-settings-handset-polish.zh.md)
- [手机后续，批次 B](../feature/2026-09-13-mobile-follow-ups-batch-b.zh.md)
- [恢复上游合并丢下的手机抽屉](../bug-fix/2026-10-18-handset-drawer-restored.zh.md)
- [插件清单标签页中的浏览器本地插件分组](../feature/2026-08-26-plugin-groups.zh.md)
