import { retry } from "@octokit/plugin-retry";
import { throttling } from "@octokit/plugin-throttling";
import { Octokit } from "@octokit/rest";
import type { LookupFailure, LookupResult } from "../types/index.js";
import { getResolutionKey, isRepository } from "../utils/action-key.js";
import {
	GitLsRemoteResolver,
	type GitResolverOptions,
	refCandidates,
	refKind,
} from "../utils/git-resolver.js";
import { apiFailure } from "./lookup-failure.js";

const noop = () => {};
const GitHub = Octokit.plugin(throttling, retry);
function isFullSha(value: unknown): value is string {
	return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);
}

export type CommitResult = { sha: string; treeSha?: string } | LookupFailure;

// Keep only regular file names and child tree IDs.
export type DirectoryResult =
	{ files: Set<string>; directories: Map<string, string> } | LookupFailure;

interface ResolverOptions extends GitResolverOptions {
	useGitResolverFirst?: boolean;
}

function requestOptions() {
	return { signal: AbortSignal.timeout(30_000), redirect: "error" as const };
}

/** A single invocation always resolves the same ref to the same commit, even across files. */
export class Resolver {
	private readonly api: Octokit;
	private readonly git?: GitLsRemoteResolver;
	private readonly resolutions = new Map<string, LookupResult>();

	constructor(private readonly options: ResolverOptions = {}) {
		if (options.useGitResolverFirst !== false) {
			this.git = new GitLsRemoteResolver(options);
		}
		this.api = new GitHub({
			auth: options.githubToken,
			// Report only the final lookup outcome, with a source location and
			// no raw request data. A missing tag may still resolve as a branch.
			log: { debug: noop, info: noop, warn: noop, error: noop },
			// The lower-level fetch wrapper has its own logger for deprecation headers.
			request: { log: { warn: noop } },
			throttle: {
				onRateLimit: () => false,
				onSecondaryRateLimit: () => false,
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
	): Promise<Map<string, LookupResult>> {
		const resolved = new Map<string, LookupResult>();
		if (!isRepository(owner, repo)) return resolved;

		const pending = new Map<string, string>();
		for (const ref of new Set(refs)) {
			if (!refCandidates(ref, this.options.includePRRefs).length) continue;
			const key = getResolutionKey(owner, repo, ref);
			const cached = this.resolutions.get(key);
			if (cached === undefined) pending.set(ref, key);
			else resolved.set(ref, cached);
		}
		if (!pending.size) return resolved;

		const gitResults = await this.git?.resolveBatch(owner, repo, [
			...pending.keys(),
		]);
		// Keep fallbacks sequential within each worker so their combined concurrency
		// never exceeds the configured repository limit.
		for (const [ref, key] of pending) {
			const result =
				gitResults?.get(ref) ?? (await this.resolveViaApi(owner, repo, ref));
			this.resolutions.set(key, result);
			resolved.set(ref, result);
		}
		return resolved;
	}

	private async resolveViaApi(
		owner: string,
		repo: string,
		ref: string,
	): Promise<LookupResult> {
		try {
			if (ref === "HEAD") {
				const { data } = await this.api.repos.getCommit({
					owner,
					repo,
					ref,
					request: requestOptions(),
				});
				return isFullSha(data?.sha)
					? { sha: data.sha, kind: "other" }
					: { code: "unresolved_ref" };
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
					if (data?.ref !== name) return { code: "unresolved_ref" };
					reference = data.object;
				} catch (error) {
					// A missing tag permits a branch lookup. A failed request does not.
					const failure = apiFailure(error);
					if (failure.code === "not_found_or_inaccessible") continue;
					return failure;
				}

				// Peel nested annotated tags by object ID, never by the mutable ref.
				for (let depth = 0; depth < 10 && reference?.type === "tag"; depth++) {
					if (!isFullSha(reference.sha)) return { code: "unresolved_ref" };
					const { data } = await this.api.git.getTag({
						owner,
						repo,
						tag_sha: reference.sha,
						request: requestOptions(),
					});
					reference = data?.object;
				}
				return reference?.type === "commit" && isFullSha(reference.sha)
					? { sha: reference.sha, kind: refKind(name) }
					: { code: "unresolved_ref" };
			}
			return { code: "not_found_or_inaccessible" };
		} catch (error) {
			return apiFailure(error);
		}
	}

	/** ls-remote lists named refs, so historical commits need an exact API lookup. */
	async validateSha(
		owner: string,
		repo: string,
		sha: string,
	): Promise<CommitResult> {
		if (!isRepository(owner, repo) || !isFullSha(sha))
			return { code: "unresolved_ref" };
		try {
			const { data } = await this.api.git.getCommit({
				owner,
				repo,
				commit_sha: sha.toLowerCase(),
				request: requestOptions(),
			});
			return typeof data?.sha === "string" &&
				data.sha.toLowerCase() === sha.toLowerCase()
				? {
						sha: data.sha,
						...(isFullSha(data.tree?.sha) && { treeSha: data.tree.sha }),
					}
				: { code: "unresolved_ref" };
		} catch (error) {
			return apiFailure(error);
		}
	}

	/** Walk only the requested directories. Never fetch a blob or follow a URL from the response. */
	async readDirectory(
		owner: string,
		repo: string,
		treeSha: string,
	): Promise<DirectoryResult> {
		if (!isRepository(owner, repo) || !isFullSha(treeSha))
			return { code: "api_error" };
		try {
			const { data } = await this.api.git.getTree({
				owner,
				repo,
				tree_sha: treeSha,
				request: requestOptions(),
			});
			if (
				data?.sha !== treeSha ||
				data.truncated !== false ||
				!Array.isArray(data.tree)
			) {
				return { code: "api_error" };
			}
			const files = new Set<string>();
			const directories = new Map<string, string>();
			for (const item of data.tree) {
				if (typeof item?.path !== "string" || !isFullSha(item.sha))
					return { code: "api_error" };
				if (item.type === "tree" && item.mode === "040000") {
					directories.set(item.path, item.sha);
				} else if (
					item.type === "blob" &&
					(item.mode === "100644" || item.mode === "100755")
				) {
					files.add(item.path);
				}
			}
			return { files, directories };
		} catch (error) {
			return apiFailure(error);
		}
	}

	clearCaches(): void {
		this.resolutions.clear();
	}
}
