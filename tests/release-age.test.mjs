import test from "node:test";
import assert from "node:assert/strict";
import {
	findStaleExceptions,
	parseMinimumAgeMinutes,
	parseReleaseAgeExcludes,
} from "../scripts/check-release-age-excludes.mjs";

test("release-age parser accepts quoted entries and stops at the next top-level key", () => {
	const text = [
		"minimumReleaseAge: 1440",
		"minimumReleaseAgeExclude:",
		"  - '@deepseek-ai/dsh-agent@0.4.0-rc.2' # temporary",
		'  - "@deepseek-ai/dsh-brand@0.4.0-rc.2"',
		"overrides:",
		'  "@deepseek-ai/cordis": 4.3.0',
	].join("\n");
	assert.equal(parseMinimumAgeMinutes(text), 1440);
	assert.deepEqual(parseReleaseAgeExcludes(text), [
		"@deepseek-ai/dsh-agent@0.4.0-rc.2",
		"@deepseek-ai/dsh-brand@0.4.0-rc.2",
	]);
});

test("release-age parser accepts an indentless YAML sequence", () => {
	assert.deepEqual(
		parseReleaseAgeExcludes(
			["minimumReleaseAgeExclude:", "- '@deepseek-ai/dsh-agent@0.4.0-rc.2'", "overrides:"].join("\n"),
		),
		["@deepseek-ai/dsh-agent@0.4.0-rc.2"],
	);
});

test("release-age parser rejects malformed list entries instead of ignoring them", () => {
	assert.throws(
		() => parseReleaseAgeExcludes(["minimumReleaseAgeExclude:", "  - @deepseek-ai/dsh-agent@0.4.0-rc.2"].join("\n")),
		/Invalid minimumReleaseAgeExclude entry/u,
	);
});

test("release-age parser rejects unsafe thresholds", () => {
	assert.throws(() => parseMinimumAgeMinutes("minimumReleaseAge: 9007199254740992"), /positive safe integer/u);
});

test("release-age check requires an exact packages entry and reports stale records", async () => {
	const now = Date.parse("2026-12-30T00:00:00.000Z");
	const workspace = [
		"minimumReleaseAge: 60",
		"minimumReleaseAgeExclude:",
		"  - '@deepseek-ai/dsh-agent@0.4.0-rc.2'",
	].join("\n");
	const lockfile = [
		"packages:",
		"  '@deepseek-ai/dsh-agent@0.4.0-rc.2':",
		"    resolution: {}",
		"snapshots:",
		"  '@deepseek-ai/dsh-agent@0.4.0-rc.2': {}",
	].join("\n");
	const stale = await findStaleExceptions(workspace, lockfile, {
		now,
		fetchImpl: async () => ({
			ok: true,
			json: async () => ({ time: { "0.4.0-rc.2": new Date(now - 2 * 60 * 60_000).toISOString() } }),
		}),
	});
	assert.deepEqual(
		stale.map((record) => record.spec),
		["@deepseek-ai/dsh-agent@0.4.0-rc.2"],
	);
	await assert.rejects(
		() =>
			findStaleExceptions(workspace, ["packages:", "snapshots:"].join("\n"), {
				now,
				fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
			}),
		/not pinned in pnpm-lock.yaml packages/u,
	);
});
