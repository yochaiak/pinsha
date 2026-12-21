import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Minimatch } from "minimatch";
import { parseWorkflow } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import type { ActionRef } from "../ast/types.js";
import { ScannerVisitor } from "../ast/visitor.js";
import {
	documentKind,
	type GitHubAction,
	parseErrorPositions,
	type ScanResult,
} from "../types/index.js";
import { filterActions } from "../utils/action-filter.js";
import { mapLimit } from "../utils/concurrency.js";
import { readWorkflow } from "../utils/file-utils.js";
import { getRepoKey } from "../utils/repo-utils.js";

export interface ScannerOptions {
	onUnpinned?(
		file: string,
		content: string,
		actions: readonly ActionRef[],
	): void;
	requireActionManifests?: boolean;
	traceLocal?: boolean;
	maxConcurrency?: number;
	excludeActions?: string[];
	includeOnlyActions?: string[];
}

export function toGitHubAction(action: ActionRef): GitHubAction {
	return reportAction(
		action,
		action.binding.path.length === 3 && action.binding.path[0] === "jobs",
	);
}

/** Canonical JSON action fields, also used to cross-check trusted reports. */
export function reportAction(
	action: Omit<ActionRef, "binding">,
	jobLevel: boolean,
): GitHubAction {
	const kind =
		action.kind !== "local"
			? action.kind
			: jobLevel
				? "local-reusable-workflow"
				: "local-action";
	return {
		uses: action.uses,
		raw: action.uses,
		owner: action.owner,
		repo: action.repo,
		ref: action.ref ?? "",
		version: action.version ?? "",
		sha: action.sha ?? "",
		line: action.line ?? 1,
		column: action.column ?? 1,
		kind,
		refType: action.refType,
		isDynamic: action.isDynamic ?? false,
		pinnedBy: action.pinnedBy ?? null,
		...(action.subpath && {
			subpath: action.subpath,
			baseRepo: getRepoKey(action.owner, action.repo),
		}),
	};
}

export class WorkflowScanner {
	private readonly ignore: Minimatch[];
	private readonly irBuilder = new IRBuilder();

	constructor(
		private readonly workflowsPath = ".github/workflows",
		ignoreFiles: string[] = [],
		private readonly options: ScannerOptions = {},
	) {
		this.ignore = ignoreFiles.map(
			(pattern) => new Minimatch(pattern, { dot: true }),
		);
	}

	async scanWorkflows(): Promise<ScanResult[]> {
		return this.scanFiles(await this.findWorkflowFiles());
	}

	async scanFiles(files: string[]): Promise<ScanResult[]> {
		// Bound in-flight reads and release each AST before loading more files.
		return mapLimit(files, this.options.maxConcurrency ?? 8, async (file) => {
			const content = await readWorkflow(file);
			const cached = parseWorkflow(content);
			// Repository discovery selects only action manifests outside the
			// workflow tree. A real workflow may itself be named action.yml.
			const manifest =
				this.options.requireActionManifests &&
				!file.startsWith(".github/workflows/");
			const { actions, errors, positions, kind } = this.irBuilder.build(
				cached,
				this.options.traceLocal || manifest,
			);
			if (manifest && !errors.length && kind !== "action")
				errors.push(
					"Expected a composite, JavaScript or Docker action manifest.",
				);
			const selected = filterActions(actions, this.options);
			const stats = new ScannerVisitor({
				filePath: file,
				content,
				eol: cached.eol,
			}).visit(selected);
			if (stats.unpinned) this.options.onUnpinned?.(file, content, selected);

			return {
				file,
				actions: selected.map(toGitHubAction),
				...(this.options.traceLocal && kind && { [documentKind]: kind }),
				unpinnedCount: stats.unpinned,
				pinnedCount: stats.pinned,
				...(errors.length > 0 && {
					parseErrors: errors,
					[parseErrorPositions]: positions,
				}),
			};
		});
	}

	private async checkRoot(): Promise<void> {
		// A checkout may contain a symlink in place of .github itself. Inspect
		// all components inside the current project and any explicit root.
		let current = path.resolve(this.workflowsPath);
		while (current !== process.cwd()) {
			if ((await fs.lstat(current)).isSymbolicLink()) {
				throw new Error(`Refusing to follow symbolic link: ${current}`);
			}
			const relative = path.relative(process.cwd(), current);
			const parent = path.dirname(current);
			const outside =
				path.isAbsolute(relative) || relative.split(path.sep)[0] === "..";
			if (outside && path.basename(parent) !== ".github") break;
			current = parent;
		}
	}

	private async findWorkflowFiles(): Promise<string[]> {
		const files: string[] = [];
		const walk = async (dir: string): Promise<void> => {
			for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
				const file = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (
						entry.name === ".github" ||
						(!entry.name.startsWith(".") && entry.name !== "node_modules")
					)
						await walk(file);
					continue;
				}
				if (!/\.ya?ml$/i.test(entry.name)) continue;
				const relative = path
					.relative(this.workflowsPath, file)
					.split(path.sep)
					.join("/");
				if (this.ignore.some((pattern) => pattern.match(relative))) continue;
				if (entry.isSymbolicLink())
					throw new Error(`Refusing to follow symbolic link: ${file}`);
				if (entry.isFile()) files.push(file);
			}
		};
		try {
			await this.checkRoot();
			await walk(path.normalize(this.workflowsPath));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") {
				throw new Error(
					`Workflow directory not found: ${this.workflowsPath}\n` +
						"Please ensure the directory exists or specify a different path with --workflows-path",
				);
			}
			throw error;
		}
		return files.sort();
	}
}
