# Agent Note: 手机设备配对

Status: implemented

[English](2026-09-12-phone-device-pairing.md) | 中文

## 问题

手机过去靠打开 `dsh web` 为电脑自己打印的那个 URL 来访问 Web GUI：进程令牌就在该 URL 里，交换出来的 cookie 与电脑持有的是同一个、绑定同一 authority，并在整个 `cookieMaxAgeDays` 内有效。任何看到该 URL 的人——截图、共享剪贴板、肩后一瞥——都拿到了电脑自身的会话；而不轮换签名密钥、不把电脑自己也踢下线，就无法只结束某一台手机的访问。部署里也没有任何东西区分两台手机，操作者既说不出当前连着哪台设备，也谈不上吊销它。

## 决策

手机以**已配对设备**、且以非 owner 的 `mobile-device` principal 身份被接纳（[架构决策](../architecture/2026-12-16-mobile-device-principal-and-owner-administration.zh.md)），而不是作为电脑会话的副本。

电脑用 `POST /pair/session` 开启一次请求，得到 8 位短码（字母表不含 `0/O` 与 `1/I`），存活 120 秒、只可使用一次。手机打开 `/pair?c=<code>` 认领它，轮询界面读取 `/pair/state`；这两条手机路由都接受尚无 cookie 的请求——手机此刻本就没有 cookie。其余每条配对路由（`/pair/session`、`/pair/requests`、`/pair/approve`、`/pair/devices`、`/pair/devices/lifetime`、`/pair/devices/label`、`/pair/revoke`、`/pair/devices/restore`、`/pair/devices/purge`、`/pair/bind`）都要求准入的 owner Peer；设备 cookie 只准入 `mobile-device` Peer，在这些路由上收到 403。配对面板使用同一组 `/pair*` 路由，而 `@deepseek-ai/dsh-mob` 的 RemoteAccess 策略拒绝手机的设备与配对管理。

批准会以从手机 user agent 推导、并在面板里可改的名称登记该设备；手机下一次 `/pair/state` 轮询即带回决定与设备 cookie。决定与设备行同时公布：被允许的请求在登记写入设备行之前保持 pending，因此在这段窗口里轮询的手机继续等待，而不会收到一个 cookie 指向空处的批准；若设备行与短码过期发生竞争而落败，该行会被吊销而不是留在列表里。该 cookie 是设备凭据：载荷为 `{version: 2, authority, deviceId, issuedAt, expiresAt}`，到期于 `client-connection/paired-devices` 记录为该设备保存的交付窗口——登记时为 `deviceLifetimeDays`（默认 1），之后由操作者设定——且只为与该窗口对齐而重新签发，绝不因使用而延长（[按设备的设备寿命](2026-09-13-device-lifetime-authority.zh.md)、[续期与记录](../bug-fix/2026-10-06-device-credential-truth-and-renewal.zh.md)）。`MobileAuth` 只在 `client-connection/paired-devices` 记录仍列出活跃设备且其窗口允许时才接受它，因此吊销会在该手机的下一次请求生效，既不需要重启 Host，也不影响电脑自己的 cookie；提供方把它准入为非 owner 的 `mobile-device` principal。`MobileDevices` 在该键每次 `credentials/record-updated` 时重新读取登记表，操作者直接编辑文件、或第二个进程吊销设备，都由此抵达运行中的 Host；吊销还会关闭该设备的实时 Peer。

owner 启动令牌仍是电脑自己的凭据。`mob.joinUrl` 返回面板拼配对链接所用的、无令牌的 origin，手机从不获得启动令牌；非 owner 手机用绑定其 authority 的设备 cookie 认证，并且只以 `mobile-device` principal 被准入。启动令牌的交换只通过 Connection 的传输决策准入：loopback authority 要求观察到 loopback 对端，已声明的受信或绑定 authority 可以准入远端对端（[浏览器启动令牌认证](../architecture/2026-08-24-browser-token-authentication.zh.md)）。被吊销、过期或 dispose 的设备会失去手机持有的唯一凭据，因此对手机而言设备吊销重新成为完整的答案。

设备 cookie 被拒绝的手机会在没有会话的情况下抵达 Host。新打开的未认证文档收到目标 0.3.0 Host 的纯 401，而不是应用外壳。手机友好的「需要重新登录」覆盖层仍保留给已打开的页面，在其实时连接报告 `auth` 时显示；如果未来由 mob 自有的轻量重新配对提示页设置 `__DSH_AUTH_REQUIRED__` 事实，它也会识别。Host 不注入该事实。被 Host/Origin 栅栏拒绝的 authority 根本拿不到应用外壳。

`ctx.mobileDevices` 拥有登记表——`list`、`register`、`revoke`、`restore`、`purge`、`rename`、`setLifetime`、`touch` 与 `issueCookie`；每次变更都会刷新运行中的 cookie 校验，并为已消失的设备关闭实时 Peer。设备 id 是带 brand 的不透明值，因此 revoke、restore、purge、rename、lifetime 与 cookie 签发不会被误传名称或配对码。`touch` 最多每小时推进一次设备的最后可见时间，使普通请求不会反复改写凭据文件；它失败时只被报告，持有 cookie 的手机从不需要等它。配对会话本身受三重约束：32^8 的短码空间、120 秒寿命，以及按来源限流（每 10 秒 10 次读取，连续 5 次失败后锁定 60 秒）；锁定时长从触发限流的那次读取起算，因此锁定会比产生它的十秒计数窗口活得更久。

手机路由只接受一个由生成器字母表组成的八位短码；批准请求的正文采用相同校验。无效短码在渲染或查询状态之前返回 400。启动 JSON 还会转义 `<`：仅用 JSON 字符串引号不能阻止 HTML script 元素被结束标签提前终止。

## 曾考虑的替代方案

- **借 DeepSeek 官方登录。** 否决：dsh 没有可供认证的账号体系——设置里只有 API key 或 provider id，harness 自身的身份是匿名文件 `~/.dsh/.anonymous-user-id`——也没有公开的第三方 OAuth/OIDC 端点可把局域网浏览器委托过去；而登录并不能消除手机到电脑这一段明文窗口。它会给一项本不需要账号的能力加上外部依赖。
- **手机号或短信登录。** 否决：需要短信服务商、用户数据库与找回流程，而本 harness 都没有，且这项部署的合法使用者本来就只有房间里的人。
- **继续用打印出的 URL 作为手机的凭据，二维码里带一份 per-phone secret。** 否决：以同样方式发放的秘密仍然无法按设备吊销，也无法区分持有它的手机。
- **让已配对的手机批准下一台手机，或通过 `/api` 的 Remote 方法批准。** 否决：能接纳设备的设备，等于让"持有局域网地址"就足以加入；而且它会把决定搬到一个手机也能到达的通道上。启动令牌 cookie 建立的 owner principal 负责配对决定，因此设置面板走与手机相同的 `/pair*` 路由，而不是新增 Remote 孪生方法。
- **设备 cookie 滑动续期。** 否决：被盗的 cookie 只要一直被使用就永远有效。固定寿命加显式吊销，才是操作者能据以推理的东西。登记表窗口在操作者设定时固定，已认证请求的刷新只是让 cookie 与该窗口对齐，因此使用仍然不会延长任何东西。

## 后果

- `/pair` 通过 `webServer.readResource` 读取应用外壳并携带 `__DSH_PAIR__` 启动事实；手机的配对界面渲染在 `shell.overlay` 之上，cookie 到手后即离开到 `/`，因此手机运行与电脑相同的应用产物。
- 部署现在有两种凭据形式需要推理：进程启动令牌（由 Token 提供方交换，重启时轮换）与设备 cookie（按 authority 签发，通过 `POST /pair/revoke` 按设备吊销）；删除 `client-connection/browser-session` 并重启会吊销该签名密钥签发的 cookie。
- 吊销对运行中的 Host 立即生效，因为每次登记表变更都会刷新内存中的设备集合并关闭实时 Peer；损坏到无法解释的设备记录会让操作显式失败，而不是被覆盖。
- 手机到电脑这一段仍是明文 HTTP：网络上的观察者可以读到配对轮询与传输中的设备 cookie，而该 cookie 不带 `Secure` 属性，因为该传输无法兑现它。自签名或 mkcert 证书的 TLS 是单独一期，它才会关上这扇窗并让该属性可以设置。
- 设备测试套件覆盖吊销、过期、恢复与重新配对；`apps/cli/tests/pairing.e2e.ts` 通过真实 CLI 走完整条握手：取码、手机侧未认证界面、仅 owner 可决定、设备 cookie 让 `/api` 认证通过、已配对手机被拒绝做出决定、吊销让同一 cookie 变成 401，以及按来源锁定。
- 被拒绝的手机收到纯 401；已打开的页面在其实时连接报告 `auth` 时显示手机的「需要重新登录」覆盖层。未来 mob 自有的提示页可以提供友好的未认证重新配对入口，而不改变核心认证，也不向未认证设备提供受保护的应用内容。
- [只绑定一个具体 Web 地址](../architecture/2026-09-19-concrete-web-bind-address.zh.md)仍是绑定与栅栏的权威；本笔记负责"手机是什么、如何被接纳"。[移动设备架构](../architecture/2026-12-16-mobile-device-principal-and-owner-administration.zh.md)负责手机的 principal 与管理边界，[手机接入归入 web profile](../architecture/2026-09-12-phone-access-in-the-web-profile.zh.md)仍是入口归属的权威。
