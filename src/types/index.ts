export interface WorkflowFile {
	path: string;
	content: string;
	name: string;
}

export interface GitHubAction {
	uses: string;
	owner: string;
	ref: string;
	repo: string;
	version: string;
	sha?: string | undefined;
	line: number;
	column: number;
	raw: string;
	subpath?: string;
	kind?:
		| "step"
		| "reusable-workflow"
		| "docker"
		| "local-action"
		| "local-reusable-workflow"
		| "dynamic";
	baseRepo?: string;
	pinnedBy?: "sha" | "digest" | null;
	refType?: "sha" | "digest" | "tag" | "branch" | "dynamic" | "unknown";
	refNormalized?: string;
	isDynamic?: boolean;
}

export interface PinnedAction extends GitHubAction {
	sha: string;
	originalVersion: string;
}

export interface ScanResult {
	file: string;
	actions: Array<GitHubAction>;
	unpinnedCount: number;
	pinnedCount: number;
	parseErrors?: Array<string>;
}

export interface ScanReport {
	timestamp: string;
	totalFiles: number;
	totalActions: number;
	totalUnpinned: number;
	totalPinned: number;
	results: Array<ScanResult>;
	summary: {
		securityScore: number;
		recommendations: Array<string>;
	};
}

export interface PinResult {
	file: string;
	originalContent: string;
	updatedContent: string;
	actionsPinned: Array<PinnedAction>;
	actionsSkipped: Array<{
		action: GitHubAction;
		reason: "local" | "docker" | "already-pinned" | "excluded" | "dynamic";
	}>;
	actionsFailed: Array<{
		action: GitHubAction;
		error: string;
	}>;
	success: boolean;
	error?: string;
}

export interface ConfigOptions {
	workflowsPath?: string;
	githubToken?: string | undefined;
	excludeActions?: Array<string>;
	includeOnlyActions?: Array<string>;
	outputFormat?: "json" | "markdown" | "console" | "html";
	outputFile?: string;
	dryRun?: boolean;
	verbose?: boolean;
	ignoreFiles?: Array<string>;
	autoFix?: boolean;
	validateOnly?: boolean;
	strictMode?: boolean;
	maxConcurrency?: number;
	// Git resolver options
	gitProtocol?: "https" | "ssh";
	sshKeyPath?: string;
	knownHostsPath?: string;
	includePRRefs?: boolean;
	unsafeAllowInsecureSSL?: boolean;
	unsafeAllowInsecureSSH?: boolean;
	useGitResolverFirst?: boolean;
}

export interface CLIOptions extends ConfigOptions {
	config?: string;
}
