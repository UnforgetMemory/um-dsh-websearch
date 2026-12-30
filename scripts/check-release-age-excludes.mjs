import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const MINUTE_MS = 60_000;
export const MAX_SAFE_RELEASE_AGE_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / MINUTE_MS);

export function parseMinimumAgeMinutes(text) {
	const match = /^minimumReleaseAge:\s*(\d+)\s*$/mu.exec(text);
	if (match === null) throw new Error("pnpm-workspace.yaml must declare minimumReleaseAge in minutes");
	const minutes = Number(match[1]);
	if (!Number.isSafeInteger(minutes) || minutes <= 0 || minutes > MAX_SAFE_RELEASE_AGE_MINUTES)
		throw new Error("minimumReleaseAge must be a positive safe integer in minutes");
	return minutes;
}

export function parseReleaseAgeExcludes(text) {
	const lines = text.split(/\r?\n/u);
	const markerIndex = lines.findIndex((line) => /^minimumReleaseAgeExclude:\s*$/u.test(line));
	if (markerIndex < 0) throw new Error("pnpm-workspace.yaml has no minimumReleaseAgeExclude list");
	const specs = [];
	for (let index = markerIndex + 1; index < lines.length; index += 1) {
		const line = lines[index];
		if (/^\s*(?:#.*)?$/u.test(line)) continue;
		const match = /^\s*-\s*(?:"([^"]+)"|'((?:[^']|'')+)')\s*(?:#.*)?$/u.exec(line);
		if (match !== null) {
			specs.push(match[1] ?? match[2].replace(/''/gu, "'"));
			continue;
		}
		if (/^\s*-/u.test(line)) throw new Error("Invalid minimumReleaseAgeExclude entry at line " + (index + 1));
		if (/^\S/u.test(line)) break;
		throw new Error("Invalid minimumReleaseAgeExclude entry at line " + (index + 1));
	}
	return specs;
}

function packageSectionFromLockfile(lockfile) {
	const packagesMatch = /^packages:\s*$/mu.exec(lockfile);
	if (packagesMatch === null) throw new Error("pnpm-lock.yaml has no packages section");
	const sectionStart = packagesMatch.index + packagesMatch[0].length;
	const snapshotsMatch = /^snapshots:\s*$/mu.exec(lockfile.slice(sectionStart));
	const sectionEnd = snapshotsMatch === null ? lockfile.length : sectionStart + snapshotsMatch.index;
	return lockfile.slice(sectionStart, sectionEnd);
}

function isPinnedInPackages(lockfile, spec) {
	const escaped = spec.replace(/[.*+?^\\$()|[\]{}]/gu, "\\$&");
	const quoted = (quote) => quote + escaped + quote;
	const pattern = "^\\s*(?:" + [quoted("'"), quoted('"'), escaped].join("|") + "):\\s*$";
	return new RegExp(pattern, "mu").test(packageSectionFromLockfile(lockfile));
}

export async function findStaleExceptions(workspaceText, lockfile, { now = Date.now(), fetchImpl = fetch } = {}) {
	const minimumAgeMinutes = parseMinimumAgeMinutes(workspaceText);
	const specs = parseReleaseAgeExcludes(workspaceText);
	if (specs.length === 0) return [];
	const uniqueSpecs = [...new Set(specs)];
	if (uniqueSpecs.length !== specs.length) throw new Error("minimumReleaseAgeExclude contains duplicate entries");
	const minimumAgeMs = minimumAgeMinutes * MINUTE_MS;
	const stale = [];
	for (let offset = 0; offset < uniqueSpecs.length; offset += 5) {
		const batch = uniqueSpecs.slice(offset, offset + 5);
		const records = await Promise.all(
			batch.map(async (spec) => {
				const separator = spec.lastIndexOf("@");
				if (separator <= 0 || separator === spec.length - 1) throw new Error("Invalid release-age exception: " + spec);
				const name = spec.slice(0, separator);
				const version = spec.slice(separator + 1);
				if (!name.startsWith("@deepseek-ai/dsh-"))
					throw new Error("Only DSH family packages may bypass release age: " + spec);
				if (!isPinnedInPackages(lockfile, spec))
					throw new Error("Release-age exception is not pinned in pnpm-lock.yaml packages: " + spec);
				const response = await fetchImpl("https://registry.npmjs.org/" + encodeURIComponent(name), {
					signal: AbortSignal.timeout(20_000),
				});
				if (!response.ok) throw new Error("Registry request failed for " + spec + ": HTTP " + response.status);
				const metadata = await response.json();
				const publishedAt = Date.parse(metadata.time?.[version]);
				if (!Number.isFinite(publishedAt)) throw new Error("Registry publish time is missing for " + spec);
				return { spec, ageMs: now - publishedAt };
			}),
		);
		for (const record of records) if (record.ageMs >= minimumAgeMs) stale.push(record);
	}
	return stale;
}

async function main() {
	const workspaceText = readFileSync(resolve("pnpm-workspace.yaml"), "utf8");
	const lockfile = readFileSync(resolve("pnpm-lock.yaml"), "utf8");
	const minimumAgeMinutes = parseMinimumAgeMinutes(workspaceText);
	const specs = parseReleaseAgeExcludes(workspaceText);
	if (specs.length === 0) {
		console.log("No temporary release-age exceptions are configured.");
		return;
	}
	const stale = await findStaleExceptions(workspaceText, lockfile);
	if (stale.length > 0) {
		for (const record of stale)
			console.error(
				"Remove aged exception " +
					record.spec +
					" (age " +
					(record.ageMs / 3_600_000).toFixed(1) +
					"h; minimum " +
					minimumAgeMinutes +
					"m)",
			);
		process.exitCode = 1;
	} else {
		console.log("All " + specs.length + " release-age exceptions are younger than " + minimumAgeMinutes + " minutes.");
	}
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	});
}
