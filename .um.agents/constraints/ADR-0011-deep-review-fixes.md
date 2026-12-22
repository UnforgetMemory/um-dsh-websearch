<!--
createdAt: 2026-12-21 12:00:00 +08:00 (本地时钟)
updatedAt: 2026-12-21 17:08:00 +08:00 (本地时钟)
-->
# ADR-0011: 全深度审查修复（0.8.2）

- 状态: Accepted
- 前置: [ADR-0010](./ADR-0010-dependency-upgrade-leftovers.md)
- 决策来源: 用户要求全深度 umreview（不止看 diff）；结论来自通读 lib 全量 2606 行 + 两个专项子代理 + 逐条实测
- 证据: 每条均为本机可复现实测，脚本在 `.um.agents/tmp/`

## 背景

前两轮审查只看变更片段。本轮改为**通读全部源码 + 攻击性实测**，在已通过 193 项测试的代码里又找出 8 类真实缺陷。

## 决策

### D1: `defaultProvider` 在 Host 侧也 trim（client/Host 对齐）

客户端 `validateCandidate` 会 trim 后再判成员性，Host `validateConfig` 不 trim。实测
`defaultProvider: "exa "` → **Host 拒绝**而 client 放行：卡片会接受一个注定失败的保存，
用户只看到泛化的 `saveFailed`。运行时 `resolveOptions` 也未 trim，会把带空白的名字判为
不存在并**静默回落首个 provider**（不报错）。

三处全部对齐为 trim：`validateConfig`、`resolveOptions` 的 `defaultProvider` 与 legacy
`preferred`。RED 验证：撤回 trim → 用例 `Got unwanted exception`。

### D2: `primaryTier` 归一化方向与 Host 一致

| | 逻辑 | `"weird"` 的结果 |
|---|---|---|
| Host `projectProvider` | `=== "paid" ? "paid" : "free"` | free（schema 默认也是 free） |
| 旧 client | `=== "free" ? "free" : "paid"` | **paid** |

存量为任意非规范值时，界面显示 paid、Host 实际按 free 服务；而本卡每次 provider 编辑都会把
**整张列表**重新序列化，因此一次「打开详情→改个无关开关→保存」就把档位语义永久翻转。
改为与 Host 完全相同的判定。RED 验证：换回旧逻辑 → 用例 FAIL。

### D3: abort 截断的并发结果不再写入缓存

ADR-0009 D4 让并发模式在部分成功时返回已收集结果。但这类结果**未经与仍在飞的源比对**，
却被无条件写进 TTL 缓存：实测中止搜索返回 1 条 → `cache.size=1` → 后续**未被取消**的
搜索 `fetches=0` 直接命中这条残缺结果，并在整个 TTL 内持续返回。
`search()` 现在仅在 `signal.aborted !== true` 时写缓存。

> **后续（ADR-0013 D5，0.8.4）**：这个条件只覆盖了「调用方取消」一种截断。
> 单源超时 abort 的是 attempt 自己的 controller，调用方 signal 始终干净，判据失效 ——
> 并发模式下「A 源超时 + B 源成功」的部分答案又被写进缓存（实测第二次搜索零请求）。
> 现在的条件是两者的合取：`signal?.aborted !== true` **且** 非
> `concurrency > 1 && truncation.timedOut`。

### D4: `markDegradable` 自己成为唯一状态分类器

匿名 MCP 的三处调用点把**任何**失败都标记为可降级，且从不查询 `isDegradableStatus`：
实测 **400/404/422 全部降级**到了下一个 provider —— 这与 README「客户端 4xx（含 422）
永不回退」直接冲突（付费 REST 路径 :994 是对的）。
改为 `markDegradable(error, status)` 内部判定：给定状态且不可降级时**原样返回**、
不写 `degradedStatus`。任何调用点都无法再误标客户端错误。

### D5: `prime()` 增加尾沿重跑（dirty bit）

原单飞实现中，一次探测进行期间到达的 `prime()` 只是被合并，而这一遍探测读的是**变更前**
的凭据快照。后果：用户在探测期间保存密钥 → 该引用永不重探 → `ready()` 保持 false →
**`web_search` 工具一直不出现**，直到某个无关事件再次触发 prime。
新增 `reprimeRequested`：进行中再收到请求则置位，`finally` 里消费并补跑一遍。

### D6: 凭据「未知」不再渲染成「未配置」

`describeCredentials` 对失败批次返回 `undefined`，而 `readCredentials` 把未知折叠成
`configured: false` + `writable: true`：一次瞬时失败会让**已配置**的密钥显示「未配置」
且输入框可编辑 —— 这**诱导用户覆盖已存储的密钥**，是数据完整性风险。
改为三态：未答复的引用标 `unknown: true`、`writable: false`，徽标显示「检查中…」、
输入框锁定，直到答案到达。

### D7: 消灭未处理拒绝

- `abortable()`：abort 先赢时，被放弃的 operation 的迟到 rejection 无人消费 →
  `unhandledRejection`（在 `--unhandled-rejections=strict` 下会**崩溃进程**）。
  两条路径（预中止、运行中中止）都补 `.catch(() => {})`。
- 4 处 `void umbrella.prime()` / `void migrateUmwsCredentials(ctx)` 同样会给裸 promise，
  补 `.catch(() => {})`。

### D8: 三处小一致性

- `enabled` 的空白判定补 `trim()`，与同函数另外三处对齐（"空白=未暂存" 约定不再有破口）
- 用户编辑时清除过期的校验横幅（否则改对之后红条仍挂着旧消息）
- 删除 `COPY` 里从未被引用的死键 `description`（实测全文零命中）

## 已验证为伪关切（保留证据）

| 疑点 | 结论 | 证据 |
|---|---|---|
| `abortable` 泄漏监听器 | 不成立 | `{once:true}` + 成功路径主动移除；实测 3 次成功后 listeners=0 |
| `runPool` 的 `cursor++` 竞态 | 不成立 | 读改写之间无 `await`，单线程事件循环下原子 |
| `combinedFailure` 收到非 Error 会崩 | 不成立 | 各 throw 点已 `String(error)` 包裹；实测字符串/null 均得可读消息 |
| `cloneResult` 手写拷贝不等价 | 不成立 | 四条映射路径全用条件展开，从不产生 `undefined` 自有属性 |
| 并发“有成功就返回”被破坏 | 不成立（但见下） | 成功判定在 `signal.aborted` 之前；实测中止后仍返回成功源 |

**已知未修（记录在案）**：并发 fan-out 没有**单源超时**，一个挂死的源会让整次搜索等到
调用方 signal 触发；本轮未引入 per-attempt 超时是因为它会改变「慢源是否会拖慢整体」的
产品语义，需要单独的决策与实测窗口预算。

## 后果

- 三处 client/Host 语义分歧全部消除，卡片不再接受注定失败的保存、不再翻转档位。
- 缓存的完整性边界明确：只有未被取消的完整结果才进入 TTL 存储。
- 匿名与付费两条路径的降级策略统一由 `markDegradable` 裁决。
- 保存密钥后工具能及时出现（尾沿重跑）。
- 凭据徽标不会再把「不知道」说成「没有」。
- 测试 193 项（新增 6 项：trim 契约、abort 不缓存、404 不降级、prime 尾沿、未知态、
  primaryTier 归一化），其中 4 项做过缺陷注入 RED 验证。
