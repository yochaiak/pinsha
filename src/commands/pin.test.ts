import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import { PinCommand, pinCommand } from "./pin.js";

const SHA = "f".repeat(40);
const workflow = `jobs:
  build:
    steps:
      - uses: 'org/tool/subpath@v1' # keep me
      - uses: other/tool@main
      - uses: org/existing@${SHA}
      - uses: ./local
      - uses: docker://alpine:latest
`;
const resolved = new Map([
	["v1", { sha: SHA }],
	["main", { sha: SHA }],
]);

describe("pin", () => {
	let workflowsPath: string;
	let file: string;
	const savedExitCode = process.exitCode;

	beforeEach(async () => {
		workflowsPath = await fs.mkdtemp(join(tmpdir(), "pinsha-pin-"));
		file = join(workflowsPath, "ci.yml");
		await fs.writeFile(file, workflow);
		vi.spyOn(Resolver.prototype, "resolveBatch").mockResolvedValue(resolved);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(async () => {
		process.exitCode = savedExitCode;
		vi.restoreAllMocks();
		await fs.rm(workflowsPath, { recursive: true, force: true });
	});

	it("previews exact refs with subpaths and source lines without writing", async () => {
		const result = await new PinCommand({
			workflowsPath,
			dryRun: true,
		}).execute();
		expect(result).toMatchObject({
			exitCode: 0,
			success: true,
			data: { pinned: 2, skipped: 3, failed: 0 },
		});
		expect(console.log).toHaveBeenCalledWith(
			expect.stringContaining(
				`ci.yml:4  org/tool/subpath@v1 → org/tool/subpath@${SHA}`,
			),
		);
		expect(console.log).toHaveBeenCalledWith(
			expect.stringContaining("[DRY RUN] Would pin 2"),
		);
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("rewrites only matching refs, honoring exclusions, comments, and file permissions", async () => {
		await fs.chmod(file, 0o640);
		const result = await new PinCommand({
			workflowsPath,
			verbose: true,
			excludeActions: ["other/*"],
		}).execute();
		expect(result).toMatchObject({ success: true, data: { pinned: 1 } });
		expect(Resolver.prototype.resolveBatch).toHaveBeenCalledExactlyOnceWith(
			"org",
			"tool",
			["v1"],
		);
		expect(await fs.readFile(file, "utf8")).toBe(
			workflow.replace("@v1", `@${SHA}`),
		);
		if (process.platform !== "win32")
			expect((await fs.stat(file)).mode & 0o777).toBe(0o640);
	});

	it("avoids all resolver calls when the selected actions are pinned", async () => {
		await pinCommand({ workflowsPath, includeOnlyActions: ["org/existing"] });
		expect(process.exitCode).toBe(0);
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("does not touch a file twice", async () => {
		await pinCommand({ workflowsPath });
		const pinned = await fs.readFile(file, "utf8");
		expect(pinned).toBe(
			workflow.replace("@v1", `@${SHA}`).replace("@main", `@${SHA}`),
		);
		vi.mocked(Resolver.prototype.resolveBatch).mockClear();
		await pinCommand({ workflowsPath });
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(await fs.readFile(file, "utf8")).toBe(pinned);
	});

	it("checks all YAML before editing any files", async () => {
		await fs.writeFile(join(workflowsPath, "broken.yml"), "jobs: [\n");
		const result = await new PinCommand({ workflowsPath }).execute();
		expect(result).toMatchObject({ success: false, exitCode: 1 });
		expect(result.error).toContain("broken.yml");
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("fails a dry run when no refs resolve", async () => {
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(new Map());
		const result = await new PinCommand({
			workflowsPath,
			dryRun: true,
		}).execute();
		expect(result).toMatchObject({
			success: false,
			exitCode: 2,
			data: { failed: 2, pinned: 0 },
		});
		expect(process.exitCode).toBe(2);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("org/tool/subpath@v1"),
		);
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("provides structured lookup reasons and retry advice per failed use", async () => {
		const failure = { code: "rate_limited", retryAfterSeconds: 33 } as const;
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(
			new Map([["v1", failure]]),
		);
		const result = await new PinCommand({
			workflowsPath,
			includeOnlyActions: ["org/tool"],
		}).execute();
		expect(
			result.data.details.filter((detail) => detail.status === "failed"),
		).toMatchObject([
			{ action: "org/tool/subpath@v1", status: "failed", ...failure },
		]);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining(
				"[rate_limited] GitHub API rate limit reached. Retry in 33s.",
			),
		);
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("returns a partial failure and saves only the successfully resolved ref", async () => {
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(
			new Map([["v1", { sha: SHA }]]),
		);
		const result = await new PinCommand({ workflowsPath }).execute();
		expect(result).toMatchObject({
			success: false,
			exitCode: 3,
			data: { failed: 1, pinned: 1 },
		});
		expect(await fs.readFile(file, "utf8")).toBe(
			workflow.replace("@v1", `@${SHA}`),
		);
	});

	it("never discards a workflow edit made while resolving refs", async () => {
		const edited = `${workflow}# adding a job\n`;
		vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
			async () => {
				await fs.writeFile(file, edited);
				return resolved;
			},
		);
		const result = await new PinCommand({ workflowsPath }).execute();
		expect(result).toMatchObject({
			success: false,
			exitCode: 2,
			data: { failed: 2, pinned: 0 },
		});
		expect(result.warnings[0]).toContain("changed during pinning");
		expect(await fs.readFile(file, "utf8")).toBe(edited);
		expect(await fs.readdir(workflowsPath)).toEqual(["ci.yml"]);
	});

	it("never recreates an input deleted while resolving refs", async () => {
		vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
			async () => {
				await fs.unlink(file);
				return resolved;
			},
		);
		await pinCommand({ workflowsPath });
		expect(process.exitCode).toBe(2);
		expect(await fs.readdir(workflowsPath)).toEqual([]);
	});

	it("warns on dynamic references and leaves them unchanged", async () => {
		const dynamic = `jobs:\n  build:\n    steps:\n      - uses: \${{ matrix.action }}\n`;
		await fs.writeFile(file, dynamic);
		const result = await new PinCommand({ workflowsPath }).execute();
		expect(result.data.skipped).toBe(1);
		expect(result.warnings[0]).toContain("dynamic");
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(await fs.readFile(file, "utf8")).toBe(dynamic);
	});

	it("preserves UTF-8 BOM and CRLF in a pinned workflow", async () => {
		const text = `\uFEFF${workflow.replaceAll("\n", "\r\n")}`;
		await fs.writeFile(file, text);
		await pinCommand({ workflowsPath });
		expect(process.exitCode).toBe(0);
		expect(await fs.readFile(file, "utf8")).toBe(
			text.replace("@v1", `@${SHA}`).replace("@main", `@${SHA}`),
		);
	});

	it("refuses to replace invalid UTF-8 with lossy text", async () => {
		const bytes = Buffer.concat([
			Buffer.from(`${workflow}# `),
			Buffer.from([0xff]),
		]);
		await fs.writeFile(file, bytes);
		const result = await new PinCommand({ workflowsPath }).execute();
		expect(result.exitCode).toBe(1);
		expect(result.error).toContain("UTF-8");
		expect(await fs.readFile(file)).toEqual(bytes);
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
	});

	it("warns on an empty workflow directory", async () => {
		await fs.unlink(file);
		await pinCommand({ workflowsPath });
		expect(process.exitCode).toBe(0);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("No workflow files"),
		);
	});

	describe("patch mode", () => {
		beforeEach(() => {
			vi.spyOn(process, "cwd").mockReturnValue(workflowsPath);
			vi.spyOn(process.stdout, "write").mockImplementation(() => true);
		});

		it("emits exactly one patch to stdout and leaves the workflow alone", async () => {
			const result = await new PinCommand({
				workflowsPath,
				patch: true,
				verbose: true,
				dryRun: true,
			}).execute();
			expect(result).toMatchObject({
				success: true,
				exitCode: 0,
				data: { pinned: 2, skipped: 3 },
			});
			expect(console.log).not.toHaveBeenCalled();
			expect(console.error).toHaveBeenCalledWith(
				expect.stringContaining("Would pin 2"),
			);
			expect(process.stdout.write).toHaveBeenCalledExactlyOnceWith(
				expect.stringContaining(
					`+      - uses: 'org/tool/subpath@${SHA}' # keep me\n+      - uses: other/tool@${SHA}\n`,
				),
			);
			expect(await fs.readFile(file, "utf8")).toBe(workflow);
		});

		it("emits nothing on clean inputs", async () => {
			await pinCommand({
				workflowsPath,
				patch: true,
				includeOnlyActions: ["org/existing"],
			});
			expect(process.exitCode).toBe(0);
			expect(process.stdout.write).not.toHaveBeenCalled();
			expect(console.log).not.toHaveBeenCalled();
		});

		it.each([
			["dynamic", `org/tool@\${{ matrix.version }}`],
			["unresolved", "org/tool@missing"],
		])(
			"withholds successful edits if another ref is %s",
			async (_, replacement) => {
				const content = workflow.replace("other/tool@main", replacement);
				await fs.writeFile(file, content);
				const result = await new PinCommand({
					workflowsPath,
					patch: true,
				}).execute();
				expect(result).toMatchObject({
					success: false,
					exitCode: 2,
					data: { pinned: 1, failed: 1 },
				});
				expect(process.stdout.write).not.toHaveBeenCalled();
				expect(console.error).toHaveBeenCalledWith(
					expect.stringContaining("No patch emitted"),
				);
				expect(await fs.readFile(file, "utf8")).toBe(content);
			},
		);

		it("refuses to preview an input changed during resolution", async () => {
			const content = `${workflow}# change\n`;
			vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
				async () => {
					await fs.writeFile(file, content);
					return resolved;
				},
			);
			const result = await new PinCommand({
				workflowsPath,
				patch: true,
			}).execute();
			expect(result.exitCode).toBe(2);
			expect(result.warnings[0]).toContain("changed during pinning");
			expect(process.stdout.write).not.toHaveBeenCalled();
			expect(await fs.readFile(file, "utf8")).toBe(content);
		});
	});
});
