/**
 * Unified Resolver Interface
 * Single boundary for all ref→SHA resolution with deterministic behavior
 */

import { retry } from "@octokit/plugin-retry";
import { throttling } from "@octokit/plugin-throttling";
import { Octokit } from "@octokit/rest";
import { getResolutionKey } from "../utils/action-key.js";
import type { GitResolver } from "../utils/git-resolver.js";
import { sanitizeToken } from "../utils/sanitize";
import { TTLCache } from "../utils/ttl-cache.js";

/**
 * Typed error codes for resolution failures
 */
export enum ResolverErrorCode {
	NOT_FOUND = "NOT_FOUND",
	FORBIDDEN = "FORBIDDEN",
	RATE_LIMITED = "RATE_LIMITED",
	INVALID_REF = "INVALID_REF",
	NETWORK_ERROR = "NETWORK_ERROR",
	TIMEOUT = "TIMEOUT",
	INTERNAL_ERROR = "INTERNAL_ERROR",
}

/**
 * Structured error with actionable hints
 */
export class ResolverError extends Error {
	constructor(
		public code: ResolverErrorCode,
		public override message: string,
		public hint?: string,
		public override cause?: Error,
	) {
		super(message);
		this.name = "ResolverError";
	}

	/**
	 * Generate user-friendly error message with hint
	 */
	toUserMessage(): string {
		const parts = [this.message];
		if (this.hint) {
			parts.push(`Hint: ${this.hint}`);
		}
		return parts.join("\n");
	}

	/**
	 * Safe error for logging (no secrets)
	 */
	toSafeError(): { code: string; message: string; hint?: string } {
		const safeError: { code: string; message: string; hint?: string } = {
			code: this.code,
			message: sanitizeToken(this.message),
		};
		if (this.hint !== undefined) {
			safeError.hint = this.hint;
		}
		return safeError;
	}
}

/**
 * Resolution request
 */
export interface ResolveRequest {
	owner: string;
	repo: string;
	ref: string;
	host?: string; // For GHE support
}

/**
 * Resolution response
 */
export interface ResolveResponse {
	sha: string;
	ref: string;
	owner: string;
	repo: string;
	cached: boolean;
	resolvedBy: "http" | "git" | "cache";
}

/**
 * Resolver options
 */
export interface ResolverOptions {
	githubToken?: string;
	baseUrl?: string; // GHE support
	gitResolver?: GitResolver;
	useGitFirst?: boolean;
	maxRetries?: number;
	maxConcurrency?: number;
	positiveTTL?: number; // Success cache TTL (ms)
	negativeTTL?: number; // Failure cache TTL (ms)
	logger?: ResolverLogger;
}

/**
 * Resolver logger interface
 */
export interface ResolverLogger {
	debug(message: string, context?: Record<string, any>): void;
	info(message: string, context?: Record<string, any>): void;
	warn(message: string, context?: Record<string, any>): void;
	error(message: string, error?: Error): void;
}

/**
 * Resolver metrics
 */
export interface ResolverMetrics {
	totalRequests: number;
	cacheHits: number;
	cacheMisses: number;
	httpResolutions: number;
	gitResolutions: number;
	failures: number;
	rateLimitHits: number;
	averageLatencyMs: number;
}

/**
 * Unified Resolver Implementation
 * Pure, idempotent, no side effects
 */
export class Resolver {
	private octokit?: Octokit;
	private gitResolver: GitResolver | undefined;
	private positiveCache: TTLCache<string, string>;
	private negativeCache: TTLCache<string, boolean>;
	private metrics: ResolverMetrics;
	private logger: ResolverLogger;

	constructor(private options: ResolverOptions = {}) {
		// Initialize Octokit with throttling and retry
		if (options.githubToken) {
			const OctokitWithPlugins = Octokit.plugin(throttling, retry);
			this.octokit = new OctokitWithPlugins({
				auth: options.githubToken,
				baseUrl: options.baseUrl || "https://api.github.com",
				throttle: {
					onRateLimit: (retryAfter, _options, _octokit, retryCount) => {
						this.metrics.rateLimitHits++;
						this.logger.warn(
							`Rate limit hit, retrying after ${retryAfter}s (attempt ${retryCount})`,
						);
						return retryCount < 3;
					},
					onSecondaryRateLimit: (retryAfter, _options, _octokit, retryCount) => {
						this.logger.warn(
							`Secondary rate limit hit, retrying after ${retryAfter}s`,
						);
						return retryCount < 2;
					},
				},
				retry: {
					doNotRetry: ["429"], // Let throttling handle rate limits
					retries: options.maxRetries ?? 3,
				},
			});
		}

		this.gitResolver = options.gitResolver;

		// Initialize caches
		this.positiveCache = new TTLCache<string, string>({
			ttl: options.positiveTTL ?? 5 * 60 * 1000, // 5 minutes
			maxAge: (options.positiveTTL ?? 5 * 60 * 1000) * 2,
			maxSize: 1000,
		});

		this.negativeCache = new TTLCache<string, boolean>({
			ttl: options.negativeTTL ?? 30 * 1000, // 30 seconds
			maxAge: (options.negativeTTL ?? 30 * 1000) * 2,
			maxSize: 500,
		});

		// Initialize metrics
		this.metrics = {
			totalRequests: 0,
			cacheHits: 0,
			cacheMisses: 0,
			httpResolutions: 0,
			gitResolutions: 0,
			failures: 0,
			rateLimitHits: 0,
			averageLatencyMs: 0,
		};

		// Logger with defaults
		this.logger = options.logger ?? {
			debug: () => {},
			info: () => {},
			warn: console.warn.bind(console),
			error: console.error.bind(console),
		};
	}

	/**
	 * Resolve a single ref to SHA
	 * Pure function - no file writes, no side effects
	 */
	async resolve(request: ResolveRequest): Promise<ResolveResponse | null> {
		const startTime = Date.now();
		this.metrics.totalRequests++;

		const { owner, repo, ref, host } = request;
		const key = getResolutionKey(owner, repo, ref, host);

		// Check positive cache
		const cached = this.positiveCache.get(key);
		if (cached !== undefined) {
			this.metrics.cacheHits++;
			this.updateLatency(Date.now() - startTime);
			return {
				sha: cached,
				ref,
				owner,
				repo,
				cached: true,
				resolvedBy: "cache",
			};
		}

		// Check negative cache
		if (this.negativeCache.get(key) !== undefined) {
			this.metrics.cacheHits++;
			this.updateLatency(Date.now() - startTime);
			return null;
		}

		this.metrics.cacheMisses++;

		// Try resolution strategies
		try {
			let sha: string | null = null;
			let resolvedBy: "http" | "git" = "http";

			// Choose strategy order based on options
			if (this.options.useGitFirst && this.gitResolver) {
				sha = await this.resolveViaGit(owner, repo, ref);
				if (sha) {
					resolvedBy = "git";
					this.metrics.gitResolutions++;
				}
			}

			// Try HTTP if git failed or not tried
			if (!sha && this.octokit) {
				sha = await this.resolveViaHttp(owner, repo, ref);
				if (sha) {
					resolvedBy = "http";
					this.metrics.httpResolutions++;
				}
			}

			// Try git as fallback if HTTP failed
			if (!sha && !this.options.useGitFirst && this.gitResolver) {
				sha = await this.resolveViaGit(owner, repo, ref);
				if (sha) {
					resolvedBy = "git";
					this.metrics.gitResolutions++;
				}
			}

			if (sha) {
				// Cache positive result
				this.positiveCache.set(key, sha);
				this.updateLatency(Date.now() - startTime);
				return {
					sha,
					ref,
					owner,
					repo,
					cached: false,
					resolvedBy,
				};
			}

			// Cache negative result
			this.negativeCache.set(key, true);
			this.metrics.failures++;
			this.updateLatency(Date.now() - startTime);
			return null;
		} catch (error) {
			// Cache negative result on error
			this.negativeCache.set(key, true);
			this.metrics.failures++;
			this.updateLatency(Date.now() - startTime);
			throw this.normalizeError(error as Error, owner, repo, ref);
		}
	}

	/**
	 * Batch resolve multiple refs for the same repo
	 */
	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, ResolveResponse>> {
		const results = new Map<string, ResolveResponse>();
		const uncached: string[] = [];

		// Check caches first
		for (const ref of refs) {
			const key = getResolutionKey(owner, repo, ref);
			const cached = this.positiveCache.get(key);
			if (cached !== undefined) {
				results.set(ref, {
					sha: cached,
					ref,
					owner,
					repo,
					cached: true,
					resolvedBy: "cache",
				});
				this.metrics.cacheHits++;
			} else if (this.negativeCache.get(key) === undefined) {
				uncached.push(ref);
			}
		}

		// Resolve uncached refs
		if (uncached.length > 0) {
			// Use Promise.allSettled for concurrent resolution
			const promises = uncached.map((ref) =>
				this.resolve({ owner, repo, ref }),
			);
			const settled = await Promise.allSettled(promises);

			for (let i = 0; i < uncached.length; i++) {
				const result = settled[i];
				const ref = uncached[i];
				if (result && ref && result.status === "fulfilled" && result.value) {
					results.set(ref, result.value);
				}
			}
		}

		return results;
	}

	/**
	 * Resolve via GitHub API
	 */
	private async resolveViaHttp(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		if (!this.octokit) {
			return null;
		}

		try {
			// Try to get commit
			const { data } = await this.octokit.repos.getCommit({
				owner,
				repo,
				ref,
			});
			return data.sha;
		} catch (error: any) {
			// Try as tag
			if (error.status === 404) {
				try {
					const { data } = await this.octokit.git.getRef({
						owner,
						repo,
						ref: `tags/${ref}`,
					});
					return data.object.sha;
				} catch {
					// Tag not found either
				}
			}
			this.logger.debug(`HTTP resolution failed for ${owner}/${repo}@${ref}`, {
				error: error.message,
			});
			return null;
		}
	}

	/**
	 * Resolve via git ls-remote
	 */
	private async resolveViaGit(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		if (!this.gitResolver) {
			return null;
		}

		try {
			return await this.gitResolver.resolveRef(owner, repo, ref);
		} catch (error) {
			this.logger.debug(`Git resolution failed for ${owner}/${repo}@${ref}`, {
				error: (error as Error).message,
			});
			return null;
		}
	}

	/**
	 * Normalize errors into structured ResolverError
	 */
	private normalizeError(
		error: Error,
		owner: string,
		repo: string,
		ref: string,
	): ResolverError {
		const context = `${owner}/${repo}@${ref}`;

		// GitHub API errors
		if ("status" in error) {
			const status = (error as any).status;
			switch (status) {
				case 404:
					return new ResolverError(
						ResolverErrorCode.NOT_FOUND,
						`Repository or ref not found: ${context}`,
						"Check that the repository exists and the ref is valid",
						error,
					);
				case 403:
					return new ResolverError(
						ResolverErrorCode.FORBIDDEN,
						`Access forbidden: ${context}`,
						"Check your GitHub token permissions",
						error,
					);
				case 429:
					return new ResolverError(
						ResolverErrorCode.RATE_LIMITED,
						`Rate limit exceeded for ${context}`,
						"Wait for rate limit reset or use a different token",
						error,
					);
				default:
					return new ResolverError(
						ResolverErrorCode.NETWORK_ERROR,
						`HTTP error ${status}: ${context}`,
						undefined,
						error,
					);
			}
		}

		// Network errors
		if (
			error.message.includes("ENOTFOUND") ||
			error.message.includes("ECONNREFUSED")
		) {
			return new ResolverError(
				ResolverErrorCode.NETWORK_ERROR,
				`Network error resolving ${context}`,
				"Check your internet connection and GitHub API access",
				error,
			);
		}

		// Timeout
		if (error.message.includes("timeout")) {
			return new ResolverError(
				ResolverErrorCode.TIMEOUT,
				`Timeout resolving ${context}`,
				"The operation took too long. Try again later.",
				error,
			);
		}

		// Default
		return new ResolverError(
			ResolverErrorCode.INTERNAL_ERROR,
			`Failed to resolve ${context}: ${error.message}`,
			undefined,
			error,
		);
	}

	/**
	 * Update average latency metric
	 */
	private updateLatency(latencyMs: number): void {
		const total = this.metrics.totalRequests;
		const current = this.metrics.averageLatencyMs;
		this.metrics.averageLatencyMs = (current * (total - 1) + latencyMs) / total;
	}

	/**
	 * Get current metrics
	 */
	getMetrics(): ResolverMetrics {
		return { ...this.metrics };
	}

	/**
	 * Validate that a SHA exists in the repository
	 * @returns true if SHA exists, false otherwise
	 */
	async validateSha(owner: string, repo: string, sha: string): Promise<boolean> {
		// Only validate full 40-char SHAs
		if (!/^[a-f0-9]{40}$/i.test(sha)) {
			return false;
		}

		const key = `validate:${owner}/${repo}@${sha}`;
		
		// Check cache first
		if (this.positiveCache.get(key) !== undefined) {
			return true;
		}

		try {
			if (this.gitResolver) {
				// Try git first if available
				const result = await this.gitResolver.resolveRef(owner, repo, sha);
				if (result === sha) {
					this.positiveCache.set(key, sha); // Cache using default TTL
					return true;
				}
			}

			if (this.octokit) {
				// Try API
				const { data } = await this.octokit.git.getCommit({
					owner,
					repo,
					commit_sha: sha,
				});
				if (data.sha === sha) {
					this.positiveCache.set(key, sha); // Cache using default TTL
					return true;
				}
			}
		} catch (error) {
			this.logger.debug(`SHA validation failed for ${owner}/${repo}@${sha}`);
		}

		return false;
	}

	/**
	 * Clear all caches
	 */
	clearCaches(): void {
		this.positiveCache.destroy();
		this.negativeCache.destroy();
	}

	/**
	 * Test resolver connectivity
	 */
	async testConnectivity(): Promise<{
		http: boolean;
		git: boolean;
		errors: string[];
	}> {
		const errors: string[] = [];
		let httpOk = false;
		let gitOk = false;

		// Test HTTP
		if (this.octokit) {
			try {
				await this.octokit.repos.get({
					owner: "actions",
					repo: "checkout",
				});
				httpOk = true;
			} catch (error) {
				errors.push(`HTTP test failed: ${(error as Error).message}`);
			}
		}

		// Test Git
		if (this.gitResolver) {
			try {
				await this.gitResolver.resolveRef("actions", "checkout", "main");
				gitOk = true;
			} catch (error) {
				errors.push(`Git test failed: ${(error as Error).message}`);
			}
		}

		return { http: httpOk, git: gitOk, errors };
	}
}
