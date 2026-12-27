/** Local structural types for the browser loader seam and dynamic modules. */
type ClientAny = any;
type ClientModuleExports = Record<string, ClientAny>;
type ClientRequire = (specifier: string) => ClientAny;
interface ClientModuleLoader {
	load(input: { id: string; factory: (require: ClientRequire) => ClientModuleExports }): unknown;
}
interface Window {
	__ModuleLoader__: ClientModuleLoader;
}

window.__ModuleLoader__.load({
	id: "um-dsh-websearch",
	factory: (require: ClientRequire) => {
		var module: { exports: ClientModuleExports } = { exports: {} };
		var exports: ClientModuleExports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React: ClientAny = require("react");
		const {
			jsx,
			jsxs,
		}: {
			jsx: (...args: ClientAny[]) => ClientAny;
			jsxs: (...args: ClientAny[]) => ClientAny;
		} = require("react/jsx-runtime");
		const P: ClientAny = require("@deepseek-ai/dsh-client-ui-primitives");
		//#region lib/types/client/constants.js
		/**
		 * Browser half of `um-dsh-websearch`: one `plugins.row.config` card over the
		 * settings namespace the Host loader entry owns, built on the official
		 * `SettingsForm` primitives (ADR-0006 D3).
		 *
		 * The Host half owns the schema. Its volatile surface is `enabled`,
		 * `defaultProvider`, `concurrency`, `cache`, and the whole `providers` array;
		 * array elements can never be volatile, so the provider list is written as
		 * ONE `providers` path op. The shared form model stages section scalars
		 * through field specs and everything else through write-only controls, and a
		 * save is the single point where a draft becomes a document mutation —
		 * guarded by a client-side mirror of the Host's cross-field invariants, so
		 * a doomed save is refused with a specific message before anything is sent
		 * and a foreign-shaped stored value is reported instead of silently shown
		 * as empty.
		 * @module um-dsh-websearch/client
		 */
		/** Settings namespace = the Host loader entry id the bundle patch inserts. */
		const SETTINGS_NS = "um-web-search";
		/** Dictionary namespace owned by this plugin (NOT the settings namespace). */
		const NS = "um-dsh-websearch";
		/** Slot a bundle's own row configuration registers into. */
		const SLOT = "plugins.row.config";
		/** `<package name>#<row id>`: the key `ui-plugin-manager` dispatches this row with. */
		const ROW_KEY = "um-dsh-websearch#um-web-search";
		/** Defaults the Host schema resolves these fields to. */
		const DEFAULT_NUM_RESULTS = 5;
		const DEFAULT_CACHE_TTL_SECONDS = 60;
		/**
		 * Bounds the Host schema enforces on two numeric scalars. Mirrored here
		 * because the primitives' number spec only checks "is this a finite
		 * number": every range and integrality rule has to be restated by the
		 * caller, and a draft that skips it is refused by the Host with a message
		 * that names neither the field nor its legal range.
		 */
		const MIN_SOURCE_TIMEOUT_SECONDS = 10;
		const MAX_SOURCE_TIMEOUT_SECONDS = 3600;
		const MIN_CACHE_TTL_SECONDS = 1;
		const MAX_CACHE_TTL_SECONDS = 86400;
		/** Credential-reference grammar the credentials domain accepts. */
		const KEY_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/u;
		/** Printable ASCII credential values accepted by the credentials seam. */
		const KEY_VALUE_PATTERN = /^[\x21-\x7E]+$/u;
		/**
		 * The fields this card stages. `defaultProvider` and `concurrency` are section
		 * scalars (field specs); `sourceTimeoutSeconds` joins them, while the rest are
		 * write-only controls whose value is not a scalar path the form model can address.
		 */
		const F: Readonly<Record<string, string>> = Object.freeze({
			defaultProvider: "defaultProvider",
			concurrency: "concurrency",
			sourceTimeoutSeconds: "sourceTimeoutSeconds",
			enabled: "enabled",
			cache: "cache",
			providers: "providers",
			keys: "keys",
		});
		/** Credential references the built-in providers suggest for a new key row. */
		const KEY_REF_BASE: Readonly<Record<string, string>> = Object.freeze({
			exa: "UM_WS_EXA_API_KEY",
			parallel: "UM_WS_PARALLEL_API_KEY",
			deepseek: "UM_WS_DEEPSEEK_API_KEY",
		});
		/**
		 * The provider ids the Host schema's builtin default carries. An emptied
		 * `providers` list serves these at runtime (the Host's `resolveOptions`
		 * falls back to the builtins), so the default-provider membership check
		 * ranges over them when the list is empty — the client-side mirror of the
		 * Host validator's builtin fallback.
		 */
		const BUILTIN_PROVIDER_IDS = Object.freeze(["exa", "parallel", "deepseek"]);
		//#endregion
		//#region lib/types/client/layout.js
		/**
		 * Structural layout only: flex geometry plus the theme tokens the
		 * primitives' own typography uses. Every colour, border, radius, and type
		 * scale belongs to the primitives.
		 *
		 * Type is expressed in `rem` with a unitless `lineHeight` (ADR-0009 D8):
		 * the Host's text-scale axis drives the root font size, so hint text must
		 * follow it instead of pinning 12px/18px and staying fixed while the
		 * primitive rows beside it grow.
		 */
		const ROW = { display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" };
		const STACK = { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 };
		const GROW = { flex: "1 1 auto", minWidth: 0 };
		const HINT = { color: "var(--dsw-alias-label-tertiary)", fontSize: "0.75rem", lineHeight: 1.5 };
		const HEADING = { fontWeight: 600, textWrap: "balance", margin: 0, fontSize: "inherit", lineHeight: "inherit" };
		/** A group of related rows, framed so long forms stay scannable. */
		const GROUP = {
			display: "flex",
			flexDirection: "column",
			gap: 12,
			minWidth: 0,
			paddingBlock: 12,
			paddingInline: 14,
			border: "0.5px solid var(--dsw-alias-border-l2)",
			borderRadius: "var(--dsw-radius-lg, 10px)",
			background: "var(--dsw-alias-bg-layer-2)",
		};
		/** A provider row's own fault line, so the list reads as discrete cards. */
		const CARD = {
			display: "flex",
			flexDirection: "column",
			gap: 8,
			minWidth: 0,
			paddingBlock: 10,
			paddingInline: 12,
			border: "0.5px solid var(--dsw-alias-border-l1)",
			borderRadius: "var(--dsw-radius-md, 8px)",
			background: "var(--dsw-alias-bg-layer-1)",
		};
		/** Live-region styling for the pre-write validation banner. */
		const ALERT = { display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" };
		//#endregion
		//#region lib/types/client/locales.js
		/**
		 * Bilingual copy as `[english, simplified chinese]` per key. One table keeps
		 * the two dictionaries from drifting apart, and the two objects it builds are
		 * what `ctx.locale.register` receives.
		 */
		const COPY = {
			title: ["UM web search", "UM 网页搜索"],
			summaryAllOff: ["Web search: every provider is off.", "网页搜索：所有数据源均已停用。"],
			summaryOrder: ["Web search: {order} · concurrency {n}", "网页搜索：{order} · 并发 {n}"],
			enabled: ["Enable web search", "启用网页搜索"],
			enabledHint: [
				"Master switch. Off keeps the providers configured but search unavailable.",
				"总开关：关闭后数据源保持配置但搜索不可用。",
			],
			behaviorHeading: ["Behaviour", "运行行为"],
			behaviorHint: [
				"How a search picks its source, and what it remembers between calls.",
				"一次搜索如何选择数据源，以及两次调用之间记住什么。",
			],
			sourceTimeoutSeconds: ["Max wait per source (seconds)", "单源最久等待（秒）"],
			sourceTimeoutSecondsHint: [
				"How long one source may take before it is abandoned (10–3600; default 24). The search budget is 55 seconds.",
				"单个数据源最长允许耗时，超时即放弃（10–3600，默认 24 秒）；整次搜索预算为 55 秒。",
			],
			defaultProvider: ["Default provider", "默认数据源"],
			defaultProviderHint: [
				"Provider id served first. Leave blank to use the composition default.",
				"优先服务的数据源 id；留空则使用组合层默认值。",
			],
			concurrency: ["Concurrency", "并发数"],
			concurrencyHint: [
				"1 = sequential fallback chain; above 1 uses a bounded fan-out across every enabled source (1–8 workers).",
				"1 = 顺序回退链；大于 1 时以有界并发分发到所有启用源（最多 1–8 个在途源）。",
			],
			cacheEnabled: ["Result cache", "结果缓存"],
			cacheEnabledHint: ["Serve repeat queries from the in-memory cache.", "重复查询直接命中内存缓存。"],
			cacheTtlSeconds: ["Cache TTL (seconds)", "缓存 TTL（秒）"],
			cacheTtlSecondsHint: ["How long one cached result stays fresh (1–86400).", "一条缓存结果的保鲜时长（1–86400）。"],
			providersHeading: ["Providers", "数据源"],
			providersHint: [
				"Array order is the fallback order after the default provider.",
				"数组顺序即默认数据源之后的回退顺序。",
			],
			providerId: ["Provider id", "数据源 id"],
			configure: ["Configure…", "详细配置…"],
			configureFor: ["Configure… {name}", "详细配置… {name}"],
			moveUp: ["Move up", "上移"],
			moveUpFor: ["Move up {name}", "上移 {name}"],
			moveDown: ["Move down", "下移"],
			moveDownFor: ["Move down {name}", "下移 {name}"],
			rolePrimary: ["Default", "默认"],
			roleFallback: ["Fallback", "备用"],
			roleOff: ["Off", "停用"],
			warnAllDisabled: ["Every provider is off, so search is unavailable.", "所有数据源均已停用，搜索不可用。"],
			warnDefaultDisabled: [
				"The default provider is off; the first enabled provider serves.",
				"默认数据源已停用，由首个启用数据源服务。",
			],
			detailsTitle: ["Provider details", "数据源详细配置"],
			detailsDescription: [
				"Tiers, keys, endpoints, and parameters for one provider.",
				"单个数据源的档位、密钥、端点与参数。",
			],
			primaryTier: ["Primary tier", "首选档位"],
			primaryTierHint: [
				"The tier tried first; the other one serves as the switch-gated fallback.",
				"先尝试的档位；另一档位作为开关门控的回退。",
			],
			tierPaid: ["Paid (REST)", "付费（REST）"],
			tierFree: ["Free (anonymous)", "免费（匿名）"],
			paidEnabled: ["Paid REST tier", "付费 REST 档位"],
			paidEnabledHint: ["Serve searches through the REST endpoint with a key.", "经 REST 端点 + 密钥提供搜索。"],
			paidBaseURL: ["Paid REST base URL", "付费 REST 基址"],
			paidBaseURLHint: [
				"The provider's API endpoint; the search path is appended.",
				"数据源的 API 端点；自动拼接搜索路径。",
			],
			freeEnabled: ["Free anonymous tier", "免费匿名档位"],
			freeEnabledHint: [
				"Serve searches through the public MCP endpoint, no key needed.",
				"经公共 MCP 端点提供搜索，无需密钥。",
			],
			freeBaseURL: ["Free MCP base URL", "免费 MCP 基址"],
			freeBaseURLHint: [
				"The provider's public MCP endpoint; point at a proxy if needed.",
				"数据源的公共 MCP 端点；可指向自建代理。",
			],
			keysStrategy: ["Key strategy", "多密钥策略"],
			keysStrategyHint: [
				"ordered = array order; random = shuffled once per search.",
				"ordered = 数组序；random = 每次搜索洗牌一次。",
			],
			strategyOrdered: ["Ordered", "按顺序"],
			strategyRandom: ["Random", "随机"],
			numResults: ["Default result count", "默认结果数"],
			numResultsHint: ["Used when a search carries no explicit count (1–20).", "搜索未指定条数时的默认值（1–20）。"],
			paramsHeading: ["Provider parameters", "数据源参数"],
			paramsHint: [
				"Provider-specific options, stored as the Host receives them.",
				"数据源专属选项，按宿主收到的原样存储。",
			],
			keysHeading: ["API keys", "API 密钥"],
			keysHint: [
				"Key values are written to the DSH credential store under the generated reference — never into settings.",
				"密钥值经官方 DSH 凭据库写入（引用名自动生成），不落设置文件。",
			],
			keyValue: ["API key value", "API 密钥值"],
			keyValueHint: ["Leave blank to keep the stored key.", "留空表示保持当前已存密钥。"],
			keyConfigured: ["Configured", "已配置"],
			keyUnconfigured: ["Not configured", "未配置"],
			keyUnknown: ["Checking…", "检查中…"],
			keyEnabled: ["Key enabled", "启用该密钥"],
			allowFreeToPaid: ["Free → paid fallback", "免费 → 付费回退"],
			allowPaidToFree: ["Paid → free fallback", "付费 → 免费回退"],
			addKey: ["Add key", "添加密钥"],
			removeKey: ["Remove", "移除"],
			close: ["Close", "关闭"],
			overridden: ["Overridden", "已覆盖"],
			reset: ["Reset to default", "恢复默认"],
			invalidNumber: ["Enter a number, or leave blank to use the default.", "请填数字；留空表示使用默认值。"],
			readOnly: ["This deployment stores settings read-only.", "本部署的设置为只读。"],
			unavailable: [
				"This plugin is not loaded, so it cannot be configured right now.",
				"该插件当前未加载，暂时无法配置。",
			],
			save: ["Save", "保存"],
			saving: ["Saving…", "保存中…"],
			saveFailed: [
				"The deployment did not accept every change; some may already be saved. The rest were left for you to correct.",
				"本部署没有接受全部更改，部分可能已保存；其余已保留供你修改。",
			],
			incompatibleProviders: [
				"The stored provider list is an object, not an array — it may come from an older format or another plugin. Saving overwrites it with a valid list.",
				"已保存的数据源列表是对象而非数组——可能来自旧格式或其他插件，保存后将以合法数组覆写。",
			],
			corruptDraft: [
				"A staged value is not valid JSON — correct it or discard the changes.",
				"暂存的值不是合法 JSON——请修正后重试，或放弃更改。",
			],
			invalidStructuredDraft: [
				"A staged structured value has the wrong shape — correct it or discard the changes.",
				"暂存的结构化值形状不正确——请修正后重试，或放弃更改。",
			],
			corruptParam: [
				"Provider parameter {name} has an invalid value for its stored type.",
				"数据源参数 {name} 的值不符合原有类型。",
			],
			invalidProviderId: ["Provider #{n} has an empty id.", "第 {n} 个数据源缺少 id。"],
			duplicateProviderId: ['Provider id "{id}" is used more than once.', "数据源 id「{id}」出现了不止一次。"],
			invalidDefaultProvider: [
				'Default provider "{id}" does not name a configured provider.',
				"默认数据源「{id}」不在已配置的数据源中。",
			],
			invalidKeyRef: [
				'"{ref}" is not a valid credential reference (use letters, digits, and underscores, starting with a letter or underscore).',
				"「{ref}」不是合法的凭据引用名（仅限字母、数字、下划线，且以字母或下划线开头）。",
			],
			duplicateKeyRef: [
				'Provider "{id}" repeats the key reference "{ref}".',
				"数据源「{id}」重复使用了密钥引用「{ref}」。",
			],
			inactiveKeyRef: [
				'Credential reference "{ref}" is not used by the active provider list.',
				"凭据引用「{ref}」不在当前数据源列表中。",
			],
			invalidKeyValue: [
				'The value for credential reference "{ref}" is not a usable API key.',
				"凭据引用「{ref}」的值不是可用的 API 密钥。",
			],
			invalidConcurrency: ["Concurrency must be a whole number from 1 to 8.", "并发数必须是 1–8 的整数。"],
			invalidSourceTimeout: [
				"Max wait per source must be a whole number from 10 to 3600.",
				"单源最久等待必须是 10–3600 的整数。",
			],
			invalidTtl: ["Cache TTL must be a whole number from 1 to 86400.", "缓存有效期必须是 1–86400 的整数。"],
		};
		const en: Record<string, string> = {};
		const zh: Record<string, string> = {};
		for (const [key, [english, chinese]] of Object.entries(COPY)) {
			en[key] = english;
			zh[key] = chinese;
		}
		//#endregion
		//#region lib/types/client/drafts.js
		/**
		 * Conversions between a write-only control's draft text and the value a save
		 * writes. A write-only control has no section path to seed from, so its draft
		 * is a JSON encoding of the value the card would store; a blank draft means
		 * "nothing staged", which is also what makes the form clean again.
		 */
		/** Parse draft text, tolerating anything a control could have staged. */
		function tryParse(text: ClientAny) {
			try {
				return JSON.parse(text);
			} catch {
				return undefined;
			}
		}
		/** Read a write-only control's staged value, falling back to the Host's. */
		function readStaged(text: ClientAny, fallback: ClientAny) {
			if (typeof text !== "string" || text.trim() === "") return fallback;
			const parsed = tryParse(text);
			return parsed === undefined ? fallback : parsed;
		}
		/** Round a draft into a whole number the Host schema accepts. */
		function clampInt(raw: ClientAny, min: ClientAny, max: ClientAny, fallback: ClientAny) {
			const value = Math.round(Number(raw));
			return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
		}
		/** Every non-empty credential reference the provider list names. */
		function keyRefsOf(providers: ClientAny) {
			return (Array.isArray(providers) ? providers : []).flatMap((provider: ClientAny) =>
				(Array.isArray(provider?.keys) ? provider.keys : [])
					.map((key: ClientAny) => String(key?.ref ?? "").trim())
					.filter((ref: ClientAny) => ref.length > 0),
			);
		}
		/**
		 * Credentials the Host will describe in ONE call. `MAX_DESCRIBE_REFS` is a
		 * hard schema bound on the settings controller's `describe` input
		 * (dsh-api-settings-controller lib/types/credentials.js:49-52), so a single
		 * oversized batch is rejected wholesale with `gateway/bad-request` — which
		 * would blank EVERY key badge rather than the over-limit tail.
		 */
		const DESCRIBE_BATCH_SIZE = 64;
		const DESCRIBE_MAX_CONCURRENT_BATCHES = 4;
		let activeDescribeBatches = 0;
		const describeBatchWaiters: Array<() => void> = [];
		function acquireDescribeBatch(): Promise<() => void> {
			const release = () => {
				activeDescribeBatches -= 1;
				const next = describeBatchWaiters.shift();
				if (next !== undefined) next();
			};
			if (activeDescribeBatches < DESCRIBE_MAX_CONCURRENT_BATCHES) {
				activeDescribeBatches += 1;
				return Promise.resolve(release);
			}
			return new Promise((resolve) => {
				describeBatchWaiters.push(() => {
					activeDescribeBatches += 1;
					resolve(release);
				});
			});
		}
		/**
		 * Ask the credentials domain about every reference, in bounded batches, and
		 * merge the answers.
		 *
		 * Batches run CONCURRENTLY: an oversized configuration is exactly the case
		 * where the card sits waiting, and a serial loop pays the round trip once
		 * per batch (measured 115 ms vs 30 ms for 200 references over four
		 * batches). Each batch settles on its own, so one rejection leaves only its
		 * own references unknown — the others still publish their answers.
		 */
		async function describeCredentials(credentials: ClientAny, refs: ClientAny) {
			const unique: string[] = Array.from(new Set(refs));
			const batches: string[][] = [];
			for (let index = 0; index < unique.length; index += DESCRIBE_BATCH_SIZE) {
				batches.push(unique.slice(index, index + DESCRIBE_BATCH_SIZE));
			}
			const merged = Object.create(null);
			let cursor = 0;
			const worker = async () => {
				while (cursor < batches.length) {
					const batch = batches[cursor++];
					const release = await acquireDescribeBatch();
					try {
						const response = await credentials.describe(batch);
						if (response?.ok === true && response.value != null) Object.assign(merged, response.value);
					} catch {
						// This batch stays unknown; the remaining batches still publish.
					} finally {
						release();
					}
				}
			};
			await Promise.all(
				Array.from({ length: Math.min(DESCRIBE_MAX_CONCURRENT_BATCHES, batches.length) }, () => worker()),
			);
			return merged;
		}
		/** The provider's display name: the Host's own name, falling back to its id. */
		function displayName(provider: ClientAny) {
			const name = provider?.name;
			return typeof name === "string" && name.length > 0 ? name : String(provider?.id ?? "");
		}
		/**
		 * A provider row's one-line subtitle: which tiers are live and where they
		 * point, so the collapsed list still answers "what will serve a search?".
		 * Endpoints are reduced to their host — the full URL is the why of the
		 * details panel, and a bare host keeps the row on one line.
		 */
		function endpointSummary(provider: ClientAny) {
			const hostOf = (value: ClientAny) => {
				const text = String(value ?? "").trim();
				if (text === "") return "";
				try {
					return new URL(text).host;
				} catch {
					return text;
				}
			};
			const parts = [];
			if (provider?.paid?.enabled === true) {
				const host = hostOf(provider.paid.baseURL);
				parts.push(host === "" ? "paid" : `paid · ${host}`);
			}
			if (provider?.free?.enabled === true) {
				const host = hostOf(provider.free.baseURL);
				parts.push(host === "" ? "free" : `free · ${host}`);
			}
			return parts.length === 0 ? "—" : parts.join("   ");
		}
		/**
		 * The text one provider `params` value shows in its control. Scalars print
		 * as-is (so `true` reads as `true`, not `[object Object]`), and structure
		 * prints as JSON so it round-trips through {@link parseParamValue}.
		 */
		function paramDraft(value: ClientAny) {
			if (value === undefined || value === null) return "";
			if (typeof value === "object") {
				try {
					return JSON.stringify(value);
				} catch {
					return "";
				}
			}
			return String(value);
		}
		/**
		 * The value one edited `params` control writes. The ORIGINAL type decides
		 * how the text is read back, so a boolean stays a boolean and structure
		 * stays structure; text that cannot be read as that shape is kept verbatim,
		 * which the save-time corrupt-draft guard then refuses rather than storing a
		 * silently mangled value.
		 */
		function parseParamValue(previous: ClientAny, text: ClientAny) {
			const raw = typeof text === "string" ? text : String(text ?? "");
			const trimmed = raw.trim();
			if (trimmed === "") return { value: previous === undefined ? "" : previous, invalid: false };
			if (typeof previous === "number") {
				const parsed = Number(trimmed);
				return Number.isFinite(parsed) ? { value: parsed, invalid: false } : { value: raw, invalid: true };
			}
			if (typeof previous === "boolean") {
				if (trimmed === "true") return { value: true, invalid: false };
				if (trimmed === "false") return { value: false, invalid: false };
				return { value: raw, invalid: true };
			}
			if (previous !== null && typeof previous === "object") {
				try {
					const parsed = JSON.parse(trimmed);
					return parsed !== null && typeof parsed === "object"
						? { value: parsed, invalid: false }
						: { value: raw, invalid: true };
				} catch {
					return { value: raw, invalid: true };
				}
			}
			return { value: raw, invalid: false };
		}
		/** The reference base a provider suggests for its next key row. */
		function keyRefBase(provider: ClientAny) {
			const id = String(provider?.id ?? "");
			return Object.hasOwn(KEY_REF_BASE, id)
				? KEY_REF_BASE[id]
				: `UM_WS_${id.toUpperCase().replace(/[^A-Z0-9]+/gu, "_")}_API_KEY`;
		}
		/**
		 * The next auto-generated credential reference: the provider's base name, or
		 * `<base>_<n>` with the smallest free suffix. References are generated once
		 * when a key row is added and are never hand-edited, so they stay stable.
		 */
		function nextKeyRef(base: ClientAny, keys: ClientAny) {
			const taken = new Set((Array.isArray(keys) ? keys : []).map((key: ClientAny) => String(key?.ref ?? "")));
			if (!taken.has(base)) return base;
			let suffix = 1;
			while (taken.has(`${base}_${suffix}`)) suffix += 1;
			return `${base}_${suffix}`;
		}
		/**
		 * Normalize a provider list into the shape the editor renders. Number drafts
		 * ride through verbatim so a half-typed value is echoed back; the write path
		 * is what coerces them.
		 */
		function cloneProviders(list: ClientAny) {
			return (Array.isArray(list) ? list : [])
				.filter((provider: ClientAny) => provider != null && typeof provider === "object" && !Array.isArray(provider))
				.map((provider: ClientAny) => ({
					id: String(provider?.id ?? ""),
					name: String(provider?.name ?? ""),
					enabled: provider?.enabled !== false,
					// Mirrors the Host projection exactly (`entry.primaryTier === "paid" ? "paid" : "free"`,
					// lib/index.js projectProvider) and the schema default ("free"). The inverse test let a
					// stored non-"free"/non-"paid" value render as "paid" here while the Host served it as
					// free — one save from this card then made the flip permanent.
					primaryTier: provider?.primaryTier === "paid" ? "paid" : "free",
					paid: { enabled: provider?.paid?.enabled === true, baseURL: String(provider?.paid?.baseURL ?? "") },
					free: { enabled: provider?.free?.enabled === true, baseURL: String(provider?.free?.baseURL ?? "") },
					keys: (Array.isArray(provider?.keys) ? provider.keys : []).map((key: ClientAny) => ({
						ref: String(key?.ref ?? "").trim(),
						enabled: key?.enabled !== false,
						allowFreeToPaid: key?.allowFreeToPaid === true,
						allowPaidToFree: key?.allowPaidToFree === true,
					})),
					keysStrategy: provider?.keysStrategy === "random" ? "random" : "ordered",
					numResults: provider?.numResults !== undefined ? provider.numResults : DEFAULT_NUM_RESULTS,
					params: provider?.params != null && typeof provider.params === "object" ? { ...provider.params } : {},
					paramsInvalid:
						provider?.paramsInvalid != null && typeof provider.paramsInvalid === "object"
							? { ...provider.paramsInvalid }
							: {},
				}));
		}
		/**
		 * Coerce the staged provider list into the array one `providers` path op
		 * stores. Provider ids are trimmed so benign surrounding whitespace from a
		 * hand-written row does not wedge the Host's trimmed-id invariant; an id
		 * that is empty after the trim is the validator's problem, not a silent
		 * rewrite. `params` passes through untouched: the Host schema declares it
		 * as a free dictionary and its runtime guards own those values.
		 */
		function serializeProviders(list: ClientAny) {
			return cloneProviders(list).map(({ paramsInvalid: _paramsInvalid, ...provider }: ClientAny) => ({
				...provider,
				id: provider.id.trim(),
				paid: { ...provider.paid, baseURL: provider.paid.baseURL.trim() },
				free: { ...provider.free, baseURL: provider.free.baseURL.trim() },
				numResults: clampInt(provider.numResults, 1, 20, DEFAULT_NUM_RESULTS),
			}));
		}
		/** Coerce the staged cache draft into the object one `cache` path op stores. */
		function serializeCache(cache: ClientAny) {
			return {
				enabled: cache?.enabled === true,
				ttlSeconds: clampInt(cache?.ttlSeconds, 1, 86400, DEFAULT_CACHE_TTL_SECONDS),
			};
		}
		function parseBooleanDraft(text: string): { kind: "set"; value: boolean } | undefined {
			const trimmed = text.trim();
			if (trimmed === "true") return { kind: "set", value: true };
			if (trimmed === "false") return { kind: "set", value: false };
			return undefined;
		}
		function parseProvidersDraft(text: string): { kind: "set"; value: ClientAny } | undefined {
			const parsed = tryParse(text);
			if (!Array.isArray(parsed)) return undefined;
			return { kind: "set", value: serializeProviders(parsed) };
		}
		function parseCacheDraft(text: string): { kind: "set"; value: ClientAny } | undefined {
			const parsed = tryParse(text);
			if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
			return { kind: "set", value: serializeCache(parsed) };
		}
		/**
		 * The client-side mirror of the Host's cross-field invariants (lib/index.js
		 * `validateConfig`, enforced by the pre-persist `internal/config`
		 * waterfall) plus the range the concurrency schema would reject: evaluated
		 * BEFORE anything is sent, so a doomed save is refused here with a copy
		 * key instead of failing halfway at the Host with a raw schemastery
		 * message — and leaving the section scalars of the same save already
		 * written. Returns the first problem as `{key, params}` for the locale
		 * table, or undefined when the candidate would be accepted.
		 */
		function validateCandidate(candidate: ClientAny): ClientAny {
			const raw = candidate?.providers;
			if (raw !== undefined && !Array.isArray(raw)) return { key: "incompatibleProviders" };
			const providers = Array.isArray(raw) && raw.length > 0 ? raw : [];
			// An emptied list serves the builtin trio at runtime, so membership
			// falls back to the builtin ids exactly like the Host validator.
			const ids = new Set(providers.length > 0 ? [] : BUILTIN_PROVIDER_IDS);
			for (let index = 0; index < providers.length; index++) {
				const provider = providers[index];
				// Mirror the Host validator: null/non-object entries are inert and
				// skipped, an id that is empty after the trim is the rejection.
				if (provider == null || typeof provider !== "object") continue;
				const id = String(provider.id ?? "").trim();
				if (id === "") return { key: "invalidProviderId", params: { n: index + 1 } };
				const invalidParam = Object.keys(provider.paramsInvalid ?? {}).find(
					(name: ClientAny) => provider.paramsInvalid[name] === true,
				);
				if (invalidParam !== undefined) return { key: "corruptParam", params: { name: invalidParam } };
				if (ids.has(id)) return { key: "duplicateProviderId", params: { id } };
				ids.add(id);
				const refs = new Set();
				for (const key of Array.isArray(provider?.keys) ? provider.keys : []) {
					const ref = String(key?.ref ?? "").trim();
					if (ref === "") continue;
					if (!KEY_REF_PATTERN.test(ref)) return { key: "invalidKeyRef", params: { ref } };
					if (refs.has(ref)) return { key: "duplicateKeyRef", params: { id, ref } };
					refs.add(ref);
				}
			}
			const concurrency = candidate?.concurrency;
			if (concurrency !== undefined && (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8))
				return { key: "invalidConcurrency" };
			// The number spec only asks "is this a finite number", so bounds and
			// integrality have to be repeated here: without them an out-of-range
			// draft crosses the wire and comes back as the generic saveFailed,
			// which names neither the field nor its legal range.
			const sourceTimeout = candidate?.sourceTimeoutSeconds;
			if (
				sourceTimeout !== undefined &&
				(!Number.isInteger(sourceTimeout) ||
					sourceTimeout < MIN_SOURCE_TIMEOUT_SECONDS ||
					sourceTimeout > MAX_SOURCE_TIMEOUT_SECONDS)
			)
				return { key: "invalidSourceTimeout" };
			const ttl = candidate?.cache?.ttlSeconds;
			if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < MIN_CACHE_TTL_SECONDS || ttl > MAX_CACHE_TTL_SECONDS))
				return { key: "invalidTtl" };
			const defaultProvider = String(candidate?.defaultProvider ?? "").trim();
			if (defaultProvider !== "" && !ids.has(defaultProvider))
				return { key: "invalidDefaultProvider", params: { id: defaultProvider } };
			return undefined;
		}
		/** The non-blank credential drafts in one `keys` draft, keyed by reference. */
		function keyDraftsOf(text: ClientAny) {
			const parsed = readStaged(text, {});
			if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
			return Object.fromEntries(
				Object.entries(parsed).filter(([, value]: ClientAny) => typeof value === "string" && value.trim() !== ""),
			);
		}
		/** Whether a whole-`providers` draft is staged (it speaks for the section). */
		function providersStaged(form: ClientAny) {
			return form.field(F.providers).text.trim() !== "";
		}
		/** Encode a credential-draft map as staged text; empty means "nothing staged". */
		function keyDraftsText(drafts: ClientAny) {
			return Object.keys(drafts).length === 0 ? "" : JSON.stringify(drafts);
		}
		//#endregion
		//#region lib/types/client/card-form-model.js
		/**
		 * The small form contract this card needs from the Host settings scope. It
		 * intentionally mirrors only the public `SettingsForm` surface: the plugin
		 * owns the draft ledger so it never reaches into a primitive's private model
		 * fields when it has to validate a whole-document candidate.
		 */
		type CardSection = Record<string, ClientAny>;
		type CardPathOp =
			| { op: "set"; path: readonly string[]; value: ClientAny }
			| { op: "unset"; path: readonly string[] };
		interface CardScopeSnapshot<T extends CardSection = CardSection> {
			status: "loading" | "ready" | "unavailable";
			value: T | undefined;
			base: ClientAny;
			user: ClientAny;
			writable: boolean;
			revision: number | undefined;
		}
		interface CardScope<T extends CardSection = CardSection> {
			getSnapshot: () => CardScopeSnapshot<T>;
			subscribe: (listener: () => void) => () => void;
			mutate: (ops: readonly CardPathOp[], expectedRevision?: number) => Promise<boolean>;
		}
		interface CardSnapshotStore<S> {
			getSnapshot: () => S;
			subscribe: (listener: () => void) => () => void;
			set: (next: S) => void;
		}
		interface CardFieldWrite {
			kind: "set" | "clear";
			value?: ClientAny;
		}
		interface CardFieldSpec {
			field: string;
			format: (value: ClientAny) => string;
			parse: (text: string) => CardFieldWrite | undefined;
		}
		interface CardSecretSpec {
			field: string;
			write: (text: string) => Promise<boolean>;
		}
		interface CardStructuredSpec {
			field: string;
			parse: (text: string) => { kind: "set"; value: ClientAny } | undefined;
		}
		interface CardFieldState {
			text: string;
			overridden: boolean;
			invalid: boolean;
		}
		interface CardFormShell {
			available: boolean;
			writable: boolean;
			dirty: boolean;
			invalid: boolean;
			saving: boolean;
			failed: boolean;
		}
		interface CardFormActions {
			edit: (field: string, text: string) => void;
			resetField: (field: string) => void;
			save: () => void;
			discard: () => void;
		}
		interface CardStagedEdit {
			text: string;
			clear: boolean;
		}
		interface CardValidationProblem {
			key: string;
			params?: Record<string, string>;
		}
		interface CardPlannedWrite {
			field: string;
			op?: CardPathOp;
			run?: () => Promise<boolean>;
		}

		function createCardSnapshotStore<S>(initial: S): CardSnapshotStore<S> {
			let snapshot = initial;
			const listeners = new Set<() => void>();
			return {
				getSnapshot: () => snapshot,
				subscribe(listener: () => void) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				set(next: S) {
					if (next === snapshot) return;
					snapshot = next;
					for (const listener of [...listeners]) listener();
				},
			};
		}

		/**
		 * Plugin-owned adapter for the official settings form contract. `actions()`
		 * deliberately keeps the public `save(): void` shape while `save()` below
		 * retains the settled promise for internal sequencing and tests.
		 */
		class CardFormModel<T extends CardSection = CardSection> {
			private readonly specs: Map<string, CardFieldSpec>;
			private readonly secretSpecs: Map<string, CardSecretSpec>;
			private readonly structuredSpecs: Map<string, CardStructuredSpec>;
			private readonly staged = new Map<string, CardStagedEdit>();
			private readonly listeners = new Set<() => void>();
			private baseline: CardScopeSnapshot<T> | undefined;
			private readonly unsubscribe: () => void;
			private saving = false;
			private failed = false;

			constructor(
				private readonly scope: CardScope<T>,
				specs: CardFieldSpec[],
				secrets: CardSecretSpec[] = [],
				structured: CardStructuredSpec[] = [],
			) {
				this.specs = new Map(specs.map((spec) => [spec.field, spec]));
				this.secretSpecs = new Map(secrets.map((spec) => [spec.field, spec]));
				this.structuredSpecs = new Map(structured.map((spec) => [spec.field, spec]));
				this.unsubscribe = scope.subscribe(() => this.publish());
			}

			bind<S>(project: () => S): CardSnapshotStore<S> {
				const store = createCardSnapshotStore(project());
				this.listeners.add(() => store.set(project()));
				return store;
			}

			shell(): CardFormShell {
				const snapshot = this.scope.getSnapshot();
				const writes = this.plannedWrites();
				return {
					available: snapshot.status === "ready",
					writable: snapshot.writable,
					dirty: writes.length > 0,
					invalid: writes.some((item) => item.run === undefined && item.op === undefined),
					saving: this.saving,
					failed: this.failed,
				};
			}

			field(field: string): CardFieldState {
				const staged = this.staged.get(field);
				if (this.secretSpecs.has(field)) return { text: staged?.text ?? "", overridden: false, invalid: false };
				const structured = this.structuredSpecs.get(field);
				if (structured !== undefined) return { text: staged?.text ?? "", overridden: false, invalid: false };
				const spec = this.spec(field);
				if (staged === undefined)
					return {
						text: spec.format(this.sectionValue(field)),
						overridden: this.stored(field),
						invalid: false,
					};
				const write = staged.clear ? { kind: "clear" as const } : spec.parse(staged.text);
				return {
					text: staged.text,
					overridden: write?.kind === "set",
					invalid: write === undefined,
				};
			}

			actions(): CardFormActions {
				return {
					edit: (field, text) => this.stage(field, { text, clear: false }),
					resetField: (field) =>
						this.stage(field, { text: this.spec(field).format(this.baseValue(field)), clear: true }),
					// `SettingsFormActions.save` is intentionally void. The adapter owns the
					// asynchronous operation and publishes its result through the snapshot.
					save: () => {
						void this.save();
					},
					discard: () => {
						if (this.saving) return;
						if (this.staged.size === 0 && !this.failed) return;
						this.staged.clear();
						this.baseline = undefined;
						this.failed = false;
						this.publish();
					},
				};
			}

			/**
			 * Save every staged edit. The public action intentionally discards this
			 * promise, but the controller can still use the same operation internally.
			 */
			async save(): Promise<void> {
				const writes = this.plannedWrites();
				if (
					!writes.length ||
					this.saving ||
					!this.scope.getSnapshot().writable ||
					writes.some((item) => item.run === undefined && item.op === undefined)
				)
					return;
				this.saving = true;
				this.failed = false;
				this.publish();
				try {
					const ops = writes.flatMap((item) => (item.op === undefined ? [] : [item.op]));
					const previousRevision = this.baseline?.revision;
					let landed = !ops.length || (await this.scope.mutate(ops, this.baseline?.revision));
					if (!landed) {
						this.failed = true;
						return;
					}
					if (ops.length > 0) {
						// The settings write consumed its revision fence. Keep only the
						// external drafts (e.g. credentials) for a retry without rewriting
						// already committed section values against a stale revision.
						const committedSnapshot = this.scope.getSnapshot();
						const committedRevision = committedSnapshot.revision;
						const nextRevision =
							committedRevision !== undefined && committedRevision !== previousRevision
								? committedRevision
								: (previousRevision ?? 0) + 1;
						this.baseline = { ...committedSnapshot, revision: nextRevision };
						for (const item of writes) if (item.op !== undefined) this.staged.delete(item.field);
					}
					for (const item of writes) if (item.run) landed = (await item.run()) && landed;
					if (landed) {
						this.staged.clear();
						this.baseline = undefined;
					}
					this.failed = !landed;
				} catch {
					this.failed = true;
				} finally {
					this.saving = false;
					this.publish();
				}
			}

			/** Mark a locally refused save as failed while keeping every draft. */
			markFailed(): void {
				this.failed = true;
				this.publish();
			}

			isSaving(): boolean {
				return this.saving;
			}

			/** Every staged edit resolved into either one path op or one external write. */
			plannedWrites(): CardPlannedWrite[] {
				const writes: CardPlannedWrite[] = [];
				for (const [field, staged] of this.staged) {
					const secret = this.secretSpecs.get(field);
					if (secret !== undefined) {
						const value = staged.text.trim();
						if (value !== "") writes.push({ field, run: () => secret.write(value) });
						continue;
					}
					const structured = this.structuredSpecs.get(field);
					if (structured !== undefined) {
						if (staged.text.trim() === "") continue;
						const write = structured.parse(staged.text);
						if (write === undefined) writes.push({ field });
						else writes.push({ field, op: { op: "set", path: [field], value: write.value } });
						continue;
					}
					const spec = this.spec(field);
					if (staged.clear) {
						if (this.stored(field)) writes.push({ field, op: { op: "unset", path: [field] } });
						continue;
					}
					if (staged.text === spec.format(this.sectionValue(field))) continue;
					const write = spec.parse(staged.text);
					if (write === undefined) writes.push({ field });
					else if (write.kind === "clear") writes.push({ field, op: { op: "unset", path: [field] } });
					else writes.push({ field, op: { op: "set", path: [field], value: write.value } });
				}
				return writes;
			}

			dispose(): void {
				this.unsubscribe();
				this.listeners.clear();
			}

			private stage(field: string, edit: CardStagedEdit): void {
				if (this.saving) return;
				this.baseline ??= this.scope.getSnapshot();
				this.staged.set(field, edit);
				this.failed = false;
				this.publish();
			}

			private spec(field: string): CardFieldSpec {
				const spec = this.specs.get(field);
				if (spec === undefined) throw new Error(`plugin card has no field ${field}`);
				return spec;
			}

			private sectionValue(field: string): ClientAny {
				return this.scope.getSnapshot().value?.[field];
			}

			private baseValue(field: string): ClientAny {
				return (this.scope.getSnapshot().base as CardSection | undefined)?.[field];
			}

			private stored(field: string): boolean {
				const user = this.scope.getSnapshot().user;
				return user !== undefined && user !== null && Object.hasOwn(user, field);
			}

			private publish(): void {
				for (const listener of this.listeners) listener();
			}
		}
		//#endregion
		//#region lib/types/client/controller.js
		/**
		 * Bridges the `um-web-search` settings form and the credentials domain onto
		 * the card.
		 *
		 * Section scalars stage through the shared form model's field specs. The
		 * provider list and the cache are whole volatile values the model cannot
		 * address as scalars, so they ride write-only controls whose draft is the JSON
		 * of the value a save would write; credential literals ride one more
		 * write-only control holding every non-blank key draft, and are written
		 * through `remote.credentials` rather than the settings document.
		 */
		var UmWebSearchCardController = class {
			scope: CardScope;
			ctx;
			form: CardFormModel;
			store: CardSnapshotStore<ClientAny>;
			/** Whether each watched reference currently holds a value. */
			credentials = Object.create(null);
			/** The reference set the credential answers describe; guards re-reads. */
			refFingerprint = "";
			/** Bumped per read so a superseded answer never overwrites a newer one. */
			credentialGeneration = 0;
			/** One describe drain at a time; rapid provider edits replace the pending ref set. */
			credentialReadDrain: Promise<void> | undefined;
			credentialReadToken: object | undefined;
			pendingCredentialRefs: ClientAny[] | undefined;
			/**
			 * The pre-write validation problem of the last refused save, as
			 * `{key, params}` for the locale table; cleared by the next save attempt
			 * and by discard. The card renders it as a warning tag so a doomed save
			 * is explained instead of surfacing as a bare failed save.
			 */
			validation: CardValidationProblem | undefined = undefined;
			/**
			 * @param scope - the shared configuration form for the entry the Host serves.
			 * @param ctx - the page plugin's context, whose `remote.credentials` namespace
			 * answers for the references the provider list names.
			 */
			constructor(scope: CardScope, ctx: ClientAny) {
				this.scope = scope;
				this.ctx = ctx;
				this.form = new CardFormModel(
					scope,
					[
						P.settingsTextField(F.defaultProvider),
						P.settingsNumberField(F.concurrency),
						P.settingsNumberField(F.sourceTimeoutSeconds),
					],
					[{ field: F.keys, write: (text: ClientAny) => this.writeCredentials(readStaged(text, {})) }],
					[
						{ field: F.enabled, parse: parseBooleanDraft },
						{ field: F.cache, parse: parseCacheDraft },
						{ field: F.providers, parse: parseProvidersDraft },
					],
				);
				this.store = this.form.bind(() => this.projection());
			}
			/**
			 * Build the state the card renders. The provider list is read from the
			 * staged draft when one stands, so the credential watch follows what the
			 * user is about to save rather than only what the Host already holds.
			 */
			projection() {
				const committed = this.scope.getSnapshot().value;
				const providers = cloneProviders(this.effectiveProviders());
				this.watch(keyRefsOf(providers));
				return {
					...this.form.shell(),
					enabled: readStaged(this.form.field(F.enabled).text, committed?.enabled) === true,
					defaultProvider: this.form.field(F.defaultProvider),
					concurrency: this.form.field(F.concurrency),
					sourceTimeoutSeconds: this.form.field(F.sourceTimeoutSeconds),
					cache: readStaged(this.form.field(F.cache).text, committed?.cache) ?? {
						enabled: false,
						ttlSeconds: DEFAULT_CACHE_TTL_SECONDS,
					},
					providers,
					// A committed `providers` that is not an array cannot be rendered
					// (it may come from an older format or a foreign writer); the card
					// renders the builtin fallback and says so until a save replaces it.
					providersIncompatible:
						!providersStaged(this.form) && committed?.providers != null && !Array.isArray(committed.providers),
					validation: this.validation,
					keys: readStaged(this.form.field(F.keys).text, {}),
					keysText: this.form.field(F.keys).text,
					credentials: this.credentials,
				};
			}
			/**
			 * Build the face the row's slot registration injects: the snapshot hook and
			 * the form actions, with save wrapped in the pre-write validation and
			 * discard clearing the validation banner.
			 */
			inject() {
				const actions = this.form.actions();
				return {
					hooks: { umWebSearchCard: this.store },
					edit: (field: string, text: string) => {
						if (this.form.isSaving()) return;
						// A stale banner describes data the user is already changing.
						this.validation = undefined;
						return actions.edit(field, text);
					},
					resetField: (field: string) => {
						if (this.form.isSaving()) return;
						this.validation = undefined;
						return actions.resetField(field);
					},
					save: () => this.saveGuarded(actions),
					discard: () => {
						if (this.form.isSaving()) return;
						this.validation = undefined;
						actions.discard();
					},
				};
			}
			/**
			 * The section document this save would produce: the committed value with
			 * every planned section op applied. Malformed structured drafts are rejected
			 * by `structuredProblem()` before this projection; credential literals stay
			 * outside the settings document and are validated separately.
			 */
			candidateSection() {
				const candidate = { ...this.scope.getSnapshot().value };
				for (const item of this.form.plannedWrites()) {
					if (item.op === undefined) continue;
					if (item.op.op === "unset") delete candidate[item.op.path[0]];
					else candidate[item.op.path[0]] = item.op.value;
				}
				const providersText = this.form.field(F.providers).text;
				if (providersText.trim() !== "") {
					const parsed = tryParse(providersText);
					if (Array.isArray(parsed)) {
						for (const provider of parsed) {
							if (provider == null || typeof provider !== "object") continue;
							const invalidParam = Object.keys(provider.paramsInvalid ?? {}).find(
								(name: ClientAny) => provider.paramsInvalid[name] === true,
							);
							if (invalidParam !== undefined) {
								candidate.__invalidParams = invalidParam;
								break;
							}
						}
					}
				}
				return candidate;
			}
			/** Refuse malformed JSON or wrong top-level shapes before the form model plans ops. */
			structuredProblem(): CardValidationProblem | undefined {
				const providersText = this.form.field(F.providers).text;
				if (providersText.trim() !== "") {
					const parsed = tryParse(providersText);
					if (parsed === undefined) return { key: "corruptDraft" };
					if (!Array.isArray(parsed)) return { key: "invalidStructuredDraft" };
				}
				const cacheText = this.form.field(F.cache).text;
				if (cacheText.trim() !== "") {
					const parsed = tryParse(cacheText);
					if (parsed === undefined) return { key: "corruptDraft" };
					if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
						return { key: "invalidStructuredDraft" };
				}
				const keysText = this.form.field(F.keys).text;
				if (keysText.trim() !== "") {
					const parsed = tryParse(keysText);
					if (parsed === undefined) return { key: "corruptDraft" };
					if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
						return { key: "invalidStructuredDraft" };
				}
				return undefined;
			}
			/** Validate every staged credential draft before any settings mutation is sent. */
			credentialDraftsProblem(candidate: ClientAny): CardValidationProblem | undefined {
				const keysText = this.form.field(F.keys).text;
				if (keysText.trim() === "") return undefined;
				const drafts = tryParse(keysText);
				if (drafts === null || typeof drafts !== "object" || Array.isArray(drafts))
					return { key: "invalidStructuredDraft" };
				const activeRefs = new Set(keyRefsOf(Array.isArray(candidate.providers) ? candidate.providers : []));
				for (const [rawRef, value] of Object.entries(drafts)) {
					const ref = rawRef.trim();
					if (typeof value !== "string") return { key: "invalidKeyValue", params: { ref } };
					const literal = value.trim();
					if (literal === "") continue;
					if (!KEY_REF_PATTERN.test(ref)) return { key: "invalidKeyRef", params: { ref } };
					if (!activeRefs.has(ref)) return { key: "inactiveKeyRef", params: { ref } };
					if (!KEY_VALUE_PATTERN.test(literal)) return { key: "invalidKeyValue", params: { ref } };
				}
				return undefined;
			}
			/**
			 * Validate the complete candidate before any wire write. CardFormModel sends
			 * all section operations in one revision-fenced mutation; credential writes
			 * are a separate external boundary and can fail independently, in which case
			 * the adapter keeps the drafts and marks the save failed.
			 */
			saveGuarded(actions: CardFormActions): void {
				const structuredProblem = this.structuredProblem();
				if (structuredProblem !== undefined) {
					this.validation = structuredProblem;
					this.form.markFailed();
					return;
				}
				const candidate = this.candidateSection();
				const candidateProblem =
					candidate === undefined
						? { key: "corruptDraft" }
						: candidate.__invalidParams !== undefined
							? { key: "corruptParam", params: { name: candidate.__invalidParams } }
							: validateCandidate(candidate);
				this.validation =
					candidateProblem !== undefined
						? candidateProblem
						: candidate !== undefined
							? this.credentialDraftsProblem(candidate)
							: undefined;
				if (this.validation !== undefined) {
					this.form.markFailed();
					return;
				}
				return actions.save();
			}
			/** The provider list the card is showing: the staged draft, else the Host's. */
			effectiveProviders() {
				const staged = this.form.field(F.providers).text;
				const parsed = staged.trim() === "" ? undefined : tryParse(staged);
				const list = parsed !== undefined ? parsed : this.scope.getSnapshot().value?.providers;
				return Array.isArray(list) ? list : [];
			}
			/** Every reference the credential watch currently follows. */
			watchedRefs() {
				return keyRefsOf(this.effectiveProviders());
			}
			/**
			 * Write every staged credential literal, then re-read the badges.
			 *
			 * A blank draft never reaches here: the card model drops blank write-only
			 * drafts from its plan, which is what keeps the stored key. A reference the
			 * credentials domain would refuse is reported as an unaccepted save rather
			 * than silently skipped.
			 * @returns whether every write crossed the wire.
			 */
			async writeCredentials(drafts: ClientAny) {
				let accepted = true;
				const activeRefs = new Set(this.watchedRefs());
				for (const [rawRef, value] of Object.entries(drafts)) {
					const ref = rawRef.trim();
					const literal = typeof value === "string" ? value.trim() : "";
					if (literal === "") continue;
					if (!activeRefs.has(ref)) {
						accepted = false;
						continue;
					}
					if (!KEY_REF_PATTERN.test(ref)) {
						accepted = false;
						continue;
					}
					try {
						const response = await this.ctx.remote.credentials.set(ref, literal);
						if (response === null || typeof response !== "object" || response.ok !== true) accepted = false;
					} catch {
						accepted = false;
					}
				}
				await this.readCredentials(this.watchedRefs());
				return accepted;
			}
			/**
			 * Follow one reference set: a change of set clears the stale answers and
			 * asks the credentials domain about the new one.
			 */
			watch(refs: ClientAny) {
				const fingerprint = refs.toSorted().join("|");
				if (fingerprint === this.refFingerprint) return;
				this.refFingerprint = fingerprint;
				this.credentials = Object.create(null);
				void this.readCredentials(refs);
			}
			/**
			 * Ask the credentials domain which references hold a value.
			 *
			 * A key can be written from somewhere else, and the settings section does
			 * not change when it is, so the answers are published only while they still
			 * describe the reference set in force.
			 */
			readCredentials(refs: ClientAny): Promise<void> {
				++this.credentialGeneration;
				this.pendingCredentialRefs = Array.from(new Set(refs));
				if (this.credentialReadDrain !== undefined) return this.credentialReadDrain;
				if (this.pendingCredentialRefs.length === 0) {
					this.credentials = Object.create(null);
					this.pendingCredentialRefs = undefined;
					return Promise.resolve();
				}
				const token = {};
				this.credentialReadToken = token;
				const drain = (async () => {
					try {
						while (this.pendingCredentialRefs !== undefined) {
							const currentRefs = this.pendingCredentialRefs;
							this.pendingCredentialRefs = undefined;
							const currentGeneration = this.credentialGeneration;
							if (currentRefs.length === 0) {
								if (currentGeneration === this.credentialGeneration) this.credentials = Object.create(null);
								continue;
							}
							let views;
							try {
								views = await describeCredentials(this.ctx.remote.credentials, currentRefs);
							} catch {
								views = undefined;
							}
							if (currentGeneration !== this.credentialGeneration) continue;
							const next = Object.create(null);
							for (const ref of currentRefs) {
								const view = views != null && Object.hasOwn(views, ref) ? views[ref] : undefined;
								// A reference the domain did not answer for is UNKNOWN, not absent:
								// rendering it as "Not configured" would invite overwriting a stored key.
								if (view === undefined)
									next[ref] = {
										configured: this.credentials?.[ref]?.configured === true,
										writable: false,
										unknown: true,
									};
								else
									next[ref] = {
										configured: view.configured === true,
										writable: view.writable !== false,
										unknown: false,
									};
							}
							this.credentials = next;
							this.store?.set(this.projection());
						}
					} finally {
						if (this.credentialReadToken === token) {
							this.credentialReadDrain = undefined;
							this.credentialReadToken = undefined;
						}
					}
				})();
				this.credentialReadDrain = drain;
				return drain;
			}
			/** Re-read after the Host reports a change to a reference this card watches. */
			refreshCredential(ref: ClientAny) {
				const refs = this.watchedRefs();
				if (!refs.includes(ref)) return;
				void this.readCredentials(refs);
			}
			/** Release the form's accepted-value subscription. */
			dispose() {
				this.credentialGeneration += 1;
				this.pendingCredentialRefs = undefined;
				this.form.dispose();
			}
		};
		//#endregion
		//#region lib/types/client/controls.js
		/**
		 * One labelled control row: the label and its hint on the left, the control on
		 * the right, optional extra content underneath.
		 */
		function ControlRow(props: ClientAny) {
			return jsxs("div", {
				style: STACK,
				children: [
					jsxs("div", {
						style: ROW,
						children: [
							jsxs("div", {
								style: GROW,
								children: [
									jsx("div", { children: props.label }),
									props.hint === undefined ? null : jsx("div", { style: HINT, children: props.hint }),
								],
							}),
							props.control ?? null,
						],
					}),
					props.children ?? null,
				],
			});
		}
		/**
		 * A labelled text control for a draft the card owns rather than the section.
		 * The shared value field is fully controlled, so a sub-field of the provider
		 * list renders through it with `overridden`/`invalid` false: no section entry
		 * stands behind that draft, so there is nothing to reset or reject.
		 */
		function DraftField(props: ClientAny) {
			return jsx(P.SettingsValueField, {
				id: props.id,
				label: props.label,
				hint: props.hint,
				text: props.text,
				numeric: props.numeric === true,
				disabled: props.disabled,
				overridden: false,
				overriddenLabel: props.t("overridden"),
				resetLabel: props.t("reset"),
				invalid: false,
				invalidLabel: props.t("invalidNumber"),
				onEdit: props.onEdit,
				onReset: () => {},
			});
		}
		/** A section heading with its one-line explanation and its framed content. */
		function Section(props: ClientAny) {
			return jsxs("div", {
				style: STACK,
				children: [
					jsxs("div", {
						style: GROW,
						children: [
							jsx("h2", { style: HEADING, children: props.title }),
							props.hint === undefined ? null : jsx("div", { style: HINT, children: props.hint }),
						],
					}),
					jsx("div", { style: GROUP, children: props.children }),
				],
			});
		}
		/**
		 * One key row: the generated reference, its configured badge, and — while open
		 * — the write-only credential control and the two fallback switches.
		 */
		function KeyRow(props: ClientAny) {
			const { t, entry, provider, draft, credential, disabled, open, onToggle, onDraft, onPatch, onRemove } = props;
			const unknown = credential?.unknown === true;
			const configured = credential?.configured === true;
			// An unanswered reference is reported as unknown, never as "Not
			// configured": claiming a key is missing invites overwriting a stored one.
			const stateLabel = unknown ? t("keyUnknown") : configured ? t("keyConfigured") : t("keyUnconfigured");
			const switchRow = (label: ClientAny, checked: ClientAny, onChange: ClientAny) =>
				jsx(ControlRow, { label, control: jsx(P.Switch, { checked, disabled, label, onChange }) });
			return jsx(P.DisclosureRow, {
				icon: jsx(P.IconApiOutlineRegular, {}),
				title: entry.ref,
				open,
				expandable: true,
				expandOnRowClick: true,
				onToggle,
				collapsedContent: jsx(P.Tag, {
					tone: unknown ? "quiet" : configured ? "success" : "quiet",
					children: stateLabel,
				}),
				children: jsxs("div", {
					style: STACK,
					children: [
						jsx(P.SettingsSecretField, {
							id: `um-ws-key-${provider.id}-${entry.ref}`,
							label: t("keyValue"),
							hint: t("keyValueHint"),
							text: draft,
							configured,
							stateLabel,
							disabled: disabled || credential?.writable === false || unknown,
							onEdit: onDraft,
						}),
						switchRow(t("keyEnabled"), entry.enabled, (next: ClientAny) => onPatch({ enabled: next })),
						switchRow(t("allowFreeToPaid"), entry.allowFreeToPaid, (next: ClientAny) =>
							onPatch({ allowFreeToPaid: next }),
						),
						switchRow(t("allowPaidToFree"), entry.allowPaidToFree, (next: ClientAny) =>
							onPatch({ allowPaidToFree: next }),
						),
						jsx("div", {
							style: ROW,
							children: jsx(P.Button, {
								variant: "ghost",
								size: "sm",
								icon: jsx(P.IconTrashOutlineRegular, {}),
								disabled,
								onClick: onRemove,
								children: t("removeKey"),
							}),
						}),
					],
				}),
			});
		}
		/**
		 * One provider's detail editor: tiers, endpoints, key strategy, result count,
		 * provider parameters, and the key list. Every control stages; nothing here
		 * writes.
		 */
		function ProviderDetails(props: ClientAny) {
			const { t, provider, disabled, keyDrafts, credentials, openKey, onToggleKey, onChange, onKeyDraft, onKeyAdd } =
				props;
			const patchKey = (ref: ClientAny, patch: ClientAny) =>
				onChange({
					keys: provider.keys.map((entry: ClientAny) => (entry.ref === ref ? { ...entry, ...patch } : entry)),
				});
			const toggleRow = (label: ClientAny, hint: ClientAny, checked: ClientAny, patch: ClientAny) =>
				jsx(ControlRow, {
					label,
					hint,
					control: jsx(P.Switch, { checked, disabled, label, onChange: (next: ClientAny) => onChange(patch(next)) }),
				});
			const segmentRow = (
				id: ClientAny,
				label: ClientAny,
				hint: ClientAny,
				value: ClientAny,
				options: ClientAny,
				patch: ClientAny,
			) =>
				jsx(ControlRow, {
					label,
					hint,
					control: jsx(P.SegmentedControl, {
						id,
						value,
						options,
						onChange: (next: ClientAny) => onChange(patch(next)),
						label,
						disabled,
					}),
				});
			return jsxs("div", {
				style: STACK,
				children: [
					jsx(ControlRow, {
						label: t("providerId"),
						hint: provider.id,
						control: jsx(P.Tag, { tone: "quiet", children: displayName(provider) }),
					}),
					segmentRow(
						"um-ws-primary-tier",
						t("primaryTier"),
						t("primaryTierHint"),
						provider.primaryTier,
						[
							{ value: "paid", label: t("tierPaid") },
							{ value: "free", label: t("tierFree") },
						],
						(tier: ClientAny) => ({
							primaryTier: tier,
							...(tier === "paid"
								? { paid: { ...provider.paid, enabled: true } }
								: { free: { ...provider.free, enabled: true } }),
						}),
					),
					toggleRow(t("paidEnabled"), t("paidEnabledHint"), provider.paid.enabled, (next: ClientAny) => ({
						paid: { ...provider.paid, enabled: next },
					})),
					jsx(DraftField, {
						t,
						id: `um-ws-paid-url-${provider.id}`,
						label: t("paidBaseURL"),
						hint: t("paidBaseURLHint"),
						text: provider.paid.baseURL,
						disabled,
						onEdit: (text: ClientAny) => onChange({ paid: { ...provider.paid, baseURL: text } }),
					}),
					toggleRow(t("freeEnabled"), t("freeEnabledHint"), provider.free.enabled, (next: ClientAny) => ({
						free: { ...provider.free, enabled: next },
					})),
					jsx(DraftField, {
						t,
						id: `um-ws-free-url-${provider.id}`,
						label: t("freeBaseURL"),
						hint: t("freeBaseURLHint"),
						text: provider.free.baseURL,
						disabled,
						onEdit: (text: ClientAny) => onChange({ free: { ...provider.free, baseURL: text } }),
					}),
					segmentRow(
						"um-ws-keys-strategy",
						t("keysStrategy"),
						t("keysStrategyHint"),
						provider.keysStrategy,
						[
							{ value: "ordered", label: t("strategyOrdered") },
							{ value: "random", label: t("strategyRandom") },
						],
						(strategy: ClientAny) => ({ keysStrategy: strategy }),
					),
					jsx(DraftField, {
						t,
						id: `um-ws-num-results-${provider.id}`,
						label: t("numResults"),
						hint: t("numResultsHint"),
						text: String(provider.numResults ?? ""),
						numeric: true,
						disabled,
						onEdit: (text: ClientAny) => onChange({ numResults: text }),
					}),
					jsx(Section, {
						title: t("paramsHeading"),
						hint: t("paramsHint"),
						children: Object.entries(provider.params).map(([name, value]: ClientAny) =>
							jsx(DraftField, {
								key: name,
								t,
								id: `um-ws-param-${provider.id}-${name}`,
								label: name,
								// A nested value has no flat text form: showing `[object Object]`
								// and writing the typed string back would silently replace real
								// structure with a string (Host's `params` is `z.dict(z.any())`,
								// so nothing downstream catches it). Structure is shown as JSON
								// and parsed back, so an edit either yields the same shape or is
								// refused by the corrupt-draft guard instead of being coerced.
								text: paramDraft(value),
								disabled,
								onEdit: (text: ClientAny) => {
									const parsed = parseParamValue(value, text);
									const paramsInvalid = { ...provider.paramsInvalid };
									if (parsed.invalid) paramsInvalid[name] = true;
									else delete paramsInvalid[name];
									onChange({
										params: { ...provider.params, [name]: parsed.value },
										paramsInvalid,
									});
								},
							}),
						),
					}),
					jsx(Section, {
						title: t("keysHeading"),
						hint: t("keysHint"),
						children: jsxs("div", {
							style: STACK,
							children: [
								...provider.keys.map((entry: ClientAny) =>
									jsx(
										KeyRow,
										{
											t,
											entry,
											provider,
											draft: keyDrafts[entry.ref] ?? "",
											credential: credentials[entry.ref],
											disabled,
											open: openKey === entry.ref,
											onToggle: () => onToggleKey(openKey === entry.ref ? null : entry.ref),
											onDraft: (text: ClientAny) => onKeyDraft(entry.ref, text),
											onPatch: (patch: ClientAny) => patchKey(entry.ref, patch),
											onRemove: () =>
												onChange({ keys: provider.keys.filter((key: ClientAny) => key.ref !== entry.ref) }),
										},
										entry.ref,
									),
								),
								jsx("div", {
									style: ROW,
									children: jsx(P.Button, {
										variant: "outline",
										size: "sm",
										icon: jsx(P.IconPlusOutlineRegular, {}),
										disabled,
										onClick: () => onKeyAdd(provider),
										children: t("addKey"),
									}),
								}),
							],
						}),
					}),
				],
			});
		}
		/**
		 * The cache switch plus its TTL.
		 *
		 * The TTL stays EDITABLE while the cache is off: disabling it would strand
		 * a stored non-default TTL behind "turn the cache on, edit, turn it off
		 * again" — and the card writes the whole `cache` object in one op, so the
		 * value is still saved while the cache is off.
		 */
		function CacheControls(props: ClientAny) {
			const { t, cache, disabled, onToggle, onEditTtl } = props;
			const enabled = cache?.enabled === true;
			return jsxs("div", {
				style: STACK,
				children: [
					jsx(ControlRow, {
						label: t("cacheEnabled"),
						hint: t("cacheEnabledHint"),
						control: jsx(P.Switch, { checked: enabled, disabled, label: t("cacheEnabled"), onChange: onToggle }),
					}),
					jsx(DraftField, {
						t,
						id: "um-ws-cache-ttl",
						label: t("cacheTtlSeconds"),
						hint: t("cacheTtlSecondsHint"),
						text: String(cache?.ttlSeconds ?? ""),
						numeric: true,
						disabled,
						onEdit: onEditTtl,
					}),
				],
			});
		}
		/**
		 * One provider row: its name, the role it currently plays, its position in the
		 * fallback order, its enable switch, and the way into its details.
		 */
		function ProviderRow(props: ClientAny) {
			const { t, provider, index, count, disabled, isDefault, onToggle, onMove, onConfigure } = props;
			const on = provider.enabled !== false;
			const name = displayName(provider);
			const orderButton = (labelKey: ClientAny, direction: ClientAny, delta: ClientAny, enabled: ClientAny) =>
				jsx(P.Button, {
					variant: "ghost",
					size: "sm",
					icon: jsx(direction, {}),
					disabled: disabled || !enabled,
					onClick: () => onMove(delta),
					"aria-label": t(labelKey === "moveUp" ? "moveUpFor" : "moveDownFor", { name }),
					title: t(labelKey === "moveUp" ? "moveUpFor" : "moveDownFor", { name }),
				});
			return jsxs("div", {
				style: CARD,
				children: [
					jsxs("div", {
						style: ROW,
						children: [
							jsx("span", { style: GROW, children: name }),
							jsx(P.Tag, {
								tone: on ? (isDefault ? "info" : "neutral") : "quiet",
								children: t(on ? (isDefault ? "rolePrimary" : "roleFallback") : "roleOff"),
							}),
							orderButton("moveUp", P.IconChevronUpOutlineRegular, -1, index > 0),
							orderButton("moveDown", P.IconChevronDownOutlineRegular, 1, index < count - 1),
							jsx(P.Button, {
								variant: "outline",
								size: "sm",
								disabled,
								onClick: onConfigure,
								"aria-label": t("configureFor", { name }),
								children: t("configure"),
							}),
							jsx(P.Switch, { checked: on, disabled, label: name, onChange: onToggle }),
						],
					}),
					// The provider's own endpoints double as the row's subtitle, so the
					// list answers "where does this go?" without opening the details.
					jsx("div", { style: HINT, children: endpointSummary(provider) }),
				],
			});
		}
		//#endregion
		//#region lib/types/client/UmWebSearchCard.js
		/** The row's one-liner, which the Plugins page renders as the row description. */
		function summaryText(state: ClientAny, t: ClientAny) {
			const served = state.providers.filter((provider: ClientAny) => provider.enabled !== false);
			if (!state.enabled || served.length === 0) return t("summaryAllOff");
			return t("summaryOrder", { order: served.map(displayName).join(" → "), n: state.concurrency.text });
		}
		/**
		 * Render the row's one-liner or its settings form, as the Plugins page asks.
		 *
		 * The provider list is the one volatile value that is not a scalar, so the
		 * card stages it whole: every provider edit re-encodes the list into the
		 * `providers` write-only control, and the credential drafts are pruned to the
		 * references the list still names.
		 * @param props - the view asked for, locale copy, the card's state, and its actions.
		 * @returns the one-liner, or the form.
		 */
		function UmWebSearchCard(props: ClientAny) {
			const { t } = props;
			const state = props.useUmWebSearchCard((snapshot: ClientAny) => snapshot);
			const [editing, setEditing] = React.useState(null);
			const [openKey, setOpenKey] = React.useState(null);
			if (props.view === "summary") return summaryText(state, t);
			const disabled = !state.writable || state.saving;
			const providers = state.providers;
			const active = providers.find((provider: ClientAny) => provider.id === editing) ?? providers[0] ?? null;
			// The staged credential drafts live in the write-only `keys` control's
			// raw TEXT (`keysText`): `keys` is the parsed map, which cannot round-trip
			// a draft that is still being typed.
			const keyDrafts = keyDraftsOf(state.keysText);
			const closeDetails = () => {
				setEditing(null);
				setOpenKey(null);
			};
			const stageProviders = (next: ClientAny) => {
				props.edit(F.providers, JSON.stringify(next));
				const live = new Set(keyRefsOf(next));
				const kept = Object.fromEntries(Object.entries(keyDrafts).filter(([ref]) => live.has(ref)));
				if (Object.keys(kept).length !== Object.keys(keyDrafts).length) props.edit(F.keys, keyDraftsText(kept));
			};
			const patchProvider = (id: ClientAny, patch: ClientAny) =>
				stageProviders(
					providers.map((provider: ClientAny) => (provider.id === id ? { ...provider, ...patch } : provider)),
				);
			const moveProvider = (index: ClientAny, direction: ClientAny) => {
				const target = index + direction;
				if (target < 0 || target >= providers.length) return;
				const next = [...providers];
				[next[index], next[target]] = [next[target], next[index]];
				stageProviders(next);
			};
			const setKeyDraft = (ref: ClientAny, text: ClientAny) => {
				const next = Object.assign(Object.create(null), keyDrafts);
				if (text.trim() === "") delete next[ref];
				else next[ref] = text;
				props.edit(F.keys, keyDraftsText(next));
			};
			const addKey = (provider: ClientAny) => {
				const ref = nextKeyRef(keyRefBase(provider), provider.keys);
				patchProvider(provider.id, {
					keys: [...provider.keys, { ref, enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
				});
				setOpenKey(ref);
			};
			const served = providers.filter((provider: ClientAny) => provider.enabled !== false);
			const warning =
				served.length === 0
					? "warnAllDisabled"
					: providers.find((provider: ClientAny) => provider.id === state.defaultProvider.text)?.enabled === false
						? "warnDefaultDisabled"
						: undefined;
			const sectionField = (
				id: ClientAny,
				field: ClientAny,
				labelKey: ClientAny,
				hintKey: ClientAny,
				numeric: ClientAny = undefined,
			) =>
				jsx(P.SettingsValueField, {
					id,
					label: t(labelKey),
					hint: t(hintKey),
					overriddenLabel: t("overridden"),
					resetLabel: t("reset"),
					invalidLabel: t("invalidNumber"),
					numeric: numeric === true,
					disabled,
					...state[field],
					onEdit: (text: ClientAny) => props.edit(F[field], text),
					onReset: () => props.resetField(F[field]),
				});
			return jsxs(P.SettingsForm, {
				labels: {
					unavailable: t("unavailable"),
					readOnly: t("readOnly"),
					saveFailed: t("saveFailed"),
					save: t("save"),
					saving: t("saving"),
				},
				state,
				onSave: props.save,
				onDiscard: props.discard,
				children: [
					state.validation === undefined
						? null
						: jsx("div", {
								key: "validation",
								// A live region: the banner appears in response to a save the user
								// just attempted, so assistive tech must announce it instead of
								// leaving it as a silent visual change.
								role: "alert",
								style: ALERT,
								children: jsx(P.Tag, { tone: "warning", children: t(state.validation.key, state.validation.params) }),
							}),
					jsx(Section, {
						key: "behavior",
						title: t("behaviorHeading"),
						hint: t("behaviorHint"),
						children: jsxs("div", {
							style: STACK,
							children: [
								jsx(ControlRow, {
									label: t("enabled"),
									hint: t("enabledHint"),
									control: jsx(P.Switch, {
										checked: state.enabled,
										disabled,
										label: t("enabled"),
										onChange: (next: ClientAny) => props.edit(F.enabled, next ? "true" : "false"),
									}),
								}),
								sectionField("um-ws-default-provider", "defaultProvider", "defaultProvider", "defaultProviderHint"),
								sectionField("um-ws-concurrency", "concurrency", "concurrency", "concurrencyHint", true),
								sectionField(
									"um-ws-source-timeout",
									"sourceTimeoutSeconds",
									"sourceTimeoutSeconds",
									"sourceTimeoutSecondsHint",
									true,
								),
								jsx(CacheControls, {
									t,
									cache: state.cache,
									disabled,
									onToggle: (next: ClientAny) => props.edit(F.cache, JSON.stringify({ ...state.cache, enabled: next })),
									onEditTtl: (text: ClientAny) =>
										props.edit(F.cache, JSON.stringify({ ...state.cache, ttlSeconds: text })),
								}),
							],
						}),
					}),
					jsx(Section, {
						key: "providers",
						title: t("providersHeading"),
						hint: t("providersHint"),
						children: jsxs("div", {
							style: STACK,
							children: [
								state.providersIncompatible === true
									? jsx("div", {
											style: ROW,
											children: jsx(P.Tag, { tone: "warning", children: t("incompatibleProviders") }),
										})
									: null,
								...providers.map((provider: ClientAny, index: ClientAny) =>
									jsx(
										ProviderRow,
										{
											t,
											provider,
											index,
											count: providers.length,
											disabled,
											isDefault: provider.id === state.defaultProvider.text,
											onToggle: (next: ClientAny) => patchProvider(provider.id, { enabled: next }),
											onMove: (direction: ClientAny) => moveProvider(index, direction),
											onConfigure: () => {
												setEditing(provider.id);
												setOpenKey(null);
											},
										},
										provider.id === "" ? String(index) : provider.id,
									),
								),
								warning === undefined ? null : jsx(P.Tag, { tone: "warning", children: t(warning) }),
							],
						}),
					}),
					// Mounted only while open: the primitives render nothing when closed,
					// so an always-mounted Modal still builds this whole subtree on
					// every card render for no visible result.
					editing === null || active === null
						? null
						: jsx(P.Modal, {
								key: "details",
								open: true,
								onClose: closeDetails,
								title: t("detailsTitle"),
								description: t("detailsDescription"),
								closeLabel: t("close"),
								footer: jsx(P.Button, { variant: "outline", size: "sm", onClick: closeDetails, children: t("close") }),
								children: jsxs("div", {
									style: STACK,
									children: [
										providers.length > 1
											? jsx(P.SegmentedControl, {
													id: "um-ws-provider-picker",
													value: active.id,
													options: providers.map((provider: ClientAny) => ({
														value: provider.id,
														label: displayName(provider),
													})),
													onChange: (id: ClientAny) => {
														setEditing(id);
														setOpenKey(null);
													},
													label: t("providersHeading"),
													disabled,
												})
											: null,
										jsx("div", {
											// The modal layer focuses this node on open instead of the
											// first tabbable control (the provider picker), so the
											// reader lands in the content it just asked for.
											// `tabIndex: -1` is REQUIRED: the layer calls
											// `focusWithoutRing()`, and a plain div is not focusable —
											// without it focus() silently falls through to BODY,
											// escaping the dialog entirely.
											tabIndex: -1,
											"data-modal-autofocus": "",
											style: { outline: "none" },
											children: jsx(ProviderDetails, {
												t,
												provider: active,
												disabled,
												keyDrafts,
												credentials: state.credentials,
												openKey,
												onToggleKey: setOpenKey,
												onChange: (patch: ClientAny) => patchProvider(active.id, patch),
												onKeyDraft: setKeyDraft,
												onKeyAdd: addKey,
											}),
										}),
									],
								}),
							}),
				],
			});
		}
		//#endregion
		//#region lib/types/client/index.js
		/** Required services (Cordis fiber inject); associated service keys use `:` (DSH 0.4+). */
		const inject = ["slots", "locale", "configForms", "remote", "remote:credentials"];
		/**
		 * Mount the row's configuration card while the Host serves its namespace, so a
		 * deployment that never composed this plugin shows no trace of it.
		 * @param ctx - the browser plugin context.
		 */
		function apply(ctx: ClientAny) {
			const t = ctx.locale.bind(NS);
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "um-dsh-websearch: dictionaries");
			const card = new UmWebSearchCardController(ctx.configForms.get(SETTINGS_NS), ctx);
			ctx.effect(
				() => () => {
					card.dispose();
				},
				"um-dsh-websearch: form subscription",
			);
			ctx.effect(
				() =>
					ctx.remote.$on("credentials/reference-updated", (ref: ClientAny) => {
						card.refreshCredential(ref);
					}),
				"um-dsh-websearch: credential invalidations",
			);
			ctx.effect(
				() =>
					ctx.configForms.whileServed([SETTINGS_NS], () =>
						ctx.slots.inject(SLOT, () =>
							ctx.slots.register(
								{
									name: SLOT,
									key: ROW_KEY,
									// No `order`: the slots service sorts only `list`/`hoc` occupants by
									// `order` (ui-slots client.js register()), and `plugins.row.config` is
									// `keyed` — the option would be inert there and imply a priority the
									// plugin does not have (ADR-0010 D2).
									label: () => t("title"),
									locale: NS,
									inject: () => card.inject(),
								},
								UmWebSearchCard,
							),
						),
					),
				"um-dsh-websearch: page",
			);
		}
		//#endregion
		exports.SETTINGS_NS = SETTINGS_NS;
		exports.NS = NS;
		exports.SLOT = SLOT;
		exports.ROW_KEY = ROW_KEY;
		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	},
});
