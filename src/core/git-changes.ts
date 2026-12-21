import { isUtf8 } from "node:buffer";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mapLimit } from "../utils/concurrency.js";

const run = promisify(execFile);
const rootError =
	"Run --changed-from at the Git checkout root with at least one local commit.";
const baseError =
	"--changed-from requires one unambiguous local Git commit. Check the base revision and available history in shallow checkouts.";
const pathsError =
	"Could not read the local Git changes for --changed-from. Check the checkout and file permissions.";
const conflictError = "Resolve unmerged Git files before using --changed-from.";
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

function localEnvironment(): NodeJS.ProcessEnv {
	const env = { ...process.env };
	// Always inspect this checkout, even when invoked by a parent Git process.
	for (const key of Object.keys(env)) {
		if (
			/^GIT_/i.test(key) &&
			!/^GIT_CONFIG_(GLOBAL|SYSTEM|NOSYSTEM)$/i.test(key)
		)
			delete env[key];
	}
	delete env.GITHUB_TOKEN;
	delete env.PINSHA_GITHUB_TOKEN;
	return {
		...env,
		GIT_ALLOW_PROTOCOL: "",
		GIT_NO_LAZY_FETCH: "1",
		GIT_NO_REPLACE_OBJECTS: "1",
		GIT_OPTIONAL_LOCKS: "0",
		GIT_TERMINAL_PROMPT: "0",
		GCM_INTERACTIVE: "Never",
	};
}

function localGit(cwd: string) {
	return async (args: string[], message: string): Promise<string> => {
		try {
			const { stdout, stderr } = await run(
				"git",
				[
					"--no-pager",
					"-c",
					"core.fsmonitor=false",
					"-c",
					"core.hooksPath=/dev/null",
					"-c",
					"core.warnAmbiguousRefs=true",
					"-c",
					"diff.autoRefreshIndex=false",
					...args,
				],
				{
					cwd,
					encoding: "buffer",
					env: localEnvironment(),
					maxBuffer: 32 * 1024 * 1024,
					timeout: 30_000,
					killSignal: "SIGKILL",
					windowsHide: true,
				},
			);
			// Git can exit successfully with incomplete directory listings or an
			// ambiguous revision warning. Never substitute lossy UTF-8 names.
			if (!stderr.length && isUtf8(stdout)) return stdout.toString("utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT")
				throw new Error("Git is required for --changed-from. Check your PATH.");
			// Do not echo command lines or Git diagnostics containing private data.
		}
		throw new Error(message);
	};
}

function records(output: string): string[] {
	if (!output) return [];
	if (!output.endsWith("\0")) throw new Error(pathsError);
	return output.slice(0, -1).split("\0");
}

/** Even a name-only diff can run a configured clean filter to hash local bytes. */
async function localOverrides(
	git: ReturnType<typeof localGit>,
): Promise<string[]> {
	const keys = new Set(
		records(
			await git(["config", "--null", "--list", "--name-only"], pathsError),
		),
	);
	if (keys.has("core.sparsecheckout")) {
		const sparse = await git(
			["config", "--bool", "--get", "core.sparseCheckout"],
			pathsError,
		);
		if (sparse.trim() !== "false")
			throw new Error(
				"--changed-from requires a full working tree. Sparse checkouts are unsupported.",
			);
	}
	const args: string[] = [];
	let size = 0;
	for (const key of keys) {
		if (!key.startsWith("filter.") || !/\.(clean|process|required)$/.test(key))
			continue;
		const setting = `${key}=${key.endsWith(".required") ? "false" : ""}`;
		size += Buffer.byteLength(setting) + 4;
		if (/[=\s"\\\p{Cc}]/u.test(key) || size > 16 * 1024)
			throw new Error("Cannot safely disable Git filters for --changed-from.");
		args.push("-c", setting);
	}
	return args;
}

function checkedPath(path: string | undefined): string {
	if (
		!path ||
		path.startsWith("/") ||
		/^[a-z]:[\\/]/i.test(path) ||
		path
			.split("/")
			.some(
				(part) =>
					part === ".." || part === "." || part.toLowerCase() === ".git",
			)
	)
		throw new Error(pathsError);
	return path;
}

/** Compare the exact local base commit with the final worktree, not the index. */
export async function changedPaths(
	base: string,
	options: {
		cwd?: string;
		eligible?: (file: string) => boolean;
		checkDeleted?: (file: string) => Promise<void>;
	} = {},
): Promise<string[]> {
	if (!base.trim() || base.startsWith("-") || /\p{Cc}/u.test(base))
		throw new Error(baseError);
	const git = localGit(options.cwd ?? process.cwd());
	const verify = ["--verify", "--end-of-options"];
	const root = await git(
		[
			"rev-parse",
			"--is-inside-work-tree",
			"--show-prefix",
			...verify,
			"HEAD^{commit}",
		],
		rootError,
	);
	const [inside, prefix, head] = root.trimEnd().split(/\r?\n/);
	if (inside !== "true" || prefix !== "" || !head || !oid.test(head))
		throw new Error(rootError);
	const commit =
		base === "HEAD"
			? head
			: (
					await git(["rev-parse", ...verify, `${base}^{commit}`], baseError)
				).trim();
	if (!oid.test(commit)) throw new Error(baseError);

	const overrides = await localOverrides(git);
	// Check only workflow and manifest candidates for index flags that
	// intentionally hide local edits. Respect the caller's ignore policy.
	const index = await git(
		[
			...overrides,
			"ls-files",
			"-v",
			"--cached",
			"-z",
			"--",
			".github/workflows/",
			":(glob)**/action.yml",
			":(glob)**/action.yaml",
		],
		pathsError,
	);
	for (const entry of records(index)) {
		if (entry.startsWith("H ")) continue;
		if (entry.startsWith("M ")) throw new Error(conflictError);
		if (!options.eligible || options.eligible(checkedPath(entry.slice(2))))
			throw new Error(
				"Cannot review files marked assume-unchanged or skip-worktree with --changed-from. Clear those index flags first.",
			);
	}
	const files = new Set<string>();
	const others = await git(
		[
			...overrides,
			"ls-files",
			"-t",
			"--unmerged",
			"--others",
			"--exclude-standard",
			"-z",
			"--",
		],
		pathsError,
	);
	for (const item of records(others)) {
		if (item.startsWith("M ")) throw new Error(conflictError);
		if (!item.startsWith("? ")) throw new Error(pathsError);
		files.add(checkedPath(item.slice(2)));
	}
	const diff = [
		...overrides,
		"diff",
		"-z",
		"--no-renames",
		"--no-ext-diff",
		"--no-textconv",
		"--ignore-submodules=dirty",
		"--no-color",
	];
	// With index refresh disabled, --name-only can report stat-only changes
	// and staged edits undone in the working tree. --numstat checks content
	// without updating the real index. Only the first two tabs are separators.
	const changes = await git(
		[...diff, "--numstat", "--diff-filter=AMT", commit, "--"],
		pathsError,
	);
	for (const item of records(changes)) {
		const counts = /^(?:[0-9]+|-)\t(?:[0-9]+|-)\t/.exec(item);
		if (!counts) throw new Error(pathsError);
		files.add(checkedPath(item.slice(counts[0].length)));
	}
	// A directory in place of a tracked file is represented as a deletion.
	// Discovery verifies eligible paths without following links through parents.
	const { checkDeleted } = options;
	if (checkDeleted) {
		const deleted = records(
			await git(
				[...diff, "--name-only", "--diff-filter=D", commit, "--"],
				pathsError,
			),
		);
		await mapLimit(deleted, 8, (file) => checkDeleted(checkedPath(file)));
	}
	return [...files].sort();
}
