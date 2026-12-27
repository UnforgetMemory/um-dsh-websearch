import z from "@deepseek-ai/schemastery";
import { credentialRef, isCredentialRefName, normalizeApiKey } from "@deepseek-ai/dsh-credentials";
import { launchEnvironmentOf } from "@deepseek-ai/dsh-launch-environment";
import { WebError } from "@deepseek-ai/dsh-web";
import type { Context } from "@deepseek-ai/cordis";
import type { CredentialRef } from "@deepseek-ai/dsh-credentials";
import type { WebSearchProvider, WebSearchRequest, WebSearchResult } from "@deepseek-ai/dsh-web";
import { BACKEND_SPECS, EXA_SPEC } from "./host/backends/index.js";
import {
	CACHE_MAX_ENTRIES,
	DEFAULT_DEEPSEEK_API_VERSION,
	DEFAULT_DEEPSEEK_BASE_URL,
	DEFAULT_DEEPSEEK_MAX_TOKENS,
	DEFAULT_DEEPSEEK_MAX_USES,
	DEFAULT_DEEPSEEK_MODEL,
	DEFAULT_EXA_API_KEY_ENV,
	DEFAULT_EXA_BASE_URL,
	DEFAULT_EXA_MCP_BASE_URL,
	DEFAULT_NUM_RESULTS,
	DEFAULT_PARALLEL_API_KEY_ENV,
	DEFAULT_PARALLEL_BASE_URL,
	DEFAULT_PARALLEL_MCP_BASE_URL,
	DEFAULT_PARALLEL_MODE,
	DEFAULT_PARALLEL_NUM_RESULTS,
	DEFAULT_PREFERRED,
	DEFAULT_SEARCH_BUDGET_MS,
	DEFAULT_SEARCH_TYPE,
	DEFAULT_SOURCE_TIMEOUT_SECONDS,
	EXA_PROVIDER_ID,
	LEGACY_EXA_API_KEY_ENV,
	LEGACY_PARALLEL_API_KEY_ENV,
	MAX_SEARCH_BUDGET_MS,
	MAX_SOURCE_TIMEOUT_SECONDS,
	MCP_PROTOCOL_VERSION,
	MIN_SEARCH_BUDGET_MS,
	MIN_SOURCE_TIMEOUT_SECONDS,
	SEARCH_BASE_URL_ENV,
	UM_PROVIDER_ID,
	UM_WS_DEEPSEEK_API_KEY,
	UM_WS_EXA_API_KEY,
	UM_WS_MIGRATION_PAIRS,
	UM_WS_PARALLEL_API_KEY,
	USER_AGENT,
	VERSION,
	softDeadlineOf,
} from "./host/constants.js";
import type {
	Attempt,
	BackendSpec,
	CacheEntry,
	ConcurrentSource,
	ConfigEntry,
	ConfigRuntime,
	DegradableWebError,
	DeepSeekResponse,
	EndpointResolver,
	JsonObject,
	JsonValue,
	KeyConfig,
	LiveSection,
	OwnedFetch,
	PinnedEndpoint,
	ProviderConfig,
	ResolvedKeyConfig,
	ResolvedOptions,
	ResolvedProvider,
	SearchBudget,
	SettledSource,
	TruncationState,
} from "./host/contracts.js";
import { isRecord, isPositiveInteger } from "./host/contracts.js";
import {
	assertEndpoint,
	endpointResolverFor,
	isUsableEndpoint,
	normalizeBaseUrl,
	normalizeCredentialRef,
	normalizeProviderId,
} from "./host/endpoints.js";
import {
	abortable,
	combinedFailure,
	combinedTimeouts,
	formatSpan,
	isAbortError,
	isDegradableStatus,
	isSourceTimeout,
	markDegradable,
	searchAborted,
	searchBudgetExceeded,
	throwIfSearchAborted,
} from "./host/errors.js";
import { mcpContentText, mcpErrorMessage, mcpSseData } from "./host/protocol/mcp.js";
import { mapDeepSeekResponse } from "./host/protocol/deepseek.js";
import { cloneResult, mergeSources, paramsFingerprint } from "./host/results.js";
import {
	PinnedTransport,
	cancelResponseBody,
	defaultOwnedFetch,
	readResponseJson,
	readResponseText,
} from "./host/transport.js";

declare module "@deepseek-ai/cordis" {
	interface Events {
		"loader/volatile-update": () => void;
	}
}

/** Clone JSON-like provider parameters so runtime reads cannot mutate settings. */
function cloneParams(value: unknown): JsonValue {
	if (value == null || typeof value !== "object") return {};
	try {
		return structuredClone(value) as JsonValue;
	} catch {
		if (Array.isArray(value))
			return value.map(
				(item: unknown) => (item != null && typeof item === "object" ? cloneParams(item) : item) as JsonValue,
			) as unknown as JsonValue;
		const copy: { [key: string]: JsonValue | undefined } = {};
		for (const [key, item] of Object.entries(value))
			copy[key] = item != null && typeof item === "object" ? cloneParams(item) : item;
		return copy;
	}
}
/**
 * True when a raw settings string names a usable credential reference. The
 * credentials seam owns the grammar (`isCredentialRefName`), so this plugin no
 * longer mirrors the pattern locally (ADR-0006 D2).
 */
function isValidApiKeyEnv(value: unknown): value is string {
	return typeof value === "string" && isCredentialRefName(value);
}
/** True when the value names a supported Exa `type` parameter. */
function isSearchType(value: unknown): value is "auto" | "neural" | "keyword" {
	return value === "auto" || value === "neural" || value === "keyword";
}
/** True when the value names a supported Parallel mode. */
function isParallelMode(value: unknown): value is "turbo" | "fast" | "basic" | "advanced" {
	return value === "turbo" || value === "fast" || value === "basic" || value === "advanced";
}
//#region lib/types/config.js
/**
 * The 0.6.0 config model (ADR-0004 D1): a flat strategy envelope over an
 * ordered `providers[]` list whose index IS the priority. Enumerations ride a
 * lenient string schema with runtime fallback (a hand-edited invalid value
 * must never fail the whole section's resolve); numeric ranges ride the
 * schema. Cross-field invariants (id/ref uniqueness, defaultProvider
 * membership) live in `validateConfig`, called by the settings seam on write.
 */
const KeySchema = z.object({
	ref: z.string().role("credential-ref").default(""),
	enabled: z.boolean().default(true),
	allowFreeToPaid: z.boolean().default(false),
	allowPaidToFree: z.boolean().default(false),
});
const TransportSchema = z.object({
	enabled: z.boolean().default(false),
	baseURL: z.string().default(""),
});
const ProviderSchema = z.object({
	id: z.string().default(""),
	name: z.string().default(""),
	enabled: z.boolean().default(true),
	primaryTier: z.string().default("free"),
	paid: TransportSchema,
	free: TransportSchema,
	keys: z.array(KeySchema).default([]),
	keysStrategy: z.string().default("ordered"),
	numResults: z.number().step(1).min(1).max(20).default(DEFAULT_NUM_RESULTS),
	params: z.dict(z.any()).default({}),
});
const BUILTIN_PROVIDERS: ProviderConfig[] = [
	{
		id: "exa",
		name: "Exa",
		enabled: true,
		primaryTier: "paid",
		paid: { enabled: true, baseURL: DEFAULT_EXA_BASE_URL },
		free: { enabled: false, baseURL: DEFAULT_EXA_MCP_BASE_URL },
		keys: [],
		keysStrategy: "ordered",
		numResults: DEFAULT_NUM_RESULTS,
		params: { searchType: DEFAULT_SEARCH_TYPE },
	},
	{
		id: "parallel",
		name: "Parallel",
		enabled: false,
		primaryTier: "paid",
		paid: { enabled: false, baseURL: DEFAULT_PARALLEL_BASE_URL },
		free: { enabled: false, baseURL: DEFAULT_PARALLEL_MCP_BASE_URL },
		keys: [],
		keysStrategy: "ordered",
		numResults: DEFAULT_PARALLEL_NUM_RESULTS,
		params: { mode: DEFAULT_PARALLEL_MODE },
	},
	{
		id: "deepseek",
		name: "DeepSeek Official",
		enabled: false,
		primaryTier: "paid",
		paid: { enabled: false, baseURL: DEFAULT_DEEPSEEK_BASE_URL },
		free: { enabled: false, baseURL: "" },
		keys: [],
		keysStrategy: "ordered",
		numResults: DEFAULT_NUM_RESULTS,
		params: { model: DEFAULT_DEEPSEEK_MODEL, maxUses: DEFAULT_DEEPSEEK_MAX_USES },
	},
];
/**
 * The exported Config schema doubles as the settings form schema on DSH
 * 0.1.7+ (ADR-0006 D2): the Loader projects every `.volatile()` field into the
 * Plugins page and re-points those references in place when the user saves, so
 * an operation always reads the current value through `config.<field>.get()`
 * without the plugin being remounted. Fields without `.volatile()` are never
 * editable and never live-updated.
 *
 * Volatile placement is constrained by schemastery (src/index.ts:488-509):
 * object children keep a fixed path and may be volatile, but array ELEMENTS may
 * not. `providers` is therefore volatile as a WHOLE ARRAY and the card writes
 * it as one `{op:'set', path:['providers'], value:[…]}` mutation; `cache` is
 * volatile as a whole object for the same reason (the card writes both keys at
 * once).
 */
const Config = z.object({
	enabled: z.boolean().default(false).volatile(),
	defaultProvider: z.string().default(DEFAULT_PREFERRED).volatile(),
	concurrency: z.number().step(1).min(1).max(8).default(1).volatile(),
	cache: z
		.object({
			enabled: z.boolean().default(false),
			ttlSeconds: z.number().step(1).min(1).max(86400).default(60),
		})
		.volatile(),
	sourceTimeoutSeconds: z
		.number()
		.step(1)
		.min(MIN_SOURCE_TIMEOUT_SECONDS)
		.max(MAX_SOURCE_TIMEOUT_SECONDS)
		.default(DEFAULT_SOURCE_TIMEOUT_SECONDS)
		.volatile(),
	providers: z.array(ProviderSchema).default(BUILTIN_PROVIDERS).volatile(),
});
/** The flat keys the pre-0.6.0 model owned (used for zero-storage migration detection). */
const LEGACY_KEYS = [
	"preferred",
	"exaEnabled",
	"parallelEnabled",
	"allowAnonymous",
	"fallbackToPaid",
	"fallbackToAnonymous",
	"apiKey",
	"apiKeyEnv",
	"baseURL",
	"mcpBaseURL",
	"numResults",
	"searchType",
	"parallelAllowAnonymous",
	"parallelFallbackToPaid",
	"parallelFallbackToAnonymous",
	"parallelApiKey",
	"parallelApiKeyEnv",
	"parallelBaseURL",
	"parallelMcpBaseURL",
	"parallelNumResults",
	"parallelMode",
];
/**
 * Cross-field invariants the schema cannot express (ADR-0004 D1): unique
 * provider ids, unique key refs per provider, and a defaultProvider that names
 * a configured provider. Throwing rejects the settings write; the resolved
 * value passed in already carries schema defaults. An emptied `providers` array
 * is legal and names the builtin trio for membership purposes, exactly what
 * `resolveOptions` serves at runtime.
 */
function validateConfig(value: LiveSection | null | undefined): void {
	const providers: readonly ProviderConfig[] =
		Array.isArray(value?.providers) && value.providers.length > 0 ? value.providers : BUILTIN_PROVIDERS;
	const ids = new Set<string>();
	for (const provider of providers) {
		if (provider == null || typeof provider !== "object") continue;
		const id = normalizeProviderId(provider.id);
		if (id.length === 0) throw new Error("web-search-exa: every provider needs a non-empty id");
		if (ids.has(id)) throw new Error(`web-search-exa: duplicate provider id "${id}"`);
		ids.add(id);
		const refs = new Set();
		for (const key of Array.isArray(provider.keys) ? provider.keys : []) {
			if (key == null || typeof key !== "object") continue;
			const ref = normalizeCredentialRef(key.ref);
			if (ref.length > 0 && refs.has(ref))
				throw new Error(`web-search-exa: provider "${id}" repeats the key reference "${ref}"`);
			if (ref.length > 0) refs.add(ref);
		}
	}
	// Trimmed on BOTH sides of the comparison: provider ids are trimmed above, so
	// an id with surrounding whitespace already counts as the trimmed name. The
	// card mirrors this check and trims too (lib/client.js validateCandidate);
	// leaving this one untrimmed meant `"exa "` passed client validation and was
	// then refused by the Host — a doomed save the card had already accepted.
	const defaultProvider = normalizeProviderId(value?.defaultProvider);
	if (defaultProvider.length > 0 && !ids.has(defaultProvider)) {
		throw new Error(`web-search-exa: defaultProvider "${defaultProvider}" does not name a configured provider`);
	}
}
//#endregion
//#region lib/types/legacy-migration.js
/** True when the resolved section still carries any pre-0.6.0 flat strategy key. */
function hasLegacyKeys(section: LiveSection): boolean {
	return LEGACY_KEYS.some((key) => section[key] !== void 0);
}
/**
 * Remap one legacy credential reference onto the UM_WS_ namespace: the legacy
 * DEFAULT name maps to the namespaced default, custom references stay as the
 * user wrote them (their choice, not ours to rename).
 */
function remapLegacyRef(value: unknown, legacyDefault: string, umwsDefault: string): string {
	const candidate = normalizeCredentialRef(value);
	const ref = candidate.length > 0 ? candidate : legacyDefault;
	return ref === legacyDefault ? umwsDefault : ref;
}
/** One-shot warning (per activation) for the legacy literal keys 0.6.0 drops. */
const legacyLiteralWarned = new WeakSet();
function warnLegacyLiteral(ctx: Context): void {
	if (legacyLiteralWarned.has(ctx)) return;
	legacyLiteralWarned.add(ctx);
	try {
		ctx.logger?.warn(
			"um-dsh-websearch: literal apiKey/parallelApiKey are no longer supported (0.6.0) — store the key under its UM_WS_ credential reference instead",
		);
	} catch {
		/* best effort */
	}
}
/** Synthesize the legacy flat-key sections of Exa/Parallel into one provider entry each. */
function synthesizeLegacyProviders(ctx: Context, section: LiveSection): ProviderConfig[] {
	if (section.apiKey !== void 0 || section.parallelApiKey !== void 0) warnLegacyLiteral(ctx);
	const exaKeys: KeyConfig[] = [];
	{
		const ref = remapLegacyRef(section.apiKeyEnv, LEGACY_EXA_API_KEY_ENV, UM_WS_EXA_API_KEY);
		if (isValidApiKeyEnv(ref))
			exaKeys.push({
				ref,
				enabled: true,
				allowFreeToPaid: section.fallbackToPaid === true,
				allowPaidToFree: section.fallbackToAnonymous === true,
			});
	}
	const parallelKeys: KeyConfig[] = [];
	{
		const ref = remapLegacyRef(section.parallelApiKeyEnv, LEGACY_PARALLEL_API_KEY_ENV, UM_WS_PARALLEL_API_KEY);
		if (isValidApiKeyEnv(ref))
			parallelKeys.push({
				ref,
				enabled: true,
				allowFreeToPaid: section.parallelFallbackToPaid === true,
				allowPaidToFree: section.parallelFallbackToAnonymous === true,
			});
	}
	const exaAllowAnonymous = section.allowAnonymous === true;
	const exaPrimaryPaid = !exaAllowAnonymous;
	const parallelAllowAnonymous = section.parallelAllowAnonymous === true;
	const parallelPrimaryPaid = !parallelAllowAnonymous;
	return [
		{
			id: "exa",
			name: "Exa",
			enabled: section.exaEnabled !== false,
			primaryTier: exaPrimaryPaid ? "paid" : "free",
			paid: {
				enabled: exaPrimaryPaid || section.fallbackToPaid === true,
				baseURL: normalizeBaseUrl(
					section.baseURL ?? launchEnvironmentOf(ctx).get(SEARCH_BASE_URL_ENV)?.value ?? DEFAULT_EXA_BASE_URL,
				),
			},
			free: {
				enabled: exaAllowAnonymous || section.fallbackToAnonymous === true,
				baseURL: normalizeBaseUrl(section.mcpBaseURL ?? DEFAULT_EXA_MCP_BASE_URL),
			},
			keys: exaKeys,
			keysStrategy: "ordered",
			numResults: isPositiveInteger(section.numResults) ? section.numResults : DEFAULT_NUM_RESULTS,
			params: { searchType: isSearchType(section.searchType) ? section.searchType : DEFAULT_SEARCH_TYPE },
		},
		{
			id: "parallel",
			name: "Parallel",
			enabled: section.parallelEnabled === true,
			primaryTier: parallelPrimaryPaid ? "paid" : "free",
			paid: {
				enabled: parallelPrimaryPaid || section.parallelFallbackToPaid === true,
				baseURL: normalizeBaseUrl(section.parallelBaseURL ?? DEFAULT_PARALLEL_BASE_URL),
			},
			free: {
				enabled: parallelAllowAnonymous || section.parallelFallbackToAnonymous === true,
				baseURL: normalizeBaseUrl(section.parallelMcpBaseURL ?? DEFAULT_PARALLEL_MCP_BASE_URL),
			},
			keys: parallelKeys,
			keysStrategy: "ordered",
			numResults: isPositiveInteger(section.parallelNumResults)
				? section.parallelNumResults
				: DEFAULT_PARALLEL_NUM_RESULTS,
			params: { mode: isParallelMode(section.parallelMode) ? section.parallelMode : DEFAULT_PARALLEL_MODE },
		},
		{ ...BUILTIN_PROVIDERS[2], name: "DeepSeek Official", enabled: false },
	];
}
//#endregion
//#region lib/types/provider-registry.js
/**
 * One runtime provider: the projected, live view of one `providers[]` entry.
 * The spec (exa/parallel) or the Messages adapter (deepseek) is resolved here,
 * tier flags are effective (a free tier whose spec cannot serve anonymous MCP
 * is forced off), and every key keeps its two fallback switches.
 */
/** Project one raw providers[] entry into the runtime shape the engine consumes. */
function projectProvider(ctx: Context, entry: ProviderConfig, index: number): ResolvedProvider | undefined {
	const id = normalizeProviderId(entry.id);
	const spec = BACKEND_SPECS[id];
	const isDeepSeek = id === "deepseek";
	if (spec === void 0 && !isDeepSeek) return void 0;
	const paidBaseURL = normalizeBaseUrl(
		typeof entry.paid?.baseURL === "string" && entry.paid.baseURL.length > 0
			? entry.paid.baseURL
			: spec === EXA_SPEC
				? (launchEnvironmentOf(ctx).get(SEARCH_BASE_URL_ENV)?.value ?? DEFAULT_EXA_BASE_URL)
				: id === "parallel"
					? DEFAULT_PARALLEL_BASE_URL
					: DEFAULT_DEEPSEEK_BASE_URL,
	);
	const freeBaseURL = normalizeBaseUrl(
		typeof entry.free?.baseURL === "string"
			? entry.free.baseURL
			: id === "exa"
				? DEFAULT_EXA_MCP_BASE_URL
				: id === "parallel"
					? DEFAULT_PARALLEL_MCP_BASE_URL
					: "",
	);
	const keys: ResolvedKeyConfig[] = (Array.isArray(entry.keys) ? entry.keys : [])
		// Keys whose ref is absent are dropped outright; an invalid-pattern ref
		// is KEPT so availability reports honestly and a search attempt
		// surfaces the explicit CREDENTIAL_MISSING (0.5.1 behavior).
		.filter(
			(key): key is KeyConfig & { ref: string } =>
				key != null && typeof key === "object" && normalizeCredentialRef(key.ref).length > 0,
		)
		.map((key) => ({
			ref: normalizeCredentialRef(key.ref),
			enabled: key.enabled !== false,
			allowFreeToPaid: key.allowFreeToPaid === true,
			allowPaidToFree: key.allowPaidToFree === true,
		}));
	return {
		id,
		name: typeof entry.name === "string" && entry.name.length > 0 ? entry.name : id,
		enabled: entry.enabled !== false,
		spec,
		isDeepSeek,
		primaryTier: entry.primaryTier === "paid" ? "paid" : "free",
		paid: { enabled: entry.paid?.enabled === true, baseURL: paidBaseURL },
		free: { enabled: entry.free?.enabled === true && !isDeepSeek, baseURL: freeBaseURL },
		keys,
		keysStrategy: entry.keysStrategy === "random" ? "random" : "ordered",
		numResults: isPositiveInteger(entry.numResults)
			? entry.numResults
			: id === "parallel"
				? DEFAULT_PARALLEL_NUM_RESULTS
				: DEFAULT_NUM_RESULTS,
		params: cloneParams(entry.params) as Record<string, JsonValue>,
	};
}
/**
 * True when the section's `providers` is still the untouched builtin default.
 *
 * Compared field by field rather than through two `JSON.stringify` calls: this
 * runs on every `resolveOptions`, so a migrated section must not pay a full
 * serialisation of the provider list on every availability check and search.
 */
function hasPristineProviders(providers: unknown): boolean {
	if (providers === void 0) return true;
	if (!Array.isArray(providers) || providers.length !== BUILTIN_PROVIDERS.length) return false;
	for (let index = 0; index < providers.length; index++) {
		const left = providers[index] as Record<string, unknown>;
		const right = BUILTIN_PROVIDERS[index] as Record<string, unknown>;
		if (left == null || typeof left !== "object" || right == null || typeof right !== "object") return false;
		const leftKeys = Object.keys(left);
		const rightKeys = Object.keys(right);
		if (leftKeys.length !== rightKeys.length) return false;
		for (const key of rightKeys) {
			const leftValue = left[key];
			const rightValue = right[key];
			if (leftValue === rightValue) continue;
			if (leftValue == null || rightValue == null || typeof leftValue !== "object" || typeof rightValue !== "object")
				return false;
			if (JSON.stringify(leftValue) !== JSON.stringify(rightValue)) return false;
		}
	}
	return true;
}
/** Project the whole section into the runtime options the engine consumes. */
function resolveOptions(ctx: Context, config: unknown): ResolvedOptions {
	const section: LiveSection = config != null && typeof config === "object" ? (config as LiveSection) : {};
	// ADR-0004 D3, revised for 0.1.7 (ADR-0006 D2): the schema fills `providers`
	// with the BUILTIN default even for a legacy section, so presence alone can
	// never disambiguate. A section is treated as legacy only while BOTH a
	// pre-0.6.0 flat key survives AND `providers` is still pristine: the first
	// save from the new card writes the whole array (the synthesized one), after
	// which the flat keys are inert leftovers the settings service cannot even
	// clear (they are not volatile).
	const legacy = hasLegacyKeys(section) && hasPristineProviders(section.providers);
	const rawProviders: readonly ProviderConfig[] = legacy
		? synthesizeLegacyProviders(ctx, section)
		: Array.isArray(section.providers) && section.providers.length > 0
			? section.providers
			: BUILTIN_PROVIDERS;
	const providers: ResolvedProvider[] = [];
	for (let index = 0; index < rawProviders.length; index++) {
		const entry = rawProviders[index];
		if (entry == null || typeof entry !== "object") continue;
		const projected = projectProvider(ctx, entry, index);
		if (projected !== void 0) providers.push(projected);
	}
	const concurrency = isPositiveInteger(section.concurrency) ? Math.min(Math.max(section.concurrency, 1), 8) : 1;
	const cache = section.cache != null && typeof section.cache === "object" ? section.cache : {};
	const cacheEnabled = cache.enabled === true;
	const ttlSeconds = isPositiveInteger(cache.ttlSeconds) ? Math.min(Math.max(cache.ttlSeconds, 1), 86400) : 60;
	// Clamped rather than rejected: a hand-edited out-of-range value falls back to
	// the documented bounds instead of failing the whole section's resolve.
	const sourceTimeoutSeconds = isPositiveInteger(section.sourceTimeoutSeconds)
		? Math.min(Math.max(section.sourceTimeoutSeconds, MIN_SOURCE_TIMEOUT_SECONDS), MAX_SOURCE_TIMEOUT_SECONDS)
		: DEFAULT_SOURCE_TIMEOUT_SECONDS;
	const configuredBudget = isPositiveInteger(section.searchBudgetMs)
		? section.searchBudgetMs
		: isPositiveInteger(section.searchBudgetSeconds)
			? section.searchBudgetSeconds * 1000
			: DEFAULT_SEARCH_BUDGET_MS;
	const searchBudgetMs = Math.min(Math.max(configuredBudget, MIN_SEARCH_BUDGET_MS), MAX_SEARCH_BUDGET_MS);
	// Legacy sections name their head with `preferred`; new sections with
	// `defaultProvider`. A legacy section's `preferred` must beat the schema's
	// `defaultProvider` default, which is present on every resolved section.
	// Both are trimmed to match how provider ids are compared (and how
	// `validateConfig` admits them): an untrimmed head name would silently fall
	// through to the first provider instead of naming the intended one.
	const preferred = normalizeProviderId(section.preferred);
	const configuredDefault = normalizeProviderId(section.defaultProvider);
	const declared =
		legacy && preferred.length > 0 ? preferred : configuredDefault.length > 0 ? configuredDefault : DEFAULT_PREFERRED;
	return {
		ctx,
		enabled: section.enabled === true,
		defaultProvider: providers.some((provider) => provider.id === declared)
			? declared
			: (providers[0]?.id ?? DEFAULT_PREFERRED),
		concurrency,
		cacheEnabled,
		ttlSeconds,
		sourceTimeoutSeconds,
		searchBudgetMs,
		endpointResolver: typeof section.endpointResolver === "function" ? section.endpointResolver : void 0,
		providers,
	};
}
//#endregion
//#region lib/types/strategy-provider.js
/**
 * The umbrella provider. Sequential search = one provider's tier chain (keys
 * in strategy order, then the switch-gated other tier), degrading to the next
 * enabled provider on server-side rejection. Concurrent search = fan out to
 * every enabled source and merge the successes. Availability, the key probe,
 * and the TTL cache all derive from the CURRENT section on every operation.
 */

class UmWebSearchProvider implements WebSearchProvider {
	resolveOptions: () => ResolvedOptions;
	id = UM_PROVIDER_ID;
	/** Localized provider metadata the seam's provider pickers render (ADR-0009 D10). */
	title = "UM web search";
	description = {
		en: "Multi-source web search: an ordered Exa / Parallel / DeepSeek chain with tier and key fallback.",
		zh: "多源网页搜索：可排序的 Exa / Parallel / DeepSeek 回退链，带档位与密钥降级。",
	};
	/** Tri-state credential knowledge per reference: unknown / yes / no. */
	keyPresence = new Map<string, "unknown" | "yes" | "no">();
	/** In-memory result cache: fingerprint key → { expiresAt, result }. */
	cache = new Map<string, CacheEntry>();
	/** Bumped when cached results become stale; in-flight searches carry a snapshot. */
	cacheGeneration = 0;
	/** The credential-probe pass currently running, shared by overlapping calls. */
	primeInFlight: Promise<void> | undefined = void 0;
	/** A prime() asked for while a pass was running, to be served by one more pass. */
	reprimeRequested = false;
	/**
	 * Test-only overrides for the two time budgets, undefined in production.
	 *
	 * Declared here (rather than left as incidental properties) so it is obvious
	 * they are part of the class's shape: `runAttempt` falls back to
	 * `opts.sourceTimeoutSeconds` and `softDeadlineOf` to
	 * `CONCURRENT_SOFT_DEADLINE_MS`, so a suite can shorten either without
	 * waiting out the real span.
	 */
	sourceTimeoutMs: number | undefined = void 0;
	softDeadlineMs: number | undefined = void 0;
	searchBudgetMs: number | undefined = void 0;
	/** Transport owns one pinned undici Agent per upstream origin. */
	private transport: PinnedTransport;
	constructor(resolveOptions: () => ResolvedOptions, transport: OwnedFetch = defaultOwnedFetch) {
		this.resolveOptions = resolveOptions;
		this.transport = new PinnedTransport(transport);
	}
	/** Keep standard fetch/Response semantics through the pinned transport. */
	private pinnedFetch(endpoint: PinnedEndpoint, init: RequestInit, requestUrl = endpoint.url): Promise<Response> {
		return this.transport.fetch(endpoint, init, requestUrl);
	}
	/** Best-effort Streamable HTTP session cleanup; provider errors must not mask search results. */
	private async closeMcpSession(
		endpoint: PinnedEndpoint,
		headers: Record<string, string>,
		session: string | null,
	): Promise<void> {
		if (session === null) return;
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 1_000);
		if (typeof timer.unref === "function") timer.unref();
		void this.pinnedFetch(endpoint, {
			method: "DELETE",
			redirect: "error",
			headers: { ...headers, "mcp-session-id": session },
			signal: controller.signal,
		})
			.then((response) => cancelResponseBody(response))
			.catch(() => {})
			.finally(() => clearTimeout(timer));
	}
	/** Close all owned Agents when the plugin fiber unloads. */
	async close(): Promise<void> {
		await this.transport.close();
	}
	/** The enabled providers in execution order (defaultProvider first, array order after). */
	orderedProviders(opts: ResolvedOptions): ResolvedProvider[] {
		const enabled = opts.providers.filter((provider) => provider.enabled === true);
		const pivot = enabled.findIndex((provider) => provider.id === opts.defaultProvider);
		if (pivot > 0) return [...enabled.slice(pivot), ...enabled.slice(0, pivot)];
		return enabled;
	}
	/** Resolve one credential reference live; per-operation, never cached. */
	async resolveCredential(ctx: Context, ref: string): Promise<string | undefined> {
		// The seam brands its references (`credentialRef`); an invalid-pattern ref
		// is still probed as written so the failure stays the explicit
		// CREDENTIAL_MISSING rather than a TypeError.
		const named = isValidApiKeyEnv(ref) ? credentialRef(ref) : ref;
		const credentials = ctx.get("credentials");
		const value =
			credentials !== void 0
				? (await credentials.resolve(named as CredentialRef))?.value
				: launchEnvironmentOf(ctx).get(named)?.value;
		if (value === undefined) return void 0;
		const normalized = normalizeApiKey(value);
		return normalized.ok ? normalized.value : void 0;
	}
	/** Resolve `ref`, falling back to its legacy alias once (and copy-migrating it). */
	async resolveCredentialWithLegacy(ctx: Context, ref: string, legacyRef?: string): Promise<string | undefined> {
		const value = await this.resolveCredential(ctx, ref);
		if (value !== void 0 && value.length > 0) return value;
		if (legacyRef === void 0) return void 0;
		const legacy = await this.resolveCredential(ctx, legacyRef);
		if (legacy === void 0 || legacy.length === 0) return void 0;
		// Lazy migration: copy the legacy value into the UM_WS_ ref so the next
		// resolution needs no alias. Never delete the legacy reference.
		try {
			await ctx.get("credentials")?.set(credentialRef(ref), legacy);
		} catch {
			/* best effort */
		}
		return legacy;
	}
	/** Whether one paid tier attempt can serve right now (cheap, local). */
	canUsePaid(provider: ResolvedProvider, keyRef: string): boolean {
		if (!isUsableEndpoint(provider.paid.baseURL, { requireHttps: true })) return false;
		const presence = this.keyPresence.get(keyRef);
		return presence !== "no" && isValidApiKeyEnv(keyRef);
	}
	/** Whether one free tier attempt can serve right now (cheap, local). */
	canUseFree(provider: ResolvedProvider): boolean {
		return isUsableEndpoint(provider.free.baseURL);
	}
	/** The keys participating in this search, in strategy order. */
	strategyKeys(provider: ResolvedProvider): ResolvedKeyConfig[] {
		const enabled = provider.keys.filter((key) => key.enabled === true);
		if (provider.keysStrategy === "random" && enabled.length > 1) {
			const shuffled = [...enabled];
			for (let i = shuffled.length - 1; i > 0; i--) {
				const j = Math.floor(Math.random() * (i + 1));
				[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
			}
			return shuffled;
		}
		return enabled;
	}
	/**
	 * Build one provider's sequential attempt chain (ADR-0004 D2): the primary
	 * tier first (paid = each enabled key in strategy order; free = one
	 * anonymous attempt), then the switch-gated other tier. An unusable primary
	 * tier yields to the other tier when that one is enabled.
	 */
	buildChain(provider: ResolvedProvider): Attempt[] {
		const attempts: Attempt[] = [];
		const keys = this.strategyKeys(provider);
		const paidUsable =
			provider.paid.enabled === true &&
			keys.length > 0 &&
			isUsableEndpoint(provider.paid.baseURL, { requireHttps: true });
		const freeUsable = provider.free.enabled === true && isUsableEndpoint(provider.free.baseURL);
		let primary = provider.primaryTier;
		if (primary === "paid" && !paidUsable && freeUsable) primary = "free";
		if (primary === "free" && !freeUsable && paidUsable) primary = "paid";
		if (primary === "paid" && !paidUsable) primary = "free";
		if (primary === "paid") {
			for (const key of keys) attempts.push({ tier: "paid", key });
			const lastKey = keys.at(-1);
			if (freeUsable && lastKey !== void 0 && lastKey.allowPaidToFree === true) attempts.push({ tier: "free" });
		} else {
			if (freeUsable) attempts.push({ tier: "free" });
			if (paidUsable) {
				for (const key of keys) if (key.allowFreeToPaid === true) attempts.push({ tier: "paid", key });
			}
		}
		return attempts;
	}
	/**
	 * Every source participating in a concurrent search: provider × tier, one key
	 * per paid tier (ADR-0009 D3).
	 *
	 * Concurrency exists to race PROVIDERS, not to fire the same query once per
	 * stored key: every key of one provider reaches the same endpoint with the
	 * same body, so extra keys buy no result diversity while multiplying billed
	 * requests and the tail latency of the pool. The paid tier therefore
	 * contributes its first strategy key — the same key the sequential chain
	 * tries first — and the remaining keys stay available as sequential
	 * fallbacks. With `keysStrategy: random` the first key is already a fresh
	 * shuffle per search, so the random strategy keeps working as documented.
	 */
	concurrentSources(opts: ResolvedOptions): ConcurrentSource[] {
		const sources: ConcurrentSource[] = [];
		for (const provider of this.orderedProviders(opts)) {
			if (provider.paid.enabled === true && isUsableEndpoint(provider.paid.baseURL, { requireHttps: true })) {
				const key = this.strategyKeys(provider)[0];
				if (key !== void 0) sources.push({ provider, attempt: { tier: "paid", key } });
			}
			if (provider.free.enabled === true && isUsableEndpoint(provider.free.baseURL)) {
				sources.push({ provider, attempt: { tier: "free" } });
			}
		}
		return sources;
	}
	/** Whether any enabled provider's chain can serve (live, cheap, no network). */
	available(): boolean {
		const opts = this.resolveOptions();
		if (opts.enabled !== true) return false;
		return this.orderedProviders(opts).some((provider) => {
			const chain = this.buildChain(provider);
			return chain.some((attempt) =>
				attempt.tier === "free" ? this.canUseFree(provider) : this.canUsePaid(provider, attempt.key?.ref ?? ""),
			);
		});
	}
	/**
	 * Whether a search on this provider could authenticate right now.
	 *
	 * DSH 0.3.0 gates the `web_search` tool registration on
	 * `ctx.web.searchReady(provider)` for the route of the model request
	 * (`dsh-tool-web/lib/index.js:418`), which resolves a provider's optional
	 * `ready()` and treats a provider WITHOUT it as ready
	 * (`dsh-web/lib/index.js:294`). Declaring it is what the official DeepSeek
	 * provider does, and it turns "the tool appears and then fails on call" into
	 * "the tool is not offered while no source can serve" (ADR-0009 D10).
	 *
	 * Local and network-free by contract: it only reads the tri-state credential
	 * knowledge `prime()` maintains plus the configured flags. `available()` is
	 * exactly that answer for the search capability.
	 */
	async ready(): Promise<boolean> {
		return this.available();
	}
	/**
	 * Probe the credential plane for every participating key reference without
	 * a search, so availability reflects reality before the first query and
	 * re-probes after a credential update. Resolution failures keep the ref
	 * unknown — they are transient by nature.
	 *
	 * Single-flight with a TRAILING re-run: a call that arrives while a pass is
	 * running joins it, but a pass that already read the pre-change credential
	 * snapshot cannot answer for a key saved mid-flight, so the request is
	 * remembered and one more pass runs after this one settles. Without the
	 * trailing pass a key saved during a probe is never re-probed, and since
	 * `ready()` gates the `web_search` tool registration the tool stays hidden
	 * until some unrelated event happens to prime again.
	 */
	async prime(): Promise<void> {
		if (this.primeInFlight !== void 0) {
			this.reprimeRequested = true;
			return this.primeInFlight;
		}
		const drain = async (): Promise<void> => {
			do {
				this.reprimeRequested = false;
				await this.probeCredentials();
			} while (this.reprimeRequested);
		};
		const pass = drain().finally(() => {
			if (this.primeInFlight === pass) this.primeInFlight = void 0;
		});
		this.primeInFlight = pass;
		return pass;
	}
	/** One credential-probe pass: every enabled key of every enabled provider. */
	async probeCredentials(): Promise<void> {
		const opts = this.resolveOptions();
		const probes = [];
		for (const provider of opts.providers) {
			if (provider.enabled !== true) continue;
			for (const key of provider.keys) {
				if (key.enabled !== true) continue;
				probes.push(
					(async () => {
						try {
							const resolved = await this.resolveCredentialWithLegacy(opts.ctx, key.ref, legacyRefOf(key.ref));
							this.keyPresence.set(key.ref, resolved !== void 0 && resolved.length > 0 ? "yes" : "no");
						} catch {
							// keep unknown: an errored probe says nothing about presence
						}
					})(),
				);
			}
		}
		await Promise.all(probes);
	}
	async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
		const opts = this.resolveOptions();
		if (opts.enabled !== true)
			throw new WebError("web search provider is disabled by its settings section", "WEB_PROVIDER_ERROR");
		throwIfSearchAborted(signal);
		const cacheGeneration = this.cacheGeneration;
		const cacheKey = opts.cacheEnabled ? this.cacheFingerprint(opts, request) : void 0;
		if (cacheKey !== void 0) {
			const hit = this.cacheHit(cacheKey);
			if (hit !== void 0) return hit;
		}
		const truncation: TruncationState = { timedOut: false, partial: false, budgetExceeded: false };
		const budgetMs = Number.isInteger(this.searchBudgetMs)
			? Math.min(Math.max(this.searchBudgetMs as number, MIN_SEARCH_BUDGET_MS), MAX_SEARCH_BUDGET_MS)
			: opts.searchBudgetMs;
		const budgetController = new AbortController();
		const budgetTimer = setTimeout(() => budgetController.abort(), budgetMs);
		const budget: SearchBudget = { signal: budgetController.signal, maxMs: budgetMs };
		let result: WebSearchResult;
		try {
			result =
				opts.concurrency > 1
					? await this.searchConcurrent(opts, request, signal, truncation, budget)
					: await this.searchSequential(opts, request, signal, truncation, budget);
		} finally {
			clearTimeout(budgetTimer);
			budgetController.abort();
		}
		// Never cache a result the caller cancelled: a fan-out that was cut short can
		// still return the sources it already collected (ADR-0009 D4), but those
		// results were never checked against the remaining sources, so serving them
		// to a later, non-aborted caller would pin a partial answer for the whole TTL.
		//
		// A per-source timeout needs the SAME protection for a different reason
		// (ADR-0013 D5): it aborts the attempt's own controller, so the caller's
		// signal stays clean and the check above does not see it. In a fan-out that
		// means a source contributed nothing and the merged answer is short, so
		// caching it would pin the short answer for the whole TTL. A sequential
		// chain is different: the timeout only ends one attempt, the chain moves on,
		// and a result that comes back at all came from a source that finished — that
		// one is complete and worth caching.
		const partial = opts.concurrency > 1 && (truncation.timedOut || truncation.partial);
		if (cacheKey !== void 0 && signal?.aborted !== true && !partial)
			this.cachePut(cacheKey, result, opts.ttlSeconds, cacheGeneration);
		return result;
	}
	/** Sequential chain: each provider's attempts in order, then the next provider. */
	async searchSequential(
		opts: ResolvedOptions,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
		truncation: TruncationState,
		budget: SearchBudget,
	): Promise<WebSearchResult> {
		const providers = this.orderedProviders(opts);
		const failures: DegradableWebError[] = [];
		for (const provider of providers) {
			const chain = this.buildChain(provider);
			if (chain.length === 0) continue;
			let terminal: DegradableWebError | undefined;
			for (const attempt of chain) {
				try {
					return await this.runAttempt(opts, provider, attempt, request, signal, truncation, budget);
				} catch (error: unknown) {
					if (
						error === null ||
						typeof error !== "object" ||
						!(error instanceof WebError) ||
						(error as DegradableWebError)._degradable !== true
					)
						throw error;
					terminal = error as DegradableWebError;
				}
			}
			if (terminal !== void 0) failures.push(terminal);
		}
		if (failures.length === 0)
			throw new WebError(
				"web search has no usable source: every provider is disabled or misconfigured",
				"WEB_PROVIDER_ERROR",
			);
		// A single failing provider surfaces its own terminal error unchanged
		// (message fidelity); two or more combine.
		if (failures.length === 1) throw failures[0];
		if (failures.every((failure) => isSourceTimeout(failure))) throw combinedTimeouts(failures, "every source");
		throw combinedFailure(failures, "web search failed on every provider");
	}
	/**
	 * Concurrent fan-out: merge every source that answers within the budget.
	 *
	 * The pool used to settle as a WHOLE (a `runPool` that awaited every worker),
	 * so one unresponsive source held a completed sibling hostage for as long as
	 * it hung — measured: a hung source left a successful result undelivered
	 * indefinitely, with no timeout anywhere to bound it (ADR-0012 D1).
	 *
	 * It is deliberately NOT first-good-wins: a fan-out's sources are MERGED, and
	 * ADR-0012 D1 records that "take the first answer" broke the merge contract
	 * (and that returning early at the cap misreported `truncated`). What bounds
	 * the wait is the shared soft deadline below: when it fires and at least one
	 * source has answered, whatever arrived is merged and returned. Sources still
	 * in flight keep running unawaited (their results would be discarded anyway)
	 * and their rejections are swallowed, so an abandoned attempt cannot surface
	 * as an unhandled rejection.
	 */
	async searchConcurrent(
		opts: ResolvedOptions,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
		truncation: TruncationState,
		budget: SearchBudget,
	): Promise<WebSearchResult> {
		const sources = this.concurrentSources(opts);
		if (sources.length === 0)
			throw new WebError(
				"web search has no usable source: every provider is disabled or misconfigured",
				"WEB_PROVIDER_ERROR",
			);
		const settled: Array<SettledSource | undefined> = [];
		let cursor = 0;
		let completed = 0;
		let active = 0;
		let finished = false;
		let softDeadlineExpired = false;
		const poolController = new AbortController();
		/** Merge what has arrived so far. */
		const mergeNow = (partial = false): WebSearchResult => {
			const result = mergeSources(
				settled
					.filter((entry): entry is { ok: true; value: WebSearchResult } => entry?.ok === true)
					.map((entry) => entry.value),
				request.maxResults,
			);
			return partial ? { ...result, truncated: true } : result;
		};
		const result = await new Promise<WebSearchResult>((resolve, reject) => {
			// Soft deadline: a source that cannot answer in time must not hold a
			// finished sibling hostage (measured: a 5 s slow source cost 15 s of wall
			// clock while a fast source had already produced results). One shared timer
			// per search, cleared on every normal exit; whatever arrived by then is
			// merged, and only if NOTHING arrived does the search keep waiting so a
			// genuinely slow-but-working deployment still completes.
			const deadline = setTimeout(() => {
				softDeadlineExpired = true;
				if (settled.some((entry) => entry?.ok)) {
					truncation.partial = true;
					return finish(resolve, mergeNow(true));
				}
			}, softDeadlineOf(this));
			// NOT unref'd: unref lets the process exit while a search is still
			// waiting, which turns a slow source into a truncated run instead of a
			// completed one.
			const finish = <T>(fn: (value: T) => void, value: T): void => {
				if (finished) return;
				finished = true;
				clearTimeout(deadline);
				budget.signal.removeEventListener("abort", onBudgetAbort);
				if (signal !== void 0) signal.removeEventListener("abort", onCallerAbort);
				poolController.abort();
				fn(value);
			};
			const onBudgetAbort = () => {
				if (finished) return;
				truncation.budgetExceeded = true;
				if (settled.some((entry) => entry?.ok)) {
					truncation.partial = true;
					return finish(resolve, mergeNow(true));
				}
				finish(reject, searchBudgetExceeded(budget.maxMs));
			};
			const onCallerAbort = () => {
				if (finished) return;
				if (settled.some((entry) => entry?.ok)) {
					truncation.partial = true;
					return finish(resolve, mergeNow(true));
				}
				finish(reject, searchAborted(signal));
			};
			budget.signal.addEventListener("abort", onBudgetAbort, { once: true });
			signal?.addEventListener("abort", onCallerAbort, { once: true });
			const finishAll = () => {
				if (finished || budget.signal.aborted) return;
				const hasSuccess = settled.some((entry) => entry?.ok);
				if (signal?.aborted === true) {
					// A cancelled search that already collected results still serves them
					// (ADR-0009 D4); the abort surfaces only when nothing came back.
					if (hasSuccess) {
						truncation.partial = true;
						return finish(resolve, mergeNow(true));
					}
					return finish(reject, searchAborted(signal));
				}
				if (hasSuccess) return finish(resolve, mergeNow());
				const failures = settled
					.filter((entry): entry is { ok: false; error: DegradableWebError } => entry?.ok === false)
					.map((entry) => entry.error);
				// The caller's cancel is handled above, so any WEB_ABORTED left here is a
				// per-source timeout. Report EVERY abandoned source rather than the first
				// one: "Exa did not answer" alone hides that Parallel was tried too, and
				// the operator needs to know how wide the outage was.
				const timeouts = failures.filter((error) => isSourceTimeout(error));
				if (timeouts.length > 0 && timeouts.length === failures.length) {
					return finish(reject, combinedTimeouts(timeouts));
				}
				finish(reject, combinedFailure(failures, "web search failed on every concurrent source"));
			};
			const launchNext = () => {
				if (finished) return;
				while (active < Math.min(opts.concurrency, sources.length) && cursor < sources.length) {
					const index = cursor++;
					const source = sources[index];
					active += 1;
					void this.runAttempt(
						opts,
						source.provider,
						source.attempt,
						request,
						signal,
						truncation,
						budget,
						poolController.signal,
					)
						.then(
							(value) => {
								settled[index] = { ok: true, value };
								if (!finished && softDeadlineExpired) {
									truncation.partial = true;
									finish(resolve, mergeNow(true));
								}
							},
							(error) => {
								settled[index] = { ok: false, error };
							},
						)
						.finally(() => {
							active -= 1;
							completed += 1;
							if (completed === sources.length) finishAll();
							else launchNext();
						})
						.catch(() => {
							// The success/error handlers above own the outcome; this prevents
							// a late callback failure from becoming an unhandled rejection.
						});
				}
			};
			launchNext();
		});
		return result;
	}
	/**
	 * Execute one (provider, tier, key) attempt under the per-source ceiling
	 * (ADR-0013).
	 *
	 * `sourceTimeoutSeconds` bounds ONE source, not the search: a wedged socket or
	 * a hung MCP session would otherwise sit until the host's own budget expires,
	 * and in concurrent mode that would hold the whole merge (ADR-0012 D1). The
	 * timeout is composed with the caller's signal so whichever fires first wins,
	 * and the attempt is RACED against it — passing a signal alone is not enough,
	 * because a fetch implementation that does not honour it would hang the
	 * attempt forever regardless of the signal's state.
	 *
	 * A timeout surfaces as `WEB_ABORTED` with `timedOut` set, so the chain can
	 * tell the two cases apart: the caller's cancel stays terminal (someone asked
	 * the whole search to stop), while a source timing out is degradable and the
	 * next attempt gets its turn. Neither is ever cached.
	 */
	async runAttempt(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		attempt: Attempt,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
		truncation: TruncationState,
		budget: SearchBudget,
		cancelSignal?: AbortSignal,
	): Promise<WebSearchResult> {
		// Instance override keeps the ceiling testable without waiting the real span.
		const configuredTimeoutMs = Number.isInteger(this.sourceTimeoutMs)
			? (this.sourceTimeoutMs as number)
			: opts.sourceTimeoutSeconds * 1000;
		const timeoutMs = Math.max(1, Math.min(configuredTimeoutMs, budget.maxMs));
		// `AbortSignal.timeout()` is not used: its internal timer cannot be cleared,
		// so an abandoned attempt kept the event loop alive for the full ceiling
		// (measured: a search that settled in 60 ms left the process running for the
		// whole 5 minutes). An owned controller plus a clearable timer fixes that;
		// `unref` is defence in depth for a `finally` that never runs.
		const controller = new AbortController();
		const timeoutSignal = controller.signal;
		let ceilingTimer: ReturnType<typeof setTimeout> | undefined;
		const ceiling = new Promise((_resolve, reject) => {
			ceilingTimer = setTimeout(() => {
				controller.abort();
				const label = provider.name ?? provider.id;
				// The span that ELAPSED, not the configured one: a shortened ceiling
				// must not claim a wait it never performed.
				const error = new WebError(
					`${label} did not answer within ${formatSpan(timeoutMs)}`,
					"WEB_ABORTED",
				) as DegradableWebError;
				error.timedOut = true;
				reject(markDegradable(error));
			}, timeoutMs);
			if (typeof ceilingTimer.unref === "function") ceilingTimer.unref();
		});
		const transportSignals = [signal, timeoutSignal, budget.signal, cancelSignal].filter(
			(value): value is AbortSignal => value !== void 0,
		);
		const composed = transportSignals.length === 1 ? transportSignals[0] : AbortSignal.any(transportSignals);
		let work: Promise<WebSearchResult>;
		if (attempt.tier === "free") {
			work = this.searchAnonymous(opts, provider, request, composed);
		} else {
			const paidKey = attempt.key;
			if (paidKey === void 0)
				throw new WebError("web search paid attempt has no API key", "WEB_PROVIDER_CREDENTIAL_MISSING");
			work =
				provider.isDeepSeek === true
					? this.searchDeepseek(opts, provider, paidKey, request, composed)
					: this.searchPaidRest(opts, provider, paidKey, request, composed);
		}
		// The abandoned attempt keeps running (its result is discarded), so its
		// rejection must be consumed or it surfaces as an unhandled rejection.
		work.catch(() => {});
		let removeAbortListener = () => {};
		let removeBudgetListener = () => {};
		let removeCancelListener = () => {};
		const callerAbort =
			signal === void 0
				? new Promise(() => {})
				: new Promise((_resolve, reject) => {
						const onAbort = () => reject(searchAborted(signal));
						signal.addEventListener("abort", onAbort, { once: true });
						removeAbortListener = () => signal.removeEventListener("abort", onAbort);
						if (signal.aborted) onAbort();
					});
		const budgetAbort = new Promise((_resolve, reject) => {
			const onAbort = () => reject(searchBudgetExceeded(budget.maxMs));
			budget.signal.addEventListener("abort", onAbort, { once: true });
			removeBudgetListener = () => budget.signal.removeEventListener("abort", onAbort);
			if (budget.signal.aborted) onAbort();
		});
		const cancelAbort =
			cancelSignal === void 0
				? new Promise(() => {})
				: new Promise((_resolve, reject) => {
						const onAbort = () => reject(new WebError("web search source cancelled after truncation", "WEB_ABORTED"));
						cancelSignal.addEventListener("abort", onAbort, { once: true });
						removeCancelListener = () => cancelSignal.removeEventListener("abort", onAbort);
						if (cancelSignal.aborted) onAbort();
					});
		try {
			return (await Promise.race([work, ceiling, callerAbort, budgetAbort, cancelAbort])) as WebSearchResult;
		} catch (error: unknown) {
			// Record that this search lost a source to the ceiling, so `search()` can
			// refuse to cache the merged answer: a fan-out that dropped a source
			// returned a partial answer, and caching it would pin that answer.
			if (truncation !== void 0 && isSourceTimeout(error)) truncation.timedOut = true;
			if (
				budget.signal.aborted &&
				signal?.aborted !== true &&
				cancelSignal?.aborted !== true &&
				!isSourceTimeout(error)
			)
				throw searchBudgetExceeded(budget.maxMs);
			throw error;
		} finally {
			removeAbortListener();
			removeBudgetListener();
			removeCancelListener();
			if (ceilingTimer !== void 0) clearTimeout(ceilingTimer);
			// Release any transport still holding the composed signal.
			controller.abort();
		}
	}
	/** Resolve the key for one paid attempt, updating the presence tri-state. */
	async apiKey(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		key: ResolvedKeyConfig,
		signal: AbortSignal | undefined,
	): Promise<string> {
		throwIfSearchAborted(signal);
		if (!isValidApiKeyEnv(key.ref))
			throw new WebError(
				`web search has no API key: the configured key reference is not a valid environment-variable name (use letters, digits, and underscores, starting with a letter or underscore); fix it in the web-search-exa settings section`,
				"WEB_PROVIDER_CREDENTIAL_MISSING",
			);
		let resolved;
		try {
			resolved = await abortable(this.resolveCredentialWithLegacy(opts.ctx, key.ref, legacyRefOf(key.ref)), signal);
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			throw new WebError(`web search credential resolution failed: ${String(error)}`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
		}
		this.keyPresence.set(key.ref, resolved !== void 0 && resolved.length > 0 ? "yes" : "no");
		if (resolved !== void 0 && resolved.length > 0) return resolved;
		throw new WebError(
			`web search has no API key for "${key.ref}"; store it through the credentials service (the web Models page writes it), export it in the launching environment, or add it in the web-search-exa settings section`,
			"WEB_PROVIDER_CREDENTIAL_MISSING",
		);
	}
	/** Paid REST attempt through the provider's spec. */
	async searchPaidRest(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		key: ResolvedKeyConfig,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
	): Promise<WebSearchResult> {
		const spec = provider.spec as BackendSpec;
		const apiKey = await this.apiKey(opts, provider, key, signal);
		throwIfSearchAborted(signal);
		const endpoint = await assertEndpoint(provider.paid.baseURL, spec.providerName, {
			requireHttps: true,
			resolve: endpointResolverFor(opts),
			signal,
		});
		throwIfSearchAborted(signal);
		const req = spec.buildRequest(request, {
			...provider.params,
			baseURL: endpoint.url,
			numResults: provider.numResults,
		});
		let response;
		try {
			response = await this.pinnedFetch(
				endpoint,
				{
					method: req.method,
					redirect: "error",
					headers: { ...req.headers, "user-agent": USER_AGENT, [req.keyHeader]: apiKey },
					body: JSON.stringify(req.body),
					...(signal !== void 0 ? { signal } : {}),
				},
				req.url,
			);
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			throw new WebError(`${spec.providerName} search request failed: ${String(error)}`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
		}
		throwIfSearchAborted(signal);
		if (!response.ok) {
			let message = `${spec.providerName} API error (HTTP ${response.status})`;
			try {
				const detail = spec.errorMessage(await readResponseJson<JsonObject>(response, spec.providerName, signal));
				if (detail !== void 0 && detail.length > 0) message = detail;
			} catch (error: unknown) {
				if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			}
			const error = new WebError(message, "WEB_PROVIDER_ERROR");
			if (isDegradableStatus(response.status)) markDegradable(error, response.status);
			throw error;
		}
		try {
			return spec.mapResponse(await readResponseJson<JsonObject>(response, spec.providerName, signal));
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			if (error instanceof WebError) throw error;
			throw new WebError(
				`${spec.providerName} returned an unprocessable response body: ${String(error)}`,
				"WEB_PROVIDER_ERROR",
				{ cause: error },
			);
		}
	}
	/**
	 * Anonymous search through the backend's public hosted MCP server. Performs
	 * the `initialize` handshake (carrying the session id forward), then calls
	 * the backend's search tool. No key is sent.
	 */
	async searchAnonymous(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
	): Promise<WebSearchResult> {
		const spec = provider.spec as BackendSpec;
		throwIfSearchAborted(signal);
		const endpoint = await assertEndpoint(provider.free.baseURL, spec.providerName, {
			resolve: endpointResolverFor(opts),
			signal,
		});
		throwIfSearchAborted(signal);
		const headers = {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
			"user-agent": USER_AGENT,
		};
		let response;
		try {
			response = await this.pinnedFetch(endpoint, {
				method: "POST",
				redirect: "error",
				headers,
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: {
						protocolVersion: MCP_PROTOCOL_VERSION,
						capabilities: {},
						clientInfo: { name: "um-dsh-websearch", version: VERSION },
					},
				}),
				...(signal !== void 0 ? { signal } : {}),
			});
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			throw new WebError(
				`${spec.providerName} anonymous MCP initialize failed: ${String(error)}`,
				"WEB_PROVIDER_ERROR",
				{ cause: error },
			);
		}
		const session = response.headers.get("mcp-session-id");
		try {
			throwIfSearchAborted(signal);
			if (!response.ok) {
				await cancelResponseBody(response);
				throw markDegradable(
					new WebError(
						`${spec.providerName} anonymous MCP initialize failed (HTTP ${response.status})`,
						"WEB_PROVIDER_ERROR",
					),
					response.status,
				);
			}
			const initResult = await mcpSseData(response, signal, spec.providerName);
			if (initResult == null || initResult.error !== void 0)
				throw markDegradable(
					new WebError(
						`${spec.providerName} anonymous MCP initialize failed: ${mcpErrorMessage(initResult) ?? "no result"}`,
						"WEB_PROVIDER_ERROR",
					),
				);
			// Some MCP servers require an explicit "ready" notification after
			// initialize. The notification is best-effort — its failure does not
			// abort the search, but an abort signal is still honored.
			if (spec.mcpPostInitialize === true) {
				try {
					const notificationResponse = await this.pinnedFetch(endpoint, {
						method: "POST",
						redirect: "error",
						headers: { ...headers, ...(session !== null ? { "mcp-session-id": session } : {}) },
						body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
						...(signal !== void 0 ? { signal } : {}),
					});
					throwIfSearchAborted(signal);
					await readResponseText(notificationResponse, `${spec.providerName} anonymous MCP`, signal);
				} catch (error: unknown) {
					if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
				}
			}
			const sessionId =
				`um-dsh-${provider.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 100);
			const args = spec.mcpArguments(request, { ...provider.params, numResults: provider.numResults }, sessionId);
			let toolResponse;
			try {
				toolResponse = await this.pinnedFetch(endpoint, {
					method: "POST",
					redirect: "error",
					headers: { ...headers, ...(session !== null ? { "mcp-session-id": session } : {}) },
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: 2,
						method: "tools/call",
						params: { name: spec.mcpTool, arguments: args },
					}),
					...(signal !== void 0 ? { signal } : {}),
				});
			} catch (error: unknown) {
				if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
				throw new WebError(`${spec.providerName} anonymous MCP search failed: ${String(error)}`, "WEB_PROVIDER_ERROR", {
					cause: error,
				});
			}
			throwIfSearchAborted(signal);
			if (!toolResponse.ok) {
				await cancelResponseBody(toolResponse);
				throw markDegradable(
					new WebError(
						`${spec.providerName} anonymous MCP search failed (HTTP ${toolResponse.status})`,
						"WEB_PROVIDER_ERROR",
					),
					toolResponse.status,
				);
			}
			const toolResult = await mcpSseData(toolResponse, signal, spec.providerName);
			if (toolResult == null || toolResult.error !== void 0)
				throw markDegradable(
					new WebError(
						`${spec.providerName} anonymous MCP search failed: ${mcpErrorMessage(toolResult) ?? "no result"}`,
						"WEB_PROVIDER_ERROR",
					),
				);
			const text = mcpContentText(toolResult);
			if (toolResult.result?.isError === true)
				throw markDegradable(
					new WebError(
						`${spec.providerName} anonymous MCP search failed: ${text.length > 0 ? text : "tool returned an error"}`,
						"WEB_PROVIDER_ERROR",
					),
				);
			return spec.mcpPayload(text);
		} finally {
			this.closeMcpSession(endpoint, headers, session);
		}
	}
	/** Paid DeepSeek Messages search through the plugin-owned pinned transport. */
	async searchDeepseek(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		key: ResolvedKeyConfig,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
	): Promise<WebSearchResult> {
		const endpoint = await assertEndpoint(provider.paid.baseURL, provider.name, {
			requireHttps: true,
			resolve: endpointResolverFor(opts),
			signal,
		});
		throwIfSearchAborted(signal);
		const apiKey = await this.apiKey(opts, provider, key, signal);
		throwIfSearchAborted(signal);
		const params = provider.params;
		const model = typeof params.model === "string" && params.model.length > 0 ? params.model : DEFAULT_DEEPSEEK_MODEL;
		const maxUses = isPositiveInteger(params.maxUses) ? params.maxUses : DEFAULT_DEEPSEEK_MAX_USES;
		const apiVersion =
			typeof params.apiVersion === "string" && params.apiVersion.length > 0
				? params.apiVersion
				: DEFAULT_DEEPSEEK_API_VERSION;
		const maxTokens = isPositiveInteger(params.maxTokens) ? params.maxTokens : DEFAULT_DEEPSEEK_MAX_TOKENS;
		const messagesEndpoint = `${endpoint.url}/messages`;
		try {
			const response = await this.pinnedFetch(
				endpoint,
				{
					method: "POST",
					redirect: "error",
					headers: {
						"x-api-key": apiKey,
						authorization: `Bearer ${apiKey}`,
						"anthropic-version": apiVersion,
						"content-type": "application/json",
						accept: "application/json",
						"user-agent": USER_AGENT,
					},
					body: JSON.stringify({
						model,
						max_tokens: maxTokens,
						messages: [
							{
								role: "user",
								content: [{ type: "text", text: `Perform a web search for the query: ${request.query}` }],
							},
						],
						tools: [{ type: "web_search_20250305", name: "web_search", max_uses: maxUses }],
						thinking: { type: "disabled" },
					}),
					...(signal !== void 0 ? { signal } : {}),
				},
				messagesEndpoint,
			);
			throwIfSearchAborted(signal);
			if (!response.ok) {
				let message = `DeepSeek API error (HTTP ${response.status})`;
				try {
					const parsed = await readResponseJson<JsonObject>(response, provider.name, signal);
					const detail =
						typeof parsed.error === "string"
							? parsed.error
							: isRecord(parsed.error) && typeof parsed.error["message"] === "string"
								? parsed.error["message"]
								: typeof parsed.message === "string"
									? parsed.message
									: undefined;
					if (detail !== undefined && detail.length > 0) message += `: ${detail}`;
				} catch (error: unknown) {
					if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
				}
				const error = new WebError(message, "WEB_PROVIDER_ERROR");
				if (isDegradableStatus(response.status)) markDegradable(error, response.status);
				throw error;
			}
			return mapDeepSeekResponse(await readResponseJson<DeepSeekResponse>(response, provider.name, signal));
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			if (error instanceof WebError) throw error;
			throw new WebError(`DeepSeek search request failed: ${String(error)}`, "WEB_PROVIDER_ERROR", { cause: error });
		}
	}
	/**
	 * The cache fingerprint for one request under the current strategy.
	 *
	 * Only the fields that actually change the upstream request participate
	 * (ADR-0009 D7). `params` is a free-form dictionary — `{ searchType }` for
	 * Exa, `{ mode }` for Parallel, `{ model, maxUses }` for DeepSeek — so it is
	 * projected to named scalars in a fixed order rather than spread whole: an
	 * oversized value stored by another writer must not inflate every lookup,
	 * and two identical searches must always agree on their key.
	 */
	cacheFingerprint(opts: ResolvedOptions, request: WebSearchRequest): string {
		const shape = opts.providers.map((provider) => [
			provider.id,
			provider.enabled,
			provider.primaryTier,
			provider.paid.enabled,
			provider.paid.baseURL,
			provider.free.enabled,
			provider.free.baseURL,
			provider.keys.map((key) => [key.ref, key.enabled, key.allowFreeToPaid, key.allowPaidToFree]),
			provider.keysStrategy,
			provider.numResults,
			paramsFingerprint(provider.params),
		]);
		return JSON.stringify([request.query, request.maxResults ?? null, opts.defaultProvider, opts.concurrency, shape]);
	}
	cachePut(key: string, result: WebSearchResult, ttlSeconds: number, generation = this.cacheGeneration): void {
		if (generation !== this.cacheGeneration) return;
		// Expired entries are dead weight: drop them on write so a stale key can
		// never evict a live one once the cap is reached.
		const now = Date.now();
		for (const [existing, entry] of this.cache) {
			if (entry.expiresAt <= now) this.cache.delete(existing);
		}
		if (this.cache.size >= CACHE_MAX_ENTRIES) {
			const oldest = this.cache.keys().next().value;
			if (oldest !== void 0) this.cache.delete(oldest);
		}
		// Store a detached copy: the caller receives the live result object, so
		// the store must never alias it.
		this.cache.set(key, { expiresAt: now + ttlSeconds * 1000, result: cloneResult(result) });
	}
	/**
	 * Read one cache entry, refreshing its recency on a hit (ADR-0009 D6).
	 *
	 * The store is a Map, whose iteration order is insertion order, so re-inserting
	 * a hit moves it to the newest end: eviction then drops the least recently
	 * USED entry instead of the least recently inserted one. Without this a hot
	 * query inserted early is evicted while colder, newer entries survive.
	 */
	cacheHit(key: string): WebSearchResult | undefined {
		const hit = this.cache.get(key);
		if (hit === void 0) return void 0;
		if (hit.expiresAt <= Date.now()) {
			this.cache.delete(key);
			return void 0;
		}
		this.cache.delete(key);
		this.cache.set(key, hit);
		return cloneResult(hit.result);
	}
	/** Settings changed: cached results are stale by definition — drop them. */
	invalidateCache() {
		this.cacheGeneration += 1;
		this.cache.clear();
	}
}
/** The legacy reference a UM_WS_ reference migrates from (only the two defaults). */
function legacyRefOf(ref: string): string | undefined {
	for (const [legacy, umws] of UM_WS_MIGRATION_PAIRS) if (ref === umws) return legacy;
	return void 0;
}
//#region lib/types/credentials-migration.js
/**
 * One-time copy migration (ADR-0004 D4): when the legacy default reference
 * resolves and its UM_WS_ counterpart is empty, copy the value over. The
 * legacy reference is NEVER deleted — it may be a shared environment variable
 * owned by other tooling, and deleting it would be collateral damage.
 */
async function migrateUmwsCredentials(ctx: Context): Promise<void> {
	const credentials = ctx.get("credentials");
	if (credentials === void 0) return;
	for (const [legacyRef, umwsRef] of UM_WS_MIGRATION_PAIRS) {
		try {
			const legacy = await credentials.resolve(credentialRef(legacyRef));
			if (legacy === void 0) continue;
			const normalized = normalizeApiKey(legacy.value);
			if (!normalized.ok) continue;
			const modern = await credentials.resolve(credentialRef(umwsRef));
			if (modern !== void 0 && modern.value.length > 0) continue;
			await credentials.set(credentialRef(umwsRef), normalized.value);
		} catch {
			// migration is best-effort: a read-only store or a transient failure
			// must never block plugin activation
		}
	}
}
//#endregion
//#region lib/types/index.js
/**
 * Register the multi-provider strategy in `ctx.web` under `um-web-search`
 * (legacy alias `exa`). Providers are configured as an ordered `providers[]`
 * list with per-tier and per-key controls; `concurrency > 1` uses a bounded
 * worker pool across sources; an optional in-memory TTL cache serves repeat queries.
 *
 * DSH 0.1.7+ settings model (ADR-0006 D2): the settings namespace IS this
 * entry's Loader id (`um-web-search`), the form is derived from the exported
 * `Config` schema, and there is no section to install — the removed
 * `installSettingsSection` / `settingsNamespace` calls have no successor.
 * @module um-dsh-websearch
 */
const name = "web-search-exa";
const inject = ["web"];
/**
 * Namespace the settings service addresses this plugin by. On 0.1.7+ it is the
 * Loader entry id (cordis.patch.yml's insert id), not a plugin-chosen string;
 * the constant is kept so callers and the hardcode index have one source.
 */
const WEB_SEARCH_EXA_SETTINGS_NAMESPACE = "um-web-search";

/** Read either a live schemastery reference or its plain value. */
function readConfigValue<T>(value: T | { get(): T } | undefined): T | undefined {
	if (isRecord(value) && typeof value.get === "function") return (value.get as () => T)();
	return value as T | undefined;
}
/**
 * Read one operation's authoritative section from the live Config. Volatile
 * fields are references the Loader re-points in place on every save, so an
 * operation always sees the current values; the pre-0.6.0 flat keys are NOT
 * part of the schema, are never refreshed by `loader/volatile-update`, and are
 * therefore read straight off the resolved config for the zero-storage
 * migration (ADR-0004 D3).
 */
function liveSection(config: unknown): LiveSection {
	const entry: ConfigEntry = isRecord(config) ? config : {};
	const section: LiveSection = {
		enabled: readConfigValue(entry.enabled),
		defaultProvider: readConfigValue(entry.defaultProvider),
		concurrency: readConfigValue(entry.concurrency),
		cache: readConfigValue(entry.cache),
		sourceTimeoutSeconds: readConfigValue(entry.sourceTimeoutSeconds),
		searchBudgetMs: readConfigValue(entry.searchBudgetMs),
		endpointResolver: entry.endpointResolver,
		providers: readConfigValue(entry.providers),
	};
	for (const key of LEGACY_KEYS) {
		const value = entry[key];
		if (value !== void 0) section[key] = value;
	}
	return section;
}
/**
 * The fiber an `internal/config` dispatch is resolving, under either engine
 * convention (ADR-0009 D2): cordis 4.0.5 binds it as `this` and passes only
 * `(config, next)`; cordis 4.2.1+ (DSH 0.3/0.4) passes it as the FIRST argument and leaves
 * `this` null (or undefined). A fiber is recognised by carrying `runtime` or `entry`;
 * the raw config of a plugin row carries neither.
 */
function readConfigContext(self: unknown, args: readonly unknown[]): ConfigRuntime | undefined {
	const isFiber = (value: unknown): value is ConfigRuntime =>
		isRecord(value) && (value.runtime !== void 0 || value.entry !== void 0);
	if (isFiber(self)) return self;
	const first = args[0];
	return isFiber(first) ? first : void 0;
}
function apply(ctx: Context, config: unknown): void {
	const entry: ConfigEntry = isRecord(config) ? config : {};
	// Fail loudly when the composed section passes the schema but breaks a
	// cross-field invariant (a hand-written patch row, say): the loader's init
	// resolution runs the schema only, and the pre-persist waterfall registered
	// below does not exist yet while this very entry is being resolved. An
	// invalid configuration fails the load; it is never silently repaired.
	validateConfig(liveSection(entry));
	const umbrella = new UmWebSearchProvider(() => resolveOptions(ctx, liveSection(entry)));
	const legacyAlias: WebSearchProvider & {
		readonly keyPresence?: "unknown" | "yes" | "no";
		prime(): Promise<void>;
	} = {
		id: EXA_PROVIDER_ID,
		get keyPresence() {
			return umbrella.keyPresence.get(UM_WS_EXA_API_KEY) ?? umbrella.keyPresence.get(LEGACY_EXA_API_KEY_ENV);
		},
		available() {
			return umbrella.available();
		},
		async prime() {
			await umbrella.prime();
		},
		search(request: WebSearchRequest, signal?: AbortSignal) {
			return umbrella.search(request, signal);
		},
	};
	// Cross-field invariants the schema cannot express (ADR-0004 D1, revised by
	// ADR-0009 D2). The settings service validates the edited section through the
	// pre-persist `internal/config` waterfall, so a rejected write never reaches
	// the profile patch. The candidate is resolved through the schema first: the
	// raw layer may omit keys whose defaults are what the invariant actually
	// ranges over.
	//
	// The waterfall is GLOBAL — every row resolves through every listener — so
	// the listener must scope itself to THIS plugin's rows. `readConfigContext`
	// supplies the fiber under BOTH dispatch conventions:
	//
	//   cordis 4.0.5  (DSH 0.2.x)     waterfall(fiber, "internal/config", config, next)
	//                                 → this = fiber,      args = (config, next)
	//   cordis 4.2.1+ (DSH 0.3/0.4)   waterfall("internal/config", fiber, next)
	//                                 -> this = null, args = (fiber, next)
	//
	// Verified on cordis 4.0.5 and 4.2.2-alpha.3 (lib/index.js:700,984-1001).
	// Reading only `this.runtime` — the pre-0.3 rule — makes every 0.3 host skip
	// the guard and run the validation nowhere: a silent no-op, not an error.
	// Without the scope every foreign plain-object section rode this schema —
	// `llm-pi-ai` names a dict-shaped `providers` key of its own, so every
	// Models-page save died on `$.providers expected array but got [object
	// Object]`. Non-object candidates (the agent presets mount `cordis:group`
	// entries whose config is an entry LIST) pass the object gate regardless of
	// whose row they belong to.
	ctx.on(
		"internal/config",
		function (this: unknown, ...args: unknown[]) {
			const next = args.at(-1);
			if (typeof next !== "function") return void 0;
			const runtime = readConfigContext(this, args)?.runtime;
			if (runtime?.Config !== Config && runtime?.name !== name) return next();
			// `next()` yields the candidate in BOTH conventions (it is the innermost
			// `() => config`), so the listener never needs to know which argument
			// carried it; the schema result is what the invariants range over.
			const candidate = (next as () => unknown)();
			if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
			validateConfig(liveSection(Config(candidate as Parameters<typeof Config>[0])));
			return candidate;
		},
		{ global: true },
	);
	// The removed settings `onChange` hook: volatile-only saves emit this after
	// the references are committed, which is exactly when the derived state
	// (credential presence, result cache) is stale.
	ctx.on("loader/volatile-update", () => {
		umbrella.invalidateCache();
		void umbrella.prime().catch(() => {});
	});
	ctx.on("credentials/reference-updated", (ref: unknown) => {
		const changedRef = normalizeCredentialRef(ref);
		const opts = umbrella.resolveOptions();
		const participates = opts.providers.some((provider) =>
			provider.keys.some((key) => key.ref === changedRef || legacyRefOf(key.ref) === changedRef),
		);
		if (participates) {
			umbrella.invalidateCache();
			void umbrella.prime().catch(() => {});
		}
	});
	// Agents own sockets and must follow the plugin Fiber lifecycle. Test contexts
	// may omit `effect`; Cordis contexts register the disposer automatically.
	const effect = (ctx as unknown as { effect?: (execute: () => () => Promise<void>, label?: string) => unknown })
		.effect;
	if (typeof effect === "function") effect.call(ctx, () => () => umbrella.close(), "um-web-search pinned transport");
	ctx.web.registerSearchProvider(umbrella);
	ctx.web.registerSearchProvider(legacyAlias);
	void umbrella.prime().catch(() => {});
	void migrateUmwsCredentials(ctx).catch(() => {});
}
//#endregion
export {
	BUILTIN_PROVIDERS,
	Config,
	UmWebSearchProvider,
	WEB_SEARCH_EXA_SETTINGS_NAMESPACE,
	apply,
	inject,
	liveSection,
	migrateUmwsCredentials,
	name,
	resolveOptions,
	synthesizeLegacyProviders,
	validateConfig,
};
export { BACKEND_SPECS, EXA_SPEC, PARALLEL_SPEC } from "./host/backends/index.js";
export {
	DEFAULT_DEEPSEEK_BASE_URL,
	DEFAULT_DEEPSEEK_MAX_USES,
	DEFAULT_DEEPSEEK_MODEL,
	DEFAULT_EXA_API_KEY_ENV,
	DEFAULT_EXA_BASE_URL,
	DEFAULT_EXA_MCP_BASE_URL,
	DEFAULT_NUM_RESULTS,
	DEFAULT_PARALLEL_API_KEY_ENV,
	DEFAULT_PARALLEL_BASE_URL,
	DEFAULT_PARALLEL_MCP_BASE_URL,
	DEFAULT_PARALLEL_MODE,
	DEFAULT_PARALLEL_NUM_RESULTS,
	DEFAULT_PREFERRED,
	DEFAULT_SEARCH_TYPE,
	EXA_PROVIDER_ID,
	LEGACY_EXA_API_KEY_ENV,
	LEGACY_PARALLEL_API_KEY_ENV,
	MCP_PROTOCOL_VERSION,
	MCP_TOOL_WEB_SEARCH,
	SEARCH_BASE_URL_ENV,
	UM_PROVIDER_ID,
	UM_WS_DEEPSEEK_API_KEY,
	UM_WS_EXA_API_KEY,
	UM_WS_PARALLEL_API_KEY,
} from "./host/constants.js";
