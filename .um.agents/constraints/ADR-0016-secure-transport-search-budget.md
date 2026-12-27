<!--
createdAt: 2026-12-27 12:52:24 +08:00 (本地时钟)
updatedAt: 2026-12-27 20:20:03 +08:00 (本地时钟)
-->
# ADR-0016: 安全传输与搜索预算收口

- 状态: Accepted（2026-12-27，umreview 阻断项修复）
- Supersedes: ADR-0013 的默认单源预算说明、ADR-0015 的未完成安全限制
- Superseded by: [ADR-0017](./ADR-0017-strict-types-host-modules.md)（仅 Host 模块边界与完整构建树；安全传输与搜索预算决策继续生效）
- 前置: [ADR-0015](./ADR-0015-dsh-040-alpha2-ts7.md) · [ADR-0013](./ADR-0013-source-timeout.md)

## Context

`Fact`：旧实现只在发请求前检查 URL，付费档允许 HTTP，DNS 名称在检查后仍由全局 `fetch` 重新解析；`localhost.` 等尾点主机可绕过字面量检查。

`Fact`：宿主 `dsh-tool-web` 的 `web_search` 默认总预算为 60 秒，而插件旧默认单源预算为 300 秒；并发软截止在没有首个成功结果时不会重新布置，且软截止返回后未取消尾部请求。

`Fact`：官方 DeepSeekSearchProvider 只接收 options thunk，并在内部调用全局 `fetch`，无法接收插件的 pinned dispatcher。

## Decision

1. 插件直接发出的 Exa、Parallel、匿名 MCP 和 DeepSeek Messages 请求使用 `undici@8.12.4`；每个 origin 缓存一个 Agent，lookup 只能返回 DNS 预检通过的地址，TLS 连接继续使用原始 hostname 作为 server name；DNS 地址或 family 变化时替换并关闭旧 Agent，旧 `close()` promise 纳入生命周期并在插件卸载时等待。
2. DSH 代理路由通过 `@deepseek-ai/dsh-http-proxy` 的 `proxyRouteFor()` 复用官方 dispatcher；代理负责的目标解析属于代理信任边界，插件不关闭宿主 dispatcher。
3. 付费端点强制 HTTPS；匿名 MCP 可以使用显式允许的公共 HTTP 端点。所有端点拒绝私有/回环/link-local/metadata/组播/未指定地址、IPv6 特殊或转换前缀（含 IPv4-compatible/mapped、NAT64、6to4、Teredo、site-local）、userinfo/query/fragment 和 DNS 解析到私网的结果，直接连接禁止重定向。
4. DeepSeek 使用插件内的 Anthropic Messages adapter，保持官方请求体、认证头、错误分类和 `web_search_tool_result` 映射，但走统一 pinned transport；工具错误对象必须显式失败，配额/限流/不可用错误可降级，非法输入与畸形响应不降级。
5. 默认单源预算为 24 秒，整次搜索默认预算为 55 秒。总预算、单源超时、调用方取消和并发软截止使用独立状态；软截止或总预算到期时取消未完成源，partial 结果设置 `truncated: true` 且不缓存。
6. provider id 与 credential ref 在验证和运行时共用同一 trim 规范化结果；MCP `result.isError` 统一转换为可降级 `WebError`。
7. DNS 预检接收本次 attempt 的 signal，并与取消竞速；预检返回后、发请求前再次检查取消，超时或调用方取消后晚到的 DNS 结果不得发起 fetch。
8. 结果与 citation snippet 统一截断到 800 字符；单个上游响应体必须为可流式读取的标准 `Response`，受 2 MiB 上限约束，超限取消 reader 并报 `WEB_PROVIDER_ERROR`，非标准替身 fail-closed。
9. 解析出的 API key 值经过 `normalizeApiKey` 校验后再进入请求头；不可用值按凭据缺失处理。
10. 移除未使用的直接依赖 `@deepseek-ai/dsh-web-search-deepseek` 及孤儿 override/whitelist 条目，锁文件与 manifest/workspace 对齐；DeepSeek 请求协议与默认参数保持兼容。

## Rationale

- 固定直接连接地址能关闭 preflight 与实际连接之间的 DNS rebinding 窗口；复用 DSH proxy dispatcher 避免绕过用户已配置的代理策略。
- DeepSeek 自有 adapter 是因为官方 provider 没有 transport 注入口；继续包装官方类会留下同一个 High 安全缺口。
- 55 秒总预算给宿主默认 60 秒保留收尾余量，同时保留单源回退机会。

## Consequences

- Node.js 最低版本提升到 `>=22.19.0`，与 `undici@8.12.4` 的 engine 要求一致。
- 依赖 HTTP 付费自建端点的配置需要迁移到 HTTPS；代理用户必须维护代理端目标 allowlist。
- DSH 官方 DeepSeek provider 不再是运行时实现依赖，但请求协议和默认参数保持兼容。
- `lib/` 仍是生成产物，Host 行为修改从 `src/index.ts` 与 `src/host/**` 进入，Client 行为修改从 `src/client.ts` 进入，并统一通过构建/回归门禁。

## Addendum（2026-12-27 复审后收口）

- MCP Streamable HTTP 在初始化后的请求中携带 `MCP-Protocol-Version`；非 2xx 响应取消/释放未消费的 body；取得 `mcp-session-id` 后，在独立的 1 秒 AbortController 时限内 best-effort `DELETE`，不把清理等待计入搜索成功/超时关键路径。
- `PinnedTransport.close()` 设置关闭态并保存幂等 close Promise，关闭后的 fallback 不得新建 Agent；被轮换的旧 Agent close Promise 纳入同一生命周期等待。DNS 解析保留全部经过校验的 IPv4/IPv6 地址，Agent lookup 在 `all: true` 时返回完整地址集合并启用 family fallback；代理路线跳过本地 DNS 预检，把目标解析交给受信代理，但保留 URL 与字面量私网策略。
- 动态配置的 `cache.ttlSeconds` 同样钳制到 1–86400；sequential 与 concurrent 的全部 per-source timeout 都保留 `WEB_ABORTED` 分类与 `timedOut` 标记。
