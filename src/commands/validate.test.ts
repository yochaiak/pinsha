import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import { ValidateCommand, validateCommand } from "./validate.js";

const SHA = "a".repeat(40);
const workflow = `jobs:
  build:
    steps:
      - uses: org/one@${SHA}
      - uses: org/one/subtask@${SHA}
      - uses: ./local
      - uses: docker://alpine:latest
      - uses: org/two@main
`;

describe("validate", () => {
	let workflowsPath: string;
	let file: string;
	const savedExitCode = process.exitCode;

	beforeEach(async () => {
		workflowsPath = await fs.mkdtemp(join(tmpdir(), "pinsha-validate-"));
		file = join(workflowsPath, "ci.yml");
		await fs.writeFile(file, workflow);
		vi.spyOn(Resolver.prototype, "validateSha").mockResolvedValue({ sha: SHA });
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(async () => {
		process.exitCode = savedExitCode;
		vi.restoreAllMocks();
		await fs.rm(workflowsPath, { recursive: true, force: true });
	});

	it("verifies each distinct repository and SHA once across files while counting each use", async () => {
		await fs.writeFile(join(workflowsPath, "copy.yaml"), workflow);
		const result = await new ValidateCommand({
			workflowsPath,
			verbose: true,
		}).execute();
		expect(Resolver.prototype.validateSha).toHaveBeenCalledExactlyOnceWith(
			"org",
			"one",
			SHA,
		);
		expect(result).toMatchObject({
			success: true,
			exitCode: 0,
			data: { valid: 4, invalid: 0, unpinned: 2, skipped: 4 },
		});
		expect(result.data.offenders[0]).toMatchObject({
			action: "org/two@main",
			line: 8,
			issue: "unpinned",
		});
	});

	it("does not reuse a successful check for a different repository", async () => {
		await fs.writeFile(
			file,
			workflow.replace("org/two@main", `org/two@${SHA}`),
		);
		vi.mocked(Resolver.prototype.validateSha).mockImplementation(
			async (_owner, repo) =>
				repo === "two" ? { code: "access_denied" } : { sha: SHA },
		);
		const result = await new ValidateCommand({
			workflowsPath,
			strictMode: true,
		}).execute();
		expect(Resolver.prototype.validateSha).toHaveBeenCalledTimes(2);
		expect(result).toMatchObject({
			success: false,
			exitCode: 4,
			data: { valid: 2, invalid: 1, unpinned: 0 },
		});
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("Could not verify"),
		);
	});

	it("includes one cached rate limit reason at every affected location in advisory mode", async () => {
		const failure = { code: "rate_limited", retryAfterSeconds: 18 } as const;
		vi.mocked(Resolver.prototype.validateSha).mockResolvedValue(failure);
		const result = await new ValidateCommand({ workflowsPath }).execute();
		expect(Resolver.prototype.validateSha).toHaveBeenCalledTimes(1);
		expect(result.exitCode).toBe(0);
		expect(result.data.offenders).toMatchObject([
			{ line: 4, issue: "invalid", ...failure },
			{ line: 5, issue: "invalid", ...failure },
			{ line: 8, issue: "unpinned" },
		]);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining(
				"[rate_limited] GitHub API rate limit reached. Retry in 18s.",
			),
		);
	});

	it("uses the same filters and strict policy as scan", async () => {
		await validateCommand({
			workflowsPath,
			strictMode: true,
			excludeActions: ["org/two"],
		});
		expect(process.exitCode).toBe(0);
		vi.mocked(Resolver.prototype.validateSha).mockClear();
		await validateCommand({
			workflowsPath,
			strictMode: true,
			includeOnlyActions: ["org/two"],
		});
		expect(process.exitCode).toBe(4);
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("fails strict mode for dynamic references without sending them to GitHub", async () => {
		await fs.writeFile(
			file,
			`jobs:\n  build:\n    steps:\n      - uses: \${{ matrix.action }}\n`,
		);
		await validateCommand({ workflowsPath, strictMode: true });
		expect(process.exitCode).toBe(4);
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("preflights every file before remote checks", async () => {
		await fs.writeFile(join(workflowsPath, "bad.yml"), "jobs: [\n");
		const result = await new ValidateCommand({ workflowsPath }).execute();
		expect(result).toMatchObject({ success: false, exitCode: 1 });
		expect(result.error).toContain("bad.yml");
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("produces stable, ordered validation rows regardless of completion order and strict mode", async () => {
		await fs.writeFile(
			join(workflowsPath, "a.yml"),
			`jobs:\n  reuse:\n    uses: org/two/.github/workflows/Build.yml@${SHA}\n`,
		);
		vi.mocked(Resolver.prototype.validateSha).mockImplementation(
			async (_owner, repo) =>
				repo === "two"
					? { code: "rate_limited", retryAfterSeconds: 30 }
					: { sha: SHA },
		);
		const options = { workflowsPath, outputFormat: "json" as const };
		const advisory = await new ValidateCommand(options).execute();
		const strict = await new ValidateCommand({
			...options,
			strictMode: true,
		}).execute();
		expect(advisory.exitCode).toBe(0);
		expect(strict.exitCode).toBe(4);
		const output = vi.mocked(console.log).mock.calls.flat();
		expect(output).toHaveLength(2);
		expect(output[0]).toBe(output[1]);
		const { report } = JSON.parse(output[0]);
		expect(report).toMatchObject({
			complete: true,
			checkTargets: false,
			errors: [],
			totals: {
				files: 2,
				references: 6,
				verified: 2,
				unverified: 1,
				unpinned: 1,
				skipped: 2,
			},
		});
		expect(report.results[0]).toMatchObject({
			line: 3,
			column: 11,
			kind: "reusable-workflow",
			pinStatus: "pinned",
			outcome: "unverified",
			sha: SHA,
			code: "rate_limited",
			retryAfterSeconds: 30,
		});
		expect(report.results[0].file).toMatch(/\/a.yml$/);
		expect(report.results[1]).toMatchObject({
			line: 4,
			column: 15,
			kind: "step",
			pinStatus: "pinned",
			outcome: "verified",
		});
		expect(Resolver.prototype.validateSha).toHaveBeenCalledTimes(4);
	});

	it("reports parse failure without claiming checks on any file or querying GitHub", async () => {
		await fs.writeFile(
			join(workflowsPath, "bad.yml"),
			"name: private-test-token\njobs: [",
		);
		const options = {
			workflowsPath,
			outputFormat: "json" as const,
			verbose: true,
			githubToken: "private-test-token",
		};
		const result = await new ValidateCommand(options).execute();
		expect(result.exitCode).toBe(1);
		const stdout = vi.mocked(console.log).mock.calls.flat().join("");
		const stderr = vi.mocked(console.error).mock.calls.flat().join("");
		expect(JSON.parse(stdout).report).toMatchObject({
			complete: false,
			checkTargets: false,
			results: [],
			totals: {
				files: 2,
				references: 0,
				verified: 0,
				unverified: 0,
				unpinned: 0,
				skipped: 0,
			},
			errors: [
				{
					file: expect.stringMatching(/bad.yml$/),
					code: "input_error",
					line: 2,
					column: 8,
				},
			],
		});
		expect(stderr).toContain("bad.yml");
		expect(stdout + stderr).not.toContain("private-test-token");
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("rejects workflow overwrite for a valid or incomplete scan", async () => {
		for (const text of [workflow, "jobs: [", Buffer.from([0xff])]) {
			await fs.writeFile(file, text);
			const result = await new ValidateCommand({
				workflowsPath,
				outputFormat: "json",
				outputFile: file,
			}).execute();
			expect(result.exitCode).toBe(1);
			expect(result.error).toMatch(/Cannot (?:overwrite|safely write)/);
			expect(await fs.readFile(file)).toEqual(Buffer.from(text));
		}
		expect(console.log).not.toHaveBeenCalled();
	});

	it.skipIf(process.platform === "win32")(
		"refuses both direct symlinks and directory aliases to workflow inputs",
		async () => {
			const alias = join(workflowsPath, "alias");
			const link = join(workflowsPath, "report.json");
			await fs.symlink(workflowsPath, alias, "dir");
			await fs.symlink(file, link);
			for (const outputFile of [link, join(alias, "ci.yml")]) {
				const result = await new ValidateCommand({
					workflowsPath,
					outputFormat: "json",
					outputFile,
				}).execute();
				expect(result.exitCode).toBe(1);
				expect(await fs.readFile(file, "utf8")).toBe(workflow);
			}
		},
	);

	it("writes incomplete input reports atomically to nested JSON destinations", async () => {
		const outputFile = join(workflowsPath, "reports", "validation.json");
		for (const text of ["jobs: [", Buffer.from([0xff])]) {
			await fs.writeFile(file, text);
			const result = await new ValidateCommand({
				workflowsPath,
				outputFormat: "json",
				outputFile,
			}).execute();
			expect(result.exitCode).toBe(1);
			expect(
				JSON.parse(await fs.readFile(outputFile, "utf8")).report,
			).toMatchObject({
				complete: false,
				errors: [{ code: "input_error" }],
				results: [],
			});
		}
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
		expect(console.log).not.toHaveBeenCalled();
	});

	it("keeps an empty advisory scan distinct from a strict input failure", async () => {
		await fs.unlink(file);
		for (const strictMode of [false, true]) {
			await validateCommand({
				workflowsPath,
				strictMode,
				outputFormat: "json",
			});
			expect(process.exitCode).toBe(strictMode ? 1 : 0);
			const output = vi.mocked(console.log).mock.calls.flat().at(-1);
			expect(JSON.parse(output).report).toMatchObject({
				complete: !strictMode,
				results: [],
				totals: { files: 0, references: 0 },
				errors: strictMode
					? [{ code: "input_error", message: "No workflow files found." }]
					: [],
			});
		}
	});

	it("preserves parseable JSON for runner syntax and redacts credentials in workflow text", async () => {
		await fs.writeFile(
			file,
			`jobs:
  ci:
    steps:
      - uses: "./local/##[test]"
      - uses: org/one@private-test-token
      - uses: org/two@ghp_abcSECRET
`,
		);
		await validateCommand({
			workflowsPath,
			verbose: true,
			outputFormat: "json",
			githubToken: "private-test-token",
		});
		const stdout = vi.mocked(console.log).mock.calls.flat().join("");
		const stderr = vi.mocked(console.error).mock.calls.flat().join("");
		expect(stdout + stderr).not.toMatch(
			/private-test-token|ghp_abcSECRET|##\[/,
		);
		expect(JSON.parse(stdout).report.results[0].uses).toBe("./local/##[test]");
	});

	it("retains the console summary with shared scan formats and supports saving it explicitly", async () => {
		await validateCommand({ workflowsPath, outputFormat: "sarif" });
		expect(console.log).toHaveBeenCalledWith(
			"Verified 2  ·  Unpinned 1  ·  Unverified 0  ·  Skipped 2",
		);
		const outputFile = join(workflowsPath, "summary.txt");
		await validateCommand({
			workflowsPath,
			outputFormat: "console",
			outputFile,
		});
		expect(await fs.readFile(outputFile, "utf8")).toBe(
			"Verified 2  ·  Unpinned 1  ·  Unverified 0  ·  Skipped 2\n",
		);
		expect(console.log).toHaveBeenCalledTimes(1);
	});

	it("warns on an empty directory, and fails in strict mode", async () => {
		await fs.unlink(file);
		await validateCommand({ workflowsPath });
		expect(process.exitCode).toBe(0);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("No workflow files"),
		);
		await validateCommand({ workflowsPath, strictMode: true });
		expect(process.exitCode).toBe(1);
	});
});
