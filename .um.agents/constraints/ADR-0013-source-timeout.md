<!--
createdAt: 2026-12-21 15:20:00 +08:00 (本地时钟)
updatedAt: 2026-12-27 15:56:15 +08:00 (本地时钟)
-->
# ADR-0013: 单源最久等待时长（0.8.4）

- 状态: Accepted
- Superseded by: [ADR-0016](./ADR-0016-secure-transport-search-budget.md)（当前默认单源预算 24 秒、整次搜索预算 55 秒；本 ADR 的 300 秒决策保留为历史记录）
- 前置: [ADR-0012](./ADR-0012-concurrency-deadline.md)（并发软期限）
- 决策来源: 用户「增加单源最久等待时长，默认 5 分钟」
- 证据: 本机实测，脚本在 `.um.agents/tmp/`

## 背景

ADR-0012 只给了**整次搜索**一个 10 秒软期限，并明确记录「未做 per-attempt 独立超时」。
本轮补上：**单个源**的最久等待，默认 **5 分钟**，可配置。

## 决策

### D1: 新增 `sourceTimeoutSeconds`，默认 300

- 新 volatile 字段 `sourceTimeoutSeconds`，schema 范围 **10–3600 秒**，默认 **300**（5 分钟）。
- 为什么默认 5 分钟远大于宿主 60 秒预算：这个上限的用途是**兜住真正卡死的上游**
  （僵死 socket、挂起的 MCP 会话），不是管正常延迟。宿主的 60 秒会先到期；
  而把宿主预算调高的部署，不该再被插件的低上限反制。
- 越界值**钳制**而非报错（`resolveOptions`），与 `ttlSeconds` / `concurrency` 的既有风格一致。

### D2: 超时必须「竞速」，光传 signal 不够

第一版实现只是把 `AbortSignal.timeout(...)` 与调用方 signal 合成后传下去。实测
**失败**：一个不理会 signal 的 fetch 会永远挂住 —— `runAttempt` 在 10 秒后依然不返回。
这暴露了一个通用陷阱：**`AbortSignal` 只是通知，不会强制中断 promise**，能不能被打断
取决于下游是否配合。

改为**竞速**：`Promise.race([work, ceiling])`，`ceiling` 是自建计时器。
实测（fetch 完全忽略 signal）：10 秒必抛 `WEB_ABORTED`，消息为
`Exa did not answer within 10s`。

被放弃的 `work` 继续跑（结果丢弃），其 rejection 必须被消费，否则变成未处理拒绝。

### D3: `AbortSignal.timeout()` 不能用于这个场景

`AbortSignal.timeout()` 内部的计时器**无法清除**。实测：一次 60ms 就返回的搜索，
因为那个计时器，**进程被拖住整整 300 秒**（`duration_ms: 300207`）。

改为自建 `AbortController` + 可清除的 `setTimeout`：
- `finally` 里 `clearTimeout` 并 `controller.abort()`（释放仍在等待的传输层）；
- 额外 `unref()` 作为 `finally` 万一未执行时的兜底（RED 验证表明 `clearTimeout`
  已是主保障，`unref` 是纵深防御）。

实测进程退出：**300276ms → 196ms**。

### D4: 超时归类为 `WEB_ABORTED`，但**必须**可降级

与调用方取消同码，因为对外都不是 provider 的错。但第一版把两者混为一谈，
写成「degradable、不归咎 provider」，而实现里 `ceiling` 抛的是**裸**
`WebError`，没有 `_degradable` 标记 —— 于是 `searchSequential` 把它当终态：

- 付费档卡死 → 直接抛出，**健康免费档永远不会被尝试**；
- 第一个 provider 卡死 → 直接抛出，**后续 provider 永远不会被尝试**。

实测（fetch 计数）：两种场景都只发出 1 次请求便抛 `WEB_ABORTED`。

修正：超时错误带 `timedOut` 标记并 `markDegradable`。语义因此更准确 ——
**调用方取消 = 整次搜索停止（终态）**；**单源超时 = 这一次尝试没救了，换下一个**。
两者都仍不进缓存。

### D5: 并发模式下被截断的结果不进缓存

`search()` 原本只用 `signal?.aborted !== true` 挡「调用方取消」。但单源超时
abort 的是它**自己的** controller，调用方 signal 始终干净 —— 判据失效。
于是并发模式里「A 源超时 + B 源成功」的**部分答案被写入缓存并钉死整个 TTL**
（实测：第二次同 query 零请求）。修正：并发模式下只要有源因超时被放弃，
本次结果就不入缓存。顺序模式不受影响 —— 超时只是结束一次尝试，链会继续，
最终拿到结果说明有源正常完成，那份结果是完整的。

### D6: 超时消息报「实际生效」的时长

消息原用 `opts.sourceTimeoutSeconds`（配置值）。当 `sourceTimeoutMs` 被覆盖
（测试、或将来引入更短的上限）时，40ms 就超时却宣称 `within 300s`。
改为报 `timeoutMs`：整秒输出 `40s`，不足整秒输出 `40ms`。

### D7: 全超时时列出**每一个**超时源

`finishAll` 原本 `find()` 取第一个 `WEB_ABORTED` 就 reject，消息只有
`Exa did not answer…`，把同样被放弃的 Parallel 藏掉了。改为与既有非超时路径
一致，用 `combinedTimeouts` 合并全部。

### D8: 设置卡必须校验范围（client/Host 对齐）

`settingsNumberField` 只校验「是不是有限数字」，**范围与整数性由调用方补**。
`concurrency` 补了（`validateCandidate`），新增字段没补，于是 `5000` / `9` /
`300.7` 客户端全部放行 → Host schema 拒绝 → 用户只看到泛化的 `saveFailed`，
既不知哪个字段也不知合法范围。注意 `resolveOptions` 的钳制在这条路径上
**不可达**（越界值在 schema 那一步就被挡下，进不了 section）。

修正：`validateCandidate` 补 `sourceTimeoutSeconds`（10–3600 整数）与
`cache.ttlSeconds`（1–86400 整数）守卫，并补双语文案。

## 踩坑记录（避免重犯）

1. **探针缺陷两次误导判断**：`addEventListener('abort')` 加在**已 aborted** 的 signal 上
   不会补发事件；`await` 一个永不 settle 的 promise 会让脚本表现为「挂死」而非报错。
   之后改用文件式探针 + `Promise.race` 兜底才看清真相。
2. **`--update-snapshots` 下的一次交互失败**是基线写入过程中的偶发，正常运行 16/16 全过，
   已单独复验。
3. 新字段加进 schema 后**忘在设置卡接线**：`F` 字段表、`projection()`、`field spec`、
   fixture 快照四处都要加，否则输入框渲染为空。本轮四个位置都已补齐并目视确认显示 300。

## 后果

- 单源有 5 分钟上限，可配置（10–3600）；整次搜索仍受 ADR-0012 的 10 秒软期限约束，
  两者分工明确：软期限保「多源合并的时效」，单源上限保「单个卡死源的兜底」。
- 进程不再被遗留计时器拖住。
- 超时是**可降级**的：一个源卡死不会连累健康档位或后续 provider。
- 并发模式被截断的结果不进缓存；全超时的消息列出所有被放弃的源。
- 设置卡与服务端 schema 的边界一致，越界值当场被拒而不是「泛化失败」。
- 测试 207 项（0.8.4 新增 11 项：单源截断、默认值与钳制、计时器不残留、
  两轴降级、缓存不入、全源命名、消息时长、客户端三例守卫）。
- 设置卡新增一行「单源最久等待（秒）」，双语提示写明范围与默认值。
