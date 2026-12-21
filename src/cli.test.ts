import { describe, it, expect, vi, beforeEach } from "vitest";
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
	beforeEach(() => vi.clearAllMocks());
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
});
