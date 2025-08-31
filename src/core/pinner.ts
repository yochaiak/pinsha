import { DocumentRegistry } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import type { ActionRef, ResolutionMap } from "../ast/types.js";
import { applyEdits, PinPlanVisitor } from "../ast/visitor.js";
import {
	Resolver,
	type ResolverMetrics,
	type ResolverOptions,
} from "../resolvers/resolver-interface.js";
import type { GitHubAction, PinnedAction, PinResult } from "../types";
import { filterActions } from "../utils/action-filter.js";
import {
	type GitResolver,
	type GitResolverOptions,
	HybridGitResolver,
} from "../utils/git-resolver.js";
import { getBaseRepo, getResolutionCacheKey, getRepoKey } from "../utils/repo-utils.js";
import { validateGheBaseUrl } from "../utils/url-utils.js";

interface ActionFailure {
	action: string;
	reason: string;
}

interface PinStatistics {
	attempted: number;
	pinned: number;
	skipped: {
		local: number;
		docker: number;
		alreadyPinned: number;
		dynamic: number;
	};
	failed: number;
}

export class ActionPinner {
	private maxConcurrency = 5;
	private gitResolver: GitResolver;
	private resolver: Resolver;
	private registry: DocumentRegistry;
	private irBuilder: IRBuilder;
	private metricsInterval?: NodeJS.Timeout;
	private filterOptions: { excludeActions?: string[]; includeOnlyActions?: string[] };
	private logger?: any;

	constructor(
		githubToken?: string,
		options?: {
			baseUrl?: string;
			maxConcurrency?: number;
			useGitResolverFirst?: boolean;
			logger?: any;
			protocol?: "https" | "ssh";
			sshKeyPath?: string;
			knownHostsPath?: string;
			includePRRefs?: boolean;
			unsafeAllowInsecureSSL?: boolean;
			unsafeAllowInsecureSSH?: boolean;
			metricsCallback?: (metrics: ResolverMetrics) => void;
			excludeActions?: string[];
			includeOnlyActions?: string[];
		},
	) {
		this.maxConcurrency = options?.maxConcurrency ?? this.maxConcurrency;
		this.logger = options?.logger;
		
		// Store filter options
		this.filterOptions = {};
		if (options?.excludeActions) {
			this.filterOptions.excludeActions = options.excludeActions;
		}
		if (options?.includeOnlyActions) {
			this.filterOptions.includeOnlyActions = options.includeOnlyActions;
		}

		// Configure git resolver with ALL available options
		const gitOptions: GitResolverOptions = {
			timeout: 30000,
			maxRetries: 3,
		};

		// Pass through logger
		if (options?.logger) {
			gitOptions.logger = options.logger;
		}

		// Handle baseUrl - validate and normalize
		if (options?.baseUrl) {
			try {
				const validatedUrl = validateGheBaseUrl(options.baseUrl);
				gitOptions.baseUrl = validatedUrl;
				options.logger?.debug(`Using GitHub Enterprise Server: ${validatedUrl}`);
			} catch (error) {
				const errorMsg = error instanceof Error ? error.message : String(error);
				throw new Error(`Invalid GitHub Enterprise Server URL: ${errorMsg}`);
			}
		}

		// Authentication
		if (githubToken) {
			gitOptions.githubToken = githubToken;
		}

		// SSH configuration
		if (options?.protocol) {
			gitOptions.protocol = options.protocol;
		}
		if (options?.sshKeyPath) {
			gitOptions.sshKeyPath = options.sshKeyPath;
		}
		if (options?.knownHostsPath) {
			gitOptions.knownHostsPath = options.knownHostsPath;
		}

		// PR refs support
		if (options?.includePRRefs !== undefined) {
			gitOptions.includePRRefs = options.includePRRefs;
		}

		// Security options (with warnings)
		if (options?.unsafeAllowInsecureSSL) {
			gitOptions.unsafeAllowInsecureSSL = true;
			options.logger?.warn(
				"⚠️  WARNING: SSL certificate verification is disabled!",
			);
		}
		if (options?.unsafeAllowInsecureSSH) {
			gitOptions.unsafeAllowInsecureSSH = true;
			options.logger?.warn("⚠️  WARNING: SSH host key checking is disabled!");
		}

		this.gitResolver = new HybridGitResolver(gitOptions);

		// Initialize unified resolver with all options
		const resolverOptions: ResolverOptions = {
			maxRetries: 3,
			maxConcurrency: this.maxConcurrency,
			positiveTTL: 5 * 60 * 1000, // 5 minutes for successful resolutions
			negativeTTL: 30 * 1000, // 30 seconds for failed resolutions
		};
		
		// Only add optional properties if they are defined
		if (githubToken) {
			resolverOptions.githubToken = githubToken;
		}
		if (options?.baseUrl) {
			resolverOptions.baseUrl = options.baseUrl;
		}
		if (this.gitResolver) {
			resolverOptions.gitResolver = this.gitResolver;
		}
		if (options?.useGitResolverFirst !== undefined) {
			resolverOptions.useGitFirst = options.useGitResolverFirst;
		}
		if (options?.logger) {
			resolverOptions.logger = options.logger;
		}

		this.resolver = new Resolver(resolverOptions);

		// Set up metrics callback if provided
		if (options?.metricsCallback) {
			// Periodically emit metrics with cleanup support
			this.metricsInterval = setInterval(() => {
				options.metricsCallback!(this.resolver.getMetrics());
			}, 5000);
		}

		// Initialize AST components
		this.registry = new DocumentRegistry();
		this.irBuilder = new IRBuilder();
	}

	async pinActions(
		fileContent: string,
		_actions: Array<GitHubAction>,
		dryRun = false,
		filePath = "",
	): Promise<
		PinResult & {
			failures?: Array<ActionFailure>;
			statistics?: PinStatistics;
			partialSuccess?: boolean;
		}
	> {
		// Use AST-based pinning
		return this.pinActionsAST(fileContent, filePath, dryRun);
	}

	/**
	 * AST-based pinning implementation
	 */
	async pinActionsAST(
		fileContent: string,
		filePath: string,
		dryRun = false,
	): Promise<
		PinResult & {
			failures?: Array<ActionFailure>;
			statistics?: PinStatistics;
			partialSuccess?: boolean;
		}
	> {
		// Parse the file using AST
		const cached = this.registry.load(filePath, fileContent);
		const { actions: actionRefs, errors } = this.irBuilder.build(cached);

		if (errors.length > 0) {
			return {
				file: filePath,
				originalContent: fileContent,
				updatedContent: fileContent,
				actionsPinned: [],
				actionsSkipped: [],
				actionsFailed: [],
				success: false,
				error: `Parse errors: ${errors.join(", ")}`,
			};
		}

		// Apply filters to actions
		const filteredActions = filterActions(actionRefs, this.filterOptions);
		
		// Build resolutions for filtered actions that need pinning
		const resolutions = await this.buildResolutions(filteredActions);

		// Create pin plan using visitor with filtered actions
		const visitor = new PinPlanVisitor({
			filePath,
			content: fileContent,
			eol: cached.eol,
			resolutions,
		});
		const plan = visitor.visit(filteredActions);

		// Apply edits if not dry run
		let updatedContent = fileContent;
		if (!dryRun && plan.statistics.planned > 0) {
			updatedContent = applyEdits(fileContent, plan.editPlanner);
		}

		// Convert results to match existing interface
		const pinnedActions: PinnedAction[] = plan.pinned.map((action) => ({
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			ref: action.ref || "",
			version: action.version || "",
			sha: action.sha || "",
			originalVersion: action.version || action.ref || "",
			line: action.line || 1,
			column: action.column || 1,
			raw: action.uses,
			kind: action.kind as any,
			refType: "sha" as const,
		}));

		const statistics: PinStatistics = {
			attempted: plan.statistics.attempted,
			pinned: plan.statistics.planned,
			skipped: {
				local: 0,
				docker: 0,
				alreadyPinned: 0,
				dynamic: 0,
			},
			failed: plan.statistics.failed,
		};

		// Count skip reasons
		for (const { reason } of plan.skipped) {
			switch (reason) {
				case "local":
					statistics.skipped.local++;
					break;
				case "docker":
					statistics.skipped.docker++;
					break;
				case "already-pinned":
					statistics.skipped.alreadyPinned++;
					break;
				case "dynamic":
					statistics.skipped.dynamic++;
					break;
			}
		}

		const success = plan.statistics.failed === 0;
		const partialSuccess =
			plan.statistics.planned > 0 && plan.statistics.failed > 0;

		return {
			file: filePath,
			originalContent: fileContent,
			updatedContent,
			actionsPinned: pinnedActions,
			actionsSkipped: plan.skipped.map((s) => ({
				action: this.convertActionRefToGitHubAction(s.action),
				reason: s.reason as any,
			})),
			actionsFailed: plan.failed.map((f) => ({
				action: this.convertActionRefToGitHubAction(f.action),
				error: f.error,
			})),
			success,
			statistics,
			partialSuccess,
			...(plan.failed.length > 0 && {
				failures: plan.failed.map((f) => ({
					action: f.action.uses,
					reason: f.error,
				})),
			}),
		};
	}

	/**
	 * Build resolutions map for actions
	 */
	private async buildResolutions(actions: ActionRef[]): Promise<ResolutionMap> {
		const resolutions: ResolutionMap = new Map();
		const toResolve: Array<{ action: ActionRef; key: string }> = [];

		// Collect actions that need resolution
		for (const action of actions) {
			// Skip if already pinned, local, docker, or dynamic
			if (
				(action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) ||
				action.kind === "local" ||
				action.kind === "docker" ||
				action.isDynamic
			) {
				continue;
			}

			const ref = action.version || action.ref || "main";
			const key = getResolutionCacheKey(action.owner, action.repo, ref);

			// Skip if already resolved
			if (!resolutions.has(key)) {
				toResolve.push({ action, key });
			}
		}

		// Group by repository for batch resolution
		const byRepo = new Map<
			string,
			Array<{ action: ActionRef; key: string; ref: string }>
		>();
		for (const { action, key } of toResolve) {
			const repoKey = getRepoKey(action.owner, action.repo);
			const ref = action.version || action.ref || "main";

			if (!byRepo.has(repoKey)) {
				byRepo.set(repoKey, []);
			}
			byRepo.get(repoKey)!.push({ action, key, ref });
		}

		// Resolve in batches
		for (const [repoKey, items] of byRepo) {
			const [owner, repo] = repoKey.split("/");
			const refs = [...new Set(items.map((i) => i.ref))];

			try {
				// Use unified resolver which handles caching and negative TTLs
				const resolved = await this.resolver.resolveBatch(
					owner || "",
					repo || "",
					refs,
				);
				for (const { key, ref } of items) {
					const response = resolved.get(ref);
					if (response) {
						resolutions.set(key, response.sha);
					}
				}
			} catch (error) {
				// Log error but continue with other repos
				const errorMsg = error instanceof Error ? error.message : String(error);
				if (this.logger?.warn) {
					this.logger.warn(`Could not resolve ${repoKey}: ${errorMsg}`);
				} else {
					// Fallback if no logger provided
					console.warn(`⚠️  Could not resolve ${repoKey}: ${errorMsg}`);
				}
			}
		}

		return resolutions;
	}

	/**
	 * Convert ActionRef to GitHubAction for compatibility
	 */
	private convertActionRefToGitHubAction(action: ActionRef): GitHubAction {
		return {
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			ref: action.ref || "",
			version: action.version || "",
			sha: action.sha || "",
			line: action.line || 1,
			column: action.column || 1,
			raw: action.uses,
			kind: action.kind as any,
			refType: action.refType as any,
			isDynamic: action.isDynamic,
			pinnedBy: action.pinnedBy,
		} as GitHubAction;
	}

	/**
	 * Validate if an action is properly pinned to a SHA
	 */
	async validatePinnedAction(action: GitHubAction): Promise<boolean> {
		if (!action.sha) return false;

		// STRICT MODE: Only accept 40-char SHAs
		if (!/^[a-f0-9]{40}$/i.test(action.sha)) {
			return false; // Short SHAs are not considered pinned
		}

		// Skip SHA existence validation in test mode
		if (process.env.NODE_ENV === "test" || process.env.PINSHA_SKIP_SHA_VALIDATION === "true") {
			return true;
		}

		// Verify the SHA actually exists in the repository
		try {
			const owner = action.owner;
			const repo = getBaseRepo(action.repo);
			if (!owner || !repo) return false;
			
			// Use the new validateSha method for proper validation
			return await this.resolver.validateSha(owner, repo, action.sha);
		} catch {
			// If we can't verify, assume it's invalid
			return false;
		}
	}

	/**
	 * Resolve an action to its SHA (for test compatibility)
	 */
	async resolveToSha(action: GitHubAction): Promise<string | undefined> {
		// Create a minimal ActionRef from GitHubAction
		const actionRef: ActionRef = {
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			...(action.ref && { ref: action.ref }),
			...(action.version && { version: action.version }),
			...(action.sha && { sha: action.sha }),
			kind: action.kind as any,
			refType: action.refType as any,
			...(action.isDynamic && { isDynamic: action.isDynamic }),
			binding: {
				docIndex: 0,
				path: [],
				nodeRange: { start: 0, end: 0 },
				valueRange: { start: 0, end: 0 },
				style: "plain",
				isAlias: false,
				eol: "\n",
			},
		};

		// Use buildResolutions to resolve
		const resolutions = await this.buildResolutions([actionRef]);
		const ref = action.version || action.ref || "main";
		const key = getResolutionCacheKey(action.owner, action.repo, ref);
		return resolutions.get(key);
	}

	/**
	 * Get full SHA from short SHA (not supported without API)
	 */
	async getFullSha(
		_owner: string,
		_repo: string,
		_shortSha: string,
	): Promise<string | null> {
		// Short SHAs cannot be expanded without API access
		return null;
	}

	/**
	 * Clean up resources
	 */
	destroy(): void {
		// Clean up metrics interval to prevent memory leak
		if (this.metricsInterval) {
			clearInterval(this.metricsInterval);
			delete this.metricsInterval;
		}
		
		// Clean up registry cache
		this.registry.clear();
		
		// Clean up resolver caches
		if (this.resolver && typeof this.resolver.clearCaches === "function") {
			this.resolver.clearCaches();
		}
		
		// Clean up git resolver if it has a destroy method
		if (
			"destroy" in this.gitResolver &&
			typeof this.gitResolver.destroy === "function"
		) {
			this.gitResolver.destroy();
		}
	}
}
