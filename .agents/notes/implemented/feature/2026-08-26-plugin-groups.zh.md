# Agent Note: Browser-local plugin groups in the inventory tab

Status: implemented

[English](2026-08-26-plugin-groups.md) | 中文

## Problem

插件列表标签页此前把每个 Loader 条目平铺成一份清单——完整部署下超过 160 行。用户无法把清单整理成命名的集合，文本搜索是唯一的导航方式。

## Decision

**浏览器本地分组 store 在保留全局与预设区块的同时过滤插件清单。**

- 注册：`ui-plugin-manager` 在 `packages/client/ui-plugin-manager/src/client/index.ts` 中通过 `plugins.tab` 贡献**插件列表**标签页（`id: 'all'`，`order: 10`），与页面共用 `pluginManager/listBundles` 访问控制。该标签页使用 `pluginInventory` 语言命名空间；`packages/client/ui-plugin-manager/src/client/groups-store.ts` 的 `createPluginGroupsStore()` 作为条目的 `store`，由框架负责每条目的身份与 rehydrate。
- Store：持久化状态为 `{ groups: { id, name, entryIds }[], selection }`，保存在 `dsh.plugin.groups.v1` 下；`ALL_GROUP = 'all'` 是展示完整清单的保留选中值。成员为全局 Loader 条目的 `global:<entryId>`（仍读取旧的裸条目 id），以及预设完整组成中某一行的 `preset:<presetId>:<组成索引>`。分组 id 由调用方铸造（组件中用 `dsh-util-crypto` 的 `randomUUID()`），因此 action 保持确定性。
- UI：`PluginGroupControls` 位于清单目录上方，提供分组选择器、新建分组对话框、成员选择器和删除分组操作；自定义分组还提供卡片上的移出操作。成员编辑立即持久化，完成按钮关闭选择器。选择器与搜索叠加过滤全局条目与预设行，同时保留预设切换器和全局/预设区块结构。计数只包含当前快照中存在的条目；选中的空分组显示自己的空状态，而不是无匹配提示。**全部**保留完整状态标签。自定义分组只显示一个状态点（启用时按阶段着色，停用时为灰色），溢出标题水平滚动并尊重减少动态效果设置。
- 删除分组不会删除其成员：成员重新出现在“全部”中，因为分组只是展示层叠加。已下线条目的成员 id 在渲染时按存在性过滤，分组静默缩小而不是报错。

## Alternatives considered

**Host 持久化分组（settings.yaml 或 workspace 域）。** 与用户确认后否决：分组是个人展示偏好，浏览器本地持久化与该需求匹配，且不引入线协议、schema 或设置文档的改动。

**只读分组，不提供删除/移出操作。** 与用户确认后否决；删除分组与移出成员均已交付。

**用计算切面（按来源或启停状态）代替用户分组。** 否决：命名用户集合是所述需求；计算切面之后仍可作为额外的伪分组加入。

## Consequences

清单可在不改变部署或模型输入的情况下组织。分组保留在浏览器来源内。Store 测试覆盖持久化、变更、稳定键和旧全局 ID；组件与集成测试覆盖分组过滤、按原始索引的预设成员、按存在条目的计数、空分组状态和自定义分组展示。
