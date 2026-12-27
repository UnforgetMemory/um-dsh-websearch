import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
const prettier = join(root, "node_modules", "prettier", "bin", "prettier.cjs");
const libDir = join(root, "lib");
const scratchRoot = join(root, ".um.agents", "tmp");
const backupDir = join(scratchRoot, "um-dsh-websearch-lib-backup");
const checkOnly = process.argv.includes("--check");

function runNode(args, label) {
	const result = spawnSync(process.execPath, args, {
		cwd: root,
		encoding: "utf8",
		stdio: "inherit",
	});
	if (result.error) throw new Error(`${label} failed: ${result.error.message}`, { cause: result.error });
	if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}`);
}

async function walkFiles(dir) {
	const files = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...(await walkFiles(path)));
		else files.push(path);
	}
	return files;
}

async function assertGeneratedFiles(outputDir) {
	const generatedClientPath = join(outputDir, "client.js");
	const generatedHostPath = join(outputDir, "index.js");
	try {
		await Promise.all([access(generatedClientPath, constants.F_OK), access(generatedHostPath, constants.F_OK)]);
	} catch {
		throw new Error(`missing generated files in ${relative(root, outputDir)}; run pnpm build`);
	}
	return { generatedClientPath, generatedHostPath };
}

async function normalizeAndValidateClient(generatedClientPath) {
	let client = await readFile(generatedClientPath, "utf8");
	client = client.replace(/^\s*"use strict";\r?\n/u, "");
	client = client.replace(/^(?:\/\/[^\n]*\r?\n|\/\*[\s\S]*?\*\/\r?\n)+/u, "");
	await writeFile(generatedClientPath, client, "utf8");

	if (!client.startsWith("window.__ModuleLoader__.load("))
		throw new Error("client build lost the DSH ModuleLoader wrapper");
	if (
		!/window\.__ModuleLoader__\.load\(\{[\s\S]*\bid: "um-dsh-websearch",[\s\S]*\bfactory: \(require\) =>/u.test(client)
	)
		throw new Error("client build lost the um-dsh-websearch ModuleLoader definition");
	for (const required of [
		'require("react")',
		'require("react/jsx-runtime")',
		'require("@deepseek-ai/dsh-client-ui-primitives")',
	]) {
		if (!client.includes(required)) throw new Error(`client build lost required module edge: ${required}`);
	}
}

async function formatGeneratedFiles(generatedHostPath, ignorePath) {
	const outputDir = dirname(generatedHostPath);
	const generatedFiles = (await walkFiles(outputDir)).filter((path) => path.endsWith(".js"));
	runNode(
		[prettier, "--config", join(root, ".prettierrc.json"), "--ignore-path", ignorePath, "--write", ...generatedFiles],
		"Prettier",
	);
}

async function assertFreshAgainstLib(outputDir) {
	const generatedFiles = (await walkFiles(outputDir)).filter((path) => !path.endsWith(".prettierignore"));
	const committedFiles = await walkFiles(libDir);
	const generatedByRelative = new Map(generatedFiles.map((path) => [relative(outputDir, path), path]));
	const committedByRelative = new Map(committedFiles.map((path) => [relative(libDir, path), path]));
	const generatedNames = [...generatedByRelative.keys()].sort();
	const committedNames = [...committedByRelative.keys()].sort();
	if (JSON.stringify(generatedNames) !== JSON.stringify(committedNames)) {
		throw new Error(
			`generated lib file set is stale: expected [${generatedNames.join(", ")}], found [${committedNames.join(", ")}]`,
		);
	}
	for (const name of generatedNames) {
		const [expected, actual] = await Promise.all([
			readFile(generatedByRelative.get(name), "utf8"),
			readFile(committedByRelative.get(name), "utf8"),
		]);
		if (expected !== actual) throw new Error(`generated file is stale: ${join("lib", name)}; run pnpm build`);
	}
}

async function publishFreshLib(outputDir) {
	const staging = await mkdtemp(join(scratchRoot, "um-dsh-websearch-publish-"));
	try {
		for (const generated of await walkFiles(outputDir)) {
			if (generated.endsWith(".prettierignore")) continue;
			const target = join(staging, relative(outputDir, generated));
			await mkdir(dirname(target), { recursive: true });
			await copyFile(generated, target);
		}
		let backup = backupDir;
		try {
			await rename(libDir, backup);
		} catch (error) {
			if (error?.code !== "ENOENT") throw error;
			backup = undefined;
		}
		try {
			await rename(staging, libDir);
		} catch (error) {
			if (backup !== undefined) {
				try {
					await rename(backup, libDir);
				} catch (restoreError) {
					throw new Error(`lib publish failed and automatic restore failed; backup remains at ${backupDir}`, {
						cause: restoreError,
					});
				}
			}
			throw error;
		}
		if (backup !== undefined) await rm(backup, { recursive: true, force: true });
	} finally {
		await rm(staging, { recursive: true, force: true });
	}
}

async function pathExists(path) {
	try {
		await access(path, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

async function recoverInterruptedPublish() {
	if (!(await pathExists(backupDir))) return;
	if (await pathExists(libDir)) {
		await rm(backupDir, { recursive: true, force: true });
		return;
	}
	try {
		await rename(backupDir, libDir);
	} catch (error) {
		throw new Error(`lib publish backup remains at ${backupDir} and could not be restored`, { cause: error });
	}
}

async function main() {
	let outputDir;
	try {
		// Keep the compiler output in one unique, gitignored directory. The harness
		// may confine child processes from writing to the OS temp directory.
		await mkdir(scratchRoot, { recursive: true });
		if (!checkOnly) await recoverInterruptedPublish();
		outputDir = await mkdtemp(join(scratchRoot, "um-dsh-websearch-build-"));
		const prettierIgnorePath = join(outputDir, ".prettierignore");
		await writeFile(prettierIgnorePath, "", "utf8");
		runNode([tsc, "-p", join(root, "tsconfig.json"), "--noEmit"], "TypeScript typecheck");
		runNode([tsc, "-p", join(root, "tsconfig.build.json"), "--outDir", outputDir], "TypeScript build");

		const { generatedClientPath, generatedHostPath } = await assertGeneratedFiles(outputDir);
		await normalizeAndValidateClient(generatedClientPath);
		await formatGeneratedFiles(generatedHostPath, prettierIgnorePath);
		await normalizeAndValidateClient(generatedClientPath);

		if (checkOnly) {
			await assertFreshAgainstLib(outputDir);
		} else {
			await publishFreshLib(outputDir);
			process.stdout.write("built lib/index.js and lib/client.js\n");
		}
	} finally {
		if (outputDir !== undefined) await rm(outputDir, { recursive: true, force: true });
	}
}

await main();
