import type { CLIOptions, ConfigOptions } from "../types/index.js";

export function mergeOptions(
	cliOptions: Partial<CLIOptions>,
	configOptions: ConfigOptions = {},
	envOptions: Partial<CLIOptions> = {},
): CLIOptions {
	// Precedence: CLI > ENV > Config > Defaults
	const defaults: Partial<CLIOptions> = {
		workflowsPath: ".github/workflows",
		outputFormat: "console",
		dryRun: false,
		verbose: false,
		strictMode: false,
		ignoreFiles: [],
		excludeActions: [],
		includeOnlyActions: [],
		maxConcurrency: 5,
		useGitResolverFirst: true,
		gitProtocol: "https",
		includePRRefs: false,
		unsafeAllowInsecureSSL: false,
		unsafeAllowInsecureSSH: false,
	};

	// Merge with proper precedence
	const merged = {
		...defaults,
		...configOptions,
		...envOptions,
		...cliOptions,
	};

	// Handle --no-git-resolver flag (Commander.js sets gitResolver: false)
	if ("gitResolver" in cliOptions && cliOptions.gitResolver === false) {
		merged.useGitResolverFirst = false;
	}

	// Handle array merging (don't concatenate, use most specific)
	if (cliOptions.ignoreFiles?.length) {
		merged.ignoreFiles = cliOptions.ignoreFiles;
	} else if (envOptions.ignoreFiles?.length) {
		merged.ignoreFiles = envOptions.ignoreFiles;
	} else if (configOptions.ignoreFiles?.length) {
		merged.ignoreFiles = configOptions.ignoreFiles;
	}

	if (cliOptions.excludeActions?.length) {
		merged.excludeActions = cliOptions.excludeActions;
	} else if (envOptions.excludeActions?.length) {
		merged.excludeActions = envOptions.excludeActions;
	} else if (configOptions.excludeActions?.length) {
		merged.excludeActions = configOptions.excludeActions;
	}

	if (cliOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = cliOptions.includeOnlyActions;
	} else if (envOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = envOptions.includeOnlyActions;
	} else if (configOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = configOptions.includeOnlyActions;
	}

	return merged as CLIOptions;
}

export function getEnvOptions(): Partial<CLIOptions> {
	const env: Partial<CLIOptions> = {};

	if (process.env.GITHUB_TOKEN) {
		env.githubToken = process.env.GITHUB_TOKEN;
	}

	if (process.env.PINSHA_WORKFLOWS_PATH) {
		env.workflowsPath = process.env.PINSHA_WORKFLOWS_PATH;
	}

	if (process.env.PINSHA_VERBOSE === "true") {
		env.verbose = true;
	}

	if (process.env.PINSHA_STRICT_MODE === "true") {
		env.strictMode = true;
	}

	if (process.env.PINSHA_DRY_RUN === "true") {
		env.dryRun = true;
	}

	if (process.env.PINSHA_MAX_CONCURRENCY) {
		const concurrency = parseInt(process.env.PINSHA_MAX_CONCURRENCY, 10);
		if (!isNaN(concurrency) && concurrency > 0) {
			env.maxConcurrency = concurrency;
		}
	}

	// Git resolver environment variables
	if (
		process.env.PINSHA_GIT_PROTOCOL === "ssh" ||
		process.env.PINSHA_GIT_PROTOCOL === "https"
	) {
		env.gitProtocol = process.env.PINSHA_GIT_PROTOCOL as "ssh" | "https";
	}

	if (process.env.PINSHA_SSH_KEY_PATH) {
		env.sshKeyPath = process.env.PINSHA_SSH_KEY_PATH;
	}

	if (process.env.PINSHA_KNOWN_HOSTS_PATH) {
		env.knownHostsPath = process.env.PINSHA_KNOWN_HOSTS_PATH;
	}

	if (process.env.PINSHA_INCLUDE_PR_REFS === "true") {
		env.includePRRefs = true;
	}

	if (process.env.PINSHA_NO_GIT_RESOLVER === "true") {
		env.useGitResolverFirst = false;
	}

	return env;
}
