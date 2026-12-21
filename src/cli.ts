import { Command, Option } from "commander";
import type { CLIOptions } from "./types/index.js";
import { getPackageMetadata } from "./utils/version.js";

function collectPath(path: string, paths: string[] = []): string[] {
	paths.push(path);
	return paths;
}

async function optionsFor(command: Command): Promise<CLIOptions> {
	const {
		baseline,
		changedFrom,
		config,
		from: _from,
		to: _to,
		gitResolver,
		includePrRefs,
		patch,
		reportJson,
		repository: repositoryScope,
		file,
		manifest,
		unsafeAllowInsecureSsl,
		unsafeAllowInsecureSsh,
		...flags
	} = command.optsWithGlobals();
	// Reject conflicting explicit selectors before reading configuration or inputs.
	if (changedFrom !== undefined) {
		if (!changedFrom.trim())
			throw new Error("--changed-from requires a local Git commit.");
		if (baseline !== undefined)
			throw new Error(
				"Use --baseline with a full scan, without --changed-from.",
			);
		if (
			file ||
			repositoryScope ||
			manifest ||
			flags.workflowsPath !== undefined
		)
			throw new Error(
				"Use --changed-from without --file, --repository, --manifest or --workflows-path.",
			);
	}
	if (
		file &&
		(repositoryScope || manifest || flags.workflowsPath !== undefined)
	)
		throw new Error(
			"Use --file without --repository, --manifest or --workflows-path.",
		);
	const { loadOptions } = await import("./config/config-loader.js");
	const options = await loadOptions(config, {
		...flags,
		...(gitResolver === false && { useGitResolverFirst: false }),
		...(includePrRefs && { includePRRefs: true }),
		...(unsafeAllowInsecureSsl && { unsafeAllowInsecureSSL: true }),
		...(unsafeAllowInsecureSsh && { unsafeAllowInsecureSSH: true }),
	});
	// A scan configuration must never expand edits or network lookups.
	// Validation opts into tracing through an explicit flag.
	const name = command.name();
	if (name !== "scan" && options.traceLocal !== undefined)
		options.traceLocal = name === "validate" && flags.traceLocal === true;
	if (manifest && !repositoryScope)
		throw new Error(`--manifest requires ${name} --repository.`);
	if (
		repositoryScope &&
		(flags.workflowsPath !== undefined ||
			options.workflowsPath !== ".github/workflows")
	)
		throw new Error(
			"Use either --repository or --workflows-path. Remove any custom workflowsPath setting for repository discovery.",
		);
	if (file || changedFrom !== undefined) {
		if (options.workflowsPath !== ".github/workflows") {
			const flag = file ? "--file" : "--changed-from";
			throw new Error(
				`Remove the custom workflowsPath setting or PINSHA_WORKFLOWS_PATH before using ${flag}.`,
			);
		}
		if (file) options.files = file;
		else options.changedFrom = changedFrom;
	}
	if (baseline !== undefined) options.baseline = baseline;
	if (repositoryScope) options.repository = true;
	if (manifest) options.manifests = manifest;
	if (patch) options.patch = true;
	if (reportJson !== undefined) {
		if (!patch && !options.dryRun)
			throw new Error("--report-json requires --patch or --dry-run.");
		if (!reportJson.trim() || reportJson === "-")
			throw new Error("--report-json requires a separate file path.");
		options.pinReportPath = reportJson;
	}
	// Protect explicit configuration from reports, including empty comparisons.
	if (config && (reportJson !== undefined || changedFrom !== undefined))
		options.config = config;
	return options;
}

// Keep network clients out of the help, init and scan startup paths.
export async function setupCLI(): Promise<Command> {
	const pkg = await getPackageMetadata();
	const program = new Command()
		.name("pinsha")
		.description(pkg.description)
		.version(pkg.version)
		.option("-c, --config <path>", "Load a YAML or JSON configuration file")
		.option("-v, --verbose", "Print diagnostics to stderr")
		.option("--github-token <token>", "GitHub token (prefer GITHUB_TOKEN)")
		.option(
			"--max-concurrency <n>",
			"Parallel lookups, 1 to 32 (default 5)",
			Number,
		)
		.addOption(
			new Option(
				"--git-protocol <protocol>",
				"Git transport for pin and update",
			).choices(["https", "ssh"]),
		)
		.option("--ssh-key-path <path>", "SSH identity file")
		.option("--known-hosts-path <path>", "SSH known_hosts file")
		.option("--include-pr-refs", "Allow resolution of GitHub pull request refs")
		.option("--no-git-resolver", "Use only the GitHub API to resolve refs")
		.option(
			"--unsafe-allow-insecure-ssl",
			"Disable Git TLS verification (unsafe)",
		)
		.option(
			"--unsafe-allow-insecure-ssh",
			"Disable SSH host key verification (unsafe)",
		)
		.configureHelp({ showGlobalOptions: true })
		.showHelpAfterError()
		.addHelpText(
			"after",
			`
Examples:
  pinsha scan --strict-mode
  pinsha scan --changed-from origin/main --strict-mode
  pinsha scan --file .github/workflows/ci.yml --file tools/setup/action.yml
  pinsha scan --repository --manifest tools/setup/action.yml
  pinsha scan -o markdown -f report.md
  pinsha pin --dry-run
  pinsha pin --patch --report-json review.json > pinsha.patch
  pinsha update owner/repo --from <full-sha> --to v1.2.3 > update.patch
  pinsha validate --strict-mode
  pinsha scan -c .pinsha.yml
`,
		);

	function workflows(name: string, description: string) {
		const command = program
			.command(name)
			.description(description)
			.option(
				"-w, --workflows-path <path>",
				"Workflow directory (default .github/workflows)",
			)
			.option(
				"--changed-from <base>",
				"Select changed workflows and action manifests against a local Git commit, including new files",
			)
			.option<string[]>(
				"--file <path>",
				"Select one workflow or action manifest by repository-relative path (repeatable)",
				collectPath,
			)
			.option(
				"--repository",
				"Include workflows and action manifests at the root and under .github/actions",
			)
			.option<string[]>(
				"--manifest <path>",
				"Include another action.yml or action.yaml with --repository (repeatable)",
				collectPath,
			)
			.option(
				"--exclude-actions <patterns...>",
				"Skip matching owner/repo patterns",
			)
			.option(
				"--include-only-actions <patterns...>",
				"Limit to matching owner/repo patterns",
			);
		if (name === "scan" || name === "validate")
			command.option(
				"--trace-local",
				"Follow local reusable workflows and composite actions inside this checkout",
			);
		return command;
	}
	workflows("scan", "Report floating references without contacting GitHub")
		.option("--github-annotations", "Emit GitHub Actions annotations on stderr")
		.addOption(
			new Option("-o, --output-format <format>", "Report format").choices([
				"console",
				"json",
				"markdown",
				"sarif",
			]),
		)
		.option("-f, --output-file <path>", "Write the report to a file")
		.option(
			"--strict-mode",
			"Fail on unpinned references (only new findings with --baseline)",
		)
		.option(
			"--baseline <path>",
			"Compare with a trusted JSON report from a base revision",
		)
		.action(async (_, cmd) => {
			const options = await optionsFor(cmd);
			const { scanCommand } = await import("./commands/scan.js");
			await scanCommand(options);
		});
	workflows("pin", "Resolve tags and branches to full commit SHAs in place")
		.alias("fix")
		.option(
			"--patch",
			"Print a Git patch without writing workflows (implies --dry-run)",
		)
		.option("-d, --dry-run", "Show planned edits without writing workflows")
		.option(
			"--report-json <path>",
			"Save a JSON review of proposed pins with --patch or --dry-run",
		)
		.option(
			"--annotate-version",
			"Append a version comment when pinning a verified exact SemVer tag",
		)
		.action(async (_, cmd) => {
			const options = await optionsFor(cmd);
			const { pinCommand } = await import("./commands/pin.js");
			await pinCommand(options);
		});
	workflows(
		"update",
		"Preview a Git patch for one existing full SHA without writing workflows",
	)
		.argument("<owner/repo>", "Repository to update, including its subpaths")
		.requiredOption("--from <sha>", "Current full 40-character commit SHA")
		.requiredOption(
			"--to <tag-or-sha>",
			"Exact SemVer release tag or full commit SHA",
		)
		.option(
			"--annotate-version",
			"Add a verified release comment on uncommented lines",
		)
		.action(async (ownerRepo, { from, to }, cmd) => {
			const options = await optionsFor(cmd);
			const { updateCommand } = await import("./commands/update.js");
			await updateCommand({ repository: ownerRepo, from, to }, options);
		});
	workflows("validate", "Check full commit SHAs against the GitHub API")
		.addOption(
			new Option(
				"-o, --output-format <format>",
				"Validation report format",
			).choices(["console", "json"]),
		)
		.option("-f, --output-file <path>", "Write the validation report to a file")
		.option(
			"--check-targets",
			"Also check that the action manifest or reusable workflow file exists",
		)
		.option("--strict-mode", "Fail on unpinned or unverifiable references")
		.action(async (_, cmd) => {
			const options = await optionsFor(cmd);
			const { validateCommand } = await import("./commands/validate.js");
			await validateCommand(options);
		});
	program
		.command("init")
		.description("Create a configuration file in the current directory")
		.addOption(
			new Option("--format <format>", "Configuration format")
				.choices(["yaml", "json"])
				.default("yaml"),
		)
		.action(async (opts) => {
			const { initCommand } = await import("./commands/init.js");
			await initCommand(opts.format);
		});
	return program;
}
