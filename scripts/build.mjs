import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
const prettier = join(root, "node_modules", "prettier", "bin", "prettier.cjs");
const libDir = join(root, "lib");
const clientPath = join(root, "lib", "client.js");
const hostPath = join(root, "lib", "index.js");
const scratchRoot = join(root, ".um.agents", "tmp");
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

async function formatGeneratedFiles(generatedHostPath, generatedClientPath, ignorePath) {
	runNode(
		[
			prettier,
			"--config",
			join(root, ".prettierrc.json"),
			"--ignore-path",
			ignorePath,
			"--write",
			generatedHostPath,
			generatedClientPath,
		],
		"Prettier",
	);
}

async function assertFreshAgainstLib(generatedHostPath, generatedClientPath) {
	for (const [generated, committed] of [
		[generatedHostPath, hostPath],
		[generatedClientPath, clientPath],
	]) {
		try {
			const [expected, actual] = await Promise.all([readFile(generated, "utf8"), readFile(committed, "utf8")]);
			if (expected !== actual) throw new Error(`generated file is stale: ${relative(root, committed)}; run pnpm build`);
		} catch (error) {
			if (error instanceof Error && error.message.startsWith("generated file is stale:")) throw error;
			throw new Error(`missing committed build artifact: ${relative(root, committed)}; run pnpm build`, {
				cause: error,
			});
		}
	}
}

async function publishFreshLib(generatedHostPath, generatedClientPath) {
	await mkdir(libDir, { recursive: true });
	await Promise.all([copyFile(generatedHostPath, hostPath), copyFile(generatedClientPath, clientPath)]);

	const published = new Set(["index.js", "client.js"]);
	for (const entry of await readdir(libDir)) {
		if (!published.has(entry)) await rm(join(libDir, entry), { recursive: true, force: true });
	}
}

async function main() {
	let outputDir;
	try {
		// Keep the compiler output in one unique, gitignored directory. The harness
		// may confine child processes from writing to the OS temp directory.
		await mkdir(scratchRoot, { recursive: true });
		outputDir = await mkdtemp(join(scratchRoot, "um-dsh-websearch-build-"));
		const prettierIgnorePath = join(outputDir, ".prettierignore");
		await writeFile(prettierIgnorePath, "", "utf8");
		runNode([tsc, "-p", join(root, "tsconfig.json"), "--noEmit"], "TypeScript typecheck");
		runNode([tsc, "-p", join(root, "tsconfig.build.json"), "--outDir", outputDir], "TypeScript build");

		const { generatedClientPath, generatedHostPath } = await assertGeneratedFiles(outputDir);
		await normalizeAndValidateClient(generatedClientPath);
		await formatGeneratedFiles(generatedHostPath, generatedClientPath, prettierIgnorePath);
		await normalizeAndValidateClient(generatedClientPath);

		if (checkOnly) {
			await assertFreshAgainstLib(generatedHostPath, generatedClientPath);
		} else {
			await publishFreshLib(generatedHostPath, generatedClientPath);
			process.stdout.write("built lib/index.js and lib/client.js\n");
		}
	} finally {
		if (outputDir !== undefined) await rm(outputDir, { recursive: true, force: true });
	}
}

await main();
