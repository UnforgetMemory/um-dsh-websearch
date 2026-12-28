<!--
createdAt: 2026-12-28 11:10:25 +08:00 (本地时钟)
updatedAt: 2026-12-28 11:10:25 +08:00 (本地时钟)
-->
# ADR-0017: 运行时生命周期、失败冷却与设置保存顺序

- 状态: Accepted（2026-12-28，二次 umpp/umreview 波次）
- 前置: [ADR-0016](./ADR-0016-secure-transport-search-budget.md)

## Context

`Fact`：pinned direct Agent 原先按 origin 永久复用首个 DNS 预检地址；DNS 变更或地址失效时只能等插件卸载才能重建。

`Fact`：同一 key/provider 在 401/403/429/5xx 后会被每个后续搜索立即再次尝试；顺序链虽有 attempt 上限，但没有跨搜索的短暂失败冷却。

`Fact`：设置卡的 credential 写入和 section mutation 属于两个 DSH 远程边界，不能假定跨边界事务；先提交 section 再写 credential 会在 credential 失败时留下部分配置。

## Decision

1. 每个 direct origin 的 pinned Agent 默认 TTL 为 5 分钟；DNS 预检得到不同 address/family 时立即关闭旧 Agent 并重建。代理 dispatcher 仍由 DSH 负责，不由插件关闭。
2. 401/403 对具体 `(provider.id, credential ref)` 冷却 30 秒；429/5xx 对 provider 冷却 5 秒。成功 attempt 清除对应冷却。冷却只抑制跨搜索的重复失败，不替代当前搜索中已允许的有限 fallback。
3. Endpoint preflight 和 response body reader 必须接受 caller/source abort；MCP source URLs、外部 error detail 和 injected settings drafts 在 dispatch/persist 前做严格边界校验。
4. 设置卡在同一 save 同时包含 credential 和 section 编辑时，先写 credential；credential 写失败则不提交 section，并显示 credential-specific failure。credential 成功后再调用官方 form save 写 section。该顺序不宣称跨域事务；section 后续失败时 credential 仍可能已持久化，界面保留失败状态供用户重试/丢弃。
5. 本决策不修改 Desktop profile 的 LLM retry policy；`retryPolicy: mode: always` 仍由 profile owner 单独治理。

## Consequences

- DNS 变化和长时间运行进程不再永久绑定旧地址；TTL 到期会产生一次新连接池。
- 重复 auth/rate/server failures 的跨搜索请求量下降；冷却窗口是短暂的，避免永久屏蔽恢复后的 provider。
- credential 失败不会再伴随 section 误提交；但 DSH 没有跨域事务时无法保证 credential+section 全部原子成功。
- 新常量与边界必须同步 README、CHANGELOG、hardcode-index 和 regression tests。

## Evidence

- `src/index.ts`: `dispatcherFor`, `close`, `markFailureCooldown`, `credentialUsableKeys`, `runAttempt`
- `src/client.ts`: `writeCredentials`, `saveCredentialsFirst`, `saveGuarded`
- `tests/boundary.test.mjs`: dispatcher TTL/address behavior
- `tests/plugin.test.mjs`: key/provider cooldown behavior
- `tests/render.test.mjs`: mixed credential/section save failure
