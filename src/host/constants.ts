/** Umbrella provider id this plugin registers under in `ctx.web`. */
const UM_PROVIDER_ID = "um-web-search";
/** Legacy provider id kept as a thin alias for `searchProvider: exa` deployments. */
const EXA_PROVIDER_ID = "exa";
/** Version string carried by the user-agent and the MCP client info. */
const VERSION = "0.11.0";
/** Attribution header sent on every request. Bump with the package version. */
const USER_AGENT = `um-dsh-websearch/${VERSION}`;
/** MCP protocol version this client speaks. */
const MCP_PROTOCOL_VERSION = "2025-06-18";
/** Cap on per-result text fetched back as the snippet source (request side). */
const REQUEST_SNIPPET_CHARACTERS = 700;
/** Cap on the locally retained snippet (both backends, both transports). */
const SNIPPET_MAX_CHARACTERS = 800;
/** Hard cap on one upstream response body so a hostile endpoint cannot exhaust memory. */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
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
/** The MCP tool name Exa exposes for web search. */
const MCP_TOOL_WEB_SEARCH = "web_search_exa";

export {
	UM_PROVIDER_ID,
	EXA_PROVIDER_ID,
	VERSION,
	USER_AGENT,
	MCP_PROTOCOL_VERSION,
	REQUEST_SNIPPET_CHARACTERS,
	SNIPPET_MAX_CHARACTERS,
	MAX_RESPONSE_BYTES,
	UM_WS_EXA_API_KEY,
	UM_WS_PARALLEL_API_KEY,
	UM_WS_DEEPSEEK_API_KEY,
	LEGACY_EXA_API_KEY_ENV,
	LEGACY_PARALLEL_API_KEY_ENV,
	UM_WS_MIGRATION_PAIRS,
	DEFAULT_EXA_API_KEY_ENV,
	DEFAULT_PARALLEL_API_KEY_ENV,
	DEFAULT_EXA_BASE_URL,
	DEFAULT_PARALLEL_BASE_URL,
	DEFAULT_EXA_MCP_BASE_URL,
	DEFAULT_PARALLEL_MCP_BASE_URL,
	DEFAULT_NUM_RESULTS,
	DEFAULT_PARALLEL_NUM_RESULTS,
	DEFAULT_SEARCH_TYPE,
	DEFAULT_PARALLEL_MODE,
	DEFAULT_PREFERRED,
	SEARCH_BASE_URL_ENV,
	DEFAULT_DEEPSEEK_BASE_URL,
	DEFAULT_DEEPSEEK_MODEL,
	DEFAULT_DEEPSEEK_MAX_USES,
	DEFAULT_DEEPSEEK_API_VERSION,
	DEFAULT_DEEPSEEK_MAX_TOKENS,
	CONCURRENT_SOFT_DEADLINE_MS,
	DEFAULT_SOURCE_TIMEOUT_SECONDS,
	DEFAULT_SEARCH_BUDGET_MS,
	MIN_SEARCH_BUDGET_MS,
	MAX_SEARCH_BUDGET_MS,
	MIN_SOURCE_TIMEOUT_SECONDS,
	MAX_SOURCE_TIMEOUT_SECONDS,
	softDeadlineOf,
	CACHE_MAX_ENTRIES,
	MCP_TOOL_WEB_SEARCH,
};
