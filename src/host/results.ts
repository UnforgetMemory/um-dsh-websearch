import type { WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";
import type { JsonValue } from "./contracts.js";
import { isPositiveInteger } from "./contracts.js";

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
function paramsFingerprint(params: Record<string, JsonValue>): Array<[string, string | number | boolean]> {
	if (params == null || typeof params !== "object") return [];
	const entries: Array<[string, string | number | boolean]> = [];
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
function mergeSources(groups: readonly WebSearchResult[], maxResults: number | undefined): WebSearchResult {
	const seen = new Set<string>();
	const sources: WebSearchSource[] = [];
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

export { cloneResult, paramsFingerprint, mergeSources };
