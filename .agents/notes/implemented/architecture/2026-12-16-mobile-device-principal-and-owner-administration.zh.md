# Agent Note: 手机以非 owner 移动设备接入，管理权限留在 owner

Status: implemented

[English](2026-12-16-mobile-device-principal-and-owner-administration.md) | 中文

## 问题

fork 过去通过给手机签发 owner 浏览器凭据来配对，再用四端点传输层预留限制管理。合并后的 0.3.0-rc.2 host 则通过 `ConnectionAuthentication` 提供方认证每一种凭据，并通过基于 principal 的 `RemoteAccess` 策略决定非 owner 访问。复用 owner 身份会让手机的每个 owner-only Remote 方法与每个转发 waterfall 都可达，而只保留端点预留会让 owner 表面的其余部分继续开放，并在 `RemoteAccess` 之外制造第二套权限。手机需要一个非 owner principal 与一份精确的服务端执行白名单，所有管理都留在 owner。

## 决策

采用上游的 `ConnectionAuthentication` 提供方与 Device Hub 架构。`@deepseek-ai/dsh-mob` 挂载 `MobileDevices`，由它在 `connection.authentication` 上注册已配对设备 cookie 校验器，并在 `remoteAccess` 上注册 `mobile-device` 策略。有效的设备 cookie 准入一个 principal 为 `{ kind: 'mobile-device', deviceId }`、`interactions: 'answer'` 的 Peer；操作者启动令牌提供方仍是唯一的 owner 浏览器路径。每台设备的实时 Peer 绑定到 Device Hub，并在吊销、过期或服务 dispose 时释放。

手机 principal 只有一份精确的 RemoteAccess 策略，位于 `packages/bundle/mob/src/access-policy.ts`。它授予用户层聊天、Session、Workspace、附件、用户问题、固定与笔记动作，包括 `fileUploads/upload` 与共享的 exact 文件上传路由；拒绝宿主设置写入与打开、插件、凭据、账号、MCP、连接器、终端、目录选择器、工作区文件、命令执行、朗读、computer-use、日程、subagent、反馈、分享与 `mob/joinUrl` 管理动作。Gateway 对每次调用和转发事件都执行这份策略；隐藏控件不是强制点。

管理与配对／设备管理由服务端以 owner 身份强制。`/pair` 与 `/pair/state` 是仅有的匿名配对路由；其余每条 `/pair*` 路由和每个设备动作都检查准入 Peer 的 `owner` principal，已配对手机收到 403。转发 waterfall 与 `approval/request` 在 Gateway 中保持 owner-only；手机通过既有的 `userQuestions/answer` 与 `userQuestions/attachWait` Remote 方法回答用户问题，不存在非 owner 的审批路径。手机的白名单有意窄于电脑的 owner 表面。

web profile 保留启动令牌提供方，并禁用上游 `remote-connection` 行；后者的 owner QR 与匿名 owner 配对会准入另一个 owner 浏览器。操作者配对仍由 `dsh-mob` 负责。旧的 `connection.reserveOperatorOnly` 四端点预留已移除；Gateway 的 RemoteAccess 策略是唯一权限权威，exact Fetch 路由只在自身 `access` 谓词允许时准入非 owner。

进程启动令牌不在局域网配对 URL 中，也不属于配对链接。它的交换只通过 Connection 的传输决策准入；[浏览器启动令牌认证](2026-08-24-browser-token-authentication.zh.md)拥有 loopback 对端、已声明 authority、Cookie 回退与提供方独立性的规则。已配对手机继续用其设备 Cookie 提供方认证。

被拒绝的设备凭据拿不到应用外壳。新打开的未认证文档收到目标 0.3.0 Host 的纯 401；手机友好的「需要重新登录」覆盖层只保留给已打开的页面，在其实时连接报告 `auth` 时显示。Host 不注入 `__DSH_AUTH_REQUIRED__`；未来可以增加一个独立的轻量 mob 自有重新配对提示页，但不得改变核心认证，也不得向未认证设备提供受保护的应用内容。

## 曾考虑的替代方案

- **把手机当作 owner 准入，再用四端点预留作影子限制。** 否决：该预留只覆盖设置写入，其他每个 owner 方法和每个转发 waterfall 仍然可达；权限会取决于端点清单而不是调用方的 principal。
- **采用上游的 owner QR 与匿名 owner 配对。** 否决：那会准入另一个 owner 浏览器；手机保持非 owner 已配对设备。
- **把 owner 的转发 waterfall 与审批交给手机。** 否决：审批与其他转发 waterfall 保持 PC/owner-only；用户问题已有显式 Remote 端点。新增手机审批路径会把 Gateway 的交互模型扩展到本次同步之外。
- **只在手机界面隐藏管理控件。** 否决：直接调用仍会通过；强制点应在 Gateway 与 exact 路由谓词中。

## 后果

- 已配对手机可以使用聊天、Session、Workspace、上传、用户问题、固定与笔记；它不能读取或修改设置，不能管理插件、凭据、账号、MCP、连接器、终端、工作区文件、日程、分享或配对与设备。
- owner 浏览器通过启动令牌登录，并保留配对与设备管理；上游 remote-connection 的 owner 登录默认关闭。
- 吊销、过期或 dispose 设备会关闭其实时 Peer 与流；配对登记表、回收站、按设备寿命与凭据续期仍由既有记录负责。
- exact Fetch 路由使用自己声明的访问谓词；没有谓词时仍为 owner-only。文件上传是当前的非 owner exact 路由。
- 早先的四端点预留保存在[远程管理留在操作者处](../../archived/bug-fix/2026-11-09-operator-only-remote-administration.md)；本笔记用基于 principal 的策略取代其传输层机制。

## 验证

聚焦验证：`packages/bundle/mob/tests`（17 个文件、175 个测试）覆盖设备准入、吊销、过期、恢复与重新配对；connection 与 `frontend-static` 的源码和测试类型检查通过；connection、authentication-token 与 frontend-static 的 README sidecar 保持一致。`frontend-static` 的真实组合测试覆盖已声明的局域网 authority 只向提供方准入的非 owner 设备 Peer 提供外壳；匿名或不受信请求得到纯 401/403，且无外壳或启动事实；撤销后得到 401。启动令牌传输测试记录在[浏览器启动令牌认证](2026-08-24-browser-token-authentication.zh.md)。

## 未来方向

本升级不实现。云中继预计最终统一终端与 Host 访问，局域网直连模式将逐步退役。该工作必须保留当前设备授权、权限隔离与手机交互；网络传输与设备认证保持解耦，新代码不得增加对局域网 IP、MAC 地址或网络拓扑的依赖。现有直连模式的局域网事实在此之前保持有效。

## 相关

- [手机设备配对](../feature/2026-09-12-phone-device-pairing.zh.md)——配对握手、登记表与设备 cookie。
- [手机接入归入 web profile](2026-09-12-phone-access-in-the-web-profile.zh.md)——profile 入口与配对面板。
- [「连接手机」设置页与保存的绑定策略](../feature/2026-11-08-connect-phone-page-and-bind-policy.zh.md)——绑定策略与设备动作的操作者页面。
- [Peer 身份属性与 Remote 方法级访问控制](2026-10-12-peer-principal-and-remote-access.zh.md)——本 principal 使用的策略层。
- [基于 Peer 的认证提供方](2026-11-07-browser-authentication-providers.zh.md)——准入手机的提供方注册表。
- [浏览器启动令牌认证](2026-08-24-browser-token-authentication.zh.md)——启动令牌交换的传输与 Cookie 规则。
- [Peer 范围的 connect 握手](2026-10-09-operator-scoped-connect-handshake.zh.md)——浏览器、API 与设备 Peer 的归属。
- [Device Hub](../../../../packages/host/device-hub/README.zh.md)——已认证设备目录。
