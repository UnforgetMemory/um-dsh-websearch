<!--
createdAt: 2026-12-20 23:20:00 +08:00 (本地时钟)
updatedAt: 2026-12-20 23:20:00 +08:00 (本地时钟)
-->
# ADR-0010: 依赖升级与审查遗留项收口（0.8.1）

- 状态: Accepted
- 前置: [ADR-0009](./ADR-0009-dsh-030-performance-visual.md)（0.3.0-rc.4 适配 + 性能与视觉优化）
- 决策来源: 用户 2026-12-20「继续优化以及升级依赖」；遗留项来自 0.8.0 的 umreview 报告
- 证据: 全部为本机实测，脚本在 `.um.agents/tmp/`

## 背景

0.8.0 审查通过但留了两个已知项；同时需要确认依赖是否还有可升级空间。

## 决策

### D1: 仅升级 Playwright，DSH 依赖族已在上游最新

实测 npm dist-tags 与完整版本列表：

| 包 | 已装 | 上游最新 | 结论 |
|----|------|---------|------|
| `@deepseek-ai/dsh-*` | 0.3.0-rc.4 | **0.3.0-rc.4**（`next` tag；`0.3.0` 稳定版尚未发布） | 已是最高，无升级对象 |
| `@deepseek-ai/cordis` | 4.2.1 | **4.2.1**（`latest`） | 同上 |
| `@deepseek-ai/schemastery` | 3.20.1 | **3.20.1**（`latest`） | 同上 |
| `@playwright/test` | 1.62.1 | **1.66.1** | 升级 |

- `@playwright/test` → `^1.66.1`，并安装匹配的 Chromium（`chromium-headless-shell-1260`，
  Chrome Headless Shell 161.0.8219.4）。
- 升级后 **16 项视觉测试全绿且像素基线无需重拍** —— 渲染逐像素一致。
- 不追 `0.3.0-alpha.*` / `0.2.3-alpha.*`：那是更早的分支，不是更新的版本。

### D2: `order` 从 keyed slot 注册中移除

`ui-slots` 的 `register()` 只在 `list` / `hoc` 两种 slot 上按 `order` 次级排序
（`dsh-client-ui-slots/lib/client.js`：`next.sort(spec.kind === "list" || spec.kind === "hoc" ? (a,b) => priority… || order… : …)`），
而 `plugins.row.config` 是 **`keyed`**（`dsh-client-ui-plugin-manager/lib/client.js` 的 children 表）。

因此 `order: 60` 对 keyed occupant 是惰性字段：它不改变渲染顺序，却暗示一个插件并不具备的
优先级。移除该行 **并删除随之成为死代码的 `ORDER` 常量**（umreview 硬性纪律：无死代码）。

- 回归断言改为 `descriptor.order === undefined`，把「keyed slot 不取 order」这个事实固化下来。
- 视觉 fixture 里 `order: entry.descriptor.order` 随之传 `undefined`，套件仍全绿。

### D3: `cloneResult` 改为手写浅拷贝

原实现是 `JSON.parse(JSON.stringify(result))`。该结果形状固定且扁平
（`{ content?, sources[], truncated }`，source 为扁平对象），实测 10 源结果：

| 实现 | 单次耗时 |
|------|---------|
| JSON 往返 | 8.4 µs |
| `structuredClone` | 9.2 µs（无优势，故不选） |
| 手写浅拷贝 | **0.29 µs（约 29×）** |

**等价性论证**：JSON 会丢弃值为 `undefined` 的自有属性，手写拷贝会保留。但本插件所有
结果映射器都用条件展开构造字段
（`...(typeof item.title === "string" && … ? { title: item.title } : {})`，
`exa` / `parallel` / `deepseek` / MCP 四条路径一致），**从不产生 `undefined` 自有属性**，
因此两种拷贝产出等价。

保留逐字段拷贝而不是整体展开，是为了让未来新增字段时不会像 JSON 边界那样被静默丢弃。

顺带修强了一项既有测试：原用例只验证 `sources[0]` 元素被隔离，**没有验证容器本身**。
新断言覆盖「向返回数组 push 不会撑大缓存条目」「改 `truncated` 不粘在缓存上」
「两次命中不共享 source 对象」。缺陷注入（把 map 换成直接复用数组）→ 测试 FAIL，已 RED 验证。

### D4: `describe` 按 Host 的 64 引用硬上限分批

`MAX_DESCRIBE_REFS = 64` 是 settings controller `describe` 输入的 **schema 硬约束**
（`dsh-api-settings-controller/lib/types/credentials.js:49-52`：`refs: z.array(credentialRefSchema).max(64)`）。
超限是**整批** `gateway/bad-request`，后果是**所有**密钥徽标一起显示「未配置」，
而不是只影响超额部分。

新增 `describeCredentials()`：按 64 分批、**各批并发派发**（实测 4 批 200 引用：串行 115ms → 并发 30ms）；
单批失败只让该批引用保持未知（`configured: false` / `writable: true`），其余批次照常。

回归用例：70 个引用 → 断言两次调用（64 + 6）、无批超限、两个端点的引用都拿到答复；
130 个引用 → 断言并发峰值 > 1、且第二批失败不影响第三批的答复（缺陷注入改回串行 → 断言 FAIL，已 RED 验证）。

## 后果

- 视觉套件跑在 Playwright 1.66.1，像素基线未变，说明升级无渲染风险。
- 移除了一个惰性字段和一个死常量；keyed slot 的注册面更诚实。
- 缓存命中路径快约 29×，且隔离语义比原先**更强**（容器与元素都隔离），并有 RED 验证兜底。
- 极端配置（>64 个密钥引用）不再让整块徽标失效。
- DSH 依赖族无升级动作：上游 `next` 仍是 0.3.0-rc.4。等 0.3.0 稳定版发布后，`engines.dsh`
  的 `>=0.3.0-rc.4 <0.4.0-0` 窗口已能直接接纳（`-0` 哨兵只挡 0.4.0 预发布）。
