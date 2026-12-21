export interface GitHubAction {
	baselineStatus?: "new" | "existing";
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
		| "local"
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

export type VersionComment = { tag: string } | { skipped: string };

export interface PinnedAction extends GitHubAction {
	sha: string;
	originalVersion: string;
	versionComment?: VersionComment;
}

// Keep parser positions available to CLI reporters without adding fields to JSON.
export const parseErrorPositions = Symbol("parseErrorPositions");
export const documentKind = Symbol("documentKind");
export type DocumentKind = "workflow" | "action";
export interface SourcePosition {
	line: number;
	column: number;
}

export interface LocalCaller extends SourcePosition {
	file: string;
}

export interface LocalTrace {
	callers: LocalCaller[];
	path: LocalCaller[];
	errors: Array<SourcePosition & { message: string }>;
}

export interface ScanResult {
	file: string;
	actions: Array<GitHubAction>;
	unpinnedCount: number;
	pinnedCount: number;
	parseErrors?: Array<string>;
	trace?: LocalTrace;
	[documentKind]?: DocumentKind;
	[parseErrorPositions]?: ReadonlyMap<string, SourcePosition>;
}

export interface BaselineCounts {
	new: number;
	existing: number;
	resolved: number;
}

export interface ScanReport {
	baseline?: BaselineCounts;
	timestamp: string;
	totalFiles: number;
	totalActions: number;
	totalUnpinned: number;
	totalPinned: number;
	results: Array<ScanResult>;
	summary: {
		pinCoverage: number | null;
		recommendations: Array<string>;
	};
}

export interface ResolvedRef {
	sha: string;
	kind?: "tag" | "branch" | "other";
}

export interface PinUpdate extends ResolvedRef {
	repository: string;
	from: string;
	tag?: string;
}

export interface LookupFailure {
	code:
		| "unresolved_ref"
		| "not_found_or_inaccessible"
		| "authentication_failed"
		| "access_denied"
		| "rate_limited"
		| "network_error"
		| "api_error";
	retryAfterSeconds?: number;
}

export type LookupResult = ResolvedRef | LookupFailure;

export interface PinResult {
	file: string;
	originalContent: string;
	updatedContent: string;
	actionsPinned: Array<PinnedAction>;
	actionsSkipped: Array<{
		action: GitHubAction;
		reason: "local" | "docker" | "already-pinned" | "excluded" | "dynamic";
	}>;
	actionsFailed: Array<
		Partial<LookupFailure> & {
			action: GitHubAction;
			error: string;
		}
	>;
	success: boolean;
	error?: string;
}

export interface ConfigOptions {
	workflowsPath?: string;
	checkTargets?: boolean;
	githubToken?: string | undefined;
	excludeActions?: Array<string>;
	includeOnlyActions?: Array<string>;
	outputFormat?: "json" | "markdown" | "console" | "sarif";
	githubAnnotations?: boolean;
	outputFile?: string;
	dryRun?: boolean;
	annotateVersion?: boolean;
	verbose?: boolean;
	ignoreFiles?: Array<string>;
	strictMode?: boolean;
	traceLocal?: boolean;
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
	baseline?: string;
	repository?: boolean;
	manifests?: string[];
	files?: string[];
	changedFrom?: string;
	config?: string;
	patch?: boolean;
	pinReportPath?: string;
}
