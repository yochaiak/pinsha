#!/usr/bin/env node
import * as fs from "node:fs/promises";
import { Command, InvalidArgumentError } from "commander";
import { initCommand } from "./commands/init.js";
import { pinCommand } from "./commands/pin.js";
import { scanCommand } from "./commands/scan.js";
import { validateCommand } from "./commands/validate.js";
import { ConfigLoader } from "./config/config-loader.js";
import type { CLIOptions } from "./types/index.js";

const OUTPUT_FORMATS = ["json", "markdown", "console", "html"] as const;
type OutputFmt = (typeof OUTPUT_FORMATS)[number];

function assertOutputFormat(v: string): OutputFmt {
	if (!OUTPUT_FORMATS.includes(v as OutputFmt)) {
		throw new InvalidArgumentError(
			`Invalid output format "${v}". Choose one of: ${OUTPUT_FORMATS.join(", ")}`,
		);
	}
	return v as OutputFmt;
}

async function readPkg(): Promise<{ version: string; description: string }> {
	// Safe in ESM with TS/Node: keeps working when bundled to dist/
	const txt = await fs.readFile(
		new URL("../package.json", import.meta.url),
		"utf-8",
	);
	return JSON.parse(txt) as { version: string; description: string };
}

function mergeOptions(
	parent: Record<string, unknown>,
	cmd: Record<string, unknown>,
	cfg: Partial<CLIOptions>,
): CLIOptions {
	// Precedence: config < command flags < parent/global flags/env
	const githubToken =
		(parent["githubToken"] as string | undefined) ??
		process.env.GITHUB_TOKEN ??
		cfg.githubToken;
	return {
		...cfg,
		...cmd,
		...parent,
		githubToken,
	};
}

export async function setupCLI(): Promise<Command> {
	const pkg = await readPkg();
	const program = new Command();

	program
		.name("pinsha")
		.description(pkg.description)
		.version(pkg.version)
		.option("-c, --config <path>", "Path to configuration file")
		.option("--github-token <token>", "GitHub personal access token")
		.option("-v, --verbose", "Enable verbose output", false)
		.option(
			"--git-protocol <protocol>",
			"Git protocol to use (https or ssh)",
			"https",
		)
		.option(
			"--ssh-key-path <path>",
			"Path to SSH private key for git operations",
		)
		.option("--known-hosts-path <path>", "Path to known_hosts file for SSH")
		.option(
			"--include-pr-refs",
			"Include pull request refs in resolution",
			false,
		)
		.option(
			"--unsafe-allow-insecure-ssl",
			"Allow insecure SSL connections (not recommended)",
			false,
		)
		.option(
			"--unsafe-allow-insecure-ssh",
			"Allow insecure SSH connections (not recommended)",
			false,
		)
		.option(
			"--no-git-resolver",
			"Disable git resolver and use GitHub API only",
			false,
		)
		.showHelpAfterError()
		.allowUnknownOption(false)
		.addHelpText(
			"after",
			`
Examples:
  # Scan with defaults
  pinsha scan

  # Scan, save markdown to file
  pinsha scan -o markdown -f report.md

  # Pin actions in a custom workflows dir (dry-run)
  pinsha pin -w .github/workflows --dry-run

  # Validate and fail CI if issues found
  pinsha validate --strict-mode
`,
		);

	// Shared loader
	async function loadConfigMaybe(path?: string): Promise<Partial<CLIOptions>> {
		if (!path) return {};
		const loader = new ConfigLoader();
		return loader.loadConfig(path);
	}

	program
		.command("scan")
		.description(
			"Scan GitHub Actions workflows for unpinned actions",
		)
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option(
			"-o, --output-format <format>",
			`Output format (${OUTPUT_FORMATS.join("|")})`,
			assertOutputFormat,
			"console",
		)
		.option("-f, --output-file <path>", "Output file path")
		.option(
			"--max-concurrency <n>",
			"Limit concurrent API calls",
			(v) => Number(v),
			undefined,
		)
		.option("--exclude-actions <actions...>", "Actions to exclude from scanning")
		.option(
			"--include-only-actions <actions...>",
			"Only scan these specific actions",
		)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await scanCommand(merged);
		});

	program
		.command("pin")
		.alias("fix")
		.description("Pin all unpinned GitHub Actions to their current SHA")
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option(
			"-d, --dry-run",
			"Show what would be changed without making changes",
			false,
		)
		.option("--exclude-actions <actions...>", "Actions to exclude from pinning")
		.option(
			"--include-only-actions <actions...>",
			"Only pin these specific actions",
		)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await pinCommand(merged);
		});

	program
		.command("validate")
		.description("Validate that all actions are properly pinned")
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option("--strict-mode", "Exit with error code if any issues found", false)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await validateCommand(merged);
		});

	program
		.command("init")
		.description("Initialize a pinsha configuration file")
		.option(
			"--format <format>",
			"Configuration file format (json|yaml)",
			"yaml",
		)
		.action(async (options: { format: "json" | "yaml" }) => {
			await initCommand(options);
		});

	return program;
}

// Only run if this is the main module
if (import.meta.url === `file://${process.argv[1]}`) {
	try {
		const cli = await setupCLI();
		await cli.parseAsync(process.argv);
	} catch (error) {
		// Handle different error types
		if (error && typeof error === 'object' && 'code' in error) {
			const errorCode = (error as any).code;
			
			// Handle specific Commander.js errors
			if (errorCode === 'commander.unknownCommand') {
				// Commander already shows help, just exit
				process.exitCode = 1;
			} else if (errorCode === 'commander.invalidArgument') {
				// Commander shows the error, just exit
				process.exitCode = 1;
			} else if (errorCode === 'commander.help') {
				// Help was displayed, exit cleanly
				process.exitCode = 0;
			} else {
				// Unknown error code
				const msg = 'message' in error ? (error as any).message : String(error);
				console.error(`Error: ${msg}`);
				process.exitCode = 1;
			}
		} else {
			// Generic error handling
			const message = error instanceof Error ? error.message : String(error);
			console.error(`Error: ${message}`);
			console.error(`\nRun 'pinsha --help' for usage information.`);
			process.exitCode = 1;
		}
	}
}
