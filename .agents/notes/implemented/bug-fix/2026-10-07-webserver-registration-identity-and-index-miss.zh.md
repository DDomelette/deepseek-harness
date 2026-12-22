# Agent Note：webserver 注册按身份释放，资源声明其方法与字体 MIME 类型

Status: implemented

[English](2026-10-07-webserver-registration-identity-and-index-miss.md) | 中文

## 问题

webserver 的三张注册表都按 key 释放条目：`register` 与 `registerUpgrade` 按路径删除，`registerFallback` 则无条件清空席位。因此，在所有者已被替换之后才运行的 disposer 会移除当时占据该路径——或该席位——的那一个，也就是运行中的服务器上一条生效路由凭空消失。

修第一项时又暴露出兜底席位的第二个问题。Cordis 的服务方法以框架通过调用方 Context 解析出的 `this` 运行，因此在 disposer 里读取 `this.fallback` 时，它面对的是一个到 disposer 被调用时早已被销毁的 Context；比较于是读到 `undefined`，席位永远不会被释放。相比之下，注册时的写入能到达服务实例，于是那个过期的席位一直占着，后来的所有者无法注册。

资源兜底的 405 不指明任何方法，客户端只能猜哪种请求可行。MIME 表缺少实际交付的 dist 中存在的 `.woff2`、`.woff` 与 `.ttf` 字体，浏览器收到的是 `application/octet-stream`；`.png` 图片类型本已存在。

## 决定

每个注册只有在它仍是当前注册值时才释放自己：路由表拿 disposer 当初对应的那条 route 与表内存储值比较；兜底席位把注册的兜底——一个 handler 函数，或一个声明 `handler` 或 `resource` 并带可选 auth 的对象——放进一个单键持有对象，由 disposer 捕获该对象。正是这个持有对象让比较与 `this` 无关，因为闭包保留的是对象本身，而不是通过可能已消失的 Context 去读字段。

资源兜底在 405 响应中带 `Allow: GET, HEAD`，即该席位所服务的方法。

MIME 表把 `.woff2`、`.woff` 与 `.ttf` 映射为 `font/woff2`、`font/woff` 与 `font/ttf`；已有的 `.png` 映射保持 `image/png`。

## 考虑过的替代方案

**继续按 key 删除，接受替换竞态。** 不采纳：迟到的 disposer 静默撤掉一条生效路由，是没有任何可见原因的服务失败，而身份比较只多一次读取。

**保留 `this.fallback`，用原始服务实例做判断。** 不采纳：拿到原始实例意味着依赖 Cordis traceable 代理的内部细节；注册时捕获的持有对象只用到已公开的行为。

## 后果

注册的生命周期长于任何不属于它的 disposer，包括对已运行过的 disposer 的第二次调用。已释放的席位保持释放，替换的所有者可以认领。探测外壳的客户端能知道资源兜底回应哪些方法。字体按类型送达浏览器，而不是变成不透明的下载。本笔记拥有的注册、405 与字体条目已在[配对待修清单](../../proposed/bug-fix/2026-10-06-phone-access-and-web-surface-defect-backlog.zh.md)中标记为已修。
