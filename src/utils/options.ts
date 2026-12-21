import type { CLIOptions } from "../types/index.js";

export function mergeOptions(
	cli: CLIOptions,
	config: CLIOptions,
	env: CLIOptions,
): CLIOptions {
	return {
		workflowsPath: ".github/workflows",
		outputFormat: "console",
		maxConcurrency: 5,
		gitProtocol: "https",
		...config,
		...env,
		...cli,
	};
}

function booleanEnv(name: string, raw: string): boolean {
	if (raw === "true") return true;
	if (raw === "false") return false;
	throw new Error(`${name} must be true or false`);
}

export function getEnvOptions(env = process.env): CLIOptions {
	const options: CLIOptions = {};
	const token = env.PINSHA_GITHUB_TOKEN || env.GITHUB_TOKEN;
	if (token) options.githubToken = token;
	if (env.PINSHA_WORKFLOWS_PATH)
		options.workflowsPath = env.PINSHA_WORKFLOWS_PATH;
	if (env.PINSHA_OUTPUT_FORMAT)
		options.outputFormat = env.PINSHA_OUTPUT_FORMAT as NonNullable<
			CLIOptions["outputFormat"]
		>;
	if (env.PINSHA_MAX_CONCURRENCY)
		options.maxConcurrency = Number(env.PINSHA_MAX_CONCURRENCY);
	if (env.PINSHA_GIT_PROTOCOL)
		options.gitProtocol = env.PINSHA_GIT_PROTOCOL as "https" | "ssh";
	if (env.PINSHA_SSH_KEY_PATH) options.sshKeyPath = env.PINSHA_SSH_KEY_PATH;
	if (env.PINSHA_KNOWN_HOSTS_PATH)
		options.knownHostsPath = env.PINSHA_KNOWN_HOSTS_PATH;
	const bools = {
		PINSHA_STRICT_MODE: "strictMode",
		PINSHA_DRY_RUN: "dryRun",
		PINSHA_VERBOSE: "verbose",
		PINSHA_INCLUDE_PR_REFS: "includePRRefs",
	} as const;
	for (const [name, key] of Object.entries(bools)) {
		const raw = env[name];
		if (raw) options[key] = booleanEnv(name, raw);
	}
	if (env.PINSHA_NO_GIT_RESOLVER)
		options.useGitResolverFirst = !booleanEnv(
			"PINSHA_NO_GIT_RESOLVER",
			env.PINSHA_NO_GIT_RESOLVER,
		);
	return options;
}
