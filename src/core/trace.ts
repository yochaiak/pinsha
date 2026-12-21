import { posix } from "node:path";
import {
	type CLIOptions,
	type DocumentKind,
	documentKind,
	type GitHubAction,
	type LocalCaller,
	type LocalTrace,
	type ScanResult,
	type SourcePosition,
} from "../types/index.js";
import { mapLimit } from "../utils/concurrency.js";
import { sanitizeError } from "../utils/sanitize.js";
import { RepositoryDiscovery } from "./discovery.js";
import { WorkflowScanner } from "./scanner.js";

const limits = { files: 1_000, calls: 10_000, depth: 32 };
interface Call {
	source: ScanResult;
	action: GitHubAction;
}
interface Edge {
	caller: LocalCaller;
	target: string;
	expected: DocumentKind;
}

function trace(result: ScanResult): LocalTrace {
	result.trace ??= { callers: [], path: [], errors: [] };
	return result.trace;
}

function incomplete(
	result: ScanResult,
	{ line, column }: SourcePosition,
	message: string,
) {
	trace(result).errors.push({ line, column, message });
}

// Both the workspace (./) and self-repository ($/) point at the checkout
// root in an offline scan. Neither path is relative to the containing YAML.
async function resolveTarget(
	discovery: RepositoryDiscovery,
	{ kind, uses }: GitHubAction,
	workflowRoot: string | undefined,
): Promise<string> {
	if (kind === "dynamic")
		throw new Error(`Cannot trace a dynamic local target ${uses}`);
	const relative = uses.slice(2);
	if (
		uses.startsWith("../") ||
		relative.startsWith("/") ||
		relative.split("/").includes("..") ||
		/[@\\:\p{Cc}]/u.test(relative)
	)
		throw new Error(`Unsupported or unsafe local reference ${uses}`);
	let file: string | undefined;
	if (kind === "local-reusable-workflow") {
		if (!/^\.github\/workflows\/[^/]+\.ya?ml$/.test(relative))
			throw new Error(
				`Expected a reusable workflow directly in .github/workflows, found ${uses}`,
			);
		file = await discovery.find(relative);
		if (!file) throw new Error(`Missing reusable workflow ${uses}`);
	} else {
		const directory = relative ? `${relative}/` : "";
		file =
			(await discovery.find(`${directory}action.yml`)) ??
			(await discovery.find(`${directory}action.yaml`));
		if (!file) throw new Error(`Missing action.yml or action.yaml for ${uses}`);
	}
	if (discovery.isIgnored(file, workflowRoot))
		throw new Error(`Ignored local target ${file}`);
	return file;
}

// Keep every incoming call but only one representative path per file. A
// diamond-shaped call graph can have exponentially many distinct paths.
function connect(
	files: Map<string, ScanResult>,
	calls: Map<string, Edge[]>,
	depthLimit: number,
) {
	const active = new Set<string>();
	const visited = new Set<string>();
	function walk(source: ScanResult, path: LocalCaller[]) {
		if (visited.has(source.file)) return;
		visited.add(source.file);
		active.add(source.file);
		if (path.length) trace(source).path = path;
		for (const { caller, target } of calls.get(source.file) ?? []) {
			const result = files.get(target);
			if (!result) continue;
			if (active.has(target))
				incomplete(source, caller, `Local dependency cycle through ${target}`);
			else if (path.length >= depthLimit)
				incomplete(source, caller, `Local trace depth exceeds ${depthLimit}`);
			else walk(result, [...path, caller]);
		}
		active.delete(source.file);
	}
	// A reusable workflow may also have been discovered as a root. Prefer a
	// path from a top-level caller, then check detached cycles as well.
	for (const result of files.values())
		if (!result.trace?.callers.length) walk(result, []);
	for (const result of files.values()) walk(result, []);
}

export async function traceLocal(
	options: CLIOptions,
	bounds = limits,
): Promise<ScanResult[]> {
	const discovery = new RepositoryDiscovery(options.ignoreFiles);
	const input = options.workflowsPath ?? ".github/workflows";
	let batch = options.files
		? await discovery.selectedFiles(options.files)
		: options.repository
			? await discovery.files(options.manifests)
			: await discovery.workflowFiles(input);
	const workflowRoot = posix
		.normalize(input.replaceAll("\\", "/"))
		.replace(/\/$/, "");
	if (batch.length > bounds.files)
		throw new Error(
			`Local trace incomplete. More than ${bounds.files} input files.`,
		);
	const scheduled = new Set(batch);
	const files = new Map<string, ScanResult>();
	const edges = new Map<string, Edge[]>();
	const lookups = new Map<string, Promise<string>>();
	let count = 0;
	for (let depth = 0; batch.length; depth++) {
		// Explicit roots need the same manifest checks as direct selection.
		// Nested targets are validated against the expected kind at each call.
		const scanner = new WorkflowScanner(undefined, undefined, {
			...options,
			traceLocal: true,
			requireActionManifests: depth === 0 && options.files !== undefined,
		});
		const pending: Call[] = [];
		for (const source of await scanner.scanFiles(batch)) {
			files.set(source.file, source);
			if (count > bounds.calls || source.parseErrors?.length) continue;
			for (const action of source.actions) {
				if (
					action.kind !== "local-action" &&
					action.kind !== "local-reusable-workflow" &&
					!(
						action.kind === "dynamic" &&
						/^(?:\.{1,2}\/|\$\/|\$\{\{)/.test(action.uses)
					)
				)
					continue;
				if (++count > bounds.calls) {
					incomplete(
						source,
						action,
						`Local trace exceeds ${bounds.calls} calls`,
					);
					break;
				}
				pending.push({ source, action });
			}
		}

		// Resolve concurrently but schedule in source order so diagnostic and
		// path selection never depend on filesystem timing.
		const targets = await mapLimit(
			pending,
			options.maxConcurrency ?? 8,
			async ({ action }) => {
				const key = `${action.kind}:${action.uses}`;
				let lookup = lookups.get(key);
				if (!lookup) {
					lookup = resolveTarget(discovery, action, workflowRoot);
					lookups.set(key, lookup);
				}
				try {
					return { file: await lookup };
				} catch (error) {
					return { error: sanitizeError(error) };
				}
			},
		);
		batch = [];
		for (const [i, { source, action }] of pending.entries()) {
			const target = targets[i];
			if (!target || "error" in target) {
				incomplete(
					source,
					action,
					target?.error ?? "Unresolved local reference",
				);
				continue;
			}
			const file = target.file;
			if (!scheduled.has(file)) {
				if (depth >= bounds.depth || scheduled.size >= bounds.files) {
					incomplete(
						source,
						action,
						depth >= bounds.depth
							? `Local trace depth exceeds ${bounds.depth}`
							: `Local trace exceeds ${bounds.files} files`,
					);
					continue;
				}
				scheduled.add(file);
				batch.push(file);
			}
			const caller = {
				file: source.file,
				line: action.line,
				column: action.column,
			};
			const outgoing = edges.get(source.file) ?? [];
			outgoing.push({
				caller,
				target: file,
				expected:
					action.kind === "local-reusable-workflow" ? "workflow" : "action",
			});
			edges.set(source.file, outgoing);
		}
	}
	for (const [file, outgoing] of edges) {
		const source = files.get(file);
		if (!source) continue;
		for (const { caller, target, expected } of outgoing) {
			const result = files.get(target);
			if (!result) continue;
			trace(result).callers.push(caller);
			if (result.parseErrors?.length) continue;
			if (result[documentKind] !== expected)
				incomplete(
					source,
					caller,
					`Unsupported local target ${target}. Expected ${expected === "workflow" ? "a reusable workflow" : "an action manifest"}.`,
				);
		}
	}
	connect(files, edges, bounds.depth);
	return [...files.values()].sort((a, b) =>
		a.file < b.file ? -1 : a.file > b.file ? 1 : 0,
	);
}
