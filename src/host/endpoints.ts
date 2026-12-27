import { WebError } from "@deepseek-ai/dsh-web";
import { proxyRouteFor } from "@deepseek-ai/dsh-http-proxy";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import type { EndpointResolver, PinnedAddress, ResolvedOptions, PinnedEndpoint } from "./contracts.js";
import { abortable, throwIfSearchAborted } from "./errors.js";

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
/** Expand one textual IPv6 address to its unsigned 128-bit value. */
function ipv6ToBigInt(address: string): bigint | undefined {
	let text = normalizeHostname(address);
	if (!text.includes(":")) return undefined;
	if (text.includes(".")) {
		const colon = text.lastIndexOf(":");
		const octets = text
			.slice(colon + 1)
			.split(".")
			.map(Number);
		if (
			colon < 0 ||
			octets.length !== 4 ||
			octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
		)
			return undefined;
		text =
			text.slice(0, colon + 1) +
			`${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
	}
	const compressed = text.indexOf("::");
	if (compressed !== -1 && text.indexOf("::", compressed + 2) !== -1) return undefined;
	let groups: string[];
	if (compressed === -1) {
		groups = text.split(":");
		if (groups.length !== 8) return undefined;
	} else {
		const left = text.slice(0, compressed);
		const right = text.slice(compressed + 2);
		const leftGroups = left.length > 0 ? left.split(":") : [];
		const rightGroups = right.length > 0 ? right.split(":") : [];
		const missing = 8 - leftGroups.length - rightGroups.length;
		if (missing < 1) return undefined;
		groups = [...leftGroups, ...Array<string>(missing).fill("0"), ...rightGroups];
	}
	let value = 0n;
	for (const group of groups) {
		if (!/^[0-9a-f]{1,4}$/u.test(group)) return undefined;
		value = (value << 16n) | BigInt(parseInt(group, 16));
	}
	return value;
}
const IPV6_BLOCKED_PREFIXES: ReadonlyArray<readonly [bigint, bigint]> = (
	[
		// Fail closed on every non-global range that can reach the host or an embedded IPv4 destination.
		["::", 96],
		["::ffff:0:0", 96],
		["64:ff9b::", 96],
		["64:ff9b:1::", 48],
		["100::", 64],
		["2001::", 32],
		["2001:db8::", 32],
		["2002::", 16],
		["fc00::", 7],
		["fe80::", 10],
		["fec0::", 10],
		["ff00::", 8],
	] as const
).map(([prefix, bits]) => {
	const parsed = ipv6ToBigInt(prefix);
	if (parsed === undefined) throw new Error(`invalid built-in IPv6 prefix: ${prefix}`);
	const shift = BigInt(128 - bits);
	return [parsed >> shift, shift] as const;
});
function hasBlockedIPv6Prefix(address: string): boolean {
	const value = ipv6ToBigInt(address);
	if (value === undefined) return true;
	return IPV6_BLOCKED_PREFIXES.some(([network, shift]) => value >> shift === network);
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
	return hasBlockedIPv6Prefix(address);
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
	if (url.protocol !== "https:" && (url.protocol !== "http:" || options.requireHttps === true)) return false;
	if (url.username.length > 0 || url.password.length > 0 || url.search.length > 0 || url.hash.length > 0) return false;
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
	const routed = proxyRouteFor(new URL(url)).proxied;
	const literalFamily = isIP(hostname);
	if (literalFamily === 4 || literalFamily === 6)
		return {
			url,
			hostname,
			address: hostname,
			family: literalFamily,
			addresses: [{ address: hostname, family: literalFamily }],
			...(routed ? { skipDns: true } : {}),
		};
	if (routed) return { url, hostname, address: hostname, family: 4, skipDns: true };
	if (options.resolve === undefined)
		throw new WebError(`${providerName} endpoint DNS lookup failed`, "WEB_PROVIDER_ERROR");
	let addresses: readonly string[];
	try {
		addresses = await abortable(Promise.resolve(options.resolve(hostname)), options.signal);
	} catch (error) {
		if (options.signal?.aborted === true) throw error;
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
	const pinned: PinnedAddress[] = [];
	const seen = new Set<string>();
	for (const raw of addresses) {
		const address = normalizeHostname(raw);
		const family = isIP(address);
		if (family !== 4 && family !== 6) continue;
		const key = `${family}:${address}`;
		if (seen.has(key)) continue;
		seen.add(key);
		pinned.push({ address, family });
	}
	if (pinned.length === 0)
		throw new WebError(`${providerName} endpoint DNS lookup returned no public address`, "WEB_PROVIDER_ERROR");
	return { url, hostname, address: pinned[0].address, family: pinned[0].family, addresses: pinned };
}
async function resolveHostname(hostname: string): Promise<readonly string[]> {
	const records = await lookup(hostname, { all: true, verbatim: true });
	return records.map((record) => record.address);
}
function endpointResolverFor(opts: Pick<ResolvedOptions, "endpointResolver">): EndpointResolver | undefined {
	return opts.endpointResolver ?? resolveHostname;
}

export {
	normalizeBaseUrl,
	normalizeProviderId,
	normalizeCredentialRef,
	normalizeHostname,
	normalizeEndpointUrl,
	isPrivateAddress,
	isPrivateHostname,
	isUsableEndpoint,
	assertEndpoint,
	resolveHostname,
	endpointResolverFor,
};
