import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import type { CLIOptions } from "../types/index.js";
import { ValidateCommand } from "./validate.js";

const sha = "a".repeat(40);
const root = "b".repeat(40);
const setup = "c".repeat(40);
const github = "d".repeat(40);
const workflows = "e".repeat(40);
const file = "f".repeat(40);
const api = "https://api.github.com/repos/org/tools/git";
const commitURL = `${api}/commits/${sha}`;
const trees = `${api}/trees`;
const dir = (path: string, id: string) => ({
	path,
	sha: id,
	type: "tree",
	mode: "040000",
});
const blob = (path: string, mode = "100644") => ({
	path,
	sha: file,
	type: "blob",
	mode,
});
const tree = (id: string, ...entries: unknown[]) =>
	Response.json({ sha: id, tree: entries, truncated: false });
const request = vi.fn<typeof fetch>();
let workflowsPath: string;

function validate(extra: CLIOptions = {}) {
	return new ValidateCommand({
		workflowsPath,
		strictMode: true,
		checkTargets: true,
		...extra,
	}).execute();
}

function steps(...uses: string[]) {
	const source =
		"jobs:\n  ci:\n    steps:\n" +
		uses.map((use) => `      - uses: ${use}@${sha}\n`).join("");
	return writeFile(join(workflowsPath, "ci.yml"), source);
}

describe("target existence", () => {
	const savedExitCode = process.exitCode;
	beforeEach(async () => {
		workflowsPath = await mkdtemp(join(tmpdir(), "pinsha-targets-"));
		vi.stubGlobal("fetch", request);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		request.mockResolvedValueOnce(Response.json({ sha, tree: { sha: root } }));
	});

	afterEach(async () => {
		process.exitCode = savedExitCode;
		request.mockReset();
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
		await rm(workflowsPath, { recursive: true, force: true });
	});

	it("checks only the commit by default and validates subpaths against the containing repository", async () => {
		vi.stubEnv("NODE_ENV", "test");
		vi.stubEnv("PINSHA_SKIP_SHA_VALIDATION", "true");
		await steps("org/tools/Setup", "org/tools/Other");
		expect(await validate({ checkTargets: false })).toMatchObject({
			exitCode: 0,
			data: { valid: 2 },
		});
		expect(request).toHaveBeenCalledExactlyOnceWith(
			commitURL,
			expect.anything(),
		);
		expect(console.log).toHaveBeenCalledWith(
			expect.stringMatching(/^Verified 2/),
		);
	});

	it("authenticates metadata reads and shares pending requests across files while matching path case", async () => {
		await steps(
			"org/tools",
			"ORG/TOOLS/Setup",
			"org/tools/setup",
			"org/tools/Setup",
		);
		await writeFile(
			join(workflowsPath, "copy.yml"),
			`jobs: { test: { steps: [{ uses: org/tools/Setup@${sha.toUpperCase()} }] } }`,
		);
		request
			.mockResolvedValueOnce(
				tree(root, blob("action.yml"), dir("Setup", setup)),
			)
			.mockResolvedValueOnce(tree(setup, blob("action.yaml", "100755")));
		const result = await validate({
			githubToken: "sample-token",
			verbose: true,
		});
		expect(result).toMatchObject({
			exitCode: 4,
			data: {
				valid: 4,
				invalid: 1,
				offenders: [
					{
						code: "unresolved_ref",
						target: "setup/action.yml or setup/action.yaml",
						line: 6,
					},
				],
			},
		});
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("Found Setup/action.yaml"),
		);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("regular action manifest"),
		);
		expect(console.log).toHaveBeenCalledWith(
			expect.stringContaining("Commit and target existence"),
		);
		expect(request.mock.calls.map(([url]) => url)).toEqual([
			commitURL,
			`${trees}/${root}`,
			`${trees}/${setup}`,
		]);
		for (const [, init] of request.mock.calls) {
			expect(init).toMatchObject({
				method: "GET",
				redirect: "error",
				headers: { authorization: "token sample-token" },
			});
		}
		expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
			"sample-token",
		);
	});

	it("requires an exact reusable workflow file and distinguishes a step using the same path", async () => {
		const path = "org/tools/.github/workflows";
		await writeFile(
			join(workflowsPath, "jobs.yaml"),
			`jobs:
  valid:
    uses: ${path}/Review.yaml@${sha}
  wrong-case:
    uses: ${path}/review.yaml@${sha}
  nested:
    uses: ${path}/sub/Review.yml@${sha}
  bare:
    uses: org/tools@${sha}
  step:
    steps:
      - uses: ${path}/Review.yaml@${sha}
`,
		);
		request
			.mockResolvedValueOnce(tree(root, dir(".github", github)))
			.mockResolvedValueOnce(tree(github, dir("workflows", workflows)))
			.mockResolvedValueOnce(
				tree(workflows, blob("Review.yaml"), dir("sub", setup)),
			);
		const result = await validate();
		expect(result).toMatchObject({
			exitCode: 4,
			data: { valid: 1, invalid: 4 },
		});
		expect(result.data.offenders.map((row) => row.target)).toEqual([
			".github/workflows/review.yaml",
			".github/workflows/sub/Review.yml",
			".github/workflows/<filename>.yml",
			".github/workflows/Review.yaml/action.yml or .github/workflows/Review.yaml/action.yaml",
		]);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("directly in .github/workflows"),
		);
		expect(request).toHaveBeenCalledTimes(4);
	});

	it("rejects directories, symlinks and submodules in place of regular files and directories", async () => {
		await steps("org/tools", "org/tools/link", "org/tools/submodule");
		request.mockResolvedValueOnce(
			tree(
				root,
				dir("action.yml", setup),
				blob("action.yaml", "120000"),
				blob("link", "120000"),
				{ path: "submodule", type: "commit", sha: file, mode: "160000" },
			),
		);
		const result = await validate({ strictMode: false });
		expect(result).toMatchObject({
			exitCode: 0,
			data: { valid: 0, invalid: 3 },
		});
		expect(
			result.data.offenders.every((row) => row.code === "unresolved_ref"),
		).toBe(true);
		expect(request).toHaveBeenCalledTimes(2);
	});

	it.each([
		[401, "authentication_failed"],
		[403, "access_denied"],
		[404, "not_found_or_inaccessible"],
	] as const)(
		"keeps a directory HTTP %i distinct from a confirmed missing manifest",
		async (status, code) => {
			await steps("org/tools", "org/tools/Sub");
			request.mockResolvedValueOnce(
				Response.json({ message: "hidden" }, { status }),
			);
			const result = await validate();
			expect(result).toMatchObject({
				exitCode: 4,
				data: { valid: 0, invalid: 2 },
			});
			expect(result.data.offenders).toMatchObject([
				{ code, target: "action.yml or action.yaml" },
				{ code, target: "Sub/action.yml or Sub/action.yaml" },
			]);
			expect(request).toHaveBeenCalledTimes(2);
			expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
				"hidden",
			);
		},
	);

	it("stops issuing requests after a rate limit and includes the retry interval", async () => {
		await steps("org/tools/A", "org/tools/B", "org/other");
		request
			.mockResolvedValueOnce(tree(root, dir("A", setup), dir("B", github)))
			.mockResolvedValueOnce(
				Response.json({}, { status: 429, headers: { "retry-after": "38" } }),
			);
		const result = await validate({ maxConcurrency: 1 });
		expect(result.data.invalid).toBe(3);
		for (const item of result.data.offenders)
			expect(item).toMatchObject({
				code: "rate_limited",
				retryAfterSeconds: 38,
			});
		expect(request).toHaveBeenCalledTimes(3);
	});

	it("does not read a directory when the commit fails or has no trusted tree ID", async () => {
		await steps("org/tools", "org/tools/T");
		request
			.mockReset()
			.mockResolvedValueOnce(Response.json({}, { status: 404 }))
			.mockResolvedValueOnce(
				Response.json({ sha, tree: { sha: "../invalid" } }),
			);
		expect((await validate()).data.offenders[0]).toMatchObject({
			code: "not_found_or_inaccessible",
		});
		expect((await validate()).data.offenders[0]).toMatchObject({
			code: "api_error",
			target: "action.yml or action.yaml",
		});
		expect(request).toHaveBeenCalledTimes(2);
	});

	it.each([
		{ sha: root, truncated: true, tree: [] },
		{ sha: setup, truncated: false, tree: [blob("action.yml")] },
		{ sha: root, truncated: false, tree: [dir("Setup", "invalid")] },
	])(
		"fails closed for mismatched, malformed or truncated tree data",
		async (data) => {
			await steps("org/tools");
			request.mockResolvedValueOnce(Response.json(data));
			const result = await validate();
			expect(result.exitCode).toBe(4);
			expect(result.data.offenders[0]?.code).toBe("api_error");
			expect(request).toHaveBeenCalledTimes(2);
		},
	);

	it("bounds simultaneous directory reads and scopes tree caches by commit and repository", async () => {
		await steps("org/tools", "org/two", "org/three");
		await writeFile(
			join(workflowsPath, "another.yml"),
			`jobs: { ci: { steps: [{uses: org/tools@${setup}}] }}`,
		);
		const commits = vi
			.spyOn(Resolver.prototype, "validateSha")
			.mockImplementation(async (_owner, _repo, sha) => ({
				sha,
				treeSha: root,
			}));
		let active = 0;
		let peak = 0;
		const reads = vi
			.spyOn(Resolver.prototype, "readDirectory")
			.mockImplementation(async () => {
				peak = Math.max(peak, ++active);
				await Promise.resolve();
				active--;
				return { files: new Set(["action.yml"]), directories: new Map() };
			});
		expect((await validate({ maxConcurrency: 2 })).data.valid).toBe(4);
		expect(commits).toHaveBeenCalledTimes(4);
		expect(reads).toHaveBeenCalledTimes(4);
		expect(peak).toBe(2);
		expect(request).not.toHaveBeenCalled();
	});
});
