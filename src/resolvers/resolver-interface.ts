import { retry } from "@octokit/plugin-retry";
import { throttling } from "@octokit/plugin-throttling";
import { Octokit } from "@octokit/rest";
import { getResolutionKey, isRepository } from "../utils/action-key.js";
import {
	GitLsRemoteResolver,
	type GitResolverOptions,
	refCandidates,
} from "../utils/git-resolver.js";

const noop = () => {};
const GitHub = Octokit.plugin(throttling, retry);
const FULL_SHA = /^[a-f0-9]{40}$/i;

interface ResolverOptions extends GitResolverOptions {
	useGitResolverFirst?: boolean;
}

function statusOf(error: unknown): number | undefined {
	return error &&
		typeof error === "object" &&
		"status" in error &&
		typeof error.status === "number"
		? error.status
		: undefined;
}

function requestOptions() {
	return { signal: AbortSignal.timeout(30_000), redirect: "error" as const };
}

/** A single invocation always resolves the same ref to the same commit, even across files. */
export class Resolver {
	private readonly api: Octokit;
	private readonly git?: GitLsRemoteResolver;
	private readonly resolutions = new Map<string, string | null>();

	constructor(private readonly options: ResolverOptions = {}) {
		if (options.useGitResolverFirst !== false) {
			this.git = new GitLsRemoteResolver(options);
		}
		const rateLimited = (retryAfter: number) => {
			options.logger?.warn(
				`GitHub API rate limit reached. Retry in ${retryAfter}s.`,
			);
			return false;
		};
		this.api = new GitHub({
			auth: options.githubToken,
			// Missing tags (e.g. when checking a branch) are expected. Avoid
			// logging request data or printing a raw error for a successful pin.
			log: { debug: noop, info: noop, warn: noop, error: noop },
			throttle: {
				onRateLimit: rateLimited,
				onSecondaryRateLimit: rateLimited,
			},
			retry: {
				doNotRetry: [400, 401, 403, 404, 410, 422, 429, 451],
				retries: 2,
			},
		});
	}

	/** Called once per repository by the bounded worker pool. */
	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, { sha: string }>> {
		const resolved = new Map<string, { sha: string }>();
		if (!isRepository(owner, repo)) return resolved;

		const pending = new Map<string, string>();
		for (const ref of new Set(refs)) {
			if (!refCandidates(ref, this.options.includePRRefs).length) continue;
			const key = getResolutionKey(owner, repo, ref);
			const cached = this.resolutions.get(key);
			if (cached === undefined) pending.set(ref, key);
			else if (cached) resolved.set(ref, { sha: cached });
		}
		if (!pending.size) return resolved;

		const gitResults = await this.git?.resolveBatch(owner, repo, [
			...pending.keys(),
		]);
		// Keep fallbacks sequential within each worker so their combined concurrency
		// never exceeds the configured repository limit.
		for (const [ref, key] of pending) {
			const sha =
				gitResults?.get(ref) ?? (await this.resolveViaApi(owner, repo, ref));
			if (sha && FULL_SHA.test(sha)) {
				this.resolutions.set(key, sha);
				resolved.set(ref, { sha });
			} else {
				this.resolutions.set(key, null);
			}
		}
		return resolved;
	}

	private async resolveViaApi(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		try {
			if (ref === "HEAD") {
				const { data } = await this.api.repos.getCommit({
					owner,
					repo,
					ref,
					request: requestOptions(),
				});
				return data.sha;
			}
			for (const name of refCandidates(ref, this.options.includePRRefs)) {
				let reference: { type: string; sha: string };
				try {
					const { data } = await this.api.git.getRef({
						owner,
						repo,
						ref: name.slice("refs/".length),
						request: requestOptions(),
					});
					if (data.ref !== name) return null;
					reference = data.object;
				} catch (error) {
					// A missing tag permits a branch lookup. A failed request does not.
					if (statusOf(error) === 404) continue;
					throw error;
				}

				// Peel nested annotated tags by object ID, never by the mutable ref.
				for (let depth = 0; depth < 10 && reference.type === "tag"; depth++) {
					if (!FULL_SHA.test(reference.sha)) return null;
					const { data } = await this.api.git.getTag({
						owner,
						repo,
						tag_sha: reference.sha,
						request: requestOptions(),
					});
					reference = data.object;
				}
				return reference.type === "commit" ? reference.sha : null;
			}
		} catch (error) {
			this.options.logger?.debug(
				`GitHub API lookup failed for ${owner}/${repo}@${ref} (${statusOf(error) ?? "network error"}).`,
			);
		}
		return null;
	}

	/** ls-remote lists named refs, so historical commits need an exact API lookup. */
	async validateSha(
		owner: string,
		repo: string,
		sha: string,
	): Promise<boolean> {
		if (!isRepository(owner, repo) || !FULL_SHA.test(sha)) return false;
		try {
			const { data } = await this.api.git.getCommit({
				owner,
				repo,
				commit_sha: sha.toLowerCase(),
				request: requestOptions(),
			});
			return data.sha.toLowerCase() === sha.toLowerCase();
		} catch (error) {
			this.options.logger?.debug(
				`GitHub API validation failed for ${owner}/${repo}@${sha} (${statusOf(error) ?? "network error"}).`,
			);
			return false;
		}
	}

	clearCaches(): void {
		this.resolutions.clear();
	}
}
