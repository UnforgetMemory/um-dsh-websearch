<!--
createdAt: 2026-12-20 19:00:00 +08:00 (本地时钟)
updatedAt: 2026-12-27 20:42:27 +08:00 (本地时钟)
-->
# ADR-0009: DSH 0.3.0-rc.4 适配 + 全面性能与视觉优化（0.8.0）

- 状态: Accepted
- Superseded by: ADR-0014（版本窗口/依赖钉值部分）· ADR-0016（安全传输/搜索预算部分）· ADR-0017（源码模块/构建树部分）；其余性能与视觉决策继续有效
- 前置: [ADR-0008](./ADR-0008-dsh-021-rc2-peer-only-closure.md)（peer/dev-only 闭包）
- 决策来源: 用户 2026-12-20 提出「全面性能优化 + 美化 + 最新技术与最新 DSH 客户端适配」
- 证据: 见各决策点的「证据」小节（全部为本机实测，脚本落在 `.um.agents/tmp/`）

## 背景

桌面宿主已升级到 **DSH 0.3.0-rc.4**（`resources/runtime/primary-runtime/runtime.json:2`，
并 由 `cordis_inspect` 的 `Runtime.getVersion` 确认），而插件的支持窗口与 devDependencies
仍停在 0.2.1-rc.2。三个方向必须一起处理：宿主契约适配、真实可证的性能缺陷、设置卡视觉与可访问性。

## 决策

### D1: `engines.dsh` 与依赖家族对齐 0.3.0-rc.4

- `engines.dsh` = `>=0.3.0-rc.4 <0.4.0-0`（上界的 `-0` 哨兵由 D11 补充，见该节）；全部 `@deepseek-ai/dsh-*` peer 同窗口；
  `cordis` peer `>=4.2.1 <5`；`schemastery` peer `>=3.20.1 <4`。
- devDependencies 与 `pnpm-workspace.yaml` 的 overrides + `minimumReleaseAgeExclude` 全族
  对齐 0.3.0-rc.4（`@deepseek-ai/dsh-client-ui-primitives` 等 client 四件套同版本）。
- 证据: 0.3.0-rc.4 是 npm `next` dist-tag；ADR-0008 的「官方包 peer/dev-only」结构不变，
  因此升级只改基线，不会重新引入 profile 闭包。

**为什么旧窗口「还能跑」也必须改**：0.2.1 的 preflight 用 `includePrerelease: true`
（`dsh-app-boot/lib/index.js:1423-1425`），实测 `0.3.0-rc.4` 能满足 `>=0.2.0-rc.1 <0.3.0`，
所以插件**并未**被禁用；但该窗口已不描述事实，且 0.3.0 **稳定版**会被 `<0.3.0` 挡住，
届时整包被 skip。窗口必须如实表达「这个版本族就是为 0.3.x 写的」。

### D2: `internal/config` 瀑布改为双契约（本次最高价值修复）

**这是本次发现的真实线上缺陷**：插件在 0.3.0 宿主上**能加载、能工作，但预持久化校验静默失效**。

两代 cordis 的 waterfall 调用形态不同：

| 引擎 | 调用点 | 监听器收到的 `this` | 监听器参数 |
|------|--------|--------------------|-----------|
| cordis 4.0.5（DSH 0.2.x） | `lib/index.js:1346` `waterfall(this, "internal/config", config, () => config)` | **fiber** | `(config, next)` |
| cordis 4.2.1+（DSH 0.3.x） | `fiber.ts:690` `waterfall("internal/config", fiber, () => config)` | **`undefined`** | `(fiber, next)` |

原监听器只读 `this?.runtime` 做作用域判别（`lib/index.js:1180`），在 4.2.1 下永远拿到
`undefined` → `runtime?.Config !== Config && runtime?.name !== name` 恒真 → 直接 `next()`。
**不报错、不告警，校验就是不执行**：重复 provider id、非法 defaultProvider 等
跨字段不变量在 0.3.0 宿主上完全失守。

修复：新增 `readConfigContext(self, args)`，先看 `this`、再看首参，任一携带
`runtime`/`entry` 即判为 fiber；候选配置统一经 `next()` 取得（`next` 在两种契约下
都是最内层的 `() => config`），因此监听器无需知道候选落在哪个参数位。

证据（两真实引擎，`.um.agents/tmp/verify-config-fix.mjs`）：修复后
`cordis 4.0.5` 与 `4.2.1` 均为「本插件行校验 1 次 / 外来行 0 次」；修复前 4.2.1
下本插件行 **0 次**。回归用例覆盖两种契约形态与外来行放行。

### D3: 并发扇出按 provider × 档位收敛，每付费档只取首选 key

`concurrentSources()` 原先生成 provider × 档位 × key 的**全笛卡尔积**：2 源 × 8 key
再加两个 free 档 = **18 个上游请求/一次 `web_search`**，而 `runPool` 限流 8 →
10 个请求在队列里排队。同一 provider 的多把 key 打到同一端点、同一请求体，
**不增加结果多样性，只增加计费与尾延迟**。

改为每档只取 `strategyKeys(provider)[0]`（与顺序链的首 key 语义一致）；其余 key
仍作为顺序回退可用。`keysStrategy: "random"` 下首 key 本就是每次搜索洗牌后的第一个，
随机策略语义不变。

用户决策（2026-12-20 面板）：「每档只用首选 key」。

### D4: 并发模式不丢弃已成功的结果

原 `searchConcurrent` 在任一 entry 是 `WEB_ABORTED` 时整单抛出，成功集合永远到不了合并：
快源已返回的结果被白扔。宿主 `web_search` 预算是 60s，超时取消时**已经花掉的请求**
不应作废。改为：只要有成功结果就返回；仅在**全无成功**时才按
`signal.aborted` → `WEB_ABORTED` → `combinedFailure` 的顺序报错。

### D5: `prime()` 并行 + 单飞

原实现双重 `for` + `await` 全串行（8 key @5ms = 118.6ms），且无 in-flight 去重；
`prime()` 在激活、**每次设置保存**（`loader/volatile-update`）、每次凭据更新时触发，
4 次重叠调用实测产生 32 次 store resolve。改为 `Promise.all` 并行 + `primeInFlight`
单飞（完成后自动清空，后续调用仍会真正执行）。

### D6: 结果缓存改为 LRU + 写入时清扫过期

Map 的迭代序是插入序，原实现命中时不刷新 recency → 热点条目被后来的冷条目挤掉；
过期条目还长期占坑。新增 `cacheHit()`：过期即删，命中则 delete+set 重排序；
`cachePut()` 先清扫过期项再判上限。

### D7: 缓存指纹只取参与请求的标量

`provider.params` 是自由字典（Exa `searchType`、Parallel `mode`、DeepSeek `model`/`maxUses`）。
原样序列化会让外部写入的大对象线性膨胀每次查找；改为 `paramsFingerprint()`：
只取标量、按名排序、跳过嵌套值（没有请求构造器会读嵌套值，因此它也不应重置缓存）。

### D8: 设置卡视觉与可访问性规范

- **字号用 `rem` + 无单位 `lineHeight`**：宿主文字缩放轴驱动根字号，原 `12px/18px`
  会让 hint 在相邻 primitives 行一起变大时保持固定（可访问性倒退）。
- **颜色/边框/圆角只取 `--dsw-alias-*` token**，不引入自研色板：分组框
  `border-l2` + `bg-layer-2`，provider 卡片 `border-l1` + `bg-layer-1`。
- **表单分层**：「运行行为」（总开关 / 默认源 / 并发 / 缓存）与「数据源」两组，
  长表单可扫读；provider 行加一行端点摘要（只显示 host）。
- **缓存 TTL 在缓存关闭时保持可编辑**：已存 TTL 仍可直接调整，不必先打开缓存开关；设置项的可达性与实际表单行为一致。
- **校验横幅 `role="alert"`**：它出现在用户刚尝试保存之后，必须被朗读。
- **Modal 仅在打开时挂载**并带 `data-modal-autofocus`：primitives 关时不渲染内容，
  常驻挂载等于每次卡片渲染都构建这棵最大的子树；autofocus 让焦点落在内容而非
  首个可聚焦控件（provider 选择器）。

### D9: DeepSeek 官方包装补上 `apiVersion` / `maxTokens`

`DeepSeekSearchProvider` 的契约里这两个字段不是可选的：

- `available()` 要求 `isPositiveInteger(options.maxTokens)`（`dsh-web-search-deepseek lib/index.js:112`）
- 请求体发送 `max_tokens: options.maxTokens`（`:121`）
- 每次调用都带 `anthropic-version: options.apiVersion`（`:160`）

伞 provider 原先只传 `apiKey` / `apiKeyEnv` / `baseURL` / `model` / `maxUses`，因此：

1. `max_tokens` 恒为 `undefined`，请求体不合规；
2. `anthropic-version` 请求头缺失；
3. **`available()` 恒为 `false`** —— 实测 `before: false` / `after: true`。

现在显式传官方默认值（`2023-06-01` / `4096`，来自包导出常量
`DEEPSEEK_DEFAULT_API_VERSION` / `DEEPSEEK_DEFAULT_MAX_TOKENS`），并允许 `params`
覆盖。该遗漏在 0.2.1 时代同样存在，只是此前没有用例覆盖 `available()`。

### D10: 补上 0.3.0 的 `ready()` 闸门与 provider 元数据

0.3.0 新增了两个此前不存在的面（0.2.1 的 `dsh-web` 里 `searchReady` / `ready` /
`listProviders` / `title` / `description` 全部**不存在**，逐项 grep 为 0 命中）：

1. **`searchReady` 工具闸门**：`web_search` 只在 `ctx.web.searchReady(provider)` 为真时注册
   （`dsh-tool-web/lib/index.js:418`），而 `searchReady` 取
   `provider.ready?.(llmProvider) ?? true`（`dsh-web/lib/index.js:294`）。
   伞 provider 没有 `ready()`，于是**恒判就绪**：没配任何可用源时 `web_search` 照样出现，
   调用后才失败。现在实现 `ready: async () => this.available()`——本地、零网络，
   与官方 DeepSeek provider 的做法一致（`dsh-web-search-deepseek/lib/index.js:424`）。
2. **provider 元数据**：`WebSearchProvider` / `WebProviderInfo` 新增
   `title?: string` 与 `description?: LocalizedText`。官方「Web search and fetch」设置页
   经 `remote.web.listProviders()` + `locale.resolveText()` 渲染选项；缺这两项时
   用户只能看到 id。现已补双语 `title` / `description`。

证据（`.um.agents/tmp/e2e-ready-gate.mjs`，真 cordis 4.2.1 + 真 `WebRuntime`）：
`web.searchReady()` 返回布尔并跟随 `ready()`；`listProviders()` 暴露
`title: "UM web search"` 与双语 `description`；关闭的 section 报 `ready=false`。

### D11: 版本窗口下界加 `-0` 哨兵，挡住 0.4.0 预发布

宿主 preflight 用 `includePrerelease: true` 比较（`dsh-app-boot/lib/index.js:1424`），
实测 `0.4.0-rc.1` / `0.4.0-rc.9` 对 `>=0.3.0-rc.4 <0.4.0` 均为 **true** ——
一个裸 `<0.4.0` 上界会把未审计的下一族预发布也放进来（这正是 0.2.x 窗口当初放行
0.3.0-rc.4 的同一机制，只是现在方向反过来）。

窗口改为 `>=0.3.0-rc.4 <0.4.0-0`：实测 `0.4.0-rc.1` / `0.4.0-rc.9` / `0.4.0` 全为
false，`0.3.0` / `0.3.1` / `0.3.0-rc.4` 仍为 true。`engines.dsh` 单独裁决
（peer 在 `engines.dsh` 存在时被忽略），但 peer 范围同改以保持一致。

## 后果

- 插件在 0.3.0-rc.4 上从「能跑但校验失效」变为「契约双兼容且校验真正生效」；
  0.2.x 宿主仍在支持窗口外（按 D1 窗口收窄），需要旧宿主的部署应留在 0.7.1。
- 并发一次搜索的上游请求数从最多 18 降到「启用 provider 数 × 启用档位数」。
- 缓存命中不再被冷条目挤掉；设置保存不再有串行凭据探测停顿。
- 视觉层仍是「官方 primitives 的组合」，没有引入自研 CSS 命名空间；改动集中在
  inline 结构 style 与主题 token 的取用。
- 文档/索引同步：README 环境要求、hardcode-index 依赖族与 UI 行、CHANGELOG。
- 残留验证缺口：Playwright 视觉套件跑的是**手写 primitives 桩**而非真实像素
  （ADR-0005 D3 的既有边界），本次视觉改动需要人工在 DSH 里确认一次。
