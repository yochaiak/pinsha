import {
	type CommitResult,
	type DirectoryResult,
	Resolver,
} from "../resolvers/resolver-interface.js";
import type {
	CLIOptions,
	GitHubAction,
	LookupFailure,
} from "../types/index.js";
import { mapLimit } from "../utils/concurrency.js";
import { getBaseRepo, getRepoKey } from "../utils/repo-utils.js";

export type CheckResult = ({ sha: string } | LookupFailure) & {
	target?: string;
};

function commitKey(action: GitHubAction): string {
	return `${getRepoKey(action.owner, action.repo)}@${action.sha}`.toLowerCase();
}

// Memoize in-flight reads as well as completed ones. Each validation worker
// waits for its previous request before starting another.
function cached<T>(
	cache: Map<string, Promise<T>>,
	key: string,
	read: () => Promise<T>,
): Promise<T> {
	const pending = cache.get(key);
	if (pending) return pending;
	const result = read();
	cache.set(key, result);
	return result;
}

export class ActionValidator {
	private resolver?: Resolver;
	private readonly commits = new Map<string, Promise<CommitResult>>();
	private readonly directories = new Map<string, Promise<DirectoryResult>>();
	private rateLimit?: LookupFailure;

	constructor(private readonly options: CLIOptions) {}

	key(action: GitHubAction): string {
		const commit = commitKey(action);
		return this.options.checkTargets
			? `${commit}:${action.kind}:${action.subpath ?? ""}`
			: commit;
	}

	async checkAll(
		targets: ReadonlyMap<string, GitHubAction>,
	): Promise<Map<string, CheckResult>> {
		const checks = new Map<string, CheckResult>();
		await mapLimit(
			[...targets],
			this.options.maxConcurrency ?? 5,
			async ([key, action]) => {
				checks.set(key, await this.check(action));
			},
		);
		return checks;
	}

	private async check(action: GitHubAction): Promise<CheckResult> {
		const { owner, sha } = action;
		if (!sha) return { code: "unresolved_ref" };
		this.resolver ??= new Resolver({
			githubToken: this.options.githubToken,
			useGitResolverFirst: false,
		});
		const { resolver } = this;
		const repo = getBaseRepo(action.repo);
		const key = commitKey(action);
		const commit = await cached(
			this.commits,
			key,
			async () => this.rateLimit ?? resolver.validateSha(owner, repo, sha),
		);
		if (!this.options.checkTargets) return commit;
		if ("code" in commit) {
			if (commit.code === "rate_limited") this.rateLimit = commit;
			return commit;
		}

		const workflow = action.kind === "reusable-workflow";
		const path = action.subpath ?? "";
		const prefix = path ? `${path}/` : "";
		const target = workflow
			? path || ".github/workflows/<filename>.yml"
			: `${prefix}action.yml or ${prefix}action.yaml`;
		const missing = { code: "unresolved_ref", target } as const;
		if (workflow && !/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path))
			return missing;
		if (!commit.treeSha) return { code: "api_error", target };

		const directory = workflow ? ".github/workflows" : path;
		const files = workflow
			? [path.slice(directory.length + 1)]
			: ["action.yml", "action.yaml"];
		const read = (tree: string) =>
			cached(this.directories, `${key}:${tree}`, async () => {
				if (this.rateLimit) return this.rateLimit;
				const result = await resolver.readDirectory(owner, repo, tree);
				if ("code" in result && result.code === "rate_limited")
					this.rateLimit = result;
				return result;
			});
		let entries = await read(commit.treeSha);
		for (const dir of directory ? directory.split("/") : []) {
			if ("code" in entries) break;
			const child = entries.directories.get(dir);
			if (!child) return missing;
			entries = await read(child);
		}
		if ("code" in entries) return { ...entries, target };
		const confirmed = entries.files;
		const file = files.find((name) => confirmed.has(name));
		return file
			? { sha, target: workflow ? path : `${prefix}${file}` }
			: missing;
	}
}
