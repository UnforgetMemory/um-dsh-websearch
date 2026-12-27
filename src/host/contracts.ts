import type { Context } from "@deepseek-ai/cordis";
import type { WebError, WebSearchRequest, WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";
import type { Agent, Dispatcher } from "undici";

/** JSON-like values accepted from provider APIs and hand-edited settings. */
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue | undefined };
type JsonObject = Record<string, unknown>;
/** DNS lookup used by the endpoint policy; injectable so tests never touch the network. */
type EndpointResolver = (hostname: string) => readonly string[] | Promise<readonly string[]>;
interface PinnedAddress {
	address: string;
	family: 4 | 6;
}
/** One endpoint whose hostname was preflighted and whose address is pinned. */
interface PinnedEndpoint {
	url: string;
	hostname: string;
	address: string;
	family: 4 | 6;
	addresses?: readonly PinnedAddress[];
	skipDns?: boolean;
}
interface CachedDispatcher {
	dispatcher: Agent;
	endpoint: PinnedEndpoint;
}
type OwnedFetch = (input: string, init: RequestInit & { dispatcher?: Dispatcher }) => Promise<Response>;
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
	[key: string]: unknown;
}

/** The live, flattened view consumed by the strategy resolver. */
interface LiveSection {
	enabled?: boolean;
	defaultProvider?: string;
	preferred?: string;
	baseURL?: string;
	mcpBaseURL?: string;
	parallelBaseURL?: string;
	parallelMcpBaseURL?: string;
	concurrency?: number;
	cache?: { enabled?: boolean; ttlSeconds?: number };
	sourceTimeoutSeconds?: number;
	searchBudgetMs?: number;
	endpointResolver?: EndpointResolver;
	providers?: ProviderConfig[];
	[key: string]: unknown;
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
	params: Record<string, JsonValue>;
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
interface BackendOptions extends Record<string, JsonValue | undefined> {
	baseURL?: string;
	numResults: number;
	searchType?: string;
	mode?: string;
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
	searchBudgetMs?: { get(): number } | number;
	endpointResolver?: EndpointResolver;
	providers?: { get(): ProviderConfig[] } | ProviderConfig[];
	[key: string]: unknown;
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

/** Narrow one dynamic value at a JSON/configuration boundary. */
function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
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

/** True for result limits that can be sent to the APIs. */
function isPositiveInteger(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) > 0;
}
/** Clamp one search's result count into [min, max]. */
function clampRange(value: unknown, fallback: number, min: number, max: number): number {
	if (!isPositiveInteger(value)) return fallback;
	return Math.min(Math.max(value, min), max);
}

export type {
	JsonValue,
	JsonObject,
	EndpointResolver,
	PinnedAddress,
	PinnedEndpoint,
	CachedDispatcher,
	OwnedFetch,
	KeyConfig,
	ResolvedKeyConfig,
	TransportConfig,
	ProviderConfig,
	LiveSection,
	ResolvedProvider,
	ResolvedOptions,
	DegradableWebError,
	BackendOptions,
	BackendSpec,
	McpMessage,
	McpResultBlock,
	ConfigEntry,
	Attempt,
	ConcurrentSource,
	TruncationState,
	SearchBudget,
	CacheEntry,
	SettledSource,
	ConfigRuntime,
	McpContentEntry,
	DeepSeekCitation,
	DeepSeekContentBlock,
	DeepSeekResponse,
};
export { isRecord, isPositiveInteger, clampRange };
