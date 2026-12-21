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
