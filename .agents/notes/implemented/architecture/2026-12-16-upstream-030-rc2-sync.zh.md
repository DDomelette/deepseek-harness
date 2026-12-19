# Agent Note: 上游 0.3.0-rc.2 同步决策

Status: implemented

[English](2026-12-16-upstream-030-rc2-sync.md) | 中文

## 问题

fork 的 0.2.2-rc.1 基线与上游 0.3.0-rc.2 在包清单、运行时机制与随附 profile 组成上分叉。上游删除或替换了 fork 曾保留的能力，而 fork 也有上游从未交付的功能。每项保留、退役或迁移的能力都需要显式决策，使活跃 Agent Notes 与源码树描述同一个当前状态。

## 决策

以上游 0.3.0-rc.2 发布作为当前包位置、API、应用装配与工具链的基础；把 fork 自有能力移植到这些接口上。手机与手机界面决策各有自己的记录：[手机以非 owner 移动设备接入](2026-12-16-mobile-device-principal-and-owner-administration.zh.md)与[手机界面保留上游响应式基础](2026-12-16-handset-c-hybrid-ui.zh.md)。

按以下方式保留或退役 fork 能力：

- **E2B：** 三个 E2B 包（`dsh-e2b`、`dsh-fs-e2b`、`dsh-subprocess-e2b`）保留在树中，作为默认关闭、按需启用的远程执行提供方；没有任何交付 profile 或官方目录选择它们。早先的移除决策保存在[移除 E2B 执行提供方](../../archived/simplification/2026-09-11-remove-e2b-providers.md)，本笔记取代它。
- **运行时不变式：** 按[退役运行时不变式系统](../simplification/2026-12-16-retire-runtime-invariants.zh.md)中的条件覆盖与替代方案退役。
- **Agent Teams Web：** 独立的 `agent-team-web-profile` 组合包退役。目标 Web profile 直接挂载 `ui-agent-team`，`RETIRED_BUNDLES` 会移除手工安装的副本；fork 的实验性发布笔记不再活跃，其历史保存在已归档的[以实验性包名发布 Agent Teams](../../archived/architecture/2026-08-18-experimental-agent-teams-packages.md)。
- **插件分组：** 浏览器本地分组位于 `ui-plugin-manager` 内置的 Plugin list 标签页；`dsh.plugin.groups.v1` 数据保留，`ui-settings-plugin-inventory` 退役（[插件清单标签页中的浏览器本地插件分组](../feature/2026-08-26-plugin-groups.zh.md)）。
- **PWA：** PWA service worker 与其注册保留（[Web 安装元数据与静态资源 service worker](../feature/2026-09-12-web-install-metadata-and-service-worker.zh.md)）。
- **笔记：** Web profile 在保留的归档、技能与 MCP 设置分区之外还挂载 `@deepseek-ai/dsh-notes` 行与依赖；笔记客户端、Remote 命名空间与类型保持活跃（[Web 笔记插件](../feature/2026-09-11-web-notes-plugin.zh.md)）。
- **MCP 管理器组成：** Web 与 Desktop 由 `dsh-web-app` 持有唯一的 `mcp-manager` 行，SDK 由 `dsh-sdk-app` 挂载同一行，两者都带 `credentials`；`dsh-base` 不再在每个 base profile 中挂载它。保留的 fork MCP 设置分区仍通过该 `mcp-manager` 条目执行添加、编辑、启用与停用。Headless 与 ACP profile 可按需插入管理器行，ACP 客户端可通过 `dsh-mcp-client` 按会话挂载 `mcpServers`，无需管理器（[MCP 管理器迁移](../../../../docs/upgrade-guide/v0.3.0-rc.2/mcp-manager-app-profiles/guide.zh.md)）。
- **fork CI 运行器与浏览器清单：** fork 工作流保留 0.3.0 拉取请求作业图与相同的汇总依赖，所有作业运行在公开的 GitHub 托管 Linux 和 Windows 运行器上，并沿用较低的检查、覆盖率、浏览器和快照预算。它们恢复 Kernel.org 的 apt 与 bubblewrap 镜像以及浏览器安装回退，同时基准测试预算超标仍不判失败。fork Web 快照作业运行无密钥浏览器快照适配器、fork 自有浏览器用例，以及守护 D1-D4 与保留设置的共享用例，清单定义在 `scripts/web-snapshot-scope.ts`；`browser-device-profiles.e2e.ts` 以七个通用 Token/Device Hub 用例参与，QR、配对和 Remote connection 的 owner 配对用例仍仅在上游运行；其余上游浏览器用例集仅在上游运行。
- **动态 Cordis 工具：** 上游 0.3.0 退役了面向模型的动态 Cordis 工具（`cordis_define`、`cordis_run`、临时插件 `cordis_mount`/`cordis_unmount` 对，以及 inspect/runner 工具族）。`dsh-tool-cordis` 现在只注册只读的 `cordis_inspect`；目标测试断言该退役，活跃的自引用工具集重复笔记已移除，已归档的[Cordis 运行时检查与 runner 隔离](../../archived/feature/2026-07-08-self-referential-cordis-toolset.md)保留历史。
- **Session 固定与删除：** 有序 Session 固定、归档时刻、递归 JSONL 删除与单一删除权威仍是 fork 决策（[固定侧边栏会话](../feature/2026-08-16-pinned-sessions.zh.md)、[归档 Session 时刻与递归删除](2026-10-17-archived-instant-and-recursive-delete.zh.md)）。SQLite 以 `session/deletion-unsupported` 拒绝永久删除；JSONL 仍是支持删除的后端。
- **手机鉴权跟进：** 2026-12-17 的决策记录在[D1 手机笔记](2026-12-16-mobile-device-principal-and-owner-administration.zh.md)与[浏览器启动令牌认证](2026-08-24-browser-token-authentication.zh.md)：新打开的未认证文档收到目标 Host 的纯 401，手机覆盖层只用于实时凭据失效；启动令牌交换由 Connection 的传输准入；未来云中继不在本次升级中实现，并作为未来方向记录在 D1 笔记中。
- **索引别名准入：** 基于 realpath 的索引入口修复在 fork 与上游两个导入基线中都缺失；现已在当前同步 worktree 中恢复，使活跃的[索引入口笔记](../bug-fix/2026-10-06-index-entry-resolved-identity.zh.md)保持准确。这只恢复别名准入，不恢复 `__DSH_AUTH_REQUIRED__` 启动事实：新打开的未认证文档仍收到目标的纯 401，不带外壳。
- **恢复的 webserver 与连接修复：** 按身份释放 route、upgrade 与 fallback 注册并捕获兜底持有对象；资源兜底返回 `405` 且带 `Allow: GET, HEAD`；恢复 `.woff2`／`.woff`／`.ttf` 字体 MIME 条目（`.png` 本已有类型）；以及从监听 socket 传入的可选 `WebResource` `remoteAddress` 参数。目标没有 `FrontendService`；缺失的 index 在集中授权下保持空 404。同步还保留[多值／暂存 `Set-Cookie` 转发](../bug-fix/2026-10-07-wire-cookie-and-loopback-forms.zh.md)、[专用 channel 上的 `maxRequestBodyBytes`](../bug-fix/2026-10-07-rpc-channel-body-cap.zh.md)，以及移除 Connection 中孤立的设备登记表副本，设备登记表保留在 `dsh-mob` 中。这些是集成恢复，区别于先前的 401 与启动令牌决策。

## 曾考虑的替代方案

- **在上游替代实现旁恢复每个 fork 能力。** 否决：重复的插件清单、设置所有者与已退役的上游注册路径会争夺同一批 profile 行。
- **跟随上游并删除每个 fork 自有能力。** 否决：已验证的手机配对、固定、删除、设置分区、E2B 按需启用与 PWA 都会消失。
- **把 0.2.1 的搁置清单当作当前状态。** 否决：0.3.0 已导入 Office 线、挂载 `ui-plugin-manager` 并退役 fork 插件清单页面；较早的集成笔记只保留历史。
- **在已归档笔记旁保留陈旧的活跃副本。** 否决：否则活跃副本会继续显得像当前权威。

## 后果

- 当前包与 profile 组成是上游 0.3.0-rc.2 加上保留的 fork 能力；D1 与 D4 笔记负责手机管理与手机界面，[浏览器启动令牌笔记](2026-08-24-browser-token-authentication.zh.md)负责交换传输。
- E2B 保持按需启用，Agent Teams Web 从 profile 移除，插件分组位于 `ui-plugin-manager`，运行时不变式已移除，PWA service worker 保留。
- D3 的有序固定、归档时刻、递归删除与仅 JSONL 永久删除保持当前状态。
- [0.2.1 合并集成](2026-10-12-upstream-merge-integration.zh.md)与[0.2.2 fork 集成](2026-11-08-upstream-022-fork-integration.zh.md)继续作为历史记录；本笔记与 D1/D4 笔记是当前集成权威。
