import * as fs from "node:fs/promises";
import * as path from "node:path";
import { minimatch } from "minimatch";
import type { ActionRef } from "../ast";
import { DocumentRegistry, IRBuilder, ScannerVisitor } from "../ast";
import type { GitHubAction, ScanResult, WorkflowFile } from "../types/index.js";
import { filterActions } from "../utils/action-filter.js";
import { getRepoKey } from "../utils/repo-utils.js";

export interface ScannerOptions {
	strictPinning?: boolean;
	excludeDockerFromCounts?: boolean;
	excludeActions?: string[];
	includeOnlyActions?: string[];
}

export class WorkflowScanner {
	private workflowsPath: string;
	private ignoreFiles: Array<string>;
	private registry: DocumentRegistry;
	private irBuilder: IRBuilder;
	private options: ScannerOptions;

	constructor(
		workflowsPath = ".github/workflows",
		ignoreFiles: Array<string> = [],
		options: ScannerOptions = {},
	) {
		this.workflowsPath = workflowsPath;
		this.ignoreFiles = ignoreFiles;
		this.options = options;
		this.registry = new DocumentRegistry();
		this.irBuilder = new IRBuilder();
	}

	async scanWorkflows(): Promise<Array<ScanResult>> {
		const workflowFiles = await this.findWorkflowFiles();
		// Scan files concurrently for speed
		return await Promise.all(
			workflowFiles.map((f) => this.scanWorkflowFile(f)),
		);
	}

	private async findWorkflowFiles(): Promise<Array<WorkflowFile>> {
		try {
			const workflowFiles: WorkflowFile[] = [];
			
			// Recursively find workflow files
			const findFiles = async (dir: string, baseDir: string): Promise<void> => {
				const entries = await fs.readdir(dir, { withFileTypes: true });
				
				for (const entry of entries) {
					const fullPath = path.join(dir, entry.name);
					const relativePath = path.relative(baseDir, fullPath);
					
					if (entry.isDirectory()) {
						// Skip hidden directories and node_modules
						if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
							await findFiles(fullPath, baseDir);
						}
					} else if (entry.isFile() || entry.isSymbolicLink()) {
						// Check if it's a workflow file
						if ([".yml", ".yaml"].some((ext) => entry.name.toLowerCase().endsWith(ext))) {
							// Check if file should be ignored
							if (!this.ignoreFiles.some((pattern) => 
								minimatch(relativePath, pattern, { dot: true })
							)) {
								const content = await fs.readFile(fullPath, "utf-8");
								workflowFiles.push({
									path: fullPath,
									content,
									name: relativePath,
								} as WorkflowFile);
							}
						}
					}
				}
			};
			
			await findFiles(this.workflowsPath, this.workflowsPath);
			return workflowFiles;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") {
				throw new Error(
					`Workflow directory not found: ${this.workflowsPath}\n` +
					`Please ensure the directory exists or specify a different path with --workflows-path`
				);
			}
			throw error;
		}
	}

	private async scanWorkflowFile(file: WorkflowFile): Promise<ScanResult> {
		// Use AST-based scanning
		const cached = this.registry.load(file.path, file.content);
		const { actions, errors } = this.irBuilder.build(cached);

		// Apply include/exclude filters
		const filterOptions: { excludeActions?: string[]; includeOnlyActions?: string[] } = {};
		if (this.options.excludeActions) {
			filterOptions.excludeActions = this.options.excludeActions;
		}
		if (this.options.includeOnlyActions) {
			filterOptions.includeOnlyActions = this.options.includeOnlyActions;
		}
		const filteredActions = filterActions(actions, filterOptions);

		// Run scanner visitor to collect statistics on filtered actions
		const visitor = new ScannerVisitor({
			filePath: file.path,
			content: file.content,
			eol: cached.eol,
		});
		const stats = visitor.visit(filteredActions);

		// Convert ActionRef to GitHubAction for compatibility
		const githubActions = this.convertToGitHubActions(filteredActions, file.content);

		return {
			file: file.path,
			actions: githubActions,
			unpinnedCount: stats.unpinned,
			pinnedCount: stats.pinned,
			...(errors.length > 0 && { parseErrors: errors }),
		};
	}

	/**
	 * Convert ActionRef to GitHubAction for compatibility
	 */
	private convertToGitHubActions(
		actions: ActionRef[],
		content: string,
	): GitHubAction[] {
		return actions.map((action) => {
			// Extract line/column from binding
			const line = this.getLineFromOffset(
				content,
				action.binding.nodeRange.start,
			);
			const column = this.getColumnFromOffset(
				content,
				action.binding.nodeRange.start,
				line,
			);

			return {
				uses: action.uses,
				owner: action.owner,
				repo: action.repo,
				ref: action.ref || "",
				version: action.version || "",
				sha: action.sha || "",
				line,
				column,
				raw: action.uses,
				kind: action.kind as any,
				refType: action.refType as any,
				isDynamic: action.isDynamic,
				pinnedBy: action.pinnedBy,
				baseRepo: action.subpath
					? getRepoKey(action.owner, action.repo)
					: undefined,
			} as GitHubAction;
		});
	}

	/**
	 * Get line number from byte offset (1-indexed)
	 */
	private getLineFromOffset(content: string, offset: number): number {
		let line = 1;
		for (let i = 0; i < offset && i < content.length; i++) {
			if (content[i] === "\n") {
				line++;
			}
		}
		return line;
	}

	/**
	 * Get column number from byte offset (1-indexed)
	 */
	private getColumnFromOffset(
		content: string,
		offset: number,
		line: number,
	): number {
		let currentLine = 1;
		let lineStart = 0;

		for (let i = 0; i < offset && i < content.length; i++) {
			if (content[i] === "\n") {
				currentLine++;
				if (currentLine === line) {
					lineStart = i + 1;
				}
			}
		}

		// If we're on line 1, lineStart is 0
		if (line === 1) {
			lineStart = 0;
		}

		return offset - lineStart + 1;
	}
}
