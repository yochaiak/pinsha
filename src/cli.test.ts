import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupCLI } from "./cli.js";
import { initCommand } from "./commands/init.js";
import { pinCommand } from "./commands/pin.js";
import { scanCommand } from "./commands/scan.js";
import { updateCommand } from "./commands/update.js";
import { validateCommand } from "./commands/validate.js";

vi.mock("./commands/init.js", () => ({ initCommand: vi.fn() }));
vi.mock("./commands/scan.js", () => ({ scanCommand: vi.fn() }));
vi.mock("./commands/update.js", () => ({ updateCommand: vi.fn() }));
vi.mock("./commands/validate.js", () => ({ validateCommand: vi.fn() }));
vi.mock("./commands/pin.js", () => ({ pinCommand: vi.fn() }));

async function run(...args: string[]) {
	const cmd = await setupCLI();
	await cmd.parseAsync(args, { from: "user" });
}

describe("command dispatch", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("PINSHA_WORKFLOWS_PATH", undefined);
	});
	afterEach(() => vi.unstubAllEnvs());
	it("passes through explicitly supplied global options on either side of fix", async () => {
		await run(
			"--max-concurrency",
			"8",
			"fix",
			"--git-protocol",
			"ssh",
			"--ssh-key-path",
			"key",
			"--known-hosts-path",
			"hosts",
			"--include-pr-refs",
			"--unsafe-allow-insecure-ssl",
			"--unsafe-allow-insecure-ssh",
			"--no-git-resolver",
			"-d",
		);
		expect(pinCommand).toHaveBeenCalledWith(
			expect.objectContaining({
				maxConcurrency: 8,
				gitProtocol: "ssh",
				sshKeyPath: "key",
				knownHostsPath: "hosts",
				includePRRefs: true,
				unsafeAllowInsecureSSL: true,
				unsafeAllowInsecureSSH: true,
				useGitResolverFirst: false,
				dryRun: true,
			}),
		);
	});
	it("propagates strict mode and scan format", async () => {
		await run("scan", "--strict-mode", "-o", "markdown", "-f", "report.md");
		expect(scanCommand).toHaveBeenCalledWith(
			expect.objectContaining({
				outputFormat: "markdown",
				outputFile: "report.md",
				strictMode: true,
			}),
		);
	});
	it("dispatches repository scans with all selected manifests and a baseline", async () => {
		await run(
			"scan",
			"--repository",
			"--manifest",
			"tools/setup/action.yml",
			"--manifest",
			"tools/build/action.yaml",
			"--baseline",
			"base.json",
		);
		expect(scanCommand).toHaveBeenCalledWith(
			expect.objectContaining({
				repository: true,
				manifests: ["tools/setup/action.yml", "tools/build/action.yaml"],
				baseline: "base.json",
			}),
		);
		await expect(run("scan", "--manifest", "action.yml")).rejects.toThrow(
			/requires scan --repository/,
		);
		await expect(
			run("scan", "--repository", "-w", "workflows"),
		).rejects.toThrow(/either --repository/);
	});
	it("passes exact update selectors outside the shared config", async () => {
		const from = "a".repeat(40);
		await run(
			"update",
			"org/tool",
			"--from",
			from,
			"--to",
			"1.2.3",
			"--annotate-version",
			"--no-git-resolver",
		);
		expect(updateCommand).toHaveBeenCalledExactlyOnceWith(
			{ repository: "org/tool", from, to: "1.2.3" },
			expect.objectContaining({
				annotateVersion: true,
				useGitResolverFirst: false,
			}),
		);
	});
	it("supports filters on validate", async () => {
		await run(
			"validate",
			"-o",
			"json",
			"--output-file",
			"validation.json",
			"--exclude-actions",
			"foo/*",
			"bar/*",
			"--include-only-actions",
			"*/setup",
			"-v",
		);
		expect(validateCommand).toHaveBeenCalledWith(
			expect.objectContaining({
				outputFormat: "json",
				outputFile: "validation.json",
				excludeActions: ["foo/*", "bar/*"],
				includeOnlyActions: ["*/setup"],
				verbose: true,
			}),
		);
	});
	it("initializes YAML by default", async () => {
		await run("init");
		expect(initCommand).toHaveBeenCalledWith("yaml");
	});
	it("passes the patch flag through without requiring a separate dry run", async () => {
		await run("pin", "--patch");
		expect(pinCommand).toHaveBeenCalledWith(
			expect.objectContaining({ patch: true }),
		);
	});

	it("restricts JSON reviews to pin previews and keeps the path outside shared configuration", async () => {
		const cli = await setupCLI();
		expect(
			cli.commands
				.filter((cmd) =>
					cmd.options.some((opt) => opt.long === "--report-json"),
				)
				.map((cmd) => cmd.name()),
		).toEqual(["pin"]);
		const review = ["--report-json", "my review.json"];
		vi.stubEnv("PINSHA_DRY_RUN", "false");
		await expect(run("pin", ...review)).rejects.toThrow(
			/requires --patch or --dry-run/,
		);
		for (const value of ["", " ", "-"])
			await expect(
				run("pin", "--patch", `--report-json=${value}`),
			).rejects.toThrow(/file path/);
		expect(pinCommand).not.toHaveBeenCalled();

		await run("pin", "--patch", ...review);
		await run("fix", ...review, "-d");
		vi.stubEnv("PINSHA_DRY_RUN", "true");
		await run("pin", ...review);
		for (const [options] of vi.mocked(pinCommand).mock.calls) {
			expect(options.pinReportPath).toEqual("my review.json");
			expect(options.patch || options.dryRun).toBe(true);
			expect(options).not.toHaveProperty("outputFile");
		}
		expect(pinCommand).toHaveBeenCalledTimes(3);
	});

	describe("workflow scope", () => {
		const from = "a".repeat(40);
		const selectors = ["org/tool", "--from", from, "--to", "v1.2.3"];
		const selection = [
			"--repository",
			"--manifest",
			"tools/first/action.yml",
			"--manifest",
			"tools/second/action.yaml",
		];
		const scope = {
			repository: true,
			manifests: ["tools/first/action.yml", "tools/second/action.yaml"],
		};

		it("threads the Git base through each command independently of update selectors", async () => {
			const args = ["--changed-from", "HEAD~1"];
			const scope = { changedFrom: "HEAD~1" };
			await run("scan", ...args, "--trace-local");
			await run("validate", ...args, "--trace-local");
			await run("fix", ...args, "--patch");
			await run("update", ...selectors, ...args);
			for (const command of [scanCommand, validateCommand])
				expect(command).toHaveBeenCalledWith(
					expect.objectContaining({ ...scope, traceLocal: true }),
				);
			expect(pinCommand).toHaveBeenCalledWith(
				expect.objectContaining({ ...scope, patch: true }),
			);
			expect(updateCommand).toHaveBeenCalledWith(
				expect.objectContaining({ from }),
				expect.objectContaining(scope),
			);
		});

		it.each(["scan", "pin", "update", "validate"])(
			"guards --changed-from selectors before %s starts",
			async (name) => {
				const args = [name, ...(name === "update" ? selectors : [])];
				await expect(run(...args, "--changed-from=")).rejects.toThrow(
					/local Git commit/,
				);
				args.push("--changed-from", "HEAD");
				for (const other of [
					["--repository"],
					["--manifest", "action.yml"],
					["--file", "action.yml"],
					["-w", ".github/workflows"],
					...(name === "scan" ? [["--baseline", "base.json"]] : []),
				]) {
					await expect(
						run(...args, ...other, "-c", "missing-config.yml"),
					).rejects.toThrow(/--changed-from/);
				}
				vi.stubEnv("PINSHA_WORKFLOWS_PATH", "custom");
				await expect(run(...args)).rejects.toThrow(
					/custom workflowsPath.*--changed-from/,
				);
				expect(scanCommand).not.toHaveBeenCalled();
				expect(pinCommand).not.toHaveBeenCalled();
				expect(updateCommand).not.toHaveBeenCalled();
				expect(validateCommand).not.toHaveBeenCalled();
			},
		);

		it("keeps individually selected paths distinct from report output paths", async () => {
			const files = [".github/workflows/ci.yml", "tools/action.yml"];
			const flags = files.flatMap((file) => ["--file", file]);
			await run("scan", ...flags, "-f", "scan.json");
			await run("fix", ...flags);
			await run("update", ...selectors, ...flags);
			await run("validate", ...flags, "--trace-local", "-f", "validation.json");
			expect(scanCommand).toHaveBeenCalledWith(
				expect.objectContaining({ files, outputFile: "scan.json" }),
			);
			expect(pinCommand).toHaveBeenCalledWith(
				expect.objectContaining({ files }),
			);
			expect(updateCommand).toHaveBeenCalledWith(
				expect.objectContaining({ repository: "org/tool" }),
				expect.objectContaining({ files }),
			);
			expect(validateCommand).toHaveBeenCalledWith(
				expect.objectContaining({
					files,
					traceLocal: true,
					outputFile: "validation.json",
				}),
			);
		});

		it.each(["scan", "pin", "update", "validate"])(
			"rejects mixed --file scopes before reading inputs for %s",
			async (name) => {
				const args = [
					name,
					...(name === "update" ? selectors : []),
					"--file",
					"action.yml",
				];
				for (const other of [
					["--repository"],
					["--manifest", "x/action.yml"],
					["-w", ".github/workflows"],
				]) {
					await expect(
						run(...args, ...other, "-c", "missing-config.yml"),
					).rejects.toThrow(/Use --file without/);
				}
				vi.stubEnv("PINSHA_WORKFLOWS_PATH", "other");
				await expect(run(...args)).rejects.toThrow(/custom workflowsPath/);
				expect(scanCommand).not.toHaveBeenCalled();
				expect(pinCommand).not.toHaveBeenCalled();
				expect(updateCommand).not.toHaveBeenCalled();
				expect(validateCommand).not.toHaveBeenCalled();
			},
		);

		it("keeps the update repository separate from the chosen files", async () => {
			await run("update", ...selection, ...selectors);
			expect(updateCommand).toHaveBeenCalledExactlyOnceWith(
				{ repository: "org/tool", from, to: "v1.2.3" },
				expect.objectContaining(scope),
			);
			await run("fix", "--patch", ...selection);
			expect(pinCommand).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ ...scope, patch: true }),
			);
		});

		it("exposes local tracing for scan and validate only", async () => {
			const cli = await setupCLI();
			expect(
				cli.commands
					.filter((cmd) =>
						cmd.options.some((opt) => opt.long === "--trace-local"),
					)
					.map((cmd) => cmd.name()),
			).toEqual(["scan", "validate"]);
			await run("validate", "--check-targets", "--trace-local", ...selection);
			expect(validateCommand).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					...scope,
					checkTargets: true,
					traceLocal: true,
				}),
			);
		});

		it("keeps the original default and single-directory behavior", async () => {
			await run("pin");
			await run("update", ...selectors, "-w", "custom");
			await run("validate");
			const pin = vi.mocked(pinCommand).mock.calls[0]?.[0];
			const update = vi.mocked(updateCommand).mock.calls[0]?.[1];
			const validate = vi.mocked(validateCommand).mock.calls[0]?.[0];
			expect(pin?.workflowsPath).toBe(".github/workflows");
			expect(update?.workflowsPath).toBe("custom");
			expect(validate?.workflowsPath).toBe(".github/workflows");
			for (const options of [pin, update, validate]) {
				expect(options).not.toHaveProperty("repository");
				expect(options).not.toHaveProperty("manifests");
				expect(options).not.toHaveProperty("files");
				expect(options).not.toHaveProperty("changedFrom");
				expect(options).not.toHaveProperty("traceLocal");
			}
		});

		it.each(["pin", "update", "validate"])(
			"rejects incompatible scopes for %s before dispatch",
			async (name) => {
				const args = name === "update" ? [name, ...selectors] : [name];
				await expect(run(...args, "--manifest", "action.yml")).rejects.toThrow(
					`requires ${name} --repository`,
				);
				await expect(
					run(...args, "--repository", "-w", ".github/workflows"),
				).rejects.toThrow("either --repository");
				vi.stubEnv("PINSHA_WORKFLOWS_PATH", "custom");
				await expect(run(...args, "--repository")).rejects.toThrow(
					"custom workflowsPath",
				);
				expect(pinCommand).not.toHaveBeenCalled();
				expect(updateCommand).not.toHaveBeenCalled();
				expect(validateCommand).not.toHaveBeenCalled();
			},
		);

		it("applies configured tracing to scan without expanding edits or online validation", async () => {
			const directory = await mkdtemp(join(tmpdir(), "pinsha scope "));
			const config = join(directory, "policy.yml");
			try {
				await writeFile(config, "traceLocal: true\n");
				const args = ["-c", config, ...selection];
				await run("scan", ...args);
				await run("pin", ...args);
				await run("update", ...selectors, ...args);
				await run("validate", ...args);
				await run("validate", ...args, "--trace-local");
				expect(vi.mocked(scanCommand).mock.calls[0]?.[0].traceLocal).toBe(true);
				expect(vi.mocked(pinCommand).mock.calls[0]?.[0].traceLocal).toBe(false);
				expect(vi.mocked(updateCommand).mock.calls[0]?.[1].traceLocal).toBe(
					false,
				);
				expect(
					vi
						.mocked(validateCommand)
						.mock.calls.map(([options]) => options.traceLocal),
				).toEqual([false, true]);
				await writeFile(config, "workflowsPath: other\n");
				await expect(run("pin", ...args)).rejects.toThrow(
					"custom workflowsPath",
				);
				await expect(run("update", ...selectors, ...args)).rejects.toThrow(
					"custom workflowsPath",
				);
				await expect(run("validate", ...args)).rejects.toThrow(
					"custom workflowsPath",
				);
			} finally {
				await rm(directory, { recursive: true, force: true });
			}
		});
	});
});
