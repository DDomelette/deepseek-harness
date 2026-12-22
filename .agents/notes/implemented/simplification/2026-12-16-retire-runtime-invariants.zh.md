# Agent Note: 退役运行时不变式系统

Status: implemented

[English](2026-12-16-retire-runtime-invariants.md) | 中文

## 问题

上游 0.3.0 移除了运行时不变式插件体系。本次 fork 合并仍保留 `@deepseek-ai/dsh-invariants` 注册表包、八个 fork 自有的 `src/invariant.ts` 伴生入口、根不变量脚本、`sdk-minimal` 注册表行、包依赖与 TypeScript 边、子系统页面以及包 README 中的省略说明。只有 `packages/workflow/tool-workflow` 仍发布 `./invariant`；其余七个伴生入口没有导出子路径，因此任何 Loader 组合都无法挂载它们。没有任何交付 profile 挂载该注册表。保留其余内容只会保留产品不再组合的诊断扩展点。

## 决策

在本树中退役运行时不变式系统。注册表包、八个伴生入口及其仅针对不变式的测试、根不变量脚本、`sdk-minimal` 行、依赖与 TypeScript 引用、子系统文档，以及每个描述省略或现有伴生入口的包 README 语句都已移除。没有任何包发布 `./invariant` 子路径、声明 `@deepseek-ai/dsh-invariants` 或挂载 `ctx.invariants`；覆盖表中列出的行为测试保留。

目标设计对内部事件关系信任带类型检查的同一进程边界与包行为测试；被移除的检查所断言的关系位于一个已不存在的可选诊断总线上。这些关系都不是用户可见的，也没有任何用户可见行为变化。

## 覆盖

| 伴生入口 | 检查的关系 | 目标侧行为覆盖 | 残留缺口 |
|---|---|---|---|
| `client/hmr` | 已释放的 HMR fiber 不留下 bundle stat watcher | `packages/client/hmr/tests/node-half.host.spec.ts` 监听图 bundle 并在释放时取消监听；没有单独的不变式测试文件 | 只有直接计数：没有测试在每条释放路径后断言进程级 StatWatcher 数量 |
| `client/modules` | 每条启动图行都在其 id 下解析出一个 `clientPath` | `packages/client/modules/tests/node-half.client.spec.ts` 构建真实图行并检查 `clientPath`、移除、共享来源与重新加载 | 针对缺少路径的不一致图构造的负向不变式 |
| `fs/fs` | `fs/write-intent`、`fs/edit-intent` 与 `fs/observed` 携带非空 target/display 身份与版本 | `packages/fs/fs/tests/service.spec.ts` 断言产生的事件负载、版本与观察状态 | 在内部总线上直接注入无效事件，这不是受支持的生产方边界 |
| `session/session-log-deepseek` | `delivery-accepted` 水位带有有效格式代次、指明其所属会话并指向前方 | `tests/upload.spec.ts` 与 `feedback-composition.spec.ts` 覆盖已接受的水位、格式版本错误、会话错误、through-seq 边界与继承种子 | 如果没有任何写者产生，则恢复历史中可能含有无效水位的记录 |
| `session/session-title` | 标题引用较早且互异的人类 `user/message` seq，用户重命名不引用 | `tests/service-contracts.spec.ts` 校验提供方标题/引用输出；`provider.spec.ts`、`rename.spec.ts`、`projection.spec.ts` 与 `persistence.spec.ts` 覆盖自动与用户标题流程 | 任意写者直接追加格式错误的 `session/title` 事件 |
| `workflow/workflow` | `workflow/*` 事件匹配运行身份；agent 对保持 label/phase/child；`workflow/end` 关闭调用 | `tests/workflow.spec.ts` 与 `workflow-ptc/tests/*` 覆盖 start、phase、log、agent start/end、end、无效 API 输入与次序 | 在工作流引擎之外直接调用无效的 `ctx.emit('workflow/...')` |
| `workflow/tool-workflow` | `tool-workflow/*` 持久记录折叠为开启的运行，成员 start/end 匹配且成员已关闭 | `tests/tool-workflow.spec.ts` 覆盖顶层运行、成员事件、零成员与并发运行、嵌套抑制、清理次序，以及通过镜像恢复日志投影 | 格式错误的已恢复 tool-workflow 记录：移除不变式后，目标没有独立的持久历史验证器 |
| `client/ui-renderer` | `slots/changed` 在其 slot 注册表版本递增后发出 | `tests/registry.client.spec.ts` 验证条目写入与子声明重新发出 `slots/changed` | 直接发出格式错误的 `slots/changed` |

## 考虑过的替代方案

- **恢复整套机制。** 不采用：这会在上游整体移除机制之后重新引入注册表包、伴生入口发布、根门禁与受支持的组合挂载，且没有用户可见收益。
- **只保留剩余八个伴生入口。** 不采用：其中七个没有导出子路径，任何 Loader 组合都无法挂载；剩下一个导出、一个未接线的注册表以及 README 省略说明只保留了机制，却没有受支持的组合。
- **把检查保留为生产方侧行为测试。** 不采用：这些检查在活的内部总线上比较观察。通过生产方 API 重新表达它们只会重复生产方自己的实现，而注入格式错误事件则是在不受支持的内部边界伪造状态；目标行为套件已覆盖受支持的生产方路径，上述残留缺口正是那些无效内部输入。

## 后果

- 八项内部诊断检查已经消失。支持的生产方路径上的关系由上面列出的目标行为套件覆盖；残留缺口是无效内部事件注入或没有任何受支持写者会产生的已恢复格式错误记录。
- 没有任何交付 profile 或用户可见行为发生变化。没有包发布 `./invariant` 或挂载 `ctx.invariants`，也没有根门禁、README 省略理由或 `sdk-minimal` 行残留。
- 重新引入这些诊断需要恢复被移除的上游机制，然后重新发布注册表、伴生入口、组合行、根门禁与包 README 约定。
- 仅用于不变式的测试文件已移除；覆盖表中命名的面向目标的行为测试保留。
- 早先的[伴生入口省略决策](../../archived/simplification/2026-08-28-omit-unneeded-invariant-companions.md)记录了本次退役之前的审计；本决策退役剩余的机制。
