# Agent Note: 手机接入归入 web profile

Status: implemented

[English](2026-09-12-phone-access-in-the-web-profile.md) | 中文

## 问题

手机接入需要与 Web GUI 共用监听器、浏览器认证和 Host/Origin 检查。独立的手机启动器或按浏览器主机名判断权限都可能与这些职责的所有者不一致：在局域网主体上认证的操作者必须能够批准手机，而已配对手机不能管理设备。

## 决策

发行版的 `web` profile 在 `@deepseek-ai/dsh-web-app` 之后组合 `@deepseek-ai/dsh-mob`。其只做插入的 patch 注册设置页、`mob` Remote 命名空间和配对路由，不改变监听策略。该 profile 保留启动令牌认证提供方，禁用上游 `remote-connection` 行，并把已配对手机作为非 owner 的 `mobile-device` principal 准入；后者的策略由[移动设备架构决策](2026-12-16-mobile-device-principal-and-owner-administration.zh.md)负责。启动令牌交换只通过 Connection 的传输决策准入：loopback authority 要求观察到 loopback 对端，已声明的受信或绑定 authority 可以准入远端对端（[浏览器启动令牌认证](2026-08-24-browser-token-authentication.zh.md)）。[具体绑定地址决策](2026-09-19-concrete-web-bind-address.zh.md) 负责默认回环监听和显式接口选择。

不带令牌的加入根 URL 依次优先使用 `--public-url`、第一个 `--trusted-host`（使用其显式端口，否则使用监听端口），以及具体的非回环绑定地址。传输协议来自监听器。回环监听器或带区域标识的非回环监听器在未声明外部主体时报告 `mob/no-advertised-origin`；设置提示给出 `dsh web --host <LAN-IP>` 和 `--public-url`。接口探测不会扩展信任。

配对面板先读取仅操作者可访问的设备列表，再显示管理控件或轮询请求。成功时进入管理视图，禁止访问时说明需要启动器凭据，临时读取失败时提供重试。浏览器主机名不授予权限。每条管理路由都检查准入 Peer 的 `owner` principal；操作者启动令牌 cookie 可以管理配对，而已配对手机的 `mobile-device` Peer 收到 403，且其 RemoteAccess 策略拒绝设备管理。

面板先解析加入根 URL，再创建短码。缺少地址不会创建无法使用的配对会话。设备列表刷新失败时保留已显示的数据。

## 曾考虑的替代方案

- **独立的手机 profile 或启动器别名。** 否决：这会重复启动与安全决策。手机接入属于 Web profile。
- **默认通配绑定或推断局域网信任。** 否决：操作者明确指定暴露的具体接口；手机插件不能扩大这一选择。
- **客户端主机名门控或另设权限服务。** 否决：现有认证与 RemoteAccess 层已经负责该判断，并区分 owner principal 与已配对手机的 `mobile-device` principal。

## 后果

操作者启动 `dsh web --host <LAN-IP>`，打开启动器打印的认证 URL，再在 设置 → 连接手机 中批准手机。普通 `dsh web` 仍默认仅本机访问。代理可通过 `--public-url` 声明根 URL，并通过 `--trusted-host` 声明其主体。手机以非 owner 的 `mobile-device` principal 与一份服务端执行的白名单认证；owner 启动令牌登录与操作者配对保持可用，上游 owner QR／匿名配对行默认关闭。

包测试覆盖 URL 拼接、权限读取、失败恢复及 Loader 卸载。浏览器场景使用非回环主体和独立的操作者、手机上下文，并在测试所属目录记录权限提示与缺少地址的提示。
