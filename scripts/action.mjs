import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, normalize, relative, sep } from "node:path";
import { ScanCommand } from "../src/commands/scan.ts";
import { scanInputs } from "../src/commands/workflows.ts";
import { RepositoryDiscovery } from "../src/core/discovery.ts";
import { actionSummary } from "../src/reporters/action-summary.ts";
import { ConsoleLogger } from "../src/utils/logger.ts";
import { sanitizeError } from "../src/utils/sanitize.ts";

function booleanInput(name, fallback = true) {
	const value = process.env[`INPUT_${name.toUpperCase()}`]
		?.trim()
		.toLowerCase();
	if (value === undefined) return fallback;
	if (value === "true") return true;
	if (value === "false") return false;
	throw new Error(`${name} must be true or false.`);
}

function directoryInput(name, fallback) {
	const input = process.env[`INPUT_${name.toUpperCase()}`] ?? fallback;
	// Runner input names and paths are portable across Windows and Unix.
	const path = input.replaceAll("\\", "/");
	if (
		!path.trim() ||
		path.startsWith("/") ||
		path.split("/").some((part) => part !== "." && /[. ]$/.test(part)) ||
		/[:\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(path)
	) {
		throw new Error(`${name} must be a directory relative to the workspace.`);
	}
	return normalize(path);
}

function scanScope() {
	const repository = booleanInput("repository", false);
	const customPath = process.env["INPUT_WORKFLOWS-PATH"];
	if (repository && customPath)
		throw new Error(
			"Use either repository or workflows-path. Omit workflows-path for repository discovery.",
		);
	// Pass exact paths to RepositoryDiscovery. In particular, do not resolve
	// parent components before its checkout-boundary checks.
	const manifests = (process.env.INPUT_MANIFESTS ?? "")
		.split(/\r?\n/)
		.filter((line) => line.trim());
	if (manifests.length && !repository)
		throw new Error("The manifests input requires repository to be true.");
	return {
		workflowsPath: customPath
			? directoryInput("workflows-path")
			: ".github/workflows",
		repository,
		traceLocal: booleanInput("trace-local", false),
		manifests,
	};
}

function contains(parent, child) {
	return parent === "." || parent === child || child.startsWith(`${parent}/`);
}

// Scan each checkout in turn so paths used for matching and annotations
// never include the runner's checkout prefix.
async function scanCheckout(root, options) {
	process.chdir(root);
	return scanInputs(options, "checkout");
}

function outsideWorkspace(root, file) {
	const path = relative(root, file);
	return isAbsolute(path) || path.split(sep)[0] === "..";
}

/** Append only to the runner's pre-existing command files outside the checkout. */
async function appendRunnerFile(workspace, name, text) {
	const file = process.env[name];
	if (!file) return;
	try {
		if (
			!isAbsolute(file) ||
			!outsideWorkspace(workspace, file) ||
			!outsideWorkspace(workspace, await realpath(file))
		)
			throw new Error();
		const target = await lstat(file);
		if (!target.isFile() || target.nlink !== 1) throw new Error();
		const handle = await open(
			file,
			constants.O_WRONLY | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0),
		);
		try {
			const stat = await handle.stat();
			if (
				stat.dev !== target.dev ||
				stat.ino !== target.ino ||
				stat.nlink !== 1
			)
				throw new Error();
			await handle.writeFile(text);
		} finally {
			await handle.close();
		}
	} catch {
		// Optional runner feedback must never replace the scan's exit code.
		new ConsoleLogger().warn(
			`Could not append to the runner file for ${name}.`,
		);
	}
}

let workspace;
let result;
let showSummary = false;
try {
	if (!process.env.GITHUB_WORKSPACE)
		throw new Error("Missing GITHUB_WORKSPACE.");
	process.chdir(process.env.GITHUB_WORKSPACE);
	workspace = process.cwd();
	showSummary = booleanInput("job-summary");
	const discovery = new RepositoryDiscovery();
	const candidate = await discovery.directory(
		directoryInput("workspace-path", "."),
		"workspace-path",
	);

	// Keep the action read-only. Only declared inputs influence the scan,
	// regardless of checkout configuration, CLI flags or PINSHA_* variables.
	const options = {
		...scanScope(),
		strictMode: booleanInput("strict-mode"),
		githubAnnotations: booleanInput("github-annotations"),
		maxConcurrency: 5,
	};
	let comparison;
	if (process.env["INPUT_BASELINE-WORKSPACE"]) {
		const trusted = await discovery.directory(
			directoryInput("baseline-workspace"),
			"baseline-workspace",
		);
		if (contains(candidate, trusted) || contains(trusted, candidate))
			throw new Error(
				"workspace-path and baseline-workspace must be separate, non-overlapping checkouts.",
			);
		let baseline;
		try {
			baseline = await scanCheckout(join(workspace, trusted), options);
		} catch (error) {
			throw new Error(
				`Cannot scan baseline-workspace: ${sanitizeError(error)}`,
			);
		}
		const results = await scanCheckout(join(workspace, candidate), options);
		comparison = { results, baseline };
	} else {
		process.chdir(join(workspace, candidate));
	}
	// Normalize runner aliases (e.g. /var and /private/var on macOS) for
	// repository-relative annotation paths in this process only.
	process.env.GITHUB_WORKSPACE = process.cwd();
	result = await new ScanCommand(options).execute(comparison);
} catch (error) {
	new ConsoleLogger().error(sanitizeError(error));
	process.exitCode = 1;
}

if (workspace) {
	const { outputs, summary } = actionSummary(result);
	await appendRunnerFile(workspace, "GITHUB_OUTPUT", outputs);
	if (
		showSummary &&
		process.env.GITHUB_STEP_SUMMARY !== process.env.GITHUB_OUTPUT
	)
		await appendRunnerFile(workspace, "GITHUB_STEP_SUMMARY", summary);
}
