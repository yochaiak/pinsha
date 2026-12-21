import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ResolvedRef } from "../types/index.js";
import { isGitRef, isRepository } from "./action-key.js";
import type { Logger } from "./logger.js";

const runGit = promisify(execFile);

export interface GitResolverOptions {
	logger?: Logger;
	timeout?: number;
	protocol?: "https" | "ssh";
	githubToken?: string | undefined;
	unsafeAllowInsecureSSL?: boolean;
	unsafeAllowInsecureSSH?: boolean;
	sshKeyPath?: string;
	knownHostsPath?: string;
	includePRRefs?: boolean;
	maxOutputBytes?: number;
}

/** Provenance comes from the actual matched namespace, never ref spelling. */
export function refKind(name: string): NonNullable<ResolvedRef["kind"]> {
	if (name.startsWith("refs/tags/")) return "tag";
	if (name.startsWith("refs/heads/")) return "branch";
	return "other";
}

/** Exact namespaces in priority order. Never interpret a workflow ref as a glob. */
export function refCandidates(ref: string, includePRRefs = false): string[] {
	if (!isGitRef(ref) || /^[a-f0-9]{7,40}$/i.test(ref)) return [];
	if (ref === "HEAD") return ["HEAD"];
	if (/^(?:refs\/)?pull\/\d+\/(?:head|merge)$/.test(ref)) {
		return includePRRefs ? [ref.startsWith("refs/") ? ref : `refs/${ref}`] : [];
	}
	if (ref.startsWith("refs/")) {
		return /^refs\/(tags|heads)\//.test(ref) ? [ref] : [];
	}
	return [`refs/tags/${ref}`, `refs/heads/${ref}`];
}

// Git runs GIT_SSH_COMMAND through its shell, including on Git for Windows.
function quotePath(path: string): string {
	return `'${path.replaceAll("'", "'\\''")}'`;
}

/** Look up named refs via Git. The Resolver owns caching and API fallback. */
export class GitLsRemoteResolver {
	constructor(private readonly options: GitResolverOptions = {}) {
		if (options.unsafeAllowInsecureSSL) {
			options.logger?.warn("Git TLS certificate verification is disabled.");
		}
		if (options.unsafeAllowInsecureSSH) {
			options.logger?.warn("Git SSH host key verification is disabled.");
		}
	}

	private environment(): NodeJS.ProcessEnv {
		const env: NodeJS.ProcessEnv = {
			...process.env,
			GIT_TERMINAL_PROMPT: "0",
			GCM_INTERACTIVE: "Never",
			GIT_ALLOW_PROTOCOL: this.options.protocol ?? "https",
		};
		delete env.GITHUB_TOKEN;
		delete env.PINSHA_GITHUB_TOKEN;

		if (this.options.protocol === "ssh") {
			const args = [
				"ssh -o BatchMode=yes",
				`-o StrictHostKeyChecking=${this.options.unsafeAllowInsecureSSH ? "no" : "yes"}`,
			];
			if (this.options.sshKeyPath)
				args.push(`-i ${quotePath(this.options.sshKeyPath)}`);
			if (this.options.knownHostsPath) {
				args.push(
					`-o UserKnownHostsFile=${quotePath(this.options.knownHostsPath)}`,
				);
			}
			env.GIT_SSH_COMMAND = args.join(" ");
		} else {
			if (this.options.unsafeAllowInsecureSSL) env.GIT_SSL_NO_VERIFY = "1";

			if (this.options.githubToken) {
				// Scope the credential to this host, keeping it out of URLs and argv.
				const index = Number(env.GIT_CONFIG_COUNT ?? 0);
				const basic = Buffer.from(
					`x-access-token:${this.options.githubToken}`,
				).toString("base64");
				const key = "http.https://github.com/.extraheader";
				// Clear an inherited header (e.g. actions/checkout) before setting ours.
				env.GIT_CONFIG_COUNT = String(index + 2);
				env[`GIT_CONFIG_KEY_${index}`] = key;
				env[`GIT_CONFIG_VALUE_${index}`] = "";
				env[`GIT_CONFIG_KEY_${index + 1}`] = key;
				env[`GIT_CONFIG_VALUE_${index + 1}`] = `Authorization: Basic ${basic}`;
			}
		}

		return env;
	}

	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, ResolvedRef>> {
		const result = new Map<string, ResolvedRef>();
		if (!isRepository(owner, repo)) return result;

		const candidates = new Map<string, string[]>();
		const patterns = new Set<string>();
		for (const ref of refs) {
			const names = refCandidates(ref, this.options.includePRRefs);
			candidates.set(ref, names);
			for (const name of names) {
				patterns.add(name);
				// Request tag objects and their peeled targets together to avoid a race
				// if a maintainer updates a moving release tag between requests.
				if (name.startsWith("refs/tags/")) patterns.add(`${name}^{}`);
			}
		}
		if (!patterns.size) return result;

		const host =
			this.options.protocol === "ssh"
				? "git@github.com:"
				: "https://github.com/";
		const remote = `${host}${owner}/${repo}.git`;
		let output: string;
		try {
			const { stdout } = await runGit(
				"git",
				[
					"-c",
					"http.followRedirects=false",
					"ls-remote",
					"--",
					remote,
					...patterns,
				],
				{
					env: this.environment(),
					timeout: this.options.timeout ?? 30000,
					killSignal: "SIGKILL",
					maxBuffer: this.options.maxOutputBytes ?? 50 * 1024 * 1024,
					encoding: "utf8",
				},
			);
			output = stdout;
		} catch {
			// stderr can contain credentials or private configuration details.
			this.options.logger?.debug(
				`Git lookup failed for ${owner}/${repo}. Trying the GitHub API.`,
			);
			return result;
		}

		const found = new Map<string, string>();
		for (const line of output.split(/\r?\n/)) {
			const [sha, name] = line.split("\t");
			if (name && sha && /^[a-f0-9]{40}$/i.test(sha) && patterns.has(name)) {
				found.set(name, sha);
			}
		}
		for (const [ref, names] of candidates) {
			for (const name of names) {
				const sha = found.get(`${name}^{}`) ?? found.get(name);
				if (sha) {
					result.set(ref, { sha, kind: refKind(name) });
					break;
				}
			}
		}
		return result;
	}
}
