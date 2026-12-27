import { WebError } from "@deepseek-ai/dsh-web";
import type { WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";
import { SNIPPET_MAX_CHARACTERS } from "../constants.js";
import type { DeepSeekResponse } from "../contracts.js";
import { isRecord } from "../contracts.js";
import { markDegradable } from "../errors.js";

const DEGRADABLE_TOOL_ERRORS: ReadonlySet<string> = new Set(["max_uses_exceeded", "too_many_requests", "unavailable"]);

function toolError(block: Record<string, unknown>): WebError {
	const code = typeof block.error_code === "string" && block.error_code.length > 0 ? block.error_code : "unknown_error";
	const message =
		typeof block.error_message === "string" && block.error_message.length > 0
			? block.error_message
			: typeof block.message === "string" && block.message.length > 0
				? block.message
				: undefined;
	const error = new WebError(
		`DeepSeek web search tool failed (${code})${message !== undefined ? `: ${message}` : ""}`,
		"WEB_PROVIDER_ERROR",
	);
	if (!DEGRADABLE_TOOL_ERRORS.has(code)) return error;
	return markDegradable(error, code === "unavailable" ? 503 : 429);
}

function mapDeepSeekResponse(response: DeepSeekResponse): WebSearchResult {
	if (!isRecord(response)) throw new WebError("DeepSeek returned an unprocessable response body", "WEB_PROVIDER_ERROR");
	const blocks: unknown[] = Array.isArray(response.content) ? response.content : [];
	const snippets = new Map<string, string>();
	for (const block of blocks) {
		if (!isRecord(block) || block.type !== "text" || !Array.isArray(block.citations)) continue;
		for (const citation of block.citations) {
			if (!isRecord(citation)) continue;
			if (
				typeof citation.url === "string" &&
				citation.url.length > 0 &&
				typeof citation.cited_text === "string" &&
				citation.cited_text.trim().length > 0 &&
				!snippets.has(citation.url)
			)
				snippets.set(citation.url, citation.cited_text.trim().slice(0, SNIPPET_MAX_CHARACTERS));
		}
	}
	const resultBlocks = blocks.filter((block) => isRecord(block) && block.type === "web_search_tool_result");
	if (resultBlocks.length === 0)
		throw new WebError(
			"DeepSeek returned no web_search_tool_result blocks; the request may not have triggered native web search",
			"WEB_PROVIDER_ERROR",
		);
	const seen = new Set<string>();
	const sources: WebSearchSource[] = [];
	for (const block of resultBlocks) {
		if (!isRecord(block)) continue;
		const content = block.content;
		if (!Array.isArray(content)) {
			if (isRecord(content)) throw toolError(content);
			throw new WebError("DeepSeek returned a malformed web_search_tool_result block", "WEB_PROVIDER_ERROR");
		}
		for (const item of content) {
			if (!isRecord(item)) continue;
			if (item.type === "web_search_tool_result_error") throw toolError(item);
			if (
				item.type !== "web_search_result" ||
				typeof item.url !== "string" ||
				item.url.length === 0 ||
				seen.has(item.url)
			)
				continue;
			seen.add(item.url);
			const candidate =
				typeof item.snippet === "string" && item.snippet.trim().length > 0 ? item.snippet : snippets.get(item.url);
			const snippet = typeof candidate === "string" ? candidate.trim().slice(0, SNIPPET_MAX_CHARACTERS) : "";
			sources.push({
				url: item.url,
				...(typeof item.title === "string" && item.title.length > 0 ? { title: item.title } : {}),
				...(snippet.length > 0 ? { snippet } : {}),
				...(typeof item.page_age === "string" && item.page_age.length > 0 ? { publishedAt: item.page_age } : {}),
			});
		}
	}
	return { sources, truncated: false };
}

export { mapDeepSeekResponse };
