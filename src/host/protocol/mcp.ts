import { WebError } from "@deepseek-ai/dsh-web";
import type { McpContentEntry, McpMessage } from "../contracts.js";
import { isAbortError, searchAborted } from "../errors.js";
import { readResponseText } from "../transport.js";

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
		text = await readResponseText(response, providerName, signal);
	} catch (error) {
		if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
		if (error instanceof WebError) throw error;
		throw new WebError(`${providerName} anonymous MCP read failed: ${String(error)}`, "WEB_PROVIDER_ERROR", {
			cause: error,
		});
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
	if (typeof error === "string" && error.length > 0) return error;
	const errorRecord = error as { message?: unknown };
	if (typeof errorRecord.message === "string" && errorRecord.message.length > 0) return errorRecord.message;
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

export { mcpSseData, mcpErrorMessage, mcpContentText };
