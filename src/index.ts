import z from "@deepseek-ai/schemastery";
import { credentialRef, isCredentialRefName } from "@deepseek-ai/dsh-credentials";
import { launchEnvironmentOf } from "@deepseek-ai/dsh-launch-environment";
import { WebError } from "@deepseek-ai/dsh-web";
import { proxyRouteFor } from "@deepseek-ai/dsh-http-proxy";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { Agent, fetch as undiciFetch } from "undici";
import type { Dispatcher } from "undici";
import type { Context } from "@deepseek-ai/cordis";
import type { CredentialProvider, CredentialRef } from "@deepseek-ai/dsh-credentials";
import type { WebSearchProvider, WebSearchRequest, WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";

/** JSON-like values accepted from provider APIs and hand-edited settings. */
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue | undefined };
type JsonObject = { [key: string]: any };
/** DNS lookup used by the endpoint policy; injectable so tests never touch the network. */
type EndpointResolver = (hostname: string, signal?: AbortSignal) => readonly string[] | Promise<readonly string[]>;
/** One endpoint whose hostname was preflighted and whose address is pinned. */
interface PinnedEndpoint {
	url: string;
	hostname: string;
	address: string;
	family: 4 | 6;
}
interface CachedDispatcher {
	dispatcher: Agent;
	endpoint: PinnedEndpoint;
	expiresAt: number;
}
type CooldownKey = string;
type OwnedFetch = (input: string, init: RequestInit & { dispatcher?: Dispatcher }) => Promise<Response>;
const defaultOwnedFetch = undiciFetch as unknown as OwnedFetch;

/** One credential key in the ordered provider strategy. */
interface KeyConfig {
	ref?: string;
	enabled?: boolean;
	allowFreeToPaid?: boolean;
	allowPaidToFree?: boolean;
}

/** A normalized key used by runtime attempt chains. */
interface ResolvedKeyConfig {
	ref: string;
	enabled: boolean;
	allowFreeToPaid: boolean;
	allowPaidToFree: boolean;
}

/** One paid or anonymous transport tier. */
interface TransportConfig {
	enabled?: boolean;
	baseURL?: string;
}

/** One provider entry as stored by the Config schema. */
interface ProviderConfig {
	id?: string;
	name?: string;
	enabled?: boolean;
	primaryTier?: string;
	paid?: TransportConfig;
	free?: TransportConfig;
	keys?: KeyConfig[];
	keysStrategy?: string;
	numResults?: number;
	params?: Record<string, JsonValue>;
	[key: string]: any;
}

/** The live, flattened view consumed by the strategy resolver. */
interface LiveSection {
	enabled?: boolean;
	defaultProvider?: string;
	preferred?: string;
	concurrency?: number;
	cache?: { enabled?: boolean; ttlSeconds?: number };
	sourceTimeoutSeconds?: number;
	searchBudgetMs?: number;
	endpointResolver?: EndpointResolver;
	providers?: ProviderConfig[];
	[key: string]: any;
}

/** A projected provider with effective transport and key settings. */
interface ResolvedProvider {
	id: string;
	name: string;
	spec?: BackendSpec;
	isDeepSeek: boolean;
	enabled: boolean;
	primaryTier: "paid" | "free";
	paid: { enabled: boolean; baseURL: string };
	free: { enabled: boolean; baseURL: string };
	keys: ResolvedKeyConfig[];
	keysStrategy: "ordered" | "random";
	numResults: number;
	params: Record<string, any>;
}

/** Fully resolved strategy options for one operation. */
interface ResolvedOptions {
	ctx: Context;
	enabled: boolean;
	defaultProvider: string;
	concurrency: number;
	cacheEnabled: boolean;
	ttlSeconds: number;
	sourceTimeoutSeconds: number;
	searchBudgetMs: number;
	endpointResolver?: EndpointResolver;
	providers: ResolvedProvider[];
}

/** WebError enriched with chain-degradation metadata used internally. */
interface DegradableWebError extends WebError {
	_degradable?: boolean;
	degradedStatus?: number;
	timedOut?: boolean;
	budgetExceeded?: boolean;
}

/** REST/MCP request options shared by backend specs. */
interface BackendOptions extends Record<string, any> {
	baseURL?: string;
	numResults: number;
}

/** One provider backend's private request/response implementation. */
interface BackendSpec {
	name: "exa" | "parallel";
	providerName: string;
	mcpTool: string;
	mcpArguments(request: WebSearchRequest, opts: BackendOptions, sessionId?: string): JsonObject;
	mcpPayload(text: string): WebSearchResult;
	mcpPostInitialize: boolean;
	buildRequest(
		request: WebSearchRequest,
		opts: BackendOptions & { baseURL: string },
	): {
		method: "POST";
		url: string;
		keyHeader: string;
		body: JsonObject;
		headers: Record<string, string>;
	};
	mapResponse(response: JsonObject): WebSearchResult;
	errorMessage(parsed: JsonObject): string | undefined;
}

/** Parsed JSON-RPC message returned by an anonymous MCP endpoint. */
interface McpMessage extends JsonObject {
	result?: JsonObject;
	error?: JsonValue;
}

/** One textual result block parsed from an anonymous Exa MCP response. */
interface McpResultBlock {
	title: string;
	url?: string;
	publishedAt?: string;
	highlights?: string[];
}

/** The volatile references exposed by schemastery's resolved Config object. */
interface ConfigEntry {
	enabled?: { get(): boolean } | boolean;
	defaultProvider?: { get(): string } | string;
	concurrency?: { get(): number } | number;
	cache?: { get(): LiveSection["cache"] } | LiveSection["cache"];
	sourceTimeoutSeconds?: { get(): number } | number;
	providers?: { get(): ProviderConfig[] } | ProviderConfig[];
	[key: string]: any;
}

/** One runtime attempt: a tier plus the key used by a paid attempt. */
interface Attempt {
	tier: "paid" | "free";
	key?: ResolvedKeyConfig;
}

/** One concurrent source paired with its attempt. */
interface ConcurrentSource {
	provider: ResolvedProvider;
	attempt: Attempt;
}

/** Mutable truncation facts shared across a fan-out search. */
interface TruncationState {
	timedOut: boolean;
	partial: boolean;
	budgetExceeded: boolean;
}

/** One whole-search deadline shared by every sequential or concurrent attempt. */
interface SearchBudget {
	signal: AbortSignal;
	maxMs: number;
}

/** Cache entry stored by the in-memory result cache. */
interface CacheEntry {
	expiresAt: number;
	result: WebSearchResult;
}

/** Outcome of one source in a concurrent search. */
type SettledSource = { ok: true; value: WebSearchResult } | { ok: false; error: DegradableWebError };

/** Minimal fiber shape read by the internal/config waterfall guard. */
interface ConfigRuntime {
	runtime?: { Config?: unknown; name?: string };
	entry?: unknown;
}

/** Schemastery's callable schema object, narrowed to the surface this plugin uses. */
interface ConfigSchema {
	(data?: any, options?: any): any;
	dict?: Record<string, unknown>;
}

/** Minimal JSON-RPC tool-call content entry returned by an MCP server. */
interface McpContentEntry {
	type?: string;
	text?: string;
}
interface DeepSeekCitation {
	url?: string;
	cited_text?: string;
}
interface DeepSeekContentBlock {
	type?: string;
	content?: DeepSeekContentBlock[];
	url?: string;
	title?: string;
	snippet?: string;
	page_age?: string;
	citations?: DeepSeekCitation[];
	[key: string]: unknown;
}
interface DeepSeekResponse {
	content?: DeepSeekContentBlock[];
	[key: string]: unknown;
}
//#region lib/types/strategy-provider.js
/**
 * Multi-provider web search (Exa + Parallel + DeepSeek Official) under one
 * umbrella provider (`um-web-search`, legacy alias `exa`). The shared
 * components live here and each backend contributes one self-contained spec:
 * endpoints, request builder, response mapper, error-message extractor, and
 * MCP handshake semantics. DeepSeek Official uses the Anthropic-compatible
 * Messages wire protocol through this plugin's pinned transport and never
 * registers under the official id.
 *
 * Strategy (ADR-0004): `providers[]` is an ordered list whose index IS the
 * priority. Each provider carries two tiers (paid REST / free anonymous MCP)
 * with independent enable flags, a `primaryTier`, an ordered/random key list,
 * and per-key two-way fallback switches (`allowFreeToPaid` / `allowPaidToFree`).
 * A sequential search walks one provider's tier chain (tier → same-tier keys →
 * switch-gated other tier), then degrades to the next provider on a server-side
 * rejection. With `concurrency > 1` the umbrella sends every enabled source
 * (provider × tier × key) through a bounded worker pool and merges the successes. An
 * in-memory TTL cache (ADR-0004 D6) serves repeat queries.
 *
 * The wire formats and native `fetch` client are provider-private and do not
 * use `ctx.llm`. One options thunk per operation, credentials resolved per
 * search, availability computed live so a Settings toggle takes effect on the
 * next operation.
 * @module um-dsh-websearch/provider
 */
/** Umbrella provider id this plugin registers under in `ctx.web`. */
const UM_PROVIDER_ID = "um-web-search";
/** Legacy provider id kept as a thin alias for `searchProvider: exa` deployments. */
const EXA_PROVIDER_ID = "exa";
/** Version string carried by the user-agent and the MCP client info. */
const VERSION = "0.11.2";
/** Attribution header sent on every request. Bump with the package version. */
const USER_AGENT = `um-dsh-websearch/${VERSION}`;
/** MCP protocol version this client speaks. */
const MCP_PROTOCOL_VERSION = "2025-06-18";
/** Cap on per-result text fetched back as the snippet source (request side). */
const REQUEST_SNIPPET_CHARACTERS = 700;
/** Cap on the locally retained snippet (both backends, both transports). */
const SNIPPET_MAX_CHARACTERS = 800;
/** Bound untrusted request and response text before it reaches parsing or output. */
const MAX_QUERY_CHARACTERS = 4096;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_URL_CHARACTERS = 4096;
const MAX_TITLE_CHARACTERS = 512;
const MAX_PUBLISHED_AT_CHARACTERS = 128;
const MAX_ERROR_CHARACTERS = 2000;
const MAX_PROVIDER_COUNT = 8;
const MAX_KEYS_PER_PROVIDER = 8;
const MAX_SEQUENTIAL_ATTEMPTS = 16;
const CREDENTIAL_PROBE_TIMEOUT_MS = 5_000;
const DISPATCHER_TTL_MS = 5 * 60_000;
const KEY_FAILURE_COOLDOWN_MS = 30_000;
const PROVIDER_FAILURE_COOLDOWN_MS = 5_000;
//#endregion
//#region lib/types/constants.js
/**
 * Credential references under the UM_WS_ namespace (ADR-0004 D4): every key
 * this plugin resolves lives under a namespaced reference so it can never be
 * mistaken for (or polluted by) the dsh base packages' `EXA_API_KEY` /
 * `PARALLEL_API_KEY` / `DEEPSEEK_API_KEY`.
 */
const UM_WS_EXA_API_KEY = "UM_WS_EXA_API_KEY";
const UM_WS_PARALLEL_API_KEY = "UM_WS_PARALLEL_API_KEY";
const UM_WS_DEEPSEEK_API_KEY = "UM_WS_DEEPSEEK_API_KEY";
/** Legacy default references this plugin accepted before 0.6.0 (migration sources). */
const LEGACY_EXA_API_KEY_ENV = "EXA_API_KEY";
const LEGACY_PARALLEL_API_KEY_ENV = "PARALLEL_API_KEY";
/** Pairs the one-time credential copy migration walks (legacy source → UM_WS_ target). */
const UM_WS_MIGRATION_PAIRS = [
	[LEGACY_EXA_API_KEY_ENV, UM_WS_EXA_API_KEY],
	[LEGACY_PARALLEL_API_KEY_ENV, UM_WS_PARALLEL_API_KEY],
];
/** Default reference a legacy `apiKeyEnv` value maps to when it equals the legacy default. */
const DEFAULT_EXA_API_KEY_ENV = UM_WS_EXA_API_KEY;
const DEFAULT_PARALLEL_API_KEY_ENV = UM_WS_PARALLEL_API_KEY;
const DEFAULT_EXA_BASE_URL = "https://api.exa.ai";
const DEFAULT_PARALLEL_BASE_URL = "https://api.parallel.ai";
const DEFAULT_EXA_MCP_BASE_URL = "https://mcp.exa.ai/mcp";
const DEFAULT_PARALLEL_MCP_BASE_URL = "https://search.parallel.ai/mcp";
const DEFAULT_NUM_RESULTS = 5;
const DEFAULT_PARALLEL_NUM_RESULTS = 10;
const DEFAULT_SEARCH_TYPE = "auto";
const DEFAULT_PARALLEL_MODE = "fast";
const DEFAULT_PREFERRED = "exa";
const SEARCH_BASE_URL_ENV = "EXA_BASE_URL";
/** DeepSeek Official defaults, mirroring @deepseek-ai/dsh-web-search-deepseek. */
const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com/anthropic/v1";
const DEFAULT_DEEPSEEK_MODEL = "deepseek-v4-flash";
const DEFAULT_DEEPSEEK_MAX_USES = 5;
/** Anthropic-version header value the official DeepSeek search provider sends. */
const DEFAULT_DEEPSEEK_API_VERSION = "2023-06-01";
/** `max_tokens` the official DeepSeek search provider requires per request. */
const DEFAULT_DEEPSEEK_MAX_TOKENS = 4096;
/**
 * How long a concurrent search waits for late sources before delivering the
 * first successful merge. The host gives `web_search` 60 s overall, so the
 * default starts well inside that budget, and the hard search budget below is
 * always the final ceiling.
 */
const CONCURRENT_SOFT_DEADLINE_MS = 10_000;
/**
 * Default cap on how long ONE source attempt may run before it is abandoned.
 * It stays below the host's 60 s `web_search` budget so a hung primary can
 * leave room for a sequential fallback.
 */
const DEFAULT_SOURCE_TIMEOUT_SECONDS = 24;
/** Default cap on the whole search, independent of the host's 60 s tool budget. */
const DEFAULT_SEARCH_BUDGET_MS = 55_000;
const MIN_SEARCH_BUDGET_MS = 100;
const MAX_SEARCH_BUDGET_MS = 60_000;
/** Schema bounds for the per-source timeout, in seconds. */
const MIN_SOURCE_TIMEOUT_SECONDS = 10;
const MAX_SOURCE_TIMEOUT_SECONDS = 3600;
/** Instance override so tests can exercise the deadline without waiting 10s. */
const softDeadlineOf = (provider: { softDeadlineMs?: number }): number =>
	Number.isInteger(provider.softDeadlineMs) ? (provider.softDeadlineMs as number) : CONCURRENT_SOFT_DEADLINE_MS;
/** In-memory cache: entry cap and the cap past which the oldest entry evicts. */
const CACHE_MAX_ENTRIES = 64;
//#endregion
//#region lib/types/shared.js
/**
 * Shared helpers consumed by the strategy provider and all backend runners.
 * They keep the chain semantics (abort, degradable-status marking, credential
 * resolution, credential-ref validation, the JSON-RPC streamable-HTTP parser)
 * in one place so the backend specs stay small.
 */
/** Strip trailing slashes so `${baseURL}/search` never doubles them. */
function normalizeBaseUrl(value: string): string {
	const stripped = value.replace(/\/+$/u, "");
	try {
		return normalizeEndpointUrl(stripped);
	} catch {
		return stripped;
	}
}
/** Canonical provider and credential-ref names used by validation and runtime projection. */
function normalizeProviderId(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}
function normalizeCredentialRef(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}
/** Canonical host name: URL parsing lowercases it; DNS names also drop trailing dots. */
function normalizeHostname(hostname: string): string {
	return hostname
		.replace(/^\[|\]$/gu, "")
		.toLowerCase()
		.replace(/\.+$/u, "");
}
/** Return the same endpoint with a canonical hostname and no synthetic root slash. */
function normalizeEndpointUrl(value: string): string {
	const url = new URL(value);
	const hostname = normalizeHostname(url.hostname);
	if (hostname.length > 0) url.hostname = hostname;
	const result = url.toString();
	return url.pathname === "/" && url.search.length === 0 && url.hash.length === 0 ? result.slice(0, -1) : result;
}
/** Reject literal private, loopback, link-local and metadata address forms. */
function isPrivateAddress(hostname: string): boolean {
	const address = normalizeHostname(hostname);
	const addressType = isIP(address);
	if (addressType === 4) {
		const [a, b] = address.split(".").map(Number);
		if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
		if (a === 100 && b >= 64 && b <= 127) return true;
		if (a === 169 && b === 254) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && (b === 0 || b === 168)) return true;
		if (a === 198 && b >= 18 && b <= 19) return true;
		return false;
	}
	if (addressType !== 6) return false;
	if (address === "::" || address === "::1") return true;
	if (address.startsWith("ff")) return true;
	// URL canonicalizes IPv4-mapped addresses to ::ffff:7f00:1 and friends.
	if (address.startsWith("::ffff:")) return true;
	if (/^(fc|fd|fe[89ab])/u.test(address)) return true;
	return false;
}
/** Reject names that explicitly point at the local host, a private network, or metadata. */
function isPrivateHostname(hostname: string): boolean {
	const host = normalizeHostname(hostname);
	return (
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.endsWith(".local") ||
		host.endsWith(".internal") ||
		host.endsWith(".lan") ||
		host === "metadata" ||
		host === "metadata.google.internal"
	);
}
/**
 * Validate one configured base URL. HTTPS is required whenever credentials
 * travel on the paid tier; anonymous MCP may use public HTTP for compatibility,
 * but still rejects redirects and every private destination.
 */
function isUsableEndpoint(value: unknown, options: { requireHttps?: boolean } = {}): value is string {
	if (typeof value !== "string" || !URL.canParse(value)) return false;
	const url = new URL(value);
	if (url.username.length > 0 || url.password.length > 0) return false;
	if (url.search.length > 0 || url.hash.length > 0) return false;
	if (url.protocol !== "https:" && (url.protocol !== "http:" || options.requireHttps === true)) return false;
	const hostname = normalizeHostname(url.hostname);
	if (hostname.length === 0) return false;
	return !isPrivateAddress(hostname) && !isPrivateHostname(hostname);
}
/** Throw a stable configuration error at the transport boundary. */
async function assertEndpoint(
	value: string,
	providerName: string,
	options: { requireHttps?: boolean; resolve?: EndpointResolver; signal?: AbortSignal } = {},
): Promise<PinnedEndpoint> {
	throwIfSearchAborted(options.signal);
	if (!isUsableEndpoint(value, options))
		throw new WebError(`${providerName} endpoint must be a public HTTP(S) endpoint`, "WEB_PROVIDER_ERROR");
	const url = normalizeEndpointUrl(value);
	const hostname = normalizeHostname(new URL(url).hostname);
	const literalFamily = isIP(hostname);
	if (literalFamily === 4 || literalFamily === 6) return { url, hostname, address: hostname, family: literalFamily };
	if (options.resolve === undefined)
		throw new WebError(`${providerName} endpoint DNS lookup failed`, "WEB_PROVIDER_ERROR");
	let addresses: readonly string[];
	try {
		addresses = await abortable(Promise.resolve(options.resolve(hostname, options.signal)), options.signal);
	} catch (error) {
		if (options.signal?.aborted === true || (error instanceof WebError && error.code === "WEB_ABORTED"))
			throw searchAborted(options.signal, error);
		throw new WebError(`${providerName} endpoint DNS lookup failed`, "WEB_PROVIDER_ERROR", { cause: error });
	}
	throwIfSearchAborted(options.signal);
	if (
		addresses.length === 0 ||
		addresses.some((address) => {
			const normalized = normalizeHostname(address);
			return isPrivateAddress(normalized) || isPrivateHostname(normalized);
		})
	)
		throw new WebError(`${providerName} endpoint resolves to a private address`, "WEB_PROVIDER_ERROR");
	const address = addresses.map(normalizeHostname).find((candidate) => isIP(candidate) === 4 || isIP(candidate) === 6);
	if (address === undefined)
		throw new WebError(`${providerName} endpoint DNS lookup returned no public address`, "WEB_PROVIDER_ERROR");
	const family = isIP(address);
	return { url, hostname, address, family: family as 4 | 6 };
}
async function resolveHostname(hostname: string): Promise<readonly string[]> {
	const records = await lookup(hostname, { all: true, verbatim: true });
	return records.map((record) => record.address);
}
function endpointResolverFor(
	opts: Pick<ResolvedOptions, "endpointResolver">,
	value: string,
): EndpointResolver | undefined {
	void value;
	return opts.endpointResolver ?? resolveHostname;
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
		const copy: JsonObject = {};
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
/** True for result limits that can be sent to the APIs. */
function isPositiveInteger(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) > 0;
}
/** True when the value names a supported Exa `type` parameter. */
function isSearchType(value: unknown): value is "auto" | "neural" | "keyword" {
	return value === "auto" || value === "neural" || value === "keyword";
}
/** True when the value names a supported Parallel mode. */
function isParallelMode(value: unknown): value is "turbo" | "fast" | "basic" | "advanced" {
	return value === "turbo" || value === "fast" || value === "basic" || value === "advanced";
}
/** Clamp one search's result count into [min, max]. */
function clampRange(value: unknown, fallback: number, min: number, max: number): number {
	if (!isPositiveInteger(value)) return fallback;
	return Math.min(Math.max(value, min), max);
}
/**
 * Flag a provider error as a server-side rejection eligible for chain degradation.
 *
 * When a status is supplied it is CLASSIFIED here rather than trusted from the
 * caller: a client error (400/404/422) must stay terminal no matter which call
 * site raised it, otherwise the anonymous-MCP paths would silently switch
 * providers on a request the README promises never degrades. Callers with no
 * status to offer (a JSON-RPC `error` object) mark unconditionally, which is the
 * documented behaviour for an unclassifiable server-side rejection.
 */
function markDegradable(error: WebError, status?: number): DegradableWebError {
	const degraded = error as DegradableWebError;
	if (status !== void 0 && Number.isInteger(status)) {
		if (!isDegradableStatus(status)) return degraded;
		degraded.degradedStatus = status;
	}
	degraded._degradable = true;
	return degraded;
}
/**
 * True for the error this plugin raises when ONE source ran past
 * `sourceTimeoutSeconds` and was abandoned.
 *
 * A timeout is deliberately NOT a caller cancellation, even though both surface
 * as `WEB_ABORTED`: the caller's abort means "stop the whole search", while a
 * source timing out means "this one attempt is hopeless, try the next". Keeping
 * them apart is what lets the chain degrade on a hung tier without letting a
 * cancelled search continue in the background.
 */
function isSourceTimeout(error: unknown): error is DegradableWebError {
	return error instanceof WebError && (error as DegradableWebError).timedOut === true;
}
/** Render a millisecond span the way the timeout message reports it. */
function formatSpan(ms: number): string {
	return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}
/** HTTP statuses that signal a server-side rejection the chain may degrade from. */
function isDegradableStatus(status: number): boolean {
	return status === 401 || status === 402 || status === 403 || status === 429 || status >= 500;
}
function boundedErrorMessage(value: unknown): string {
	const text = typeof value === "string" ? value : String(value);
	return text.length > MAX_ERROR_CHARACTERS ? `${text.slice(0, MAX_ERROR_CHARACTERS)}…` : text;
}
function boundedText(value: unknown, max: number): string | undefined {
	if (typeof value !== "string" || value.length === 0) return undefined;
	return value.slice(0, max);
}
function isSafeSourceUrl(value: unknown): value is string {
	if (typeof value !== "string" || value.length === 0 || !URL.canParse(value)) return false;
	const url = new URL(value);
	return (
		(url.protocol === "http:" || url.protocol === "https:") && url.username.length === 0 && url.password.length === 0
	);
}
/** Read an upstream body with a byte ceiling before parsing untrusted text. */
async function readResponseText(
	response: Response,
	signal: AbortSignal | undefined,
	providerName: string,
): Promise<string> {
	const body = response.body;
	if (body != null && typeof body.getReader === "function") {
		const reader = body.getReader();
		const chunks: Uint8Array[] = [];
		let total = 0;
		const onAbort = () => {
			void reader.cancel(signal?.reason).catch(() => {});
		};
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			while (true) {
				throwIfSearchAborted(signal);
				const next = await reader.read();
				throwIfSearchAborted(signal);
				if (next.done) break;
				const chunk = next.value instanceof Uint8Array ? next.value : new Uint8Array(next.value);
				total += chunk.byteLength;
				if (total > MAX_RESPONSE_BYTES)
					throw new WebError(`${providerName} response body exceeds ${MAX_RESPONSE_BYTES} bytes`, "WEB_PROVIDER_ERROR");
				chunks.push(chunk);
			}
		} catch (error) {
			try {
				await reader.cancel(error);
			} catch {
				// The stream may already be closed after an upstream failure.
			}
			throw error;
		} finally {
			signal?.removeEventListener("abort", onAbort);
			try {
				reader.releaseLock();
			} catch {
				// The reader may already be released by a non-standard Response shim.
			}
		}
		const merged = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			merged.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return new TextDecoder().decode(merged);
	}
	if (typeof response.text !== "function")
		throw new WebError(`${providerName} response has no readable body`, "WEB_PROVIDER_ERROR");
	const text = await response.text();
	if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES)
		throw new WebError(`${providerName} response body exceeds ${MAX_RESPONSE_BYTES} bytes`, "WEB_PROVIDER_ERROR");
	return text;
}
async function readJsonResponse(
	response: Response,
	signal: AbortSignal | undefined,
	providerName: string,
): Promise<JsonObject> {
	if (response.body != null && typeof response.body.getReader === "function") {
		const text = await readResponseText(response, signal, providerName);
		try {
			return JSON.parse(text) as JsonObject;
		} catch (error) {
			throw new WebError(`${providerName} returned an unparseable JSON body`, "WEB_PROVIDER_ERROR", { cause: error });
		}
	}
	if (typeof response.json !== "function")
		throw new WebError(`${providerName} response has no JSON reader`, "WEB_PROVIDER_ERROR");
	const parsed = (await response.json()) as JsonObject;
	try {
		if (new TextEncoder().encode(JSON.stringify(parsed)).byteLength > MAX_RESPONSE_BYTES)
			throw new WebError(`${providerName} response body exceeds ${MAX_RESPONSE_BYTES} bytes`, "WEB_PROVIDER_ERROR");
	} catch (error) {
		if (error instanceof WebError) throw error;
		throw new WebError(`${providerName} returned an unrepresentable JSON body`, "WEB_PROVIDER_ERROR", { cause: error });
	}
	return parsed;
}
async function cancelResponseBody(response: Response): Promise<void> {
	try {
		await response.body?.cancel();
	} catch {
		// Best-effort cleanup; the original provider failure is more useful.
	}
}
/**
 * Collect the JSON-RPC response object from an MCP streamable-HTTP body.
 * Exa frames its answers as SSE `data:` lines; Parallel answers a plain JSON
 * body. Both shapes are accepted: a body whose first non-blank character is
 * `{` parses as one JSON-RPC message, anything else scans for `data:` frames.
 * @param response - the fetch Response of one MCP exchange.
 * @param signal - abort signal for the surrounding search.
 * @returns the parsed JSON-RPC message, or undefined when none carried a result.
 */
async function mcpSseData(
	response: Response,
	signal: AbortSignal | undefined,
	providerName: string,
): Promise<McpMessage | undefined> {
	let text;
	try {
		text = await readResponseText(response, signal, providerName);
	} catch (error) {
		if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
		throw new WebError(
			`${providerName} anonymous MCP read failed: ${boundedErrorMessage(error)}`,
			"WEB_PROVIDER_ERROR",
			{
				cause: error,
			},
		);
	}
	const trimmed = text.trim();
	if (trimmed.startsWith("{")) {
		let parsed: McpMessage;
		try {
			parsed = JSON.parse(trimmed) as McpMessage;
		} catch (error) {
			throw new WebError(`${providerName} anonymous MCP returned an unparseable payload`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
		}
		if (parsed != null && typeof parsed === "object" && (parsed.result !== void 0 || parsed.error !== void 0))
			return parsed;
		return void 0;
	}
	for (const line of text.split(/\r?\n/u)) {
		if (!line.startsWith("data:")) continue;
		const payload = line.slice(5).trim();
		if (payload.length === 0) continue;
		let parsed: McpMessage;
		try {
			parsed = JSON.parse(payload) as McpMessage;
		} catch (error) {
			throw new WebError(`${providerName} anonymous MCP returned an unparseable payload`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
		}
		if (parsed != null && typeof parsed === "object" && (parsed.result !== void 0 || parsed.error !== void 0))
			return parsed;
	}
	return void 0;
}
/** Extract the human-readable message from an MCP error object, if any. */
function mcpErrorMessage(parsed: McpMessage | undefined): string | undefined {
	if (parsed == null) return void 0;
	const error = parsed.error;
	if (error == null) return void 0;
	if (typeof error === "string" && error.length > 0) return boundedErrorMessage(error);
	const errorRecord = error as { message?: unknown };
	if (typeof errorRecord.message === "string" && errorRecord.message.length > 0)
		return boundedErrorMessage(errorRecord.message);
	return void 0;
}
/** Extract text content from an MCP result for diagnostics and payload parsing. */
function mcpContentText(parsed: McpMessage | undefined): string {
	const content = parsed?.result?.content;
	if (!Array.isArray(content)) return "";
	return content
		.filter(
			(entry): entry is McpContentEntry =>
				entry != null && typeof entry === "object" && entry.type === "text" && typeof entry.text === "string",
		)
		.map((entry) => entry.text as string)
		.join("\n")
		.trim();
}
function mapDeepSeekResponse(response: DeepSeekResponse): WebSearchResult {
	const blocks = Array.isArray(response.content) ? response.content : [];
	const snippets = new Map<string, string>();
	for (const block of blocks) {
		if (block.type !== "text" || !Array.isArray(block.citations)) continue;
		for (const citation of block.citations) {
			if (
				typeof citation.url === "string" &&
				citation.url.length > 0 &&
				citation.url.length <= MAX_SOURCE_URL_CHARACTERS &&
				typeof citation.cited_text === "string" &&
				citation.cited_text.length > 0 &&
				!snippets.has(citation.url)
			)
				snippets.set(citation.url, citation.cited_text.slice(0, SNIPPET_MAX_CHARACTERS));
		}
	}
	const resultBlocks = blocks.filter((block) => block.type === "web_search_tool_result");
	if (resultBlocks.length === 0)
		throw new WebError(
			"DeepSeek returned no web_search_tool_result blocks; the request may not have triggered native web search",
			"WEB_PROVIDER_ERROR",
		);
	const seen = new Set<string>();
	const sources: WebSearchSource[] = [];
	for (const block of resultBlocks) {
		if (!Array.isArray(block.content)) continue;
		for (const item of block.content) {
			if (
				item.type !== "web_search_result" ||
				!isSafeSourceUrl(item.url) ||
				item.url.length > MAX_SOURCE_URL_CHARACTERS ||
				seen.has(item.url)
			)
				continue;
			seen.add(item.url);
			const snippet = boundedText(item.snippet, SNIPPET_MAX_CHARACTERS) ?? snippets.get(item.url);
			sources.push({
				url: item.url,
				...(boundedText(item.title, MAX_TITLE_CHARACTERS) !== undefined
					? { title: boundedText(item.title, MAX_TITLE_CHARACTERS) }
					: {}),
				...(snippet !== undefined && snippet.length > 0 ? { snippet } : {}),
				...(boundedText(item.page_age, MAX_PUBLISHED_AT_CHARACTERS) !== undefined
					? { publishedAt: boundedText(item.page_age, MAX_PUBLISHED_AT_CHARACTERS) }
					: {}),
			});
		}
	}
	return { sources, truncated: false };
}
/** Throw the provider's stable cancellation error while retaining the caller's reason. */
function searchAborted(signal: AbortSignal | undefined, fallback?: unknown): WebError {
	return new WebError("web search aborted", "WEB_ABORTED", {
		cause: signal?.aborted === true ? signal.reason : fallback,
	});
}
/** Race a same-process asynchronous preflight against caller cancellation. */
function abortable<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === void 0) return operation;
	if (signal.aborted) {
		// The operation is already in flight and nobody will await it now; a late
		// rejection must not surface as an unhandled rejection.
		Promise.resolve(operation).catch(() => {});
		return Promise.reject(searchAborted(signal));
	}
	return new Promise((resolve, reject) => {
		let settled = false;
		const onAbort = () => {
			settled = true;
			// Same reason: the abort wins, so the abandoned operation's eventual
			// rejection has no consumer — swallow it rather than crashing the host.
			Promise.resolve(operation).catch(() => {});
			reject(searchAborted(signal));
		};
		signal.addEventListener("abort", onAbort, { once: true });
		operation.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				if (!settled) resolve(value);
			},
			(error) => {
				signal.removeEventListener("abort", onAbort);
				if (!settled) reject(error);
			},
		);
	});
}
/** Throw the provider's stable cancellation error when the caller already aborted. */
function throwIfSearchAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) throw searchAborted(signal);
}
/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error: unknown): boolean {
	return typeof DOMException === "function" && error instanceof DOMException && error.name === "AbortError";
}
/** Combine every provider's terminal failure into one surfaced error. */
function combinedFailure(errors: readonly unknown[], prefix: string): WebError {
	const joined = errors
		.map((error) => (error as { message?: unknown } | null | undefined)?.message ?? String(error))
		.join("; ");
	return new WebError(`${prefix} (${joined})`, "WEB_PROVIDER_ERROR", { cause: errors.at(-1) });
}
/**
 * Combine every timed-out source into one surfaced error.
 *
 * Kept at `WEB_ABORTED` because the search still failed for the same reason a
 * cancellation does — nothing was wrong with the request — and kept `timedOut`
 * so an enclosing chain may still degrade from it.
 */
function combinedTimeouts(errors: readonly DegradableWebError[]): DegradableWebError {
	const joined = errors.map((error) => error?.message ?? String(error)).join("; ");
	const combined = new WebError(`web search failed on every concurrent source (${joined})`, "WEB_ABORTED", {
		cause: errors.at(-1),
	}) as DegradableWebError;
	combined.timedOut = true;
	return markDegradable(combined);
}
/** Distinct whole-search budget error; unlike a source timeout it never degrades. */
function searchBudgetExceeded(maxMs: number): WebError {
	const error = new WebError(
		`web search exceeded its total budget of ${formatSpan(maxMs)}`,
		"WEB_ABORTED",
	) as DegradableWebError;
	error.budgetExceeded = true;
	return error;
}
/** The MCP tool name Exa exposes for web search. */
const MCP_TOOL_WEB_SEARCH = "web_search_exa"; //#endregion
//#region lib/types/backends.js
/**
 * One backend's self-contained spec: REST request builder, response mapper,
 * error extractor, and the anonymous MCP handshake (initialize id + tool
 * arguments). The shared provider and the shared helpers consume it; the spec
 * owns nothing runtime.
 */
const EXA_SPEC: BackendSpec = {
	name: "exa",
	providerName: "Exa",
	mcpTool: MCP_TOOL_WEB_SEARCH,
	mcpArguments: (request, opts) => ({
		query: request.query,
		numResults: clampRange(request.maxResults, opts.numResults, 1, 10),
	}),
	mcpPayload: (text) => ({ sources: parseMcpResults(text), truncated: false }),
	mcpPostInitialize: false,
	buildRequest: (request, opts) => {
		const numResults = clampRange(request.maxResults, opts.numResults, 1, 10);
		const body: JsonObject = {
			query: request.query,
			numResults,
			contents: { text: { maxCharacters: REQUEST_SNIPPET_CHARACTERS } },
		};
		if (opts.searchType !== DEFAULT_SEARCH_TYPE) body.type = opts.searchType;
		return {
			method: "POST",
			url: `${opts.baseURL}/search`,
			keyHeader: "x-api-key",
			body,
			headers: { "content-type": "application/json", accept: "application/json" },
		};
	},
	mapResponse: (response) => mapExaRestResponse(response),
	errorMessage: exaErrorMessage,
};
const PARALLEL_SPEC: BackendSpec = {
	name: "parallel",
	providerName: "Parallel",
	mcpTool: "web_search",
	mcpArguments: (request, _opts, sessionId) => ({
		search_queries: [request.query],
		objective: request.query,
		session_id: sessionId,
	}),
	mcpPayload: (text) => {
		if (!text) return { sources: [], truncated: false };
		// A payload that is not the V1SearchResponse JSON is a contract error:
		// it surfaces as WEB_PROVIDER_ERROR and never degrades the chain.
		try {
			return mapParallelRestResponse(JSON.parse(text));
		} catch (error) {
			if (error instanceof WebError) throw error;
			throw new WebError(
				`Parallel anonymous MCP returned an unprocessable payload: ${String(error)}`,
				"WEB_PROVIDER_ERROR",
				{ cause: error },
			);
		}
	},
	mcpPostInitialize: true,
	buildRequest: (request, opts) => {
		const maxResults = clampRange(request.maxResults, opts.numResults, 1, 20);
		const body: JsonObject = {
			search_queries: [request.query],
			objective: request.query,
			mode: opts.mode,
			advanced_settings: {
				max_results: maxResults,
				excerpt_settings: { max_chars_per_result: REQUEST_SNIPPET_CHARACTERS },
			},
		};
		return {
			method: "POST",
			url: `${opts.baseURL}/v1/search`,
			keyHeader: "x-api-key",
			body,
			headers: { "content-type": "application/json", accept: "application/json" },
		};
	},
	mapResponse: (response) => mapParallelRestResponse(response),
	errorMessage: parallelErrorMessage,
};
function exaErrorMessage(parsed: JsonObject): string | undefined {
	if (parsed == null) return void 0;
	const error = parsed.error;
	if (typeof error === "string" && error.length > 0) return boundedErrorMessage(error);
	if (error != null && typeof error === "object") {
		if (typeof error.message === "string" && error.message.length > 0) return boundedErrorMessage(error.message);
		if (typeof error.type === "string" && error.type.length > 0) return boundedErrorMessage(error.type);
	}
	if (typeof parsed.message === "string" && parsed.message.length > 0) return boundedErrorMessage(parsed.message);
	return void 0;
}
function parallelErrorMessage(parsed: JsonObject): string | undefined {
	if (parsed == null) return void 0;
	const error = parsed.error;
	if (typeof error === "string" && error.length > 0) return boundedErrorMessage(error);
	if (error != null && typeof error === "object") {
		if (typeof error.message === "string" && error.message.length > 0) return boundedErrorMessage(error.message);
	}
	return void 0;
}
/** Map one Exa `/search` response to a normalized search result. */
function mapExaRestResponse(response: JsonObject): WebSearchResult {
	if (!Array.isArray(response.results)) throw new WebError("Exa returned no results[] array", "WEB_PROVIDER_ERROR");
	const seen = new Set();
	const sources = [];
	for (const item of response.results) {
		if (
			item == null ||
			typeof item !== "object" ||
			!isSafeSourceUrl(item.url) ||
			item.url.length > MAX_SOURCE_URL_CHARACTERS ||
			seen.has(item.url)
		)
			continue;
		seen.add(item.url);
		sources.push({
			url: item.url,
			...(boundedText(item.title, MAX_TITLE_CHARACTERS) !== undefined
				? { title: boundedText(item.title, MAX_TITLE_CHARACTERS) }
				: {}),
			...exaSnippetOf(item),
			...(boundedText(item.publishedDate, MAX_PUBLISHED_AT_CHARACTERS) !== undefined
				? { publishedAt: boundedText(item.publishedDate, MAX_PUBLISHED_AT_CHARACTERS) }
				: {}),
		});
	}
	return { sources, truncated: false };
}
function exaSnippetOf(item: JsonObject): { snippet?: string } {
	let snippet = "";
	if (typeof item.text === "string") snippet = item.text;
	else if (typeof item.summary === "string") snippet = item.summary;
	else if (Array.isArray(item.highlights))
		snippet = item.highlights.filter((part) => typeof part === "string").join(" … ");
	snippet = snippet.trim().slice(0, SNIPPET_MAX_CHARACTERS);
	return snippet.length > 0 ? { snippet } : {};
}
/**
 * Parse the `web_search_exa` text payload into normalized sources. The tool
 * emits one block per result starting on a `Title:` line — split on `Title:`
 * alone so markdown `---` separators inside a block must not break it.
 */
function parseMcpResults(text: string): WebSearchSource[] {
	const seen = new Set();
	const sources: WebSearchSource[] = [];
	const blocks: McpResultBlock[] = [];
	let block: McpResultBlock | null = null;
	for (const raw of text.split(/\r?\n/u)) {
		if (/^Title:\s*/u.test(raw)) {
			if (block !== null) blocks.push(block);
			block = {
				title: raw
					.replace(/^Title:\s*/u, "")
					.trim()
					.slice(0, MAX_TITLE_CHARACTERS),
			};
			continue;
		}
		if (block === null) continue;
		const urlMatch = /^URL:\s*(\S+)/u.exec(raw);
		if (urlMatch !== null) {
			if (urlMatch[1].length > MAX_SOURCE_URL_CHARACTERS || !isSafeSourceUrl(urlMatch[1])) {
				block = null;
				continue;
			}
			block.url = urlMatch[1];
			continue;
		}
		const pubMatch = /^Published:\s*(.+)$/u.exec(raw);
		if (pubMatch !== null) {
			const value = pubMatch[1].trim();
			if (value.length > 0 && value !== "N/A") block.publishedAt = value.slice(0, MAX_PUBLISHED_AT_CHARACTERS);
			continue;
		}
		if (/^Author:\s*/u.test(raw)) continue;
		if (/^Highlights:\s*$/u.test(raw)) {
			block.highlights = [];
			continue;
		}
		if (Array.isArray(block.highlights)) block.highlights.push(raw);
	}
	if (block !== null) blocks.push(block);
	for (const entry of blocks) {
		if (entry.url == null || entry.url.length > MAX_SOURCE_URL_CHARACTERS || seen.has(entry.url)) continue;
		seen.add(entry.url);
		const snippet = Array.isArray(entry.highlights)
			? entry.highlights.join("\n").trim().slice(0, SNIPPET_MAX_CHARACTERS)
			: "";
		sources.push({
			url: entry.url,
			...(boundedText(entry.title, MAX_TITLE_CHARACTERS) !== undefined
				? { title: boundedText(entry.title, MAX_TITLE_CHARACTERS) }
				: {}),
			...(snippet.length > 0 ? { snippet } : {}),
			...(boundedText(entry.publishedAt, MAX_PUBLISHED_AT_CHARACTERS) !== undefined
				? { publishedAt: boundedText(entry.publishedAt, MAX_PUBLISHED_AT_CHARACTERS) }
				: {}),
		});
	}
	return sources;
}
/** Map a Parallel V1SearchResponse (REST or parsed MCP JSON) to a normalized result. */
function mapParallelRestResponse(response: JsonObject): WebSearchResult {
	if (!Array.isArray(response.results))
		throw new WebError("Parallel returned no results[] array", "WEB_PROVIDER_ERROR");
	const seen = new Set();
	const sources = [];
	for (const item of response.results) {
		if (
			item == null ||
			typeof item !== "object" ||
			!isSafeSourceUrl(item.url) ||
			item.url.length > MAX_SOURCE_URL_CHARACTERS ||
			seen.has(item.url)
		)
			continue;
		seen.add(item.url);
		const snippets: string[] = Array.isArray(item.excerpts)
			? item.excerpts.filter((part: unknown): part is string => typeof part === "string")
			: [];
		const snippet = snippets.join(" … ").trim().slice(0, SNIPPET_MAX_CHARACTERS);
		sources.push({
			url: item.url,
			...(boundedText(item.title, MAX_TITLE_CHARACTERS) !== undefined
				? { title: boundedText(item.title, MAX_TITLE_CHARACTERS) }
				: {}),
			...(snippet.length > 0 ? { snippet } : {}),
			...(boundedText(item.publish_date, MAX_PUBLISHED_AT_CHARACTERS) !== undefined
				? { publishedAt: boundedText(item.publish_date, MAX_PUBLISHED_AT_CHARACTERS) }
				: {}),
		});
	}
	return { sources, truncated: false };
}
//#endregion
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
	keys: z.array(KeySchema).max(MAX_KEYS_PER_PROVIDER).default([]),
	keysStrategy: z.string().default("ordered"),
	numResults: z.number().step(1).min(1).max(20).default(DEFAULT_NUM_RESULTS),
	params: z.dict(z.any()).default({}),
});
const BUILTIN_PROVIDERS = [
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
const Config: ConfigSchema = z.object({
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
	providers: z.array(ProviderSchema).max(MAX_PROVIDER_COUNT).default(BUILTIN_PROVIDERS).volatile(),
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
const BACKEND_SPECS: Partial<Record<string, BackendSpec>> = { exa: EXA_SPEC, parallel: PARALLEL_SPEC };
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
		.slice(0, MAX_KEYS_PER_PROVIDER)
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
		params: cloneParams(entry.params) as Record<string, any>,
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
		const left = providers[index] as Record<string, any>;
		const right = BUILTIN_PROVIDERS[index] as Record<string, any>;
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
			? section.providers.slice(0, MAX_PROVIDER_COUNT)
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
	const ttlSeconds = isPositiveInteger(cache.ttlSeconds) ? cache.ttlSeconds : 60;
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
	/** One pinned undici Agent per upstream origin, closed with the plugin fiber. */
	private dispatchers = new Map<string, CachedDispatcher>();
	/** Abort controllers for attempts that must stop when the plugin unloads. */
	private activeControllers = new Set<AbortController>();
	private keyCooldownUntil = new Map<CooldownKey, number>();
	private providerCooldownUntil = new Map<string, number>();
	private transport: OwnedFetch;
	constructor(resolveOptions: () => ResolvedOptions, transport: OwnedFetch = defaultOwnedFetch) {
		this.resolveOptions = resolveOptions;
		this.transport = transport;
	}
	/** Return a TTL-bound Agent whose lookup can only return the preflight address. */
	private dispatcherFor(endpoint: PinnedEndpoint): Agent {
		const origin = new URL(endpoint.url).origin;
		const cached = this.dispatchers.get(origin);
		const now = Date.now();
		const ttl = Number.isInteger(this.dispatcherTtlMs) ? this.dispatcherTtlMs : DISPATCHER_TTL_MS;
		if (
			cached !== void 0 &&
			cached.expiresAt > now &&
			cached.endpoint.address === endpoint.address &&
			cached.endpoint.family === endpoint.family
		)
			return cached.dispatcher;
		if (cached !== void 0) {
			this.dispatchers.delete(origin);
			void cached.dispatcher.close().catch(() => {});
		}
		const lookupPinned = (
			_hostname: string,
			options: { all?: boolean },
			callback: (
				error: NodeJS.ErrnoException | null,
				address: string | Array<{ address: string; family: number }>,
				family?: number,
			) => void,
		): void => {
			if (options?.all === true) callback(null, [{ address: endpoint.address, family: endpoint.family }]);
			else callback(null, endpoint.address, endpoint.family);
		};
		const dispatcher = new Agent({
			connect: {
				lookup: lookupPinned,
				...(new URL(endpoint.url).protocol === "https:" ? { servername: endpoint.hostname } : {}),
			},
		});
		this.dispatchers.set(origin, { dispatcher, endpoint, expiresAt: now + Math.max(0, ttl) });
		return dispatcher;
	}
	/** Keep standard fetch/Response semantics while supplying only this request's dispatcher. */
	private pinnedFetch(endpoint: PinnedEndpoint, init: RequestInit, requestUrl = endpoint.url): Promise<Response> {
		const route = proxyRouteFor(new URL(requestUrl));
		// A proxied route is already owned by DSH's process-wide policy. Its
		// dispatcher resolves the proxy (and therefore trusts the proxy's DNS);
		// it must not be closed by this plugin. Direct routes use the endpoint-
		// pinned Agent above, so the upstream hostname is never resolved again.
		const dispatcher = route.proxied ? route.dispatcher : this.dispatcherFor(endpoint);
		return this.transport(requestUrl, { ...init, dispatcher });
	}
	/** Close all owned Agents when the plugin fiber unloads. */
	async close(): Promise<void> {
		for (const controller of this.activeControllers) controller.abort(new Error("web search provider disposed"));
		this.activeControllers.clear();
		const dispatchers = [...this.dispatchers.values()].map(({ dispatcher }) => dispatcher);
		this.dispatchers.clear();
		this.keyCooldownUntil.clear();
		this.providerCooldownUntil.clear();
		await Promise.allSettled(dispatchers.map((dispatcher) => dispatcher.close()));
	}
	/** Test-only override for dispatcher expiry; production uses DISPATCHER_TTL_MS. */
	dispatcherTtlMs: number | undefined = void 0;
	/** The enabled providers in execution order (defaultProvider first, array order after). */
	orderedProviders(opts: ResolvedOptions): ResolvedProvider[] {
		const now = Date.now();
		const enabled = opts.providers.filter((provider) => {
			if (provider.enabled !== true) return false;
			const until = this.providerCooldownUntil.get(provider.id) ?? 0;
			if (until <= now) {
				this.providerCooldownUntil.delete(provider.id);
				return true;
			}
			return false;
		});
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
		if (credentials !== void 0) return (await credentials.resolve(named as CredentialRef))?.value;
		const ambient = launchEnvironmentOf(ctx).get(named);
		return ambient !== void 0 && ambient.value.length > 0 ? ambient.value : void 0;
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
	/** Exclude keys already proven absent so a later provider can serve the search. */
	credentialUsableKeys(provider: ResolvedProvider): ResolvedKeyConfig[] {
		const now = Date.now();
		return this.strategyKeys(provider).filter((key) => {
			if (isValidApiKeyEnv(key.ref) && this.keyPresence.get(key.ref) === "no") return false;
			const until = this.keyCooldownUntil.get(this.cooldownKey(provider, key.ref)) ?? 0;
			if (until <= now) {
				this.keyCooldownUntil.delete(this.cooldownKey(provider, key.ref));
				return true;
			}
			return false;
		});
	}
	private markFailureCooldown(provider: ResolvedProvider, key: ResolvedKeyConfig | undefined, status: number): void {
		const now = Date.now();
		if (key !== undefined && (status === 401 || status === 403))
			this.keyCooldownUntil.set(this.cooldownKey(provider, key.ref), now + KEY_FAILURE_COOLDOWN_MS);
		if (status === 429 || status >= 500)
			this.providerCooldownUntil.set(provider.id, now + PROVIDER_FAILURE_COOLDOWN_MS);
	}
	private clearFailureCooldown(provider: ResolvedProvider, attempt: Attempt): void {
		if (attempt.key !== undefined) this.keyCooldownUntil.delete(this.cooldownKey(provider, attempt.key.ref));
		this.providerCooldownUntil.delete(provider.id);
	}
	private cooldownKey(provider: ResolvedProvider, ref: string): CooldownKey {
		return `${provider.id}\u0000${ref}`;
	}
	/**
	 * Build one provider's sequential attempt chain (ADR-0004 D2): the primary
	 * tier first (paid = each enabled key in strategy order; free = one
	 * anonymous attempt), then the switch-gated other tier. An unusable primary
	 * tier yields to the other tier when that one is enabled.
	 */
	buildChain(provider: ResolvedProvider): Attempt[] {
		const attempts: Attempt[] = [];
		const keys = this.credentialUsableKeys(provider);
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
				const key = this.credentialUsableKeys(provider)[0];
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
		if (this.primeInFlight !== void 0) await this.primeInFlight;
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
		const run = async (): Promise<void> => {
			await this.probeCredentials();
			if (this.reprimeRequested !== true) return;
			this.reprimeRequested = false;
			await run();
		};
		const pass = run().finally(() => {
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
						let timer: ReturnType<typeof setTimeout> | undefined;
						try {
							const timeout = new Promise<never>((_, reject) => {
								timer = setTimeout(
									() => reject(new Error(`credential probe timed out after ${CREDENTIAL_PROBE_TIMEOUT_MS}ms`)),
									CREDENTIAL_PROBE_TIMEOUT_MS,
								);
								if (typeof timer.unref === "function") timer.unref();
							});
							const resolved = await Promise.race([
								this.resolveCredentialWithLegacy(opts.ctx, key.ref, legacyRefOf(key.ref)),
								timeout,
							]);
							this.keyPresence.set(key.ref, resolved !== void 0 && resolved.length > 0 ? "yes" : "no");
						} catch {
							// keep unknown: an errored probe says nothing about presence
						} finally {
							if (timer !== undefined) clearTimeout(timer);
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
		if (this.primeInFlight !== void 0) await this.primeInFlight;
		if (!this.available()) await this.prime();
		if (
			request == null ||
			typeof request.query !== "string" ||
			request.query.trim().length === 0 ||
			request.query.length > MAX_QUERY_CHARACTERS
		)
			throw new WebError(
				`web search query must be a non-empty string of at most ${MAX_QUERY_CHARACTERS} characters`,
				"WEB_PROVIDER_ERROR",
			);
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
		result = capResult(result, request.maxResults);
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
		let attempts = 0;
		for (const provider of providers) {
			const chain = this.buildChain(provider);
			if (chain.length === 0) continue;
			let terminal: DegradableWebError | undefined;
			for (const attempt of chain) {
				if (attempts >= MAX_SEQUENTIAL_ATTEMPTS) {
					const error = new WebError(
						`web search stopped after ${MAX_SEQUENTIAL_ATTEMPTS} fallback attempts`,
						"WEB_PROVIDER_ERROR",
					) as DegradableWebError;
					failures.push(error);
					throw combinedFailure(failures, "web search exceeded its fallback attempt limit");
				}
				attempts += 1;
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
			const finish = (fn: (value?: any) => void, value: any): void => {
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
				const failures = settled
					.filter((entry): entry is { ok: false; error: DegradableWebError } => entry?.ok === false)
					.map((entry) => entry.error);
				if (signal?.aborted === true) {
					// A cancelled search that already collected results still serves them
					// (ADR-0009 D4); the abort surfaces only when nothing came back.
					if (hasSuccess) {
						truncation.partial = true;
						return finish(resolve, mergeNow(true));
					}
					return finish(reject, searchAborted(signal));
				}
				if (hasSuccess) {
					if (failures.length > 0) truncation.partial = true;
					return finish(resolve, mergeNow(truncation.partial));
				}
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
		this.activeControllers.add(controller);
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
		const work =
			attempt.tier === "free"
				? this.searchAnonymous(opts, provider, request, composed)
				: provider.isDeepSeek === true
					? this.searchDeepseek(opts, provider, attempt.key, request, composed)
					: this.searchPaidRest(opts, provider, attempt.key, request, composed);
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
			const result = (await Promise.race([work, ceiling, callerAbort, budgetAbort, cancelAbort])) as WebSearchResult;
			this.clearFailureCooldown(provider, attempt);
			return result;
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
			this.activeControllers.delete(controller);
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
			throw new WebError(
				`web search credential resolution failed: ${boundedErrorMessage(error)}`,
				"WEB_PROVIDER_ERROR",
				{
					cause: error,
				},
			);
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
		const endpoint = await abortable(
			assertEndpoint(provider.paid.baseURL, spec.providerName, {
				requireHttps: true,
				resolve: endpointResolverFor(opts, provider.paid.baseURL),
				signal,
			}),
			signal,
		);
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
			throw new WebError(
				`${spec.providerName} search request failed: ${boundedErrorMessage(error)}`,
				"WEB_PROVIDER_ERROR",
				{
					cause: error,
				},
			);
		}
		if (!response.ok) {
			let message = `${spec.providerName} API error (HTTP ${response.status})`;
			try {
				const detail = spec.errorMessage(await readJsonResponse(response, signal, spec.providerName));
				if (detail !== void 0 && detail.length > 0) message = detail;
			} catch (error: unknown) {
				if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
				await cancelResponseBody(response);
			}
			const error = new WebError(message, "WEB_PROVIDER_ERROR");
			if (isDegradableStatus(response.status)) {
				this.markFailureCooldown(provider, key, response.status);
				markDegradable(error, response.status);
			}
			throw error;
		}
		try {
			return spec.mapResponse(await readJsonResponse(response, signal, spec.providerName));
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
		const endpoint = await abortable(
			assertEndpoint(provider.free.baseURL, spec.providerName, {
				resolve: endpointResolverFor(opts, provider.free.baseURL),
				signal,
			}),
			signal,
		);
		const headers = {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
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
				`${spec.providerName} anonymous MCP initialize failed: ${boundedErrorMessage(error)}`,
				"WEB_PROVIDER_ERROR",
				{ cause: error },
			);
		}
		if (!response.ok) {
			await cancelResponseBody(response);
			if (isDegradableStatus(response.status)) this.markFailureCooldown(provider, undefined, response.status);
			throw markDegradable(
				new WebError(
					`${spec.providerName} anonymous MCP initialize failed (HTTP ${response.status})`,
					"WEB_PROVIDER_ERROR",
				),
				response.status,
			);
		}
		const initResult = await mcpSseData(response, signal, spec.providerName);
		if (initResult == null || initResult.error !== void 0) {
			this.markFailureCooldown(provider, undefined, 503);
			throw markDegradable(
				new WebError(
					`${spec.providerName} anonymous MCP initialize failed: ${boundedErrorMessage(mcpErrorMessage(initResult) ?? "no result")}`,
					"WEB_PROVIDER_ERROR",
				),
			);
		}
		const session = response.headers.get("mcp-session-id");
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
				if (typeof notificationResponse.text === "function")
					await readResponseText(notificationResponse, signal, spec.providerName);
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
			throw new WebError(
				`${spec.providerName} anonymous MCP search failed: ${boundedErrorMessage(error)}`,
				"WEB_PROVIDER_ERROR",
				{
					cause: error,
				},
			);
		}
		if (!toolResponse.ok) {
			await cancelResponseBody(toolResponse);
			if (isDegradableStatus(toolResponse.status)) this.markFailureCooldown(provider, undefined, toolResponse.status);
			throw markDegradable(
				new WebError(
					`${spec.providerName} anonymous MCP search failed (HTTP ${toolResponse.status})`,
					"WEB_PROVIDER_ERROR",
				),
				toolResponse.status,
			);
		}
		const toolResult = await mcpSseData(toolResponse, signal, spec.providerName);
		if (toolResult == null || toolResult.error !== void 0) {
			this.markFailureCooldown(provider, undefined, 503);
			throw markDegradable(
				new WebError(
					`${spec.providerName} anonymous MCP search failed: ${boundedErrorMessage(mcpErrorMessage(toolResult) ?? "no result")}`,
					"WEB_PROVIDER_ERROR",
				),
			);
		}
		const text = mcpContentText(toolResult);
		if (toolResult.result?.isError === true) {
			this.markFailureCooldown(provider, undefined, 503);
			throw markDegradable(
				new WebError(
					`${spec.providerName} anonymous MCP search failed: ${boundedErrorMessage(text.length > 0 ? text : "tool returned an error")}`,
					"WEB_PROVIDER_ERROR",
				),
			);
		}
		return spec.mcpPayload(text);
	}
	/** Paid DeepSeek Messages search through the plugin-owned pinned transport. */
	async searchDeepseek(
		opts: ResolvedOptions,
		provider: ResolvedProvider,
		key: ResolvedKeyConfig,
		request: WebSearchRequest,
		signal: AbortSignal | undefined,
	): Promise<WebSearchResult> {
		const endpoint = await abortable(
			assertEndpoint(provider.paid.baseURL, provider.name, {
				requireHttps: true,
				resolve: endpointResolverFor(opts, provider.paid.baseURL),
				signal,
			}),
			signal,
		);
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
			if (!response.ok) {
				let message = `DeepSeek API error (HTTP ${response.status})`;
				try {
					const parsed = await readJsonResponse(response, signal, provider.name);
					const detail =
						typeof parsed.error === "string"
							? boundedErrorMessage(parsed.error)
							: parsed.error != null && typeof parsed.error === "object" && typeof parsed.error.message === "string"
								? boundedErrorMessage(parsed.error.message)
								: typeof parsed.message === "string"
									? boundedErrorMessage(parsed.message)
									: undefined;
					if (detail !== undefined && detail.length > 0) message += `: ${detail}`;
				} catch (error: unknown) {
					if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
				}
				const error = new WebError(message, "WEB_PROVIDER_ERROR");
				if (isDegradableStatus(response.status)) {
					this.markFailureCooldown(provider, key, response.status);
					markDegradable(error, response.status);
				}
				throw error;
			}
			return mapDeepSeekResponse((await readJsonResponse(response, signal, provider.name)) as DeepSeekResponse);
		} catch (error: unknown) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			if (error instanceof WebError) throw error;
			throw new WebError(`DeepSeek search request failed: ${boundedErrorMessage(error)}`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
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
	cacheFingerprint(opts, request) {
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
	cachePut(key, result, ttlSeconds, generation = this.cacheGeneration) {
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
	cacheHit(key) {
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
		this.keyCooldownUntil.clear();
		this.providerCooldownUntil.clear();
	}
}
/** The legacy reference a UM_WS_ reference migrates from (only the two defaults). */
function legacyRefOf(ref) {
	for (const [legacy, umws] of UM_WS_MIGRATION_PAIRS) if (ref === umws) return legacy;
	return void 0;
}
/**
 * Detach one search result from its caller so a cached hit cannot be poisoned.
 *
 * The result shape is fixed and shallow (`{ content?, sources[], truncated }`
 * with flat source objects), so a hand-written copy replaces the JSON
 * round-trip — measured 0.29 µs vs 8.4 µs for a 10-source result (ADR-0010 D3).
 * Every mapper spreads optional fields conditionally, so `undefined` never
 * appears as an own property and the two copies are equivalent; the copy is
 * still field-by-field rather than a JSON boundary so a future field cannot be
 * silently dropped.
 */
function cloneResult(result: WebSearchResult): WebSearchResult {
	if (result == null || typeof result !== "object") return result;
	const sourceResult = result as Partial<WebSearchResult>;
	const copy: { content?: string; sources: WebSearchSource[]; truncated: boolean } = { sources: [], truncated: false };
	if (sourceResult.content !== void 0) copy.content = sourceResult.content;
	copy.sources = (Array.isArray(sourceResult.sources) ? sourceResult.sources : []).map((source) =>
		source != null && typeof source === "object" ? { ...source } : source,
	);
	copy.truncated = sourceResult.truncated === true;
	return copy;
}
/**
 * The cache-relevant projection of a provider's free-form `params` dictionary
 * (ADR-0009 D7): only scalars, in sorted key order, so the fingerprint is
 * stable across insert order and immune to oversized foreign values.
 */
function paramsFingerprint(params) {
	if (params == null || typeof params !== "object") return "";
	const entries = [];
	for (const name of Object.keys(params).sort()) {
		const value = params[name];
		// A nested object or array cannot reach a request builder (every builder
		// reads named scalars), so it must not reset the cache either.
		if (value === null || typeof value === "object") continue;
		entries.push([name, value]);
	}
	return entries;
}
/** Deduplicate by URL across every success, in source order, capped at maxResults. */
function mergeSources(groups, maxResults) {
	const seen = new Set();
	const sources = [];
	for (const group of groups) {
		for (const source of group.sources ?? []) {
			if (source == null || typeof source.url !== "string" || source.url.length === 0 || seen.has(source.url)) continue;
			seen.add(source.url);
			sources.push(source);
		}
	}
	const cap = isPositiveInteger(maxResults) ? maxResults : void 0;
	if (cap !== void 0 && sources.length > cap) return { sources: sources.slice(0, cap), truncated: true };
	return { sources, truncated: false };
}
function capResult(result: WebSearchResult, maxResults: unknown): WebSearchResult {
	if (!isPositiveInteger(maxResults) || result.sources.length <= maxResults) return result;
	return { ...result, sources: result.sources.slice(0, maxResults), truncated: true };
}
//#endregion
//#endregion
//#region lib/types/credentials-migration.js
/**
 * One-time copy migration (ADR-0004 D4): when the legacy default reference
 * resolves and its UM_WS_ counterpart is empty, copy the value over. The
 * legacy reference is NEVER deleted — it may be a shared environment variable
 * owned by other tooling, and deleting it would be collateral damage.
 */
async function migrateUmwsCredentials(ctx) {
	const credentials = ctx.get("credentials");
	if (credentials === void 0) return;
	for (const [legacyRef, umwsRef] of UM_WS_MIGRATION_PAIRS) {
		try {
			const legacy = await credentials.resolve(credentialRef(legacyRef));
			if (legacy === void 0 || legacy.value.length === 0) continue;
			const modern = await credentials.resolve(credentialRef(umwsRef));
			if (modern !== void 0 && modern.value.length > 0) continue;
			await credentials.set(credentialRef(umwsRef), legacy.value);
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
/**
 * Read one operation's authoritative section from the live Config. Volatile
 * fields are references the Loader re-points in place on every save, so an
 * operation always sees the current values; the pre-0.6.0 flat keys are NOT
 * part of the schema, are never refreshed by `loader/volatile-update`, and are
 * therefore read straight off the resolved config for the zero-storage
 * migration (ADR-0004 D3).
 */
function liveSection(config) {
	const section = {
		enabled: config.enabled.get(),
		defaultProvider: config.defaultProvider.get(),
		concurrency: config.concurrency.get(),
		cache: config.cache.get(),
		sourceTimeoutSeconds: config.sourceTimeoutSeconds?.get?.() ?? config.sourceTimeoutSeconds,
		searchBudgetMs: config.searchBudgetMs?.get?.() ?? config.searchBudgetMs,
		endpointResolver: config.endpointResolver,
		providers: config.providers.get(),
	};
	for (const key of LEGACY_KEYS) {
		const value = config[key];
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
function readConfigContext(self, args) {
	if (self != null && typeof self === "object" && (self.runtime !== void 0 || self.entry !== void 0)) return self;
	const first = args[0];
	if (
		first != null &&
		typeof first === "object" &&
		!Array.isArray(first) &&
		(first.runtime !== void 0 || first.entry !== void 0)
	)
		return first;
	return void 0;
}
function apply(ctx, config) {
	const entry = config != null && typeof config === "object" ? config : {};
	// Fail loudly when the composed section passes the schema but breaks a
	// cross-field invariant (a hand-written patch row, say): the loader's init
	// resolution runs the schema only, and the pre-persist waterfall registered
	// below does not exist yet while this very entry is being resolved. An
	// invalid configuration fails the load; it is never silently repaired.
	validateConfig(liveSection(entry));
	const umbrella = new UmWebSearchProvider(() => resolveOptions(ctx, liveSection(entry)));
	const legacyAlias = {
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
		search(request, signal) {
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
	// Verified on cordis 4.0.5 and the pinned 4.3.0 baseline; current hosts may carry newer 4.3.x prereleases.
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
		function (...args) {
			const next = args.at(-1);
			if (typeof next !== "function") return void 0;
			const runtime = readConfigContext(this, args)?.runtime;
			if (runtime?.Config !== Config && runtime?.name !== name) return next();
			// `next()` yields the candidate in BOTH conventions (it is the innermost
			// `() => config`), so the listener never needs to know which argument
			// carried it; the schema result is what the invariants range over.
			const candidate = next();
			if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
			validateConfig(liveSection(Config(candidate)));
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
	ctx.on(
		"credentials/reference-updated",
		(ref) => {
			const changedRef = normalizeCredentialRef(ref);
			const opts = umbrella.resolveOptions();
			const participates = opts.providers.some((provider) =>
				provider.keys.some((key) => key.ref === changedRef || legacyRefOf(key.ref) === changedRef),
			);
			if (participates) {
				umbrella.invalidateCache();
				void umbrella.prime().catch(() => {});
			}
		},
		{ prepend: true },
	);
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
	BACKEND_SPECS,
	BUILTIN_PROVIDERS,
	Config,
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
	EXA_SPEC,
	LEGACY_EXA_API_KEY_ENV,
	LEGACY_PARALLEL_API_KEY_ENV,
	MCP_PROTOCOL_VERSION,
	MCP_TOOL_WEB_SEARCH,
	PARALLEL_SPEC,
	SEARCH_BASE_URL_ENV,
	UM_PROVIDER_ID,
	UM_WS_DEEPSEEK_API_KEY,
	UM_WS_EXA_API_KEY,
	UM_WS_PARALLEL_API_KEY,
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
