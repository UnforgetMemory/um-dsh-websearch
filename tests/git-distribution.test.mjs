import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
function runPnpm(args, options) {
	if (process.platform !== "win32") return execFileSync("pnpm", args, options);
	const command =
		"pnpm " + args.map((arg) => (arg.includes(" ") ? '"' + arg.replaceAll('"', '""') + '"' : arg)).join(" ");
	return execFileSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", command], options);
}

test("Git distribution packs and imports with peers disabled", async () => {
	const temp = mkdtempSync(join(tmpdir(), "um-dsh-websearch-pack-"));
	try {
		const output = runPnpm(["pack", "--pack-destination", temp, "--json"], {
			cwd: root,
			encoding: "utf8",
		});
		const packed = JSON.parse(output.trim());
		const tarball = Array.isArray(packed) ? packed[0]?.filename : packed.filename;
		assert.equal(typeof tarball, "string", "pnpm pack must return a tarball path");

		writeFileSync(
			join(temp, "package.json"),
			JSON.stringify(
				{ private: true, type: "module", dependencies: { "um-dsh-websearch": `file:${tarball}` } },
				null,
				2,
			),
		);
		runPnpm(["install", "--offline", "--ignore-scripts", "--config.autoInstallPeers=false"], {
			cwd: temp,
			stdio: "pipe",
		});

		const installed = join(temp, "node_modules", "um-dsh-websearch");
		const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
		assert.equal(manifest.version, "0.11.2");
		assert.equal(manifest.dependencies?.["@deepseek-ai/dsh-web"], "0.4.0-rc.2");
		const requireFromTemp = createRequire(join(temp, "package.json"));
		const entry = requireFromTemp.resolve("um-dsh-websearch");
		const client = requireFromTemp.resolve("um-dsh-websearch/client");
		const patch = requireFromTemp.resolve("um-dsh-websearch/cordis.patch.yml");
		const normalizedEntry = entry.replaceAll("\\", "/");
		const normalizedClient = client.replaceAll("\\", "/");
		assert.ok(normalizedEntry.endsWith("/lib/index.js"));
		assert.ok(normalizedClient.endsWith("/lib/client.js"));
		assert.ok(existsSync(patch));
		assert.ok(existsSync(join(installed, "cordis.patch.snippet.yml")));
		assert.ok(existsSync(join(installed, "lib", "client.js")));
		const plugin = await import(pathToFileURL(entry).href);
		assert.equal(typeof plugin.apply, "function");
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
});
