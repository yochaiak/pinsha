import { execSync, spawn } from "node:child_process";
import type { Logger } from "./logger.js";

// Standalone sanitization function for reuse across resolvers
export function sanitizeForLog(text: string): string {
	// Comprehensive redaction of sensitive data
	return text
		.replace(/ghp_[A-Za-z0-9_]{36}/g, "<github-token>")
		.replace(/github_pat_[A-Za-z0-9_-]+/g, "<github-token>")
		.replace(/ghs_[A-Za-z0-9_]{36}/g, "<github-token>")
		.replace(/gho_[A-Za-z0-9_]{36}/g, "<github-token>")
		.replace(/ghu_[A-Za-z0-9_]{36}/g, "<github-token>")
		.replace(/ghr_[A-Za-z0-9_]{36}/g, "<github-token>")
		.replace(/gits_[A-Za-z0-9_-]+/g, "<gitlab-token>")
		.replace(/glpat-[A-Za-z0-9_-]{20,}/g, "<gitlab-token>")
		.replace(/AKIA[0-9A-Z]{16}/g, "<aws-access-key>")
		.replace(/xox[baprs]-[A-Za-z0-9-]+/g, "<slack-token>")
		.replace(/Authorization:\s*Token\s+\S+/gi, "Authorization: <redacted>")
		.replace(/Authorization:\s*[^\s]+/gi, "Authorization: <redacted>")
		.replace(/Basic\s+[A-Za-z0-9+/=]+/g, "Basic <redacted>")
		.replace(/Bearer\s+[A-Za-z0-9._-]+/g, "Bearer <redacted>")
		.replace(/(https?):\/\/[^@]+@/g, "$1://<redacted>@")
		.replace(/ssh:\/\/[^@]+@/g, "ssh://<redacted>@")
		.replace(/x-oauth-basic/gi, "<redacted>")
		.replace(/x-access-token/gi, "<redacted>")
		.replace(/password[=:]\s*["']?[^"'\s]+["']?/gi, "password=<redacted>")
		.replace(/token[=:]\s*["']?[^"'\s]+["']?/gi, "token=<redacted>")
		.replace(
			/(?:api[_-]?key|client[_-]?secret)[=:]\s*["']?[^"'\s]+["']?/gi,
			"<redacted>",
		)
		.replace(/secret[=:]\s*["']?[^"'\s]+["']?/gi, "secret=<redacted>");
}

export interface GitResolver {
	resolveRef(owner: string, repo: string, ref: string): Promise<string | null>;
	resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, string>>;
}

export interface GitResolverOptions {
	logger?: Logger;
	timeout?: number; // milliseconds
	maxRetries?: number;
	baseUrl?: string; // For GHES (hostname only, no protocol or path)
	protocol?: "https" | "ssh";
	githubToken?: string; // For private repos
	unsafeAllowInsecureSSL?: boolean; // Only with explicit warning
	unsafeAllowInsecureSSH?: boolean; // Explicit opt-in for StrictHostKeyChecking=no
	sshKeyPath?: string; // For SSH auth
	knownHostsPath?: string; // For SSH known hosts
	includePRRefs?: boolean; // Explicitly include PR refs (auto-detected for GitHub/GHES by default)
	suppressCdnWarning?: boolean; // Internal: suppress CDN warnings when used as fallback
	metricsCallback?: (metrics: ResolverMetrics) => void;
	maxOutputBytes?: number; // Max output size in bytes, default 50MB
}

export interface ResolverMetrics {
	cacheHits: number;
	cacheMisses: number;
	lsRemoteCalls: number;
	averageLatencyMs: number;
	failuresByType: Map<string, number>;
	timestamp: number;
	shortShaCount?: number;
	evictionCount?: number;
}

// Error types for better handling
export class GitResolverError extends Error {
	constructor(
		message: string,
		public code:
			| "AUTH"
			| "NOT_FOUND"
			| "NETWORK"
			| "TIMEOUT"
			| "AMBIGUOUS"
			| "SSL"
			| "SSH"
			| "GIT_MISSING"
			| "DNS"
			| "PROXY"
			| "UNKNOWN"
			| "SHORT_SHA"
			| "OUTPUT_LIMIT",
		public repo?: string,
		public ref?: string,
		public host?: string,
		public hint?: string,
	) {
		super(message);
		this.name = "GitResolverError";
	}
}

/**
 * Production-ready Git resolver using git ls-remote
 * Bypasses GitHub API rate limits entirely
 */
export class GitLsRemoteResolver implements GitResolver {
	private refMapCache = new Map<
		string,
		{ refs: Map<string, string>; timestamp: number }
	>();
	private singleCache = new Map<string, { sha: string; timestamp: number }>();
	private inFlightRequests = new Map<string, Promise<Map<string, string>>>();
	private readonly maxCacheEntries = 1000; // LRU limit for ref maps
	private readonly maxSingleCacheEntries = 5000; // LRU limit for single refs
	private cacheAccessOrder = new Map<string, number>(); // Track LRU with timestamps
	private singleCacheAccessOrder = new Map<string, number>(); // Track single cache LRU
	private readonly timeout: number;
	private readonly maxRetries: number;
	private readonly baseUrl: string;
	private readonly protocol: "https" | "ssh";
	private readonly includesPRRefs: boolean;
	private readonly githubToken?: string;
	private readonly logger?: Logger;
	private readonly cacheTTL = 5 * 60 * 1000; // 5 minutes
	private readonly headCacheTTL = 60 * 1000; // 1 minute for HEAD (changes more often)
	private readonly unsafeAllowInsecureSSL: boolean;
	private readonly unsafeAllowInsecureSSH: boolean;
	private readonly sshKeyPath?: string;
	private readonly knownHostsPath?: string;
	private readonly maxOutputBytes: number;
	private metrics: ResolverMetrics = {
		cacheHits: 0,
		cacheMisses: 0,
		lsRemoteCalls: 0,
		averageLatencyMs: 0,
		failuresByType: new Map(),
		timestamp: Date.now(),
		shortShaCount: 0,
		evictionCount: 0,
	};
	private latencies: number[] = [];
	private metricsCallback?: (metrics: ResolverMetrics) => void;
	private metricsTimer?: NodeJS.Timeout | undefined;

	constructor(options: GitResolverOptions = {}) {
		this.timeout = options.timeout ?? 30000; // 30 seconds default
		this.maxRetries = options.maxRetries ?? 3;

		// Validate baseUrl format (hostname only)
		if (options.baseUrl) {
			if (options.baseUrl.includes("://") || options.baseUrl.includes("/")) {
				throw new Error(
					"baseUrl must be a hostname only (e.g., 'github.com' or 'github.enterprise.com'), " +
						"not a full URL. Found: " +
						options.baseUrl,
				);
			}
			this.baseUrl = options.baseUrl;
		} else {
			this.baseUrl = "github.com";
		}

		this.protocol = options.protocol ?? "https";

		// Use explicit includePRRefs if provided, otherwise default to true (GitHub/GHES/clones support PR refs)
		this.includesPRRefs = options.includePRRefs ?? true;
		if (options.githubToken) {
			this.githubToken = options.githubToken;
		}
		if (options.logger) {
			this.logger = options.logger;
		}
		this.unsafeAllowInsecureSSL = options.unsafeAllowInsecureSSL ?? false;
		this.unsafeAllowInsecureSSH = options.unsafeAllowInsecureSSH ?? false;
		if (options.sshKeyPath) {
			this.sshKeyPath = options.sshKeyPath;
		}
		if (options.knownHostsPath) {
			this.knownHostsPath = options.knownHostsPath;
		}
		if (options.metricsCallback) {
			this.metricsCallback = options.metricsCallback;
		}

		this.maxOutputBytes = options.maxOutputBytes ?? 50 * 1024 * 1024; // Default 50MB

		// Warn about insecure SSL
		if (this.unsafeAllowInsecureSSL) {
			this.logger?.warn(
				"⚠️  WARNING: SSL certificate verification is disabled. This is insecure!",
			);
		}

		// Warn about insecure SSH
		if (this.unsafeAllowInsecureSSH) {
			this.logger?.warn(
				"⚠️  WARNING: SSH host key checking is disabled. This is vulnerable to MITM attacks!",
			);
		}

		// Check git availability on construction
		this.checkGitAvailable();

		// Start metrics reporting if callback provided
		if (this.metricsCallback) {
			this.metricsTimer = setInterval(() => {
				this.reportMetrics();
			}, 60000); // Report every minute
		}
	}

	private checkGitAvailable(): void {
		try {
			const version = execSync("git --version", { encoding: "utf-8" }).trim();
			this.logger?.debug(`Git available: ${version}`);
		} catch {
			throw new GitResolverError(
				"Git is not installed or not in PATH",
				"GIT_MISSING",
				undefined,
				undefined,
				undefined,
				"Install git from https://git-scm.com/downloads",
			);
		}
	}

	private getCacheKey(owner: string, repo: string): string {
		// Normalize owner/repo to lowercase for consistency
		const normalizedOwner = owner.toLowerCase();
		const normalizedRepo = repo.toLowerCase();
		// Include protocol, baseUrl, and PR refs setting in cache key for correctness
		return `${this.protocol}://${this.baseUrl}/${normalizedOwner}/${normalizedRepo}?pr=${this.includesPRRefs ? 1 : 0}`;
	}

	private constructRemoteUrl(owner: string, repo: string): string {
		// Normalize to lowercase for URL
		const normalizedOwner = owner.toLowerCase();
		const normalizedRepo = repo.toLowerCase();

		if (this.protocol === "ssh") {
			return `git@${this.baseUrl}:${normalizedOwner}/${normalizedRepo}.git`;
		}

		// For HTTPS, never embed token in URL (security risk)
		return `https://${this.baseUrl}/${normalizedOwner}/${normalizedRepo}.git`;
	}

	private shellEscape(str: string): string {
		// Escape for shell safety
		if (process.platform === "win32") {
			// Windows: wrap in quotes and escape internal quotes
			return '"' + str.replace(/"/g, '""') + '"';
		} else {
			// Unix: use single quotes and handle embedded single quotes
			// Each ' becomes '\'' (end quote, escaped quote, start quote)
			return "'" + str.replace(/'/g, "'\\''") + "'";
		}
	}

	private setupGitAuth(env: NodeJS.ProcessEnv): (() => void) | null {
		if (!this.githubToken || this.protocol !== "https") {
			return null;
		}

		// SECURITY TRADE-OFF: We inject the PAT via GIT_CONFIG_* environment variables
		// to avoid exposing it in process arguments (visible in ps/top).
		// However, the token IS present in the child process environment, which can be:
		// - Visible to process inspectors and debuggers
		// - Logged by some CI systems
		// - Captured in crash dumps
		//
		// MITIGATIONS:
		// - Use ephemeral CI runners that are destroyed after each job
		// - Rotate tokens regularly
		// - Consider using a credential helper for stricter security requirements
		// - All logs are redacted (see sanitizeForLog)

		const authHeader = `Authorization: Basic ${Buffer.from(`x-access-token:${this.githubToken}`).toString("base64")}`;

		// Stack with existing GIT_CONFIG variables
		const existingCount = parseInt(env.GIT_CONFIG_COUNT || "0", 10);
		const configIndex = existingCount;

		env.GIT_CONFIG_COUNT = String(existingCount + 1);
		env[`GIT_CONFIG_KEY_${configIndex}`] =
			`http.https://${this.baseUrl}/.extraheader`;
		env[`GIT_CONFIG_VALUE_${configIndex}`] = authHeader;

		return () => {
			// Cleanup function - restore original count
			if (existingCount > 0) {
				env.GIT_CONFIG_COUNT = String(existingCount);
			} else {
				delete env.GIT_CONFIG_COUNT;
			}
			delete env[`GIT_CONFIG_KEY_${configIndex}`];
			delete env[`GIT_CONFIG_VALUE_${configIndex}`];
		};
	}

	private redactForLog(text: string): string {
		return sanitizeForLog(text);
	}

	private async execGitWithTimeout(
		command: string[],
		retryCount = 0,
		specificCacheKey?: string,
	): Promise<string> {
		const startTime = Date.now();

		return new Promise((resolve, reject) => {
			const env = { ...process.env };
			env.LANG = "C";
			env.LC_ALL = "C";
			env.GCM_INTERACTIVE = "Never";
			env.GIT_ASKPASS = process.platform === "win32" ? "echo" : "/bin/echo";

			// Disable interactive prompts
			env.GIT_TERMINAL_PROMPT = "0";
			env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes"; // Non-interactive SSH

			// Setup HTTPS auth via http.extraHeader
			const authCleanup = this.setupGitAuth(env);

			// Handle SSH options
			if (this.protocol === "ssh") {
				const sshOpts: string[] = ["-o BatchMode=yes"];

				if (this.sshKeyPath) {
					sshOpts.push(`-i ${this.shellEscape(this.sshKeyPath)}`);
				}

				if (this.knownHostsPath) {
					sshOpts.push(
						`-o UserKnownHostsFile=${this.shellEscape(this.knownHostsPath)}`,
					);
				} else if (this.unsafeAllowInsecureSSH) {
					sshOpts.push("-o StrictHostKeyChecking=no");
				} else {
					// Secure default: require known hosts
					sshOpts.push("-o StrictHostKeyChecking=yes");
				}

				env.GIT_SSH_COMMAND = `ssh ${sshOpts.join(" ")}`;
			}

			// Handle insecure SSL if explicitly allowed
			if (this.unsafeAllowInsecureSSL) {
				env.GIT_SSL_NO_VERIFY = "1";
			}

			const child = spawn("git", command, { env });

			let stdout = "";
			let stderr = "";
			let timedOut = false;
			let settled = false;

			const safeReject = (e: any) => {
				if (!settled) {
					settled = true;
					reject(e);
				}
			};
			const safeResolve = (v: string) => {
				if (!settled) {
					settled = true;
					resolve(v);
				}
			};

			// Implement real timeout
			const timer = setTimeout(() => {
				timedOut = true;
				child.kill("SIGTERM");
				setTimeout(() => {
					if (!child.killed) {
						child.kill("SIGKILL");
					}
				}, 5000); // Force kill after 5 seconds
			}, this.timeout);

			let outputSize = 0;
			const maxOutputSize = this.maxOutputBytes;

			child.stdout.on("data", (data) => {
				const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
				outputSize += buf.length;

				// Guard against massive outputs
				if (outputSize > maxOutputSize) {
					child.kill();
					this.recordFailure("OUTPUT_LIMIT");
					safeReject(
						new GitResolverError(
							`ls-remote output exceeded ${maxOutputSize / 1024 / 1024}MB limit. Repository likely has too many refs. ` +
								`Use targeted fetching (specific heads/tags or explicit refs) instead of fetching all refs.`,
							"OUTPUT_LIMIT",
							undefined,
							undefined,
							this.baseUrl,
							`Consider using resolveBatch() with specific refs instead of fetching all refs`,
						),
					);
					return;
				}

				stdout += buf.toString();
			});

			child.stderr.on("data", (data) => {
				stderr += data.toString();
			});

			child.on("error", (error) => {
				clearTimeout(timer);
				authCleanup?.();

				if (error.message.includes("ENOENT")) {
					this.recordFailure("GIT_MISSING");
					safeReject(
						new GitResolverError(
							"Git command not found",
							"GIT_MISSING",
							undefined,
							undefined,
							this.baseUrl,
							"Ensure git is installed and in PATH",
						),
					);
				} else {
					this.recordFailure("UNKNOWN");
					safeReject(error);
				}
			});

			child.on("close", async (code) => {
				clearTimeout(timer);
				authCleanup?.();

				if (timedOut || settled) return; // Early out if already handled

				// Record latency
				const latency = Date.now() - startTime;
				this.latencies.push(latency);
				if (this.latencies.length > 100) {
					this.latencies.shift(); // Keep last 100
				}

				if (code === 0) {
					safeResolve(stdout);
					return;
				}

				// Parse error for better messaging
				const errorMsg = stderr.toLowerCase();

				// SSH host key / MITM / known_hosts issues
				if (
					errorMsg.includes("host key verification failed") ||
					errorMsg.includes("man-in-the-middle") ||
					errorMsg.includes("known_hosts") ||
					errorMsg.includes("no matching host key type")
				) {
					this.recordFailure("SSH");
					safeReject(
						new GitResolverError(
							"SSH host key verification failed",
							"SSH",
							undefined,
							undefined,
							this.baseUrl,
							this.unsafeAllowInsecureSSH
								? "Host key checking is disabled; set knownHostsPath or pre-populate known_hosts."
								: "Provide knownHostsPath or add the host to ~/.ssh/known_hosts (or set unsafeAllowInsecureSSH=true — not recommended).",
						),
					);
					return;
				}

				// Check for auth failures
				if (
					errorMsg.includes("authentication failed") ||
					errorMsg.includes("could not read username") ||
					errorMsg.includes("permission denied") ||
					errorMsg.includes("could not read from remote") ||
					errorMsg.includes("permission denied (publickey)")
				) {
					this.recordFailure("AUTH");
					safeReject(
						new GitResolverError(
							`Authentication failed for repository`,
							"AUTH",
							undefined,
							undefined,
							this.baseUrl,
							this.protocol === "ssh"
								? "Check SSH keys and agent, or set sshKeyPath option"
								: "Check GitHub token or use SSH protocol",
						),
					);
					return;
				}

				// Check for DNS failures
				if (
					errorMsg.includes("could not resolve host") ||
					errorMsg.includes("name or service not known") ||
					errorMsg.includes("no address associated") ||
					errorMsg.includes("temporary failure in name resolution") ||
					errorMsg.includes("no route to host")
				) {
					this.recordFailure("DNS");
					safeReject(
						new GitResolverError(
							`DNS resolution failed for ${this.baseUrl}`,
							"DNS",
							undefined,
							undefined,
							this.baseUrl,
							"Check DNS settings and network connectivity",
						),
					);
					return;
				}

				// Check for network/proxy failures
				if (
					errorMsg.includes("connection refused") ||
					errorMsg.includes("connection reset") ||
					errorMsg.includes("network is unreachable") ||
					errorMsg.includes("proxy") ||
					errorMsg.includes("407") ||
					errorMsg.includes("remote end hung up unexpectedly") ||
					errorMsg.includes("the remote end hung up unexpectedly") ||
					errorMsg.includes("early eof") ||
					errorMsg.includes("fatal: early eof")
				) {
					if (retryCount < this.maxRetries) {
						// Exponential backoff with jitter
						const base = Math.min(1000 * 2 ** retryCount, 10000);
						const jitter = 0.5 + Math.random(); // 0.5x–1.5x
						const delay = Math.round(base * jitter);
						this.logger?.debug(`Network error, retrying in ${delay}ms...`);
						await new Promise((r) => setTimeout(r, delay));
						try {
							const result = await this.execGitWithTimeout(
								command,
								retryCount + 1,
								specificCacheKey,
							);
							resolve(result);
						} catch (error) {
							safeReject(error);
						}
						return;
					}

					this.recordFailure("NETWORK");
					const isProxy = errorMsg.includes("proxy");
					safeReject(
						new GitResolverError(
							isProxy
								? "Proxy connection failed"
								: "Network error accessing repository",
							isProxy ? "PROXY" : "NETWORK",
							undefined,
							undefined,
							this.baseUrl,
							isProxy
								? "Check HTTP_PROXY/HTTPS_PROXY environment variables"
								: "Check network connectivity and firewall settings",
						),
					);
					return;
				}

				// Check for SSL/TLS errors
				if (
					errorMsg.includes("ssl") ||
					errorMsg.includes("certificate") ||
					errorMsg.includes("tls") ||
					errorMsg.includes("x509") ||
					errorMsg.includes("self signed") ||
					errorMsg.includes("schannel") ||
					errorMsg.includes("winhttp") ||
					errorMsg.includes("sec_e_")
				) {
					this.recordFailure("SSL");
					safeReject(
						new GitResolverError(
							`SSL/TLS certificate error for ${this.baseUrl}`,
							"SSL",
							undefined,
							undefined,
							this.baseUrl,
							"For self-signed certs: set GIT_SSL_CAINFO=/path/to/ca-bundle.crt or GIT_SSL_CAPATH=/path/to/ca-certs/ " +
								"or use --unsafe-allow-insecure-ssl flag (not recommended)",
						),
					);
					return;
				}

				// Check for repository not found
				if (
					(errorMsg.includes("repository") && errorMsg.includes("not found")) ||
					errorMsg.includes("repository not found") ||
					errorMsg.includes("does not exist") ||
					errorMsg.includes("could not read from remote repository")
				) {
					this.recordFailure("NOT_FOUND");
					safeReject(
						new GitResolverError(
							`Repository not found or not accessible`,
							"NOT_FOUND",
							undefined,
							undefined,
							this.baseUrl,
							"Verify the repository exists and you have access",
						),
					);
					return;
				}

				// Generic error
				this.recordFailure("UNKNOWN");
				// Sanitize stderr to avoid leaking sensitive URLs or tokens
				const sanitizedError = this.redactForLog(stderr);
				safeReject(
					new GitResolverError(
						`Git command failed with exit code ${code}`,
						"UNKNOWN",
						undefined,
						undefined,
						this.baseUrl,
						`Git error: ${sanitizedError}`,
					),
				);
			});
		});
	}

	private recordFailure(type: string): void {
		const count = this.metrics.failuresByType.get(type) || 0;
		this.metrics.failuresByType.set(type, count + 1);
	}

	private reportMetrics(): void {
		if (!this.metricsCallback) return;

		// Calculate average latency
		if (this.latencies.length > 0) {
			const sum = this.latencies.reduce((a, b) => a + b, 0);
			this.metrics.averageLatencyMs = sum / this.latencies.length;
		}

		this.metrics.timestamp = Date.now();

		// Cap failure types to prevent unbounded growth
		if (this.metrics.failuresByType.size > 100) {
			const topFailures = Array.from(this.metrics.failuresByType.entries())
				.sort((a, b) => b[1] - a[1])
				.slice(0, 50);
			this.metrics.failuresByType = new Map(topFailures);
		}

		// Log summary
		const hitRate =
			this.metrics.cacheHits + this.metrics.cacheMisses > 0
				? (
						(this.metrics.cacheHits /
							(this.metrics.cacheHits + this.metrics.cacheMisses)) *
						100
					).toFixed(1)
				: 0;
		const topFailures = Array.from(this.metrics.failuresByType.entries())
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3)
			.map(([type, count]) => `${type}:${count}`)
			.join(", ");

		this.logger?.info(
			`Git Resolver Metrics: Cache hit ${hitRate}% | Calls ${this.metrics.lsRemoteCalls} | ` +
				`Avg latency ${this.metrics.averageLatencyMs.toFixed(0)}ms | ` +
				`Short SHAs ${this.metrics.shortShaCount || 0} | ` +
				`Evictions ${this.metrics.evictionCount || 0} | ` +
				`Top failures: ${topFailures || "none"}`,
		);

		this.metricsCallback(this.getMetrics());

		// Reset latency window after reporting
		this.latencies = [];
	}

	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, string>> {
		const cacheKey = this.getCacheKey(owner, repo);
		const now = Date.now();

		// Update LRU tracking
		this.updateLRU(cacheKey);

		// Check if we have a fresh cached result
		const cached = this.refMapCache.get(cacheKey);
		if (cached && now - cached.timestamp < this.cacheTTL) {
			this.metrics.cacheHits++;
			this.updateLRU(cacheKey); // Keep LRU accurate on cache hits
			const result = new Map<string, string>();

			// Return requested refs from the full map
			for (const ref of refs) {
				// Try multiple variants
				const sha = this.lookupRefInMap(cached.refs, ref);
				if (sha) result.set(ref, sha);
			}

			return result;
		}

		this.metrics.cacheMisses++;

		// Check for in-flight request
		const inFlight = this.inFlightRequests.get(cacheKey);
		if (inFlight) {
			const allRefs = await inFlight;
			const result = new Map<string, string>();
			for (const ref of refs) {
				const sha = this.lookupRefInMap(allRefs, ref);
				if (sha) result.set(ref, sha);
			}
			return result;
		}

		// Adaptive fetching: for small ref sets, try targeted fetch first
		let allRefs: Map<string, string>;

		if (refs.length <= 3 && !refs.some((r) => r.includes("*"))) {
			// Try targeted fetch first
			const targetedResult = await this.fetchSpecificRefs(
				owner,
				repo,
				refs,
				cacheKey,
			);

			if (targetedResult && targetedResult.size > 0) {
				// Got targeted results - return them WITHOUT caching as full map
				const result = new Map<string, string>();
				for (const ref of refs) {
					const sha = this.lookupRefInMap(targetedResult, ref);
					if (sha) result.set(ref, sha);
				}
				return result;
			}

			// Targeted fetch didn't work, fall through to full fetch
			this.logger?.debug(
				`Targeted fetch returned no results, fetching all refs for ${owner}/${repo}`,
			);
		}

		// Need full fetch (either large set, wildcards, or targeted fetch failed)
		const batchPromise = this.fetchAllRefs(owner, repo, cacheKey);
		this.inFlightRequests.set(cacheKey, batchPromise);

		try {
			allRefs = await batchPromise;

			// Check if repo is "heavy" (too many refs to cache efficiently)
			const refCount = allRefs.size;
			const isHeavy = refCount > 150000; // Threshold for heavy repos

			if (!isHeavy) {
				// Cache the FULL map (only cache complete ref maps for non-heavy repos)
				this.refMapCache.set(cacheKey, {
					refs: allRefs,
					timestamp: now,
				});
			} else {
				this.logger?.debug(
					`Skipping cache for heavy repo ${owner}/${repo} with ${refCount} refs`,
				);
			}
			this.updateLRU(cacheKey);

			const result = new Map<string, string>();
			for (const ref of refs) {
				const sha = this.lookupRefInMap(allRefs, ref);
				if (sha) result.set(ref, sha);
			}
			return result;
		} finally {
			this.inFlightRequests.delete(cacheKey);
		}
	}

	private lookupRefInMap(
		refMap: Map<string, string>,
		ref: string,
	): string | undefined {
		// Direct lookup first
		let sha = refMap.get(ref);
		if (sha) return sha;

		// Try with refs/ prefix variations
		if (!ref.startsWith("refs/")) {
			// For version-like refs, prefer tags over branches (deterministic rule)
			if (/^v?\d+/.test(ref)) {
				// Looks like a version, try tag first
				sha =
					refMap.get(`refs/tags/${ref}`) ||
					refMap.get(`tags/${ref}`) ||
					refMap.get(ref);
				if (sha) {
					this.logger?.debug(`Resolved version-like '${ref}' as tag -> ${sha}`);
					return sha;
				}
				sha = refMap.get(`refs/heads/${ref}`) || refMap.get(`heads/${ref}`);
				if (sha) {
					this.logger?.debug(
						`Resolved version-like '${ref}' as branch -> ${sha}`,
					);
					return sha;
				}
			} else {
				// Not version-like, try branch first
				sha = refMap.get(`refs/heads/${ref}`) || refMap.get(`heads/${ref}`);
				if (sha) {
					this.logger?.debug(`Resolved '${ref}' as branch -> ${sha}`);
					return sha;
				}
				sha =
					refMap.get(`refs/tags/${ref}`) ||
					refMap.get(`tags/${ref}`) ||
					refMap.get(ref);
				if (sha) {
					this.logger?.debug(`Resolved '${ref}' as tag -> ${sha}`);
					return sha;
				}
			}
		}

		// Try normalized ref
		if (ref.startsWith("refs/tags/")) {
			const tagName = ref.slice("refs/tags/".length);
			sha = refMap.get(tagName) || refMap.get(`tags/${tagName}`);
		} else if (ref.startsWith("refs/heads/")) {
			const branchName = ref.slice("refs/heads/".length);
			sha = refMap.get(branchName) || refMap.get(`heads/${branchName}`);
		} else if (ref.startsWith("refs/pull/")) {
			// PR refs are stored without refs/ prefix
			sha = refMap.get(ref.slice("refs/".length));
		}

		return sha;
	}

	private parseRefOutput(output: string, refMap: Map<string, string>): void {
		// Parse output: "SHA\trefs/type/name"
		const lines = output.trim().split("\n");

		for (const line of lines) {
			if (!line) continue;

			const [sha, ref] = line.split("\t");
			if (!sha || !ref) continue;

			// Store the full ref
			refMap.set(ref, sha);

			// Process different ref types
			if (ref.startsWith("refs/tags/")) {
				const tagName = ref.slice("refs/tags/".length);
				// This might be a tag object, not the commit
				refMap.set(tagName, sha);
				refMap.set(`tags/${tagName}`, sha);
			} else if (ref.startsWith("refs/heads/")) {
				const branchName = ref.slice("refs/heads/".length);
				refMap.set(branchName, sha);
				refMap.set(`heads/${branchName}`, sha);
			} else if (ref.startsWith("refs/pull/")) {
				// GitHub pull request refs
				const prRef = ref.slice("refs/".length);
				refMap.set(prRef, sha);
				refMap.set(ref, sha);
			}
		}
	}

	private parsePeeledTags(output: string, refMap: Map<string, string>): void {
		const lines = output.trim().split("\n");
		for (const line of lines) {
			if (!line) continue;

			const [sha, ref] = line.split("\t");
			if (!sha || !ref || !ref.endsWith("^{}")) continue;

			// Extract tag name from peeled ref
			const tagName = ref.slice("refs/tags/".length, -3); // Remove ^{}

			// Override with peeled commit (deterministic: prefer peeled)
			refMap.set(`refs/tags/${tagName}`, sha);
			refMap.set(tagName, sha);
			refMap.set(`tags/${tagName}`, sha);
		}
	}

	private async fetchSpecificRefs(
		owner: string,
		repo: string,
		refs: string[],
		cacheKey: string,
	): Promise<Map<string, string> | null> {
		const remoteUrl = this.constructRemoteUrl(owner, repo);
		const refMap = new Map<string, string>();

		try {
			this.metrics.lsRemoteCalls++;

			// Build ref patterns including PR refs if applicable
			const refPatterns: string[] = [];
			for (const ref of refs) {
				if (ref.startsWith("refs/")) {
					refPatterns.push(ref);
				} else if (
					ref.startsWith("pull/") &&
					ref.includes("/") &&
					this.includesPRRefs
				) {
					// Handle PR refs explicitly (only for GitHub/GHES)
					refPatterns.push(`refs/${ref}`);
				} else {
					// Try to match as both heads and tags
					refPatterns.push(`refs/heads/${ref}`);
					refPatterns.push(`refs/tags/${ref}`);
				}
			}

			const output = await this.execGitWithTimeout(
				["ls-remote", "--refs", remoteUrl, ...refPatterns],
				0,
				cacheKey,
			);

			this.parseRefOutput(output, refMap);

			// If we got results, also fetch peeled tags for any tags we found
			if (refMap.size > 0) {
				const tagNames = new Set<string>(); // Deduplicate
				for (const [key] of refMap) {
					if (key.startsWith("refs/tags/") || key.startsWith("tags/")) {
						const tagName = key.replace(/^(refs\/)?tags\//, "");
						tagNames.add(tagName);
					}
				}

				if (tagNames.size > 0) {
					try {
						this.metrics.lsRemoteCalls++;
						const peeledPatterns = Array.from(tagNames).map(
							(tag) => `refs/tags/${tag}^{}`,
						);
						const peeledOutput = await this.execGitWithTimeout(
							["ls-remote", remoteUrl, ...peeledPatterns],
							0,
							cacheKey,
						);

						this.parsePeeledTags(peeledOutput, refMap);
					} catch {
						// Peeled tag fetch is optional
						this.logger?.debug("Failed to fetch peeled tags in targeted mode");
					}
				}

				// Return the targeted results - DO NOT cache as full map
				return refMap;
			}

			// No results found, need full fetch
			return null;
		} catch (error) {
			// Error in targeted fetch, need full fetch
			this.logger?.debug(
				`Specific ref fetch failed for ${owner}/${repo}: ${this.redactForLog(String(error))}`,
			);
			return null;
		}
	}

	private updateLRU(cacheKey: string): void {
		// Update access order for LRU
		const now = Date.now();
		this.cacheAccessOrder.set(cacheKey, now);

		// Evict oldest entries if over limit
		if (this.refMapCache.size > this.maxCacheEntries) {
			const entries = Array.from(this.cacheAccessOrder.entries()).sort(
				(a, b) => a[1] - b[1],
			); // Sort by access time, oldest first

			const toEvict = entries.slice(
				0,
				Math.max(1, this.refMapCache.size - this.maxCacheEntries),
			);
			for (const [key] of toEvict) {
				this.refMapCache.delete(key);
				this.cacheAccessOrder.delete(key);
				this.metrics.evictionCount = (this.metrics.evictionCount || 0) + 1;
				this.logger?.debug(`LRU evicted cache entry: ${key}`);
			}
		}
	}

	private updateSingleCacheLRU(cacheKey: string): void {
		// Update access order for single cache LRU
		const now = Date.now();
		this.singleCacheAccessOrder.set(cacheKey, now);

		// Evict oldest entries if over limit
		if (this.singleCache.size > this.maxSingleCacheEntries) {
			const entries = Array.from(this.singleCacheAccessOrder.entries()).sort(
				(a, b) => a[1] - b[1],
			); // Sort by access time, oldest first

			const toEvict = entries.slice(
				0,
				Math.max(1, this.singleCache.size - this.maxSingleCacheEntries),
			);
			for (const [key] of toEvict) {
				this.singleCache.delete(key);
				this.singleCacheAccessOrder.delete(key);
				this.metrics.evictionCount = (this.metrics.evictionCount || 0) + 1;
				this.logger?.debug(`LRU evicted single cache entry: ${key}`);
			}
		}
	}

	private async fetchAllRefs(
		owner: string,
		repo: string,
		cacheKey: string,
	): Promise<Map<string, string>> {
		const remoteUrl = this.constructRemoteUrl(owner, repo);
		const refMap = new Map<string, string>();

		try {
			this.metrics.lsRemoteCalls++;

			// Fetch all refs including PR refs if applicable
			// Use --refs to exclude peeled tags temporarily, then fetch them separately
			// IMPORTANT: When explicit patterns are provided, --heads/--tags are ignored
			const refPatterns = [
				"ls-remote",
				"--refs",
				remoteUrl,
				"refs/heads/*",
				"refs/tags/*",
			];

			// Only include PR refs for GitHub/GHES
			if (this.includesPRRefs) {
				refPatterns.push("refs/pull/*/head", "refs/pull/*/merge");
			}

			const output = await this.execGitWithTimeout(refPatterns, 0, cacheKey);

			// Parse output
			this.parseRefOutput(output, refMap);

			// Now fetch peeled tags to get actual commits for annotated tags
			try {
				this.metrics.lsRemoteCalls++; // Count this as a second call
				const peeledOutput = await this.execGitWithTimeout(
					[
						"ls-remote",
						remoteUrl,
						"refs/tags/*^{}", // Peeled tags
					],
					0,
					cacheKey,
				);

				// Parse peeled tags
				this.parsePeeledTags(peeledOutput, refMap);
			} catch {
				// If peeled tags fetch fails, continue with what we have
				this.logger?.debug("Failed to fetch peeled tags, using tag objects");
			}

			// Also try to get HEAD if needed
			try {
				this.metrics.lsRemoteCalls++; // Count HEAD fetch as well
				const headOutput = await this.execGitWithTimeout(
					["ls-remote", "--symref", remoteUrl, "HEAD"],
					0,
					cacheKey,
				);

				const headLines = headOutput.trim().split("\n");
				for (const line of headLines) {
					if (line.startsWith("ref:")) {
						// Symbolic ref line: "ref: refs/heads/main	HEAD"
						const parts = line.split("\t");
						if (parts.length >= 2 && parts[0]) {
							const targetRef = parts[0].slice(5); // Remove "ref: "
							const headSha = refMap.get(targetRef);
							if (headSha) {
								refMap.set("HEAD", headSha);
							}
						}
					} else {
						// Direct SHA line: "SHA	HEAD"
						const [sha, ref] = line.split("\t");
						if (sha && ref === "HEAD") {
							refMap.set("HEAD", sha);
						}
					}
				}
			} catch {
				// HEAD fetch is optional
			}

			return refMap;
		} catch (error) {
			if (error instanceof GitResolverError) {
				error.repo = `${owner}/${repo}`;
				throw error;
			}
			throw error;
		}
	}

	async resolveRef(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		const singleCacheKey = `${this.getCacheKey(owner, repo)}@${ref}`;
		const now = Date.now();

		// Check single ref cache
		// Check single ref cache with HEAD-specific TTL
		const ttl =
			ref === "HEAD" || ref === "refs/heads/HEAD"
				? this.headCacheTTL
				: this.cacheTTL;
		const cached = this.singleCache.get(singleCacheKey);
		if (cached && now - cached.timestamp < ttl) {
			this.metrics.cacheHits++;
			this.updateSingleCacheLRU(singleCacheKey); // Keep LRU accurate on reads
			return cached.sha;
		}

		try {
			// Use batch resolver to get the full ref map (will be cached)
			const fullCacheKey = this.getCacheKey(owner, repo);
			const targeted = await this.fetchSpecificRefs(
				owner,
				repo,
				[ref],
				fullCacheKey,
			);
			if (targeted && targeted.size > 0) {
				const sha = this.lookupRefInMap(targeted, ref);
				if (sha && /^[a-f0-9]{40}$/i.test(sha)) {
					this.singleCache.set(singleCacheKey, { sha, timestamp: now });
					this.updateSingleCacheLRU(singleCacheKey);
					return sha;
				}
			}
			// First, ensure we have the full ref map
			let refMap: Map<string, string>;
			const cachedMap = this.refMapCache.get(fullCacheKey);

			// Use HEAD-specific TTL if checking HEAD ref
			const mapTTL =
				ref === "HEAD" || ref === "refs/heads/HEAD"
					? this.headCacheTTL
					: this.cacheTTL;
			if (cachedMap && now - cachedMap.timestamp < mapTTL) {
				refMap = cachedMap.refs;
				this.metrics.cacheHits++;
				this.updateLRU(fullCacheKey); // Keep map LRU fresh on reads
			} else {
				// Fetch all refs for this repo
				this.metrics.cacheMisses++;
				refMap = await this.fetchAllRefs(owner, repo, fullCacheKey);
				const refCount = refMap.size;
				const isHeavy = refCount > 150000;
				if (!isHeavy) {
					this.refMapCache.set(fullCacheKey, { refs: refMap, timestamp: now });
				} else {
					this.logger?.debug(
						`Skipping cache for heavy repo ${owner}/${repo} with ${refCount} refs`,
					);
				}
				this.updateLRU(fullCacheKey);
			}

			// Now look up the ref in the full map
			const sha = this.lookupRefInMap(refMap, ref);

			if (sha && /^[a-f0-9]{40}$/i.test(sha)) {
				// Cache the single ref result with LRU tracking
				this.singleCache.set(singleCacheKey, { sha, timestamp: now });
				this.updateSingleCacheLRU(singleCacheKey);
				return sha;
			}

			// Check if it's a short SHA (not resolvable via ls-remote)
			if (/^[a-f0-9]{7,39}$/i.test(ref)) {
				this.metrics.shortShaCount = (this.metrics.shortShaCount || 0) + 1;
				this.recordFailure("SHORT_SHA");
				this.logger?.warn(
					`Short SHA ${ref} cannot be resolved via git ls-remote. Use full 40-character SHAs instead.`,
				);
				return null;
			}

			// Not found
			this.logger?.debug(`Ref not found: ${ref} in ${owner}/${repo}`);
			return null;
		} catch (error) {
			if (error instanceof GitResolverError) {
				error.ref = ref;
				this.logger?.error(`Failed to resolve ${ref}: ${error.message}`);
			} else {
				this.logger?.debug(
					`Failed to resolve ${ref} in ${owner}/${repo}: ${this.redactForLog(String(error))}`,
				);
			}
			return null;
		}
	}

	clearCache(): void {
		this.refMapCache.clear();
		this.singleCache.clear();
		this.inFlightRequests.clear();
	}

	destroy(): void {
		if (this.metricsTimer) {
			clearInterval(this.metricsTimer);
			this.metricsTimer = undefined;
		}
		this.clearCache();
	}

	getMetrics(): ResolverMetrics {
		return {
			...this.metrics,
			failuresByType: new Map(this.metrics.failuresByType),
		};
	}
}

/**
 * CDN resolver with proper limitations documented
 * Only works for public repos and has limited ref support
 */
export class GitHubCDNResolver implements GitResolver {
	private cache = new Map<string, { sha: string; timestamp: number }>();
	private readonly cacheTTL = 5 * 60 * 1000; // 5 minutes
	private metrics: ResolverMetrics = {
		cacheHits: 0,
		cacheMisses: 0,
		lsRemoteCalls: 0, // Actually CDN calls
		averageLatencyMs: 0,
		failuresByType: new Map(),
		timestamp: Date.now(),
	};

	constructor(private options: GitResolverOptions = {}) {
		// Only emit warnings when instantiated as primary resolver,
		// not when created as fallback in HybridGitResolver
		if (!options.suppressCdnWarning) {
			// Check Node.js version for fetch and AbortSignal.timeout support
			const nodeVersion = process.version;
			const versionParts = nodeVersion.slice(1).split(".");
			const majorVersion = parseInt(versionParts[0] || "0", 10);
			const minorVersion = parseInt(versionParts[1] || "0", 10);

			// fetch requires Node 18+, AbortSignal.timeout requires Node 16.14+
			if (majorVersion < 18 || (majorVersion === 18 && minorVersion < 0)) {
				this.options.logger?.warn(
					`CDN resolver requires Node.js 18.0+ for fetch support (current: ${nodeVersion}). ` +
						"CDN fallback will fail. Install git for full functionality.",
				);
			}

			// Check for fetch availability
			if (typeof globalThis.fetch === "undefined") {
				this.options.logger?.warn(
					"Global fetch not available. CDN resolver requires Node.js 18+ with fetch support.",
				);
			}

			this.options.logger?.warn(
				"CDN resolver active - limited functionality:\n" +
					"  • Only works for public repositories\n" +
					"  • No authentication support\n" +
					"  • Cannot resolve short SHAs or PR refs\n" +
					"  • May have stale data (uses GitHub's raw content CDN)\n" +
					"  • Requires Node.js 18+ for fetch support\n" +
					"For full functionality, ensure git is installed and accessible.",
			);
		}
	}

	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, string>> {
		// Early return if fetch is not available
		if (typeof globalThis.fetch === "undefined") {
			this.options.logger?.debug("fetch unavailable; skipping CDN resolution");
			return new Map<string, string>();
		}

		const result = new Map<string, string>();

		// CDN doesn't support batch, resolve individually
		await Promise.all(
			refs.map(async (ref) => {
				const sha = await this.resolveRef(owner, repo, ref);
				if (sha) result.set(ref, sha);
			}),
		);

		return result;
	}

	async resolveRef(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		// Early return if fetch is not available - check at runtime to avoid crashes
		if (typeof globalThis.fetch === "undefined") {
			this.options.logger?.debug("fetch unavailable; skipping CDN resolution");
			return null;
		}

		const t0 = Date.now();
		const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}@${ref}`;
		const now = Date.now();

		const cached = this.cache.get(cacheKey);
		if (cached && now - cached.timestamp < this.cacheTTL) {
			this.metrics.cacheHits++;
			return cached.sha;
		}

		this.metrics.cacheMisses++;
		this.metrics.lsRemoteCalls++;

		// Use AbortSignal.timeout if available, otherwise no timeout
		const timeoutFn = (AbortSignal as any)?.timeout;
		const signal =
			typeof timeoutFn === "function"
				? timeoutFn(this.options.timeout ?? 30000)
				: undefined;

		try {
			// Handle HEAD specially - get default branch
			if (ref === "HEAD") {
				const repoUrl = `https://api.github.com/repos/${owner}/${repo}`;
				const repoResponse = await fetch(repoUrl, {
					headers: {
						Accept: "application/vnd.github.v3+json",
						"User-Agent": "pinsha-cli",
					},
					signal,
				});

				if (repoResponse.ok) {
					const repoData = (await repoResponse.json()) as {
						default_branch?: string;
					};
					if (repoData.default_branch) {
						// Recursively resolve the default branch
						return this.resolveRef(owner, repo, repoData.default_branch);
					}
				}
			}

			// Method 1: Try GitHub API for branches first (most common case)
			// This is more reliable than the ETag method
			if (!ref.includes("/")) {
				const branchUrl = `https://api.github.com/repos/${owner}/${repo}/branches/${ref}`;
				const branchResponse = await fetch(branchUrl, {
					headers: {
						Accept: "application/vnd.github.v3+json",
						"User-Agent": "pinsha-cli",
					},
					signal,
				});

				if (branchResponse.ok) {
					const data = (await branchResponse.json()) as {
						commit?: { sha?: string };
					};
					const sha = data.commit?.sha;
					if (sha && /^[a-f0-9]{40}$/i.test(sha)) {
						this.cache.set(cacheKey, { sha, timestamp: now });
						return sha;
					}
				}
			}

			// Method 2: Try GitHub API for tags (always attempt for valid tag names)
			// Valid tag names don't contain "/" and are between 1-255 chars
			if (!ref.includes("/") && /^[A-Za-z0-9._-]{1,255}$/.test(ref)) {
				const apiUrl = `https://api.github.com/repos/${owner}/${repo}/git/refs/tags/${ref}`;
				const apiResponse = await fetch(apiUrl, {
					headers: {
						Accept: "application/vnd.github.v3+json",
						"User-Agent": "pinsha-cli",
					},
					signal,
				});

				if (apiResponse.ok) {
					const raw = await apiResponse.json();
					const data = Array.isArray(raw)
						? raw.find(
								(r: any) =>
									typeof r?.ref === "string" && r.ref.endsWith(`/tags/${ref}`),
							)
						: raw;
					if (!data) return null;

					// Check if it's an annotated tag and get the commit
					if (data.object?.type === "tag" && data.object?.sha) {
						// Fetch the tag object to get the actual commit
						const tagUrl = `https://api.github.com/repos/${owner}/${repo}/git/tags/${data.object.sha}`;
						const tagResponse = await fetch(tagUrl, {
							headers: {
								Accept: "application/vnd.github.v3+json",
								"User-Agent": "pinsha-cli",
							},
							signal,
						});

						if (tagResponse.ok) {
							const tagData = (await tagResponse.json()) as {
								object?: { sha?: string };
							};
							const sha = tagData.object?.sha;
							if (sha && /^[a-f0-9]{40}$/i.test(sha)) {
								this.cache.set(cacheKey, { sha, timestamp: now });
								return sha;
							}
						}
					} else {
						// Direct commit reference
						const sha = data.object?.sha;
						if (sha && /^[a-f0-9]{40}$/i.test(sha)) {
							this.cache.set(cacheKey, { sha, timestamp: now });
							return sha;
						}
					}
				}
			}

			// Method 3: Try raw content with ETag as last resort (less reliable)
			// WARNING: ETag may not always be the commit SHA - it could be a content hash
			// Only use this as a fallback when API methods fail
			const cdnUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/README.md`;

			const response = await fetch(cdnUrl, {
				method: "HEAD",
				signal,
			});

			if (response.ok) {
				const etag = response.headers.get("etag");
				if (etag) {
					// ETag format: W/"SHA" or "SHA" - but not guaranteed to be commit SHA
					const sha = etag.replace(/^W?\/?"|"$/g, "");
					if (/^[a-f0-9]{40}$/i.test(sha)) {
						// Only use if it looks like a SHA and we have no other option
						this.cache.set(cacheKey, { sha, timestamp: now });
						return sha;
					}
				}
			}

			return null;
		} catch (error) {
			const errorMsg = error instanceof Error ? error.message : String(error);
			this.options.logger?.debug(
				`CDN resolution failed for ${cacheKey}: ${sanitizeForLog(errorMsg)}`,
			);
			const errorType =
				error instanceof Error && error.name === "AbortError"
					? "TIMEOUT"
					: "NETWORK";
			const count = this.metrics.failuresByType.get(errorType) || 0;
			this.metrics.failuresByType.set(errorType, count + 1);
			return null;
		} finally {
			const d = Date.now() - t0;
			const n = this.metrics.lsRemoteCalls || 1;
			this.metrics.averageLatencyMs =
				(this.metrics.averageLatencyMs * (n - 1) + d) / n;
		}
	}

	clearCache(): void {
		this.cache.clear();
	}

	getMetrics(): ResolverMetrics {
		return {
			...this.metrics,
			failuresByType: new Map(this.metrics.failuresByType),
		};
	}
}

/**
 * Hybrid resolver that tries multiple methods
 */
export class HybridGitResolver implements GitResolver {
	private lsRemoteResolver: GitLsRemoteResolver | null = null;
	private cdnResolver: GitHubCDNResolver | null = null;
	private readonly options: GitResolverOptions;

	constructor(options: GitResolverOptions = {}) {
		this.options = options;
		try {
			this.lsRemoteResolver = new GitLsRemoteResolver(options);
		} catch (error) {
			if (error instanceof GitResolverError && error.code === "GIT_MISSING") {
				// Git really missing: okay to instantiate CDN and show warning
				options.logger?.warn(
					"Git command not found. Falling back to CDN resolver.\n" +
						"This has significant limitations - install git for full functionality.",
				);
				this.cdnResolver = new GitHubCDNResolver(options);
			} else {
				throw error;
			}
		}
		// Don't eagerly create CDN resolver - create it lazily on first fallback
	}

	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, string>> {
		// Try git ls-remote first (most reliable, no rate limits)
		if (this.lsRemoteResolver) {
			try {
				return await this.lsRemoteResolver.resolveBatch(owner, repo, refs);
			} catch (error) {
				// Log with proper logger
				if (this.lsRemoteResolver) {
					const logger = (this.lsRemoteResolver as any).logger;
					const sanitizedError = sanitizeForLog(String(error));
					logger?.debug(
						`Git resolver failed, falling back to CDN (limited functionality): ${sanitizedError}`,
					);
				}
			}
		}

		// Fallback to CDN method (create lazily if needed)
		if (!this.cdnResolver) {
			const cdnOptions = { ...this.options, suppressCdnWarning: true } as any;
			this.cdnResolver = new GitHubCDNResolver(cdnOptions);
		}
		return await this.cdnResolver.resolveBatch(owner, repo, refs);
	}

	async resolveRef(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		// Try git ls-remote first (most reliable, no rate limits)
		if (this.lsRemoteResolver) {
			try {
				const result = await this.lsRemoteResolver.resolveRef(owner, repo, ref);
				if (result) return result;
			} catch (error) {
				// Log with proper logger
				if (this.lsRemoteResolver) {
					const logger = (this.lsRemoteResolver as any).logger;
					const sanitizedError = sanitizeForLog(String(error));
					logger?.debug(
						`Git resolver failed, falling back to CDN (limited functionality): ${sanitizedError}`,
					);
				}
			}
		}

		// Fallback to CDN method (create lazily if needed)
		if (!this.cdnResolver) {
			const cdnOptions = { ...this.options, suppressCdnWarning: true } as any;
			this.cdnResolver = new GitHubCDNResolver(cdnOptions);
		}
		const cdnResult = await this.cdnResolver.resolveRef(owner, repo, ref);
		if (cdnResult) return cdnResult;

		return null;
	}

	clearCache(): void {
		this.lsRemoteResolver?.clearCache();
		this.cdnResolver?.clearCache();
	}

	destroy(): void {
		this.lsRemoteResolver?.destroy();
		// CDN resolver doesn't have destroy method
	}

	getMetrics(): ResolverMetrics {
		const empty: ResolverMetrics = {
			cacheHits: 0,
			cacheMisses: 0,
			lsRemoteCalls: 0,
			averageLatencyMs: 0,
			failuresByType: new Map(),
			timestamp: Date.now(),
			shortShaCount: 0,
			evictionCount: 0,
		};
		const a = this.lsRemoteResolver?.getMetrics() ?? empty;
		const b = this.cdnResolver?.getMetrics() ?? empty;
		const failures = new Map<string, number>(a.failuresByType);
		for (const [k, v] of b.failuresByType)
			failures.set(k, (failures.get(k) || 0) + v);
		const totalCalls = (a.lsRemoteCalls || 0) + (b.lsRemoteCalls || 0);
		const avg = totalCalls
			? (a.averageLatencyMs * (a.lsRemoteCalls || 0) +
					b.averageLatencyMs * (b.lsRemoteCalls || 0)) /
				totalCalls
			: 0;
		return {
			cacheHits: (a.cacheHits || 0) + (b.cacheHits || 0),
			cacheMisses: (a.cacheMisses || 0) + (b.cacheMisses || 0),
			lsRemoteCalls: totalCalls,
			averageLatencyMs: avg,
			failuresByType: failures,
			timestamp: Date.now(),
			shortShaCount: (a.shortShaCount || 0) + (b.shortShaCount || 0),
			evictionCount: (a.evictionCount || 0) + (b.evictionCount || 0),
		};
	}
}
