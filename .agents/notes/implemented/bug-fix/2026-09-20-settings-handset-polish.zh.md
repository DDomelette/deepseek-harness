# Agent Note: 设置详情窗格的手持端打磨

Status: implemented

[English](2026-09-20-settings-handset-polish.md) | 中文

## 问题

[单栏手持设置外壳](../feature/2026-09-13-settings-single-pane-handset.zh.md)把设置面板统一到一个断点（`SETTINGS_PANE_BREAKPOINT = 768`、`data-pane="list|detail"`），但详情窗格的三处布局只在桌面面板上量过。在 390×844 触屏仿真下：

- 详情页顶栏一行挤着返回箭头、分区标题、「打开配置文件」药丸按钮和关闭按钮；药丸约占三分之一宽，把分区标题挤到了返回键旁边。
- Appearance 偏好的三张卡片竖向堆成约 300px 高。
- Permission 行把标题与描述挤进选择器旁约 150px 的列里，说明文字一字一行地换行。

## 决策

手持端覆盖规则仍收在各属主样式表的 `@media (max-width: 767px)` 内；桌面布局保留带标签的文档操作与目标行几何。这些行只在设置面板内渲染，因此裸媒体查询就是正确的闸门（列表窗格本来就不会绘制分区内容）。

- `SettingsDocumentAction` 把该操作留在每个分区的顶栏，但在单栏态折叠为纯图标按钮（`IconCodeOutlineRegular`）：按钮带 `aria-label={t('openDocument')}`，标签渲染在一个 span 里——媒体查询隐藏它并显示图标。该操作打开的是整个 cordis.yml 文档，并非 General 分区专属，因此它留在共享顶栏而不是挪进某个分区的内容区。
- `AppearanceRow.module.css` 使用 `container: appearance / inline-size` 网格；手持端规则让三张卡片保持三个等宽列，并把内边距缩到 `12px 6px`，覆盖容器查询在其堆叠阈值以下的单列堆叠。选中态视觉与 `aria-pressed` 语义不变。
- `PermissionRow.module.css` 让描述与选择器保持在同一行；窄屏规则只在既不带 Windows 标题栏也不带 macOS 平台标记的布局上把行文本的右间距从 `48px` 缩到 `16px`。选择器留在描述旁，字号行保持同一行结构。

## 曾考虑的替代方案

- **把打开文档操作挪进 General 分区作为内容行。** 否决：该操作注册在 root 作用域的 `settings.action` 列表槽上、出现在每个分区的顶栏，因为它打开的文档是全局的；把它塞进 General 会在手持端对其他分区隐藏它，而且同一个 store 还得再注册一个槽位。
- **让单栏顶栏换成两行。** 否决：外壳的 grid 给这条栏固定的 60px 行高，为一个低频操作加高栏体会吃掉每个详情窗格的纵向空间；纯图标处理与 rail 和 composer 既有的图标按钮模式一致。
- **让 Appearance 的容器查询在手持端把三个选项堆叠起来。** 否决：低于堆叠阈值时查询会把它变成竖向塔；手持端规则保持三列行。

## 后果

- 390×844 下详情页顶栏一行放得下、标题可读；Appearance 选择保持一个紧凑的三列行；Permission 描述与选择器同一行且互不重叠。
- 桌面（>767px）保留带标签的文档操作与基础行布局；手持端覆盖规则限制在媒体查询内。
- `apps/web/tests/settings-mobile.e2e.ts` 量测手持端详情窗格：纯图标文档操作保留可访问名称、三个外观选项同处一行（y 相同）、Permission 选择器位于描述旁；桌面测试守护带标签的药丸按钮。
