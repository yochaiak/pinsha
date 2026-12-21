import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import type { CLIOptions } from "../types/index.js";
import { updateCommand } from "./update.js";

const from = "a".repeat(40);
const sha = "b".repeat(40);
const treeSha = "c".repeat(40);
const subpathTree = "d".repeat(40);
const tag = "v2.3.4";
const ref = `refs/tags/${tag}`;
const request = { repository: "org/tool", from, to: tag };
const line = `      - uses: org/tool@${from}\n`;
const header = "jobs:\n  ci:\n    steps:\n";
const source = header + line;
const helpers = {
	files: new Set(["action.yml"]),
	directories: new Map([["Setup", subpathTree]]),
};
let workflowsPath: string;
let file: string;

async function run(
	changes: Partial<typeof request> = {},
	options: CLIOptions = {},
) {
	await updateCommand(
		{ ...request, ...changes },
		{ workflowsPath, ...options },
	);
	return {
		status: process.exitCode,
		patch: vi
			.mocked(process.stdout.write)
			.mock.calls.map(([chunk]) => String(chunk))
			.join(""),
		stderr: vi
			.mocked(console.error)
			.mock.calls.map(([chunk]) => String(chunk))
			.join("\n"),
	};
}

describe("reviewed updates", () => {
	const previous = process.exitCode;
	beforeEach(async () => {
		workflowsPath = await mkdtemp(join(process.cwd(), ".pinsha-update-"));
		file = join(workflowsPath, "ci.yml");
		await writeFile(file, source);
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(process.stdout, "write").mockImplementation(() => true);
		vi.spyOn(Resolver.prototype, "resolveBatch").mockResolvedValue(
			new Map([[ref, { sha, kind: "tag" as const }]]),
		);
		vi.spyOn(Resolver.prototype, "validateSha").mockResolvedValue({
			sha,
			treeSha,
		});
		vi.spyOn(Resolver.prototype, "readDirectory").mockResolvedValue(helpers);
	});
	afterEach(async () => {
		process.exitCode = previous;
		vi.restoreAllMocks();
		await rm(workflowsPath, { recursive: true, force: true });
	});

	it("selects only the exact old SHA in one repository and verifies each destination once", async () => {
		const text = `${header}${line}      - uses: 'ORG/Tool/Setup@${from.toUpperCase()}' # old version
      - uses: org/tool@${treeSha}
      - uses: org/tool@main
      - uses: org/different@${from}
      - uses: ./local
      - uses: \${{ matrix.action }}
      - run: echo org/tool@${from}
`;
		await writeFile(file, text);
		const other = join(workflowsPath, "second.yml");
		await writeFile(other, source);
		const result = await run(
			{ from: from.toUpperCase() },
			{ annotateVersion: true },
		);
		expect(result.status).toBe(0);
		expect(result.patch.match(/^diff --git/gm)).toHaveLength(2);
		expect(result.patch.match(/^\+ .*uses:.*$/gm)).toEqual([
			`+      - uses: org/tool@${sha} # ${tag}`,
			`+      - uses: 'ORG/Tool/Setup@${sha}' # old version`,
			`+      - uses: org/tool@${sha} # ${tag}`,
		]);
		expect(result.stderr).toContain(
			`https://github.com/org/tool/compare/${from}...${sha}`,
		);
		expect(result.stderr).toContain("ci.yml:5  ORG/Tool/Setup");
		expect(result.stderr).toContain(
			"Skipped version comment. Existing comment.",
		);
		expect(result.stderr).toContain("second.yml:4");
		expect(Resolver.prototype.resolveBatch).toHaveBeenCalledExactlyOnceWith(
			"org",
			"tool",
			[ref],
		);
		expect(Resolver.prototype.validateSha).toHaveBeenCalledTimes(1);
		expect(Resolver.prototype.readDirectory).toHaveBeenCalledTimes(2);
		expect(await readFile(file, "utf8")).toBe(text);
		expect(await readFile(other, "utf8")).toBe(source);
	});

	it("updates legacy uncommented pins directly to a full SHA and preserves shared aliases", async () => {
		const text = `${header}${line.replace("uses: ", "uses: &tool ")}      - uses: *tool\n`;
		await writeFile(file, text);
		const result = await run(
			{ to: sha.toUpperCase() },
			{ annotateVersion: true },
		);
		expect(result.status).toBe(0);
		expect(result.patch).toContain(`+      - uses: &tool org/tool@${sha}\n`);
		expect(result.stderr).toContain("No verified tag.");
		expect(result.stderr).toContain("ci.yml:5");
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(Resolver.prototype.validateSha).toHaveBeenCalledExactlyOnceWith(
			"org",
			"tool",
			sha,
		);
		expect(await readFile(file, "utf8")).toBe(text);
	});

	it.each([
		{ repository: "org/tool/child" },
		{ repository: "http://example.com" },
		{ from: "123abcd" },
		{ from: "main" },
		{ to: "latest" },
		{ to: "refs/heads/main" },
		{ to: "v4" },
		{ to: "v1.2.3-01" },
		{ to: "abc1234" },
	])("rejects ambiguous input before lookups: %j", async (changes) => {
		expect(await run(changes)).toMatchObject({ status: 1, patch: "" });
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it.each([
		{ excludeActions: ["ORG/*"] },
		{ includeOnlyActions: ["someone/*"] },
		{ ignoreFiles: ["ci.yml"] },
	])(
		"honors filters and does not resolve when there are no matches: %j",
		async (options) => {
			expect(await run({}, options)).toMatchObject({
				status: 2,
				patch: "",
				stderr: expect.stringContaining("No matching pins"),
			});
			expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
			expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
		},
	);

	it("does not produce a patch for a release already at the requested SHA", async () => {
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(
			new Map([[ref, { sha: from, kind: "tag" as const }]]),
		);
		expect(await run()).toMatchObject({
			status: 0,
			patch: "",
			stderr: expect.stringContaining("No changes"),
		});
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it.each([
		{ kind: "branch", sha } as const,
		{ kind: "tag", sha: "bad" } as const,
		{ code: "authentication_failed" } as const,
	])("refuses unsafe or inaccessible tag results %j", async (result) => {
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(
			new Map([[ref, result]]),
		);
		expect(await run()).toMatchObject({
			status: 2,
			patch: "",
			stderr: expect.stringContaining(
				"code" in result ? "[authentication_failed]" : "[unresolved_ref]",
			),
		});
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("withholds all files if any selected target is absent", async () => {
		const second = join(workflowsPath, "later.yml");
		await writeFile(second, source.replace("tool@", "tool/Missing@"));
		expect(await run({}, { checkTargets: false })).toMatchObject({
			status: 2,
			patch: "",
			stderr: expect.stringContaining("Missing/action.yml"),
		});
		expect(await readFile(file, "utf8")).toBe(source);
	});

	it("reports the destination error and withholds changes when a commit cannot be verified", async () => {
		vi.mocked(Resolver.prototype.validateSha).mockResolvedValue({
			code: "rate_limited",
			retryAfterSeconds: 12,
		});
		const result = await run();
		expect(result).toMatchObject({
			status: 2,
			patch: "",
			stderr: expect.stringContaining("Retry in 12s"),
		});
		expect(Resolver.prototype.readDirectory).not.toHaveBeenCalled();
	});

	it("rejects a later unsafe anchor instead of publishing a partial update", async () => {
		const bad = `env:\n  PIN: &external org/tool@${from}\n${header}      - uses: *external\n`;
		await writeFile(join(workflowsPath, "z.yml"), bad);
		expect(await run()).toMatchObject({
			status: 2,
			patch: "",
			stderr: expect.stringContaining("anchor"),
		});
		expect(await readFile(file, "utf8")).toBe(source);
	});

	it("does not overwrite a concurrent change or publish a stale patch", async () => {
		const edited = `${source}# updated locally\n`;
		vi.mocked(Resolver.prototype.validateSha).mockImplementation(async () => {
			await writeFile(file, edited);
			return { sha, treeSha };
		});
		expect(await run()).toMatchObject({
			status: 1,
			patch: "",
			stderr: expect.stringContaining("changed during preview"),
		});
		expect(await readFile(file, "utf8")).toBe(edited);
	});
});
