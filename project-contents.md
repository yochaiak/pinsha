# Project Contents

Generated on: 2025-08-30T19:41:31.291Z

Total files: 49

---

## .lintstagedrc.json

```json
{
	"*.{ts,tsx,js,jsx}": [
		"npx @biomejs/biome lint --write",
		"npx @biomejs/biome format --write"
	],
	"*.{json,md,yml,yaml}": ["npx @biomejs/biome format --write"]
}

```

---

## .pinsha.json

```json
{
	"$schema": "https://json.schemastore.org/pinsha.json",
	"$comment": "Pinsha configuration file. All options can be overridden via CLI flags.",
	"workflowsPath": ".github/workflows",
	"outputFormat": "console",
	"dryRun": false,
	"verbose": false,
	"strictMode": false,
	"ignoreFiles": ["*.test.yml", "*.test.yaml", "test-*.yml", "test-*.yaml"],
	"excludeActions": [],
	"includeOnlyActions": [],
	"maxConcurrency": 5,
	"vulnerabilities": true
}

```

---

## .pinsha.yml

```yaml
# Pinsha Configuration File
# https://github.com/yochaiak/pinsha

# This file configures the Pinsha CLI tool for pinning GitHub Actions
# All options can be overridden via command-line flags

# To use a GitHub token, you can either:
# 1. Set the GITHUB_TOKEN environment variable
# 2. Add githubToken field to this config (not recommended for public repos)

workflowsPath: .github/workflows
# Path to GitHub workflow files
outputFormat: console
# Output format: console, json, markdown, html
dryRun: false
# Preview changes without applying them
verbose: false
# Show detailed output during operations
strictMode: false
# Exit with error code 1 if issues are found
ignoreFiles:
  # Glob patterns for files to ignore
  - '*.test.yml'
  - '*.test.yaml'
  - test-*.yml
  - test-*.yaml
excludeActions: []
# Actions to exclude from pinning (e.g., ["actions/checkout"])
includeOnlyActions: []
# Only pin these actions (if specified, excludes all others)
maxConcurrency: 5
# Maximum concurrent API requests
vulnerabilities: true
# Check for known vulnerabilities in actions


```

---

## biome.json

```json
{
	"$schema": "https://biomejs.dev/schemas/2.2.2/schema.json",
	"vcs": {
		"enabled": false,
		"clientKind": "git",
		"useIgnoreFile": false
	},
	"files": {
		"ignoreUnknown": false
	},
	"formatter": {
		"enabled": true,
		"indentStyle": "tab"
	},
	"linter": {
		"enabled": true,
		"rules": {
			"recommended": true
		}
	},
	"javascript": {
		"formatter": {
			"quoteStyle": "double"
		}
	},
	"assist": {
		"enabled": true,
		"actions": {
			"source": {
				"organizeImports": "on"
			}
		}
	}
}

```

---

## commitlint.config.js

```javascript
export default {
	extends: ["@commitlint/config-conventional"],
	rules: {
		"type-enum": [
			2,
			"always",
			[
				"feat",
				"fix",
				"docs",
				"style",
				"refactor",
				"perf",
				"test",
				"chore",
				"revert",
				"build",
				"ci",
			],
		],
	},
};

```

---

## create-project-markdown.js

```javascript
#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const EXCLUDE_DIRS = [
	"node_modules",
	"dist",
	".git",
	"coverage",
	".husky",
	".claude",
	".idea",
];
const EXCLUDE_FILES = [".DS_Store", "package-lock.json", "*.log"];
const OUTPUT_FILE = "project-contents.md";

function shouldExclude(filePath) {
	const basename = path.basename(filePath);

	// Check if it's in an excluded directory
	for (const dir of EXCLUDE_DIRS) {
		if (
			filePath.includes(`${path.sep}${dir}${path.sep}`) ||
			filePath.includes(`${path.sep}${dir}`)
		) {
			return true;
		}
	}

	// Check if it's an excluded file pattern
	for (const pattern of EXCLUDE_FILES) {
		if (pattern.includes("*")) {
			const ext = pattern.replace("*", "");
			if (basename.endsWith(ext)) return true;
		} else if (basename === pattern) {
			return true;
		}
	}

	// Exclude binary files and images
	const binaryExtensions = [
		".png",
		".jpg",
		".jpeg",
		".gif",
		".ico",
		".pdf",
		".zip",
		".tar",
		".gz",
	];
	if (binaryExtensions.some((ext) => basename.endsWith(ext))) {
		return true;
	}

	return false;
}

function getAllFiles(dirPath, arrayOfFiles = []) {
	const files = fs.readdirSync(dirPath);

	files.forEach((file) => {
		const fullPath = path.join(dirPath, file);

		if (shouldExclude(fullPath)) {
			return;
		}

		if (fs.statSync(fullPath).isDirectory()) {
			if (!EXCLUDE_DIRS.includes(file)) {
				getAllFiles(fullPath, arrayOfFiles);
			}
		} else {
			arrayOfFiles.push(fullPath);
		}
	});

	return arrayOfFiles;
}

function getFileExtension(filePath) {
	const ext = path.extname(filePath).toLowerCase();
	const langMap = {
		".js": "javascript",
		".ts": "typescript",
		".jsx": "jsx",
		".tsx": "tsx",
		".json": "json",
		".md": "markdown",
		".yml": "yaml",
		".yaml": "yaml",
		".css": "css",
		".scss": "scss",
		".html": "html",
		".xml": "xml",
		".sh": "bash",
		".py": "python",
		".rb": "ruby",
		".go": "go",
		".java": "java",
		".c": "c",
		".cpp": "cpp",
		".h": "c",
		".hpp": "cpp",
		".sql": "sql",
		".graphql": "graphql",
		".gql": "graphql",
		".env": "bash",
		".gitignore": "text",
		".prettierrc": "json",
		".eslintrc": "json",
	};

	return langMap[ext] || "text";
}

function createMarkdown() {
	const projectRoot = process.cwd();
	const allFiles = getAllFiles(projectRoot);

	// Sort files by path for better organization
	allFiles.sort();

	let markdown = `# Project Contents\n\n`;
	markdown += `Generated on: ${new Date().toISOString()}\n\n`;
	markdown += `Total files: ${allFiles.length}\n\n`;
	markdown += `---\n\n`;

	allFiles.forEach((filePath) => {
		const relativePath = path.relative(projectRoot, filePath);
		const fileContent = fs.readFileSync(filePath, "utf-8");
		const language = getFileExtension(filePath);

		markdown += `## ${relativePath}\n\n`;
		markdown += `\`\`\`${language}\n`;
		markdown += fileContent;
		markdown += `\n\`\`\`\n\n`;
		markdown += `---\n\n`;
	});

	fs.writeFileSync(OUTPUT_FILE, markdown);
	console.log(`✅ Created ${OUTPUT_FILE} with ${allFiles.length} files`);
	console.log(
		`📄 File size: ${(fs.statSync(OUTPUT_FILE).size / 1024 / 1024).toFixed(2)} MB`,
	);
}

// Run the script
try {
	createMarkdown();
} catch (error) {
	console.error("❌ Error creating markdown file:", error.message);
	process.exit(1);
}

```

---

## package.json

```json
{
	"name": "pinsha",
	"version": "1.0.0",
	"description": "A CLI tool to keep your GitHub Actions workflows secure by pinning actions to their SHA and scanning for vulnerabilities",
	"type": "module",
	"main": "./dist/index.js",
	"types": "./dist/index.d.ts",
	"exports": {
		".": {
			"types": "./dist/index.d.ts",
			"import": "./dist/index.js"
		}
	},
	"bin": {
		"pinsha": "./dist/cli.js"
	},
	"preferGlobal": true,
	"scripts": {
		"dev": "tsx watch src/cli.ts",
		"build": "tsc && tsc-alias",
		"postbuild": "chmod +x dist/cli.js",
		"start": "node dist/cli.js",
		"test": "vitest",
		"test:ui": "vitest --ui",
		"test:coverage": "vitest run --coverage",
		"lint": "biome lint",
		"lint:fix": "biome lint --write",
		"format": "biome format --write .",
		"typecheck": "tsc --noEmit",
		"prepare": "husky",
		"prepublishOnly": "npm run build && npm run typecheck && npm run test:coverage && npm run lint && npm run format -- --check"
	},
	"keywords": [
		"github-actions",
		"security",
		"sha-pinning",
		"workflow",
		"cli",
		"devops",
		"ci-cd",
		"vulnerability-scanner"
	],
	"author": "Yochai Akoka",
	"license": "MIT",
	"homepage": "https://github.com/yochaiakoka/pinsha",
	"repository": {
		"type": "git",
		"url": "git+https://github.com/yochaiakoka/pinsha.git"
	},
	"bugs": {
		"url": "https://github.com/yochaiakoka/pinsha/issues"
	},
	"engines": {
		"node": ">=18.0.0"
	},
	"files": [
		"dist",
		"README.md",
		"LICENSE"
	],
	"devDependencies": {
		"@biomejs/biome": "2.2.2",
		"@commitlint/cli": "^19.8.1",
		"@commitlint/config-conventional": "^19.8.1",
		"@types/js-yaml": "^4.0.9",
		"@types/minimatch": "^5.1.2",
		"@types/node": "^24.3.0",
		"@vitest/coverage-v8": "^3.2.4",
		"@vitest/ui": "^3.2.4",
		"husky": "^9.1.7",
		"lint-staged": "^16.1.5",
		"tsc-alias": "^1.8.16",
		"tsx": "^4.20.5",
		"typescript": "^5.9.2",
		"vitest": "^3.2.4"
	},
	"dependencies": {
		"@octokit/plugin-retry": "^8.0.1",
		"@octokit/plugin-throttling": "^11.0.1",
		"@octokit/rest": "^22.0.0",
		"ansi-regex": "^6.2.0",
		"axios": "^1.11.0",
		"chalk": "^5.6.0",
		"commander": "^14.0.0",
		"dotenv": "^17.2.1",
		"minimatch": "^10.0.3",
		"ora": "^8.2.0",
		"strip-ansi": "^7.1.0",
		"table": "^6.9.0",
		"yaml": "^2.8.1",
		"zod": "^4.1.4"
	}
}

```

---

## src/ast/alias-policy.ts

```typescript
/**
 * Alias and Anchor Edit Policy
 * Defines how edits propagate when binding points are aliases or anchors
 */

import type { ActionRef } from "./types.js";

export enum AliasEditStrategy {
	/**
	 * Edit the anchor definition, aliases automatically inherit
	 * This is the default and recommended strategy
	 */
	EDIT_ANCHOR = "edit-anchor",

	/**
	 * Edit each alias expansion individually
	 * Not recommended as it creates inconsistencies
	 */
	EDIT_EXPANSION = "edit-expansion",

	/**
	 * Skip aliases entirely, only edit direct references
	 */
	SKIP_ALIASES = "skip-aliases",
}

export interface AliasWarning {
	type: "ambiguous-graph" | "circular-reference" | "orphaned-alias";
	message: string;
	path: (string | number)[];
	anchorName?: string;
}

export class AliasPolicyManager {
	private strategy: AliasEditStrategy;
	private warnings: AliasWarning[] = [];
	private anchorToAliases = new Map<string, ActionRef[]>();
	private processedAnchors = new Set<string>();

	constructor(strategy: AliasEditStrategy = AliasEditStrategy.EDIT_ANCHOR) {
		this.strategy = strategy;
	}

	/**
	 * Register an action and track alias relationships
	 */
	registerAction(action: ActionRef): void {
		// Track anchors and their aliases
		if (action.anchorName) {
			if (!this.anchorToAliases.has(action.anchorName)) {
				this.anchorToAliases.set(action.anchorName, []);
			}
		}

		if (action.isAlias && action.binding.aliasTargetPath) {
			// Find the anchor this alias points to
			const targetAnchor = this.findAnchorFromPath(
				action.binding.aliasTargetPath,
			);
			if (targetAnchor) {
				const aliases = this.anchorToAliases.get(targetAnchor) || [];
				aliases.push(action);
				this.anchorToAliases.set(targetAnchor, aliases);
			} else {
				this.warnings.push({
					type: "orphaned-alias",
					message: `Alias references non-existent anchor`,
					path: [...action.binding.path],
				});
			}
		}
	}

	/**
	 * Should we edit this action based on the policy?
	 */
	shouldEdit(action: ActionRef): boolean {
		switch (this.strategy) {
			case AliasEditStrategy.EDIT_ANCHOR:
				// Edit anchors but not aliases (aliases inherit)
				if (action.isAlias) return false;
				// Only edit each anchor once
				if (action.anchorName) {
					if (this.processedAnchors.has(action.anchorName)) {
						return false;
					}
					this.processedAnchors.add(action.anchorName);
				}
				return true;

			case AliasEditStrategy.EDIT_EXPANSION:
				// Edit everything individually
				return true;

			case AliasEditStrategy.SKIP_ALIASES:
				// Skip aliases entirely
				return !action.isAlias;

			default:
				return true;
		}
	}

	/**
	 * Get all aliases that will be affected by editing an anchor
	 */
	getAffectedAliases(anchorName: string): ActionRef[] {
		return this.anchorToAliases.get(anchorName) || [];
	}

	/**
	 * Validate alias graph for issues
	 */
	validateGraph(actions: ActionRef[]): AliasWarning[] {
		const warnings: AliasWarning[] = [];
		const visited = new Set<string>();
		const stack = new Set<string>();

		// Check for circular references
		for (const action of actions) {
			if (action.isAlias && action.binding.aliasTargetPath) {
				const path = action.binding.path.join(".");
				if (visited.has(path)) continue;

				if (this.hasCycle(action, actions, visited, stack)) {
					warnings.push({
						type: "circular-reference",
						message: "Circular alias reference detected",
						path: [...action.binding.path],
					});
				}
			}
		}

		// Check for ambiguous graphs (multiple anchors with same name)
		const anchorCounts = new Map<string, number>();
		for (const action of actions) {
			if (action.anchorName) {
				const count = anchorCounts.get(action.anchorName) || 0;
				anchorCounts.set(action.anchorName, count + 1);
			}
		}

		for (const [anchor, count] of anchorCounts) {
			if (count > 1) {
				warnings.push({
					type: "ambiguous-graph",
					message: `Anchor '${anchor}' defined ${count} times`,
					path: [],
					anchorName: anchor,
				});
			}
		}

		return [...this.warnings, ...warnings];
	}

	/**
	 * Check for cycles in alias references
	 */
	private hasCycle(
		action: ActionRef,
		actions: ActionRef[],
		visited: Set<string>,
		stack: Set<string>,
	): boolean {
		const path = action.binding.path.join(".");

		if (stack.has(path)) {
			return true; // Cycle detected
		}

		if (visited.has(path)) {
			return false; // Already processed
		}

		visited.add(path);
		stack.add(path);

		// Find what this alias points to
		if (action.binding.aliasTargetPath) {
			const targetPath = action.binding.aliasTargetPath.join(".");
			const target = actions.find(
				(a) => a.binding.path.join(".") === targetPath,
			);

			if (target && target.isAlias) {
				if (this.hasCycle(target, actions, visited, stack)) {
					return true;
				}
			}
		}

		stack.delete(path);
		return false;
	}

	/**
	 * Find anchor name from a path
	 */
	private findAnchorFromPath(_path: (string | number)[]): string | undefined {
		// This would need access to the anchor registry
		// For now, return undefined (would be implemented with DocumentRegistry)
		return undefined;
	}

	/**
	 * Get current strategy
	 */
	getStrategy(): AliasEditStrategy {
		return this.strategy;
	}

	/**
	 * Get all warnings
	 */
	getWarnings(): AliasWarning[] {
		return this.warnings;
	}

	/**
	 * Clear state
	 */
	clear(): void {
		this.warnings = [];
		this.anchorToAliases.clear();
		this.processedAnchors.clear();
	}
}

```

---

## src/ast/document-registry.ts

```typescript
/**
 * DocumentRegistry - Parse once, use many times
 * Caches parsed YAML documents with CST nodes for precise editing
 */

import crypto from "node:crypto";
import { type Document, LineCounter, parseAllDocuments } from "yaml";

export interface CachedDocument {
	docs: Document.Parsed[];
	content: string;
	eol: "\n" | "\r\n";
	lineCounter: LineCounter;
	contentHash: string;
}

export class DocumentRegistry {
	private cache = new Map<string, CachedDocument>();

	/**
	 * Load and parse a YAML file, caching the result
	 */
	load(filePath: string, content: string): CachedDocument {
		// Check if already cached with same content
		const contentHash = this.hash(content);
		const cached = this.cache.get(filePath);
		if (cached && cached.contentHash === contentHash) {
			return cached;
		}

		// Detect line ending style
		const eol: "\n" | "\r\n" = /\r\n/.test(content) ? "\r\n" : "\n";

		// Parse with CST nodes for precise position tracking
		const lineCounter = new LineCounter();
		const docs = parseAllDocuments(content, {
			lineCounter,
			keepSourceTokens: true, // Essential for position tracking
			strict: false, // Allow duplicate keys and other YAML relaxations
			uniqueKeys: false, // Allow duplicate keys (common in workflows)
		});

		const cachedDoc: CachedDocument = {
			docs,
			content,
			eol,
			lineCounter,
			contentHash,
		};

		this.cache.set(filePath, cachedDoc);
		return cachedDoc;
	}

	/**
	 * Get cached document if it exists
	 */
	get(filePath: string): CachedDocument | undefined {
		return this.cache.get(filePath);
	}

	/**
	 * Clear cache for a specific file
	 */
	evict(filePath: string): void {
		this.cache.delete(filePath);
	}

	/**
	 * Clear entire cache
	 */
	clear(): void {
		this.cache.clear();
	}

	/**
	 * Get cache size
	 */
	size(): number {
		return this.cache.size;
	}

	/**
	 * Check if a file is cached
	 */
	has(filePath: string): boolean {
		return this.cache.has(filePath);
	}

	/**
	 * Get all cached file paths
	 */
	keys(): string[] {
		return Array.from(this.cache.keys());
	}

	/**
	 * Update content for a file (useful after pinning)
	 */
	update(filePath: string, newContent: string): CachedDocument {
		this.evict(filePath);
		return this.load(filePath, newContent);
	}

	/**
	 * Hash content for change detection
	 */
	private hash(content: string): string {
		return crypto.createHash("sha256").update(content).digest("hex");
	}
}

```

---

## src/ast/edit-planner.ts

```typescript
/**
 * Edit Planner - Ensures non-overlapping edits and maintains document integrity
 */

import type { SourceSlice } from "./types.js";

export interface PlannedEdit {
	range: SourceSlice;
	replacement: string;
	docIndex: number;
	preserveStyle?:
		| "plain"
		| "single"
		| "double"
		| "blockFolded"
		| "blockLiteral"
		| undefined;
}

export class EditPlanner {
	private edits: PlannedEdit[] = [];

	/**
	 * Add an edit to the plan
	 */
	addEdit(edit: PlannedEdit): void {
		this.edits.push(edit);
	}

	/**
	 * Validate that no edits overlap
	 * @throws Error if edits overlap
	 */
	validate(): void {
		// Sort edits by document index, then by start position
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});

		// Check for overlaps within each document
		const byDoc = new Map<number, PlannedEdit[]>();
		for (const edit of sorted) {
			if (!byDoc.has(edit.docIndex)) {
				byDoc.set(edit.docIndex, []);
			}
			byDoc.get(edit.docIndex)!.push(edit);
		}

		for (const [docIndex, docEdits] of byDoc) {
			for (let i = 0; i < docEdits.length - 1; i++) {
				const current = docEdits[i];
				const next = docEdits[i + 1];

				if (!current || !next) continue;

				// Check if current edit ends after next edit starts (overlap)
				if (current.range.end > next.range.start) {
					throw new Error(
						`Overlapping edits detected in document ${docIndex}: ` +
							`[${current.range.start}-${current.range.end}] overlaps with ` +
							`[${next.range.start}-${next.range.end}]`,
					);
				}
			}
		}
	}

	/**
	 * Merge adjacent or overlapping edits where possible
	 * This is a safety mechanism - ideally edits shouldn't overlap
	 */
	merge(): PlannedEdit[] {
		if (this.edits.length === 0) return [];

		// Sort edits
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});

		const merged: PlannedEdit[] = [];
		let current = sorted[0];

		if (!current) return [];

		for (let i = 1; i < sorted.length; i++) {
			const next = sorted[i];

			if (!next) continue;

			// If different document or no overlap/adjacency, add current and move on
			if (
				current.docIndex !== next.docIndex ||
				current.range.end < next.range.start
			) {
				merged.push(current);
				current = next;
			} else {
				// Merge the edits (this shouldn't happen with proper planning)
				console.warn(
					`Merging overlapping/adjacent edits at [${current.range.start}-${current.range.end}] ` +
						`and [${next.range.start}-${next.range.end}]`,
				);

				const mergedEdit: PlannedEdit = {
					range: {
						start: current.range.start,
						end: Math.max(current.range.end, next.range.end),
					},
					replacement: current.replacement + next.replacement,
					docIndex: current.docIndex,
				};

				if (current.preserveStyle || next.preserveStyle) {
					mergedEdit.preserveStyle =
						current.preserveStyle || next.preserveStyle;
				}

				current = mergedEdit;
			}
		}

		merged.push(current);
		return merged;
	}

	/**
	 * Apply edits to content
	 * @param content Original content
	 * @returns Modified content
	 */
	apply(content: string): string {
		// Validate first
		this.validate();

		// Sort edits by position (reverse order for applying)
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return b.docIndex - a.docIndex;
			}
			return b.range.start - a.range.start;
		});

		// Apply edits from end to start to maintain positions
		let result = content;
		for (const edit of sorted) {
			const before = result.slice(0, edit.range.start);
			const after = result.slice(edit.range.end);

			// Apply style preservation if needed
			let replacement = edit.replacement;
			if (edit.preserveStyle) {
				replacement = this.applyStyle(replacement, edit.preserveStyle);
			}

			result = before + replacement + after;
		}

		return result;
	}

	/**
	 * Apply quoting style to a value
	 */
	private applyStyle(
		value: string,
		style: PlannedEdit["preserveStyle"],
	): string {
		switch (style) {
			case "single":
				return `'${value.replace(/'/g, "''")}'`;
			case "double":
				return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
			case "plain":
				return value;
			case "blockFolded":
				return `>-\n  ${value.replace(/\n/g, "\n  ")}`;
			case "blockLiteral":
				return `|-\n  ${value.replace(/\n/g, "\n  ")}`;
			default:
				return value;
		}
	}

	/**
	 * Get planned edits sorted by position
	 */
	getEdits(): PlannedEdit[] {
		return [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});
	}

	/**
	 * Clear all planned edits
	 */
	clear(): void {
		this.edits = [];
	}
}

```

---

## src/ast/index.ts

```typescript
/**
 * AST module exports
 */

export { DocumentRegistry } from "./document-registry.js";
export { IRBuilder } from "./ir-builder.js";
export type {
	ActionRef,
	ResolutionMap,
	ScalarStyle,
	SourceSlice,
	TextEdit,
	VisitorContext,
	YamlPath,
	YamlScalarBinding,
} from "./types.js";
export {
	applyEdits,
	IRVisitor,
	type PinPlan,
	PinPlanVisitor,
	ScannerVisitor,
	type ScanStatistics,
} from "./visitor.js";

```

---

## src/ast/ir-builder.ts

```typescript
/**
 * IR Builder - Builds Intermediate Representation from YAML AST
 * Extracts GitHub Actions from workflow files with precise position tracking
 */

import {
	type Document,
	isAlias,
	isScalar,
	type YAMLMap,
	type YAMLSeq,
} from "yaml";
import { offsetToPosition } from "../utils/position-mapper.js";
import { classifyRef } from "../utils/ref-classifier.js";
import type { CachedDocument } from "./document-registry.js";
import type {
	ActionRef,
	ScalarStyle,
	SourceSlice,
	YamlPath,
	YamlScalarBinding,
} from "./types.js";

export class IRBuilder {
	private actions: ActionRef[] = [];
	private errors: string[] = [];
	private anchors = new Map<string, YamlPath>(); // anchor name -> path
	private content = "";
	private eol: "\n" | "\r\n" = "\n";
	private cachedDoc: CachedDocument | null = null;

	/**
	 * Build IR from cached document
	 */
	build(cached: CachedDocument): { actions: ActionRef[]; errors: string[] } {
		this.actions = [];
		this.errors = [];
		this.anchors.clear();
		this.content = cached.content;
		this.eol = cached.eol;
		this.cachedDoc = cached;

		// Process each document in the file (supports multi-doc YAML)
		cached.docs.forEach((doc, docIndex) => {
			try {
				this.processDocument(doc, docIndex);
			} catch (error) {
				this.errors.push(
					`Error processing document ${docIndex}: ${String(error)}`,
				);
			}
		});

		return { actions: this.actions, errors: this.errors };
	}

	/**
	 * Process a single YAML document
	 */
	private processDocument(doc: Document.Parsed, docIndex: number): void {
		if (!doc.contents) return;

		const root = doc.contents;
		// Check if root has a get method (is a YAMLMap)
		if (!root || typeof root !== "object" || !("get" in root)) return;

		// First pass: collect all anchors
		this.collectAnchors(root, []);

		// Process jobs
		const jobs = (root as any).get("jobs");
		if (jobs && jobs.items) {
			this.processJobs(jobs, docIndex, ["jobs"]);
		}
	}

	/**
	 * Collect all anchors in the document for alias resolution
	 */
	private collectAnchors(node: any, path: YamlPath): void {
		if (!node) return;

		// Check if this node has an anchor
		if (node.anchor) {
			this.anchors.set(node.anchor, [...path]);
		}

		// Recursively collect anchors
		if (node && node.items && Array.isArray(node.items)) {
			// Check if it's a map (has key-value pairs) or sequence
			if (node.items[0] && "key" in node.items[0]) {
				// It's a map
				for (const item of node.items) {
					const key = item.key;
					const value = item.value;
					const keyStr = String((key as any).value || key);
					this.collectAnchors(value, [...path, keyStr]);
				}
			} else {
				// It's a sequence
				node.items.forEach((item: any, index: number) => {
					this.collectAnchors(item, [...path, index]);
				});
			}
		}
	}

	/**
	 * Process jobs section
	 */
	private processJobs(
		jobs: YAMLMap,
		docIndex: number,
		basePath: YamlPath,
	): void {
		for (const item of jobs.items) {
			const key = item.key;
			const job = item.value;
			const jobName = String((key as any).value || key);
			const jobPath = [...basePath, jobName];

			// Job value is also a YAMLMap in yaml v2
			if (job && typeof job === "object" && "get" in job && "items" in job) {
				// Check for reusable workflow (job-level uses)
				const jobUsesPair = (job as any).items?.find(
					(item: any) => item.key?.value === "uses" || item.key === "uses",
				);

				if (jobUsesPair && jobUsesPair.value) {
					this.processUses(
						jobUsesPair.value,
						docIndex,
						[...jobPath, "uses"],
						"reusable-workflow",
					);
				}

				// Process steps
				const steps = (job as any).get("steps");
				if (steps && steps.items && Array.isArray(steps.items)) {
					this.processSteps(steps, docIndex, [...jobPath, "steps"]);
				}
			}
		}
	}

	/**
	 * Process steps array
	 */
	private processSteps(
		steps: YAMLSeq,
		docIndex: number,
		basePath: YamlPath,
	): void {
		steps.items.forEach((step, index) => {
			const stepPath = [...basePath, index];

			// Steps items are directly YAMLMap objects in yaml v2
			if (step && typeof step === "object" && "get" in step) {
				// Find the uses pair to get the actual Scalar node with position info
				const usesPair = (step as any).items?.find(
					(item: any) => item.key?.value === "uses" || item.key === "uses",
				);

				if (usesPair && usesPair.value) {
					// Pass the Scalar node which has position info
					this.processUses(
						usesPair.value,
						docIndex,
						[...stepPath, "uses"],
						"step",
					);
				}
			}
		});
	}

	/**
	 * Process a uses field (can be scalar or alias)
	 */
	private processUses(
		uses: any,
		docIndex: number,
		path: YamlPath,
		kind: ActionRef["kind"],
	): void {
		let binding: YamlScalarBinding;
		let usesValue: string;
		let isAliasRef = false;
		let aliasTargetPath: YamlPath | undefined;
		let anchorName: string | undefined;

		// In yaml v2, we should get Scalar objects with position info
		if (typeof uses === "string") {
			// Fallback for string values (shouldn't happen with proper extraction)
			usesValue = uses;
			binding = this.createBinding(null, docIndex, path, usesValue);
		} else if (uses && uses.value !== undefined && uses.srcToken) {
			// This is a Scalar object from yaml v2
			usesValue = String(uses.value);
			binding = this.createBinding(uses, docIndex, path, usesValue);

			// Check if this scalar has an anchor
			if (uses.anchor) {
				anchorName = uses.anchor;
				if (anchorName) {
					binding.anchorName = anchorName;
				}
			}
		} else if (isAlias(uses)) {
			// Handle alias - resolve to its anchor
			isAliasRef = true;
			const source = uses.source;
			usesValue = source;

			// Find the anchor this alias points to
			const aliasName = (uses as any).source;
			aliasTargetPath = this.anchors.get(aliasName);

			// Create binding for the alias itself
			binding = this.createBinding(uses, docIndex, path, usesValue);
			binding.isAlias = true;
			if (aliasTargetPath) {
				binding.aliasTargetPath = aliasTargetPath;
			}
		} else if (isScalar(uses) && uses.value !== undefined) {
			// Regular scalar value object
			usesValue = String(uses.value);
			binding = this.createBinding(uses, docIndex, path, usesValue);

			// Check if this scalar has an anchor
			if (uses.anchor) {
				anchorName = uses.anchor;
				if (anchorName) {
					binding.anchorName = anchorName;
				}
			}
		} else {
			// Neither scalar nor alias - skip
			return;
		}

		// Check for dynamic expressions
		if (usesValue.includes("${{") && usesValue.includes("}}")) {
			const position = this.cachedDoc?.lineCounter 
				? offsetToPosition(binding.nodeRange.start, this.cachedDoc.lineCounter)
				: { line: 1, column: 1 };
			
			const action: ActionRef = {
				uses: usesValue,
				kind: "dynamic",
				owner: "dynamic",
				repo: "expression",
				refType: "dynamic",
				isDynamic: true,
				binding,
				line: position.line,
				column: position.column,
				isAlias: isAliasRef,
				...(anchorName && { anchorName }),
			};
			this.actions.push(action);
			return;
		}

		// Parse the action reference
		const parsed = this.parseActionString(usesValue, kind);
		if (!parsed) return;

		// Create the action reference with line/column
		const position = this.cachedDoc?.lineCounter 
			? offsetToPosition(binding.nodeRange.start, this.cachedDoc.lineCounter)
			: { line: 1, column: 1 };
		
		const action: ActionRef = {
			...parsed,
			binding,
			line: position.line,
			column: position.column,
			isAlias: isAliasRef,
			...(anchorName && { anchorName }),
		};

		this.actions.push(action);
	}

	/**
	 * Create binding information for a scalar/alias
	 */
	private createBinding(
		node: any,
		docIndex: number,
		path: YamlPath,
		value: string,
	): YamlScalarBinding {
		// For yaml v2, the node itself has range and srcToken
		const srcToken = node?.srcToken;
		const range = node?.range;

		let nodeRange: SourceSlice;
		let valueRange: SourceSlice;
		let style: ScalarStyle = "plain";

		if (range && Array.isArray(range) && range.length >= 2) {
			// yaml v2 provides range as [start, end, ?]
			nodeRange = {
				start: range[0],
				end: range[1],
			};
			// For scalar values, the value range is the same as node range
			// (quotes are not included in the range)
			valueRange = nodeRange;

			// Determine style from node type
			if (node?.type) {
				switch (node.type) {
					case "PLAIN":
						style = "plain";
						break;
					case "QUOTE_SINGLE":
						style = "single";
						break;
					case "QUOTE_DOUBLE":
						style = "double";
						break;
					case "BLOCK_FOLDED":
						style = "blockFolded";
						break;
					case "BLOCK_LITERAL":
						style = "blockLiteral";
						break;
					default:
						style = "plain";
				}
			}
		} else if (srcToken && srcToken.offset !== undefined) {
			// Use srcToken offset if range not available
			const offset = srcToken.offset;
			const len = value.length;
			nodeRange = {
				start: offset,
				end: offset + len,
			};
			valueRange = nodeRange;
		} else {
			// No CST node - estimate positions
			const searchStr = value;
			const idx = this.content.indexOf(searchStr);
			if (idx !== -1) {
				nodeRange = { start: idx, end: idx + searchStr.length };
				valueRange = nodeRange;
			} else {
				nodeRange = { start: 0, end: 0 };
				valueRange = { start: 0, end: 0 };
			}
		}

		return {
			docIndex,
			path,
			nodeRange,
			valueRange,
			style,
			isAlias: false,
			eol: this.eol,
		};
	}

	/**
	 * Parse action string into components
	 */
	private parseActionString(
		uses: string,
		kind: ActionRef["kind"],
	): Omit<ActionRef, "binding"> | null {
		// Handle Docker actions
		if (uses.startsWith("docker://")) {
			const dockerSpec = this.parseDockerSpec(uses);
			return {
				uses,
				kind: "docker",
				owner: "docker",
				repo: dockerSpec.name,
				version: dockerSpec.tag,
				sha: dockerSpec.digest,
				refType: dockerSpec.digest
					? "digest"
					: dockerSpec.tag
						? "tag"
						: "unknown",
				pinnedBy: dockerSpec.digest ? "digest" : null,
			};
		}

		// Handle local actions
		if (uses.startsWith("./") || uses.startsWith("../")) {
			const isWorkflow = /\.(ya?ml)$/i.test(uses);
			return {
				uses,
				kind: isWorkflow ? "local" : "local",
				owner: "local",
				repo: uses,
				refType: "unknown",
				pinnedBy: null,
			};
		}

		// Parse GitHub actions: owner/repo[/path]@ref
		const match = /^([^/]+)\/([^@]+)@(.+)$/.exec(uses);
		if (!match) return null;

		const [, owner, repoPath, ref] = match;

		// Extract repo and subpath
		const pathParts = repoPath ? repoPath.split("/") : [];
		const subpath =
			pathParts.length > 1 ? pathParts.slice(1).join("/") : undefined;

		// Classify the ref using centralized classifier
		const refInfo = this.classifyRefInfo(ref || "");

		return {
			uses,
			kind,
			owner: owner || "",
			repo: repoPath || "",
			...(subpath && { subpath }),
			...refInfo,
			pinnedBy: refInfo.sha ? "sha" : null,
		};
	}

	/**
	 * Parse Docker image specification
	 */
	private parseDockerSpec(uses: string): {
		name: string;
		tag: string;
		digest: string;
	} {
		const spec = uses.slice("docker://".length);
		const match =
			/^(?<name>[^@:]+(?:\/[^@:]+)*)(?::(?<tag>[^@]+))?(?<digest>@sha256:[a-f0-9]{64})?$/i.exec(
				spec,
			);

		if (!match?.groups) {
			return { name: spec, tag: "", digest: "" };
		}

		return {
			name: match.groups.name || spec,
			tag: match.groups.tag || "",
			digest: match.groups.digest || "",
		};
	}

	/**
	 * Classify a ref using centralized classifier
	 */
	private classifyRefInfo(ref: string): {
		ref?: string;
		version?: string;
		sha?: string;
		refType: ActionRef["refType"];
	} {
		const classification = classifyRef(ref);

		// Map classification to ActionRef structure
		switch (classification.type) {
			case "sha":
				return {
					sha: classification.normalized,
					refType: "sha",
				};

			case "short-sha":
				// Keep short SHA as unknown - cannot expand without API
				return {
					ref: classification.normalized,
					refType: "unknown",
				};

			case "tag":
				return {
					version: classification.normalized,
					refType: "tag",
				};

			case "branch":
				return {
					ref: classification.normalized,
					refType: "branch",
				};

			case "digest":
				return {
					sha: classification.normalized,
					refType: "digest",
				};

			case "dynamic":
				return {
					ref: classification.value,
					refType: "dynamic",
				};

			default:
				return {
					ref: classification.value,
					refType: "unknown",
				};
		}
	}
}

```

---

## src/ast/types.ts

```typescript
/**
 * AST/CST Type Definitions for Pinsha
 * Core types for the AST-based scanner and pinner
 */

// YAML Addressing
export type YamlPath = Array<string | number>;

export interface SourceSlice {
	start: number; // byte offset in file
	end: number; // exclusive
}

export type ScalarStyle =
	| "plain"
	| "single"
	| "double"
	| "blockFolded"
	| "blockLiteral";

export interface YamlScalarBinding {
	docIndex: number;
	path: YamlPath;
	nodeRange: SourceSlice; // includes quotes/comments
	valueRange: SourceSlice; // the scalar's raw value only
	style: ScalarStyle;
	isAlias: boolean;
	anchorName?: string; // if defined at source
	aliasTargetPath?: YamlPath; // where to edit instead
	eol: "\n" | "\r\n";
}

// Action IR (Domain Node)
export interface ActionRef {
	// Raw
	uses: string;
	kind: "step" | "reusable-workflow" | "docker" | "local" | "dynamic";

	// Parsed
	owner: string;
	repo: string;
	subpath?: string;
	ref?: string;
	version?: string;
	sha?: string;
	isDynamic?: boolean;

	// Classification
	refType: "sha" | "tag" | "branch" | "digest" | "dynamic" | "unknown";

	// Mapping back to YAML
	binding: YamlScalarBinding;

	// Position info
	line?: number;
	column?: number;

	// Additional metadata
	isAlias?: boolean;
	anchorName?: string;
	pinnedBy?: "sha" | "digest" | null;
}

export interface VisitorContext {
	filePath: string;
	content: string;
	eol: "\n" | "\r\n";
	resolutions?: ResolutionMap;
}
// Text Edit for surgical patches
export interface TextEdit {
	start: number;
	end: number;
	text: string;
}
// Resolution map
export type ResolutionMap = Map<string, string>; // "owner/repo@ref" -> SHA

```

---

## src/ast/visitor.ts

```typescript
/**
 * Visitor Pattern for IR traversal
 * Base class and implementations for scanning and pinning
 */

import { getResolutionKey } from "../utils/action-key.js";
import { getBaseRepo } from "../utils/repo-utils.js";
import { EditPlanner, type PlannedEdit } from "./edit-planner.js";
import type { ActionRef, VisitorContext } from "./types.js";

/**
 * Base visitor class for IR traversal
 */
export abstract class IRVisitor<T = void> {
	protected context: VisitorContext;

	constructor(context: VisitorContext) {
		this.context = context;
	}

	/**
	 * Called for each action in the IR
	 */
	abstract onAction(action: ActionRef): void;

	/**
	 * Called after all actions have been visited
	 */
	abstract end(): T;

	/**
	 * Visit all actions in sequence
	 */
	visit(actions: ActionRef[]): T {
		for (const action of actions) {
			this.onAction(action);
		}
		return this.end();
	}
}

/**
 * Scanner visitor - collects statistics about actions
 */
export class ScannerVisitor extends IRVisitor<ScanStatistics> {
	private stats: ScanStatistics = {
		total: 0,
		pinned: 0,
		unpinned: 0,
		skipped: {
			local: 0,
			docker: 0,
			dynamic: 0,
			alreadyPinned: 0,
		},
		byType: {
			sha: 0,
			tag: 0,
			branch: 0,
			digest: 0,
			dynamic: 0,
			unknown: 0,
		},
	};

	onAction(action: ActionRef): void {
		this.stats.total++;

		// Count by kind
		if (action.kind === "local") {
			this.stats.skipped.local++;
			return;
		}

		if (action.kind === "docker") {
			// Docker with sha256 digest is considered pinned
			if (action.sha && action.refType === "digest") {
				this.stats.pinned++;
				this.stats.skipped.alreadyPinned++;
			} else {
				// Docker without digest is unpinned
				this.stats.unpinned++;
				this.stats.skipped.docker++;
			}
			return;
		}

		if (action.isDynamic || action.kind === "dynamic") {
			this.stats.skipped.dynamic++;
			this.stats.byType.dynamic++;
			return;
		}

		// Count by ref type
		this.stats.byType[action.refType]++;

		// Check if pinned (only full SHA is considered pinned)
		if (action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) {
			this.stats.pinned++;
			this.stats.skipped.alreadyPinned++;
		} else {
			this.stats.unpinned++;
		}
	}

	end(): ScanStatistics {
		return this.stats;
	}
}

export interface ScanStatistics {
	total: number;
	pinned: number;
	unpinned: number;
	skipped: {
		local: number;
		docker: number;
		dynamic: number;
		alreadyPinned: number;
	};
	byType: {
		sha: number;
		tag: number;
		branch: number;
		digest: number;
		dynamic: number;
		unknown: number;
	};
}

/**
 * Pin planning visitor - creates text edits for pinning actions
 */
export class PinPlanVisitor extends IRVisitor<PinPlan> {
	private editPlanner = new EditPlanner();
	private processedAnchors = new Set<string>();
	private statistics = {
		attempted: 0,
		planned: 0,
		skipped: 0,
		failed: 0,
		aliasesSkipped: 0,
	};
	private skipped: Array<{ action: ActionRef; reason: string }> = [];
	private failed: Array<{ action: ActionRef; error: string }> = [];
	private pinned: ActionRef[] = [];

	onAction(action: ActionRef): void {
		this.statistics.attempted++;

		// Skip dynamic actions
		if (action.isDynamic || action.kind === "dynamic") {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "dynamic" });
			return;
		}

		// Skip local actions
		if (action.kind === "local") {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "local" });
			return;
		}

		// Skip Docker actions (unless we support digest pinning)
		if (action.kind === "docker") {
			if (action.sha) {
				this.statistics.skipped++;
				this.skipped.push({ action, reason: "already-pinned" });
			} else {
				this.statistics.skipped++;
				this.skipped.push({ action, reason: "docker" });
			}
			return;
		}

		// Skip if already pinned (full SHA)
		if (action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "already-pinned" });
			return;
		}

		// Handle aliases - only process the anchor once
		if (action.isAlias) {
			this.statistics.aliasesSkipped++;
			// Don't create edits for aliases, they'll be updated via their anchor
			return;
		}

		// If this is an anchor that we've already processed, skip
		if (action.anchorName && this.processedAnchors.has(action.anchorName)) {
			return;
		}

		// Get resolution for this action using canonical key
		const ref = action.version || action.ref || action.sha || "main";
		const baseRepo = getBaseRepo(action.repo);
		const key = getResolutionKey(action.owner, baseRepo, ref);
		const sha = this.context.resolutions?.get(key);

		if (!sha) {
			this.statistics.failed++;
			this.failed.push({ action, error: `No resolution found for ${key}` });
			return;
		}

		// Create edit for this action
		if (this.addEdit(action, sha)) {
			this.statistics.planned++;
			this.pinned.push({ ...action, sha });

			// Mark anchor as processed
			if (action.anchorName) {
				this.processedAnchors.add(action.anchorName);
			}
		} else {
			this.statistics.failed++;
			this.failed.push({ action, error: "Failed to create edit" });
		}
	}

	end(): PinPlan {
		return {
			editPlanner: this.editPlanner,
			statistics: this.statistics,
			skipped: this.skipped,
			failed: this.failed,
			pinned: this.pinned,
		};
	}

	/**
	 * Add a text edit for pinning an action
	 */
	private addEdit(action: ActionRef, sha: string): boolean {
		try {
			const { valueRange, style, docIndex } = action.binding;

			// Get the part before @ to preserve subpaths
			const leftAt = action.uses.split("@")[0];
			const newValue = `${leftAt}@${sha}`;

			// Create planned edit with style preservation
			const edit: PlannedEdit = {
				range: {
					start: valueRange.start,
					end: valueRange.end,
				},
				replacement: newValue,
				docIndex,
				preserveStyle: style,
			};

			this.editPlanner.addEdit(edit);
			return true;
		} catch {
			return false;
		}
	}
}

export interface PinPlan {
	editPlanner: EditPlanner;
	statistics: {
		attempted: number;
		planned: number;
		skipped: number;
		failed: number;
		aliasesSkipped: number;
	};
	skipped: Array<{ action: ActionRef; reason: string }>;
	failed: Array<{ action: ActionRef; error: string }>;
	pinned: ActionRef[];
}

/**
 * Apply text edits to content using the edit planner
 */
export function applyEdits(content: string, editPlanner: EditPlanner): string {
	try {
		editPlanner.validate();
		return editPlanner.apply(content);
	} catch (error) {
		const errorMsg = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Failed to apply changes to workflow file: ${errorMsg}\n` +
			`This may indicate a conflict or invalid edit. Please check the file manually.`
		);
	}
}

```

---

## src/cli.ts

```typescript
#!/usr/bin/env node
import * as fs from "node:fs/promises";
import { Command, InvalidArgumentError } from "commander";
import { initCommand } from "./commands/init.js";
import { pinCommand } from "./commands/pin.js";
import { scanCommand } from "./commands/scan.js";
import { validateCommand } from "./commands/validate.js";
import { ConfigLoader } from "./config/config-loader.js";
import type { CLIOptions } from "./types/index.js";

const OUTPUT_FORMATS = ["json", "markdown", "console", "html"] as const;
type OutputFmt = (typeof OUTPUT_FORMATS)[number];

function assertOutputFormat(v: string): OutputFmt {
	if (!OUTPUT_FORMATS.includes(v as OutputFmt)) {
		throw new InvalidArgumentError(
			`Invalid output format "${v}". Choose one of: ${OUTPUT_FORMATS.join(", ")}`,
		);
	}
	return v as OutputFmt;
}

async function readPkg(): Promise<{ version: string; description: string }> {
	// Safe in ESM with TS/Node: keeps working when bundled to dist/
	const txt = await fs.readFile(
		new URL("../package.json", import.meta.url),
		"utf-8",
	);
	return JSON.parse(txt) as { version: string; description: string };
}

function mergeOptions(
	parent: Record<string, unknown>,
	cmd: Record<string, unknown>,
	cfg: Partial<CLIOptions>,
): CLIOptions {
	// Precedence: config < command flags < parent/global flags/env
	const githubToken =
		(parent["githubToken"] as string | undefined) ??
		process.env.GITHUB_TOKEN ??
		cfg.githubToken;
	return {
		...cfg,
		...cmd,
		...parent,
		githubToken,
	};
}

export async function setupCLI(): Promise<Command> {
	const pkg = await readPkg();
	const program = new Command();

	program
		.name("pinsha")
		.description(pkg.description)
		.version(pkg.version)
		.option("-c, --config <path>", "Path to configuration file")
		.option("--github-token <token>", "GitHub personal access token")
		.option("-v, --verbose", "Enable verbose output", false)
		.option(
			"--git-protocol <protocol>",
			"Git protocol to use (https or ssh)",
			"https",
		)
		.option(
			"--ssh-key-path <path>",
			"Path to SSH private key for git operations",
		)
		.option("--known-hosts-path <path>", "Path to known_hosts file for SSH")
		.option(
			"--include-pr-refs",
			"Include pull request refs in resolution",
			false,
		)
		.option(
			"--unsafe-allow-insecure-ssl",
			"Allow insecure SSL connections (not recommended)",
			false,
		)
		.option(
			"--unsafe-allow-insecure-ssh",
			"Allow insecure SSH connections (not recommended)",
			false,
		)
		.option(
			"--no-git-resolver",
			"Disable git resolver and use GitHub API only",
			false,
		)
		.showHelpAfterError()
		.allowUnknownOption(false)
		.addHelpText(
			"after",
			`
Examples:
  # Scan with defaults
  pinsha scan

  # Scan, save markdown to file
  pinsha scan -o markdown -f report.md

  # Pin actions in a custom workflows dir (dry-run)
  pinsha pin -w .github/workflows --dry-run

  # Validate and fail CI if issues found
  pinsha validate --strict-mode
`,
		);

	// Shared loader
	async function loadConfigMaybe(path?: string): Promise<Partial<CLIOptions>> {
		if (!path) return {};
		const loader = new ConfigLoader();
		return loader.loadConfig(path);
	}

	program
		.command("scan")
		.description(
			"Scan GitHub Actions workflows for unpinned actions",
		)
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option(
			"-o, --output-format <format>",
			`Output format (${OUTPUT_FORMATS.join("|")})`,
			assertOutputFormat,
			"console",
		)
		.option("-f, --output-file <path>", "Output file path")
		.option(
			"--max-concurrency <n>",
			"Limit concurrent API calls",
			(v) => Number(v),
			undefined,
		)
		.option("--exclude-actions <actions...>", "Actions to exclude from scanning")
		.option(
			"--include-only-actions <actions...>",
			"Only scan these specific actions",
		)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await scanCommand(merged);
		});

	program
		.command("pin")
		.alias("fix")
		.description("Pin all unpinned GitHub Actions to their current SHA")
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option(
			"-d, --dry-run",
			"Show what would be changed without making changes",
			false,
		)
		.option("--exclude-actions <actions...>", "Actions to exclude from pinning")
		.option(
			"--include-only-actions <actions...>",
			"Only pin these specific actions",
		)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await pinCommand(merged);
		});

	program
		.command("validate")
		.description("Validate that all actions are properly pinned")
		.option(
			"-w, --workflows-path <path>",
			"Path to workflows directory",
			".github/workflows",
		)
		.option("--strict-mode", "Exit with error code if any issues found", false)
		.action(async (cmdOpts) => {
			const parent = program.opts();
			const cfg = await loadConfigMaybe(parent["config"] as string | undefined);
			const merged: CLIOptions = mergeOptions(parent, cmdOpts, cfg);
			await validateCommand(merged);
		});

	program
		.command("init")
		.description("Initialize a pinsha configuration file")
		.option(
			"--format <format>",
			"Configuration file format (json|yaml)",
			"yaml",
		)
		.action(async (options: { format: "json" | "yaml" }) => {
			await initCommand(options);
		});

	return program;
}

// Only run if this is the main module
if (import.meta.url === `file://${process.argv[1]}`) {
	try {
		const cli = await setupCLI();
		await cli.parseAsync(process.argv);
	} catch (error) {
		// Handle different error types
		if (error && typeof error === 'object' && 'code' in error) {
			const errorCode = (error as any).code;
			
			// Handle specific Commander.js errors
			if (errorCode === 'commander.unknownCommand') {
				// Commander already shows help, just exit
				process.exitCode = 1;
			} else if (errorCode === 'commander.invalidArgument') {
				// Commander shows the error, just exit
				process.exitCode = 1;
			} else if (errorCode === 'commander.help') {
				// Help was displayed, exit cleanly
				process.exitCode = 0;
			} else {
				// Unknown error code
				const msg = 'message' in error ? (error as any).message : String(error);
				console.error(`Error: ${msg}`);
				process.exitCode = 1;
			}
		} else {
			// Generic error handling
			const message = error instanceof Error ? error.message : String(error);
			console.error(`Error: ${message}`);
			console.error(`\nRun 'pinsha --help' for usage information.`);
			process.exitCode = 1;
		}
	}
}

```

---

## src/commands/init.ts

```typescript
import * as fs from "node:fs/promises";
import * as path from "node:path";
import chalk from "chalk";
import { stringify as stringifyYaml } from "yaml";
import type { ConfigOptions } from "../types/index.js";
import type { InitCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { backupFile, fileExists } from "../utils/file-utils.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";

export interface InitOptions {
	format: "json" | "yaml";
	force?: boolean;
	path?: string;
}

export class InitCommand {
	private logger: Logger;

	constructor(
		private options: InitOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ?? new ConsoleLogger(false, process.env.NO_COLOR === "true");
	}

	private getConfigPath(): string {
		if (this.options.path) {
			// Validate and normalize path
			const normalizedPath = path.resolve(this.options.path);
			if (path.extname(normalizedPath) === "") {
				// If no extension, add based on format
				const ext = this.options.format === "json" ? ".json" : ".yml";
				return `${normalizedPath}${ext}`;
			}
			return normalizedPath;
		}

		// Default config file names
		return this.options.format === "json" ? ".pinsha.json" : ".pinsha.yml";
	}

	private createDefaultConfig(): ConfigOptions {
		return {
			workflowsPath: ".github/workflows",
			outputFormat: "console",
			dryRun: false,
			verbose: false,
			strictMode: false,
			ignoreFiles: ["*.test.yml", "*.test.yaml", "test-*.yml", "test-*.yaml"],
			excludeActions: [],
			includeOnlyActions: [],
			maxConcurrency: 5,
		};
	}

	private generateYamlConfig(config: ConfigOptions): string {
		const yamlContent = stringifyYaml(config, {
			indent: 2,
			lineWidth: 0,
			sortMapEntries: false,
		});

		// Add comments for documentation
		const lines = yamlContent.split("\n");
		const commentedLines: Array<string> = [];

		for (const line of lines) {
			commentedLines.push(line);

			// Add inline comments for key fields
			if (line.startsWith("workflowsPath:")) {
				commentedLines.push("# Path to GitHub workflow files");
			} else if (line.startsWith("githubToken:")) {
				commentedLines.push(
					"# GitHub token for API access (can also use GITHUB_TOKEN env var)",
				);
			} else if (line.startsWith("outputFormat:")) {
				commentedLines.push("# Output format: console, json, markdown, html");
			} else if (line.startsWith("dryRun:")) {
				commentedLines.push("# Preview changes without applying them");
			} else if (line.startsWith("verbose:")) {
				commentedLines.push("# Show detailed output during operations");
			} else if (line.startsWith("strictMode:")) {
				commentedLines.push("# Exit with error code 1 if issues are found");
			} else if (line.startsWith("ignoreFiles:")) {
				commentedLines.push("# Glob patterns for files to ignore");
			} else if (line.startsWith("excludeActions:")) {
				commentedLines.push(
					'# Actions to exclude from pinning (e.g., ["actions/checkout"])',
				);
			} else if (line.startsWith("includeOnlyActions:")) {
				commentedLines.push(
					"# Only pin these actions (if specified, excludes all others)",
				);
			} else if (line.startsWith("maxConcurrency:")) {
				commentedLines.push("# Maximum concurrent API requests");
			}
		}

		// Add header comment
		const header = [
			"# Pinsha Configuration File",
			"# https://github.com/your-org/pinsha",
			"",
			"# This file configures the Pinsha CLI tool for pinning GitHub Actions",
			"# All options can be overridden via command-line flags",
			"",
			"# To use a GitHub token, you can either:",
			"# 1. Set the GITHUB_TOKEN environment variable",
			"# 2. Add github" +
				"Token field to this config (not recommended for public repos)",
			"",
			...commentedLines,
		];

		return header.join("\n") + "\n";
	}

	private generateJsonConfig(config: ConfigOptions): string {
		// Create config with comments as a schema-like structure
		const configWithSchema = {
			$schema: "https://json.schemastore.org/pinsha.json",
			$comment:
				"Pinsha configuration file. All options can be overridden via CLI flags.",
			...config,
		};

		return JSON.stringify(configWithSchema, null, 2) + "\n";
	}

	async execute(): Promise<InitCommandResult> {
		const result: InitCommandResult = {
			success: false,
			warnings: [],
			data: {
				configPath: "",
				format: this.options.format,
			},
		};

		try {
			const configPath = this.getConfigPath();
			result.data.configPath = configPath;

			// Check if file exists
			const exists = await fileExists(configPath);

			if (exists && !this.options.force) {
				result.error = `Configuration file ${configPath} already exists. Use --force to overwrite.`;
				this.logger.error(result.error);
				result.exitCode = exitManager.setExitCode({
					command: "init",
					error: result.error,
				});
				return result;
			}

			// Backup existing file if forcing
			if (exists && this.options.force) {
				const backupPath = await backupFile(configPath);
				if (backupPath) {
					this.logger.info(`Backed up existing config to ${backupPath}`);
					result.warnings.push(`Existing config backed up to ${backupPath}`);
				}
			}

			// Generate config content
			const config = this.createDefaultConfig();
			let content: string;

			if (this.options.format === "yaml") {
				content = this.generateYamlConfig(config);
			} else {
				content = this.generateJsonConfig(config);
			}

			// Write config file
			await fs.writeFile(configPath, content, "utf-8");

			// Success output
			console.log(chalk.green(`✓ Created ${configPath} configuration file`));
			console.log(chalk.gray("\nNext steps:"));
			console.log(
				chalk.gray("  1. Set GITHUB_TOKEN environment variable for API access"),
			);
			console.log(chalk.gray("  2. Customize the configuration as needed"));
			console.log(
				chalk.gray('  3. Run "pinsha scan" to analyze your workflows'),
			);
			console.log(chalk.gray('  4. Run "pinsha pin" to pin unpinned actions'));
			console.log(
				chalk.gray(
					'  5. Run "pinsha validate" to verify all actions are properly pinned',
				),
			);

			result.success = true;
		} catch (error) {
			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(`Failed to create configuration: ${result.error}`);
			result.exitCode = exitManager.setExitCode({
				command: "init",
				error: result.error,
			});
		}

		return result;
	}
}

export async function initCommand(options: InitOptions): Promise<void> {
	const command = new InitCommand(options);
	await command.execute();
}

```

---

## src/commands/pin.ts

```typescript
import * as fs from "node:fs/promises";
import chalk from "chalk";
import ora, { type Ora } from "ora";
import { ActionPinner } from "../core/pinner.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { ResolverMetrics } from "../resolvers/resolver-interface.js";
import type { CLIOptions, GitHubAction, PinResult } from "../types/index.js";
import type { PinCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { writeFileIfChanged } from "../utils/file-utils.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";
import { sanitizeError } from "../utils/sanitize.js";

export class PinCommand {
	private logger: Logger;
	private pinner: ActionPinner;
	// Resolver metrics will be populated via callback
	private resolverMetrics?: ResolverMetrics;

	constructor(
		private options: CLIOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ??
			new ConsoleLogger(options.verbose, process.env.NO_COLOR === "true");
		this.options = mergeOptions(options, {}, getEnvOptions());
		const pinnerOptions: any = {
			maxConcurrency: this.options.maxConcurrency ?? 5,
			useGitResolverFirst: this.options.useGitResolverFirst ?? true, // Use git resolver by default to avoid rate limits!
			logger: this.logger,
		};

		// Only add optional properties if they are defined
		if (this.options.gitProtocol !== undefined) {
			pinnerOptions.protocol = this.options.gitProtocol;
		}
		if (this.options.sshKeyPath !== undefined) {
			pinnerOptions.sshKeyPath = this.options.sshKeyPath;
		}
		if (this.options.knownHostsPath !== undefined) {
			pinnerOptions.knownHostsPath = this.options.knownHostsPath;
		}
		if (this.options.includePRRefs !== undefined) {
			pinnerOptions.includePRRefs = this.options.includePRRefs;
		}
		if (this.options.unsafeAllowInsecureSSL !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSL =
				this.options.unsafeAllowInsecureSSL;
		}
		if (this.options.unsafeAllowInsecureSSH !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSH =
				this.options.unsafeAllowInsecureSSH;
		}

		// Add filter options
		if (this.options.excludeActions?.length) {
			pinnerOptions.excludeActions = this.options.excludeActions;
		}
		if (this.options.includeOnlyActions?.length) {
			pinnerOptions.includeOnlyActions = this.options.includeOnlyActions;
		}

		// Add metrics callback to track resolver performance
		pinnerOptions.metricsCallback = (metrics: ResolverMetrics) => {
			this.resolverMetrics = metrics;
			if (this.options.verbose) {
				this.logger.debug(
					`Resolver metrics - Cache hits: ${metrics.cacheHits}, Misses: ${metrics.cacheMisses}, Failures: ${metrics.failures}`,
				);
			}
		};

		this.pinner = new ActionPinner(this.options.githubToken, pinnerOptions);

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Pin command initialized with options",
			this.options,
		);
	}

	private generateDryRunDiff(
		file: string,
		actions: Array<{ action: GitHubAction; sha: string }>,
	): Array<string> {
		const lines: Array<string> = [`File: ${file}`];

		for (const { action, sha } of actions) {
			const before = action.uses;
			const after = action.subpath
				? `${action.owner}/${action.repo}/${action.subpath}@${sha}`
				: `${action.owner}/${action.repo}@${sha}`;

			lines.push(`  Line ${action.line}: ${before} → ${after}`);
		}

		return lines;
	}

	private async processWorkflowFile(result: {
		file: string;
		actions: Array<GitHubAction>;
	}): Promise<PinResult> {
		try {
			const fileContent = await fs.readFile(result.file, "utf-8");

			// Use the pinner's pinActions method which properly handles multiple instances
			const pinResult = await this.pinner.pinActions(
				fileContent,
				result.actions,
				this.options.dryRun ?? false,
				result.file,
			);

			// Write file if not dry run and content changed
			if (
				!this.options.dryRun &&
				pinResult.updatedContent !== pinResult.originalContent
			) {
				const changed = await writeFileIfChanged(
					result.file,
					pinResult.updatedContent,
				);
				if (!changed && pinResult.actionsPinned.length > 0) {
					this.logger.debug(
						`No changes written to ${result.file} (content unchanged)`,
					);
				}
			}

			return pinResult;
		} catch (error) {
			return {
				file: result.file,
				originalContent: "",
				updatedContent: "",
				actionsPinned: [],
				actionsSkipped: [],
				actionsFailed: [],
				success: false,
				error: sanitizeError(error),
			};
		}
	}

	async execute(): Promise<PinCommandResult> {
		let spinner: Ora | undefined;
		const result: PinCommandResult = {
			success: false,
			warnings: [],
			data: {
				attempted: 0,
				pinned: 0,
				skipped: 0,
				failed: 0,
				details: [],
			},
		};

		try {
			if (!this.options.dryRun) {
				spinner = ora("Scanning workflows...").start();
			} else {
				this.logger.info("[DRY RUN] Scanning workflows...");
			}

			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
			);

			const scanResults = await scanner.scanWorkflows();
			const unpinnedWorkflows = scanResults.filter((r) => r.unpinnedCount > 0);

			if (unpinnedWorkflows.length === 0) {
				if (spinner?.isSpinning) {
					spinner.succeed("All actions are already pinned!");
				} else {
					this.logger.success("All actions are already pinned!");
				}
				result.success = true;
				return result;
			}

			const totalUnpinned = unpinnedWorkflows.reduce(
				(sum, r) => sum + r.unpinnedCount,
				0,
			);

			if (spinner) {
				spinner.text = `Found ${totalUnpinned} unpinned action(s) in ${unpinnedWorkflows.length} file(s)`;
			} else {
				this.logger.info(
					`Found ${totalUnpinned} unpinned action(s) in ${unpinnedWorkflows.length} file(s)`,
				);
			}

			// Process each workflow file
			let filesProcessed = 0;
			const totalFiles = unpinnedWorkflows.length;
			
			for (const scanResult of unpinnedWorkflows) {
				filesProcessed++;
				if (spinner) {
					const actionsCount = scanResult.actions.length;
					spinner.text = `Processing file ${filesProcessed}/${totalFiles}: ${scanResult.file} (${actionsCount} actions)...`;
				}

				const pinResult = await this.processWorkflowFile(scanResult);

				// Track results
				result.data.attempted += scanResult.actions.length;
				result.data.pinned += pinResult.actionsPinned.length;
				result.data.skipped += pinResult.actionsSkipped.length;
				result.data.failed += pinResult.actionsFailed.length;

				// Add details
				for (const action of pinResult.actionsPinned) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "pinned",
						sha: action.sha,
					});
				}

				for (const { action, reason } of pinResult.actionsSkipped) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "skipped",
						reason,
					});
				}

				for (const { action, error } of pinResult.actionsFailed) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "failed",
						reason: error,
					});
				}

				// Show progress in verbose mode or dry run
				if (this.options.dryRun && pinResult.actionsPinned.length > 0) {
					const diff = this.generateDryRunDiff(
						scanResult.file,
						pinResult.actionsPinned.map((a) => ({
							action: { ...a, uses: a.uses },
							sha: a.sha,
						})),
					);
					console.log(chalk.yellow("\n[DRY RUN] Would apply:"));
					diff.forEach((line) => {
						console.log(chalk.gray(line));
					});
				} else if (this.options.verbose && pinResult.actionsPinned.length > 0) {
					console.log(chalk.green(`\n✓ Pinned in ${scanResult.file}:`));
					for (const action of pinResult.actionsPinned) {
						console.log(chalk.gray(`  - ${action.uses} → ${action.sha}`));
					}
				}

				if (!pinResult.success && pinResult.error) {
					this.logger.error(
						`Failed to process ${scanResult.file}: ${pinResult.error}`,
					);
				}
			}

			if (spinner?.isSpinning) {
				spinner.succeed("Pinning completed");
			}

			// Summary output
			if (this.options.dryRun) {
				console.log(
					chalk.yellow(`\n[DRY RUN] Would pin ${result.data.pinned} action(s)`),
				);
				if (result.data.skipped > 0) {
					console.log(chalk.gray(`Skipped ${result.data.skipped} action(s)`));
				}
				if (result.data.failed > 0) {
					console.log(
						chalk.red(`Failed to resolve ${result.data.failed} action(s)`),
					);
				}
			} else {
				console.log(
					chalk.green(
						`\n✓ Successfully pinned ${result.data.pinned} action(s)`,
					),
				);
				if (result.data.skipped > 0) {
					console.log(chalk.gray(`Skipped ${result.data.skipped} action(s)`));
				}
				if (result.data.failed > 0) {
					console.log(
						chalk.red(`✗ Failed to pin ${result.data.failed} action(s)`),
					);
					result.warnings.push(
						`Failed to pin ${result.data.failed} action(s). Check verbose output for details.`,
					);
				}
			}

			// Show resolver metrics if verbose mode
			if (this.options.verbose && this.resolverMetrics) {
				const metrics = this.resolverMetrics;
				const hitRate =
					metrics.totalRequests > 0
						? ((metrics.cacheHits / metrics.totalRequests) * 100).toFixed(1)
						: "0.0";
				console.log(chalk.gray(`\nResolver performance:`));
				console.log(chalk.gray(`  Cache hit rate: ${hitRate}%`));
				console.log(
					chalk.gray(
						`  Average latency: ${metrics.averageLatencyMs.toFixed(0)}ms`,
					),
				);
				if (metrics.failures > 0) {
					console.log(chalk.gray(`  Negative cache hits: ${metrics.failures}`));
				}
			}

			// Use ExitManager for consistent exit codes
			const exitCode = exitManager.setExitCode({
				command: "pin",
				failedCount: result.data.failed,
				pinnedCount: result.data.pinned,
				strictMode: this.options.strictMode ?? false,
			});

			result.exitCode = exitCode;

			if (exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = result.data.failed === 0;
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Pin operation failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(sanitizeError(result.error));

			const exitCode = exitManager.setExitCode({
				command: "pin",
				error: result.error,
			});
			result.exitCode = exitCode;
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
			// No longer using resolution cache directly
		}

		return result;
	}
}

export async function pinCommand(options: CLIOptions): Promise<void> {
	const command = new PinCommand(options);
	await command.execute();
}

```

---

## src/commands/scan.ts

```typescript
import * as fs from "node:fs/promises";
import ora, { type Ora } from "ora";
import { WorkflowScanner, type ScannerOptions } from "../core/scanner.js";
import { ConsoleReporter } from "../reporters/console-reporter.js";
import { JsonReporter } from "../reporters/json-reporter.js";
import { MarkdownReporter } from "../reporters/markdown-reporter.js";
import type { CLIOptions, ScanReport } from "../types";
import type { ScanCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { ensureDirFor } from "../utils/file-utils.js";
import { isValidFormat, normalizeOutputFormat } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";
import { getPackageVersion } from "../utils/version.js";

interface Reporter {
	generate(report: ScanReport): string;
}

export class ScanCommand {
	private logger: Logger;

	constructor(
		private options: CLIOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ??
			new ConsoleLogger(options.verbose, process.env.NO_COLOR === "true");
		this.options = mergeOptions(options, {}, getEnvOptions());

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Scan command initialized with options",
			this.options,
		);
	}

	private async createReporter(format?: CLIOptions["outputFormat"]): Promise<Reporter> {
		if (format && !isValidFormat(format)) {
			this.logger.warn(
				`Invalid output format '${format}'. Using 'console' instead.`,
			);
		}

		const normalizedFormat = normalizeOutputFormat(format);
		const version = await getPackageVersion();

		switch (normalizedFormat) {
			case "json":
				return new JsonReporter({ version });
			case "markdown":
				return new MarkdownReporter();
			case "console":
			default:
				return new ConsoleReporter();
		}
	}

	private calculateSecurityScore(report: ScanReport): number {
		const { totalActions, totalUnpinned } = report;
		if (totalActions === 0) return 100;

		const unpinnedPenalty = totalUnpinned * 2;
		const penaltyRatio = unpinnedPenalty / totalActions;

		return Math.max(0, Math.round(100 - Math.min(100, penaltyRatio * 10)));
	}

	private generateRecommendations(report: ScanReport): Array<string> {
		const recommendations: Array<string> = [];

		if (report.totalActions === 0) {
			recommendations.push(
				"No actions detected. Verify your workflows path or check if workflows exist.",
			);
		} else {
			if (report.totalUnpinned > 0) {
				recommendations.push(
					`Pin ${report.totalUnpinned} unpinned action(s) to commit SHAs using 'pinsha pin'.`,
				);
			}

			if (report.totalPinned === report.totalActions) {
				recommendations.push(
					"All actions are properly pinned and secure. Keep monitoring for updates.",
				);
			}
		}

		return recommendations;
	}

	async execute(): Promise<ScanCommandResult> {
		let spinner: Ora | undefined;
		const result: ScanCommandResult = {
			success: false,
			warnings: [],
			data: {
				totalFiles: 0,
				totalActions: 0,
				totalUnpinned: 0,
				totalPinned: 0,
				totalVulnerable: 0,
				securityScore: 100,
			},
		};

		try {
			if (!this.options.outputFile) {
				spinner = ora("Scanning workflows...").start();
			} else {
				this.logger.info("Scanning workflows...");
			}

			const scannerOptions: ScannerOptions = {};
			if (this.options.excludeActions) {
				scannerOptions.excludeActions = this.options.excludeActions;
			}
			if (this.options.includeOnlyActions) {
				scannerOptions.includeOnlyActions = this.options.includeOnlyActions;
			}
			
			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
				scannerOptions
			);

			const results = await scanner.scanWorkflows();

			if (results.length === 0) {
				if (spinner?.isSpinning) {
					spinner.warn("No workflow files found.");
				} else {
					this.logger.warn("No workflow files found.");
				}
				result.warnings.push("No workflow files found to scan.");
			}

			// Calculate totals
			for (const r of results) {
				result.data.totalFiles++;
				result.data.totalActions += r.actions.length;
				result.data.totalUnpinned += r.unpinnedCount ?? 0;
				result.data.totalPinned += r.pinnedCount ?? 0;
			}

			const report: ScanReport = {
				timestamp: new Date().toISOString(),
				totalFiles: result.data.totalFiles,
				totalActions: result.data.totalActions,
				totalUnpinned: result.data.totalUnpinned,
				totalPinned: result.data.totalPinned,
				results,
				summary: {
					securityScore: 0,
					recommendations: [],
				},
			};

			report.summary.securityScore = this.calculateSecurityScore(report);
			report.summary.recommendations = this.generateRecommendations(report);
			result.data.securityScore = report.summary.securityScore;

			if (spinner?.isSpinning) {
				spinner.succeed("Scan completed");
			} else if (!this.options.outputFile) {
				this.logger.success("Scan completed");
			}

			// Generate and output report
			const reporter = await this.createReporter(this.options.outputFormat);
			const output = reporter.generate(report);

			if (this.options.outputFile) {
				await ensureDirFor(this.options.outputFile);
				await fs.writeFile(this.options.outputFile, output, "utf-8");
				this.logger.success(`Report saved to ${this.options.outputFile}`);
			} else {
				console.log(output);
			}

			// Use ExitManager for consistent exit codes
			const exitCode = exitManager.setExitCode({
				command: "scan",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: report.totalUnpinned,
			});

			result.exitCode = exitCode;

			if (exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = true;
			result.warnings.push(...report.summary.recommendations);
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Scan failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			if (this.logger && typeof this.logger.error === "function") {
				this.logger.error(result.error);
			} else {
				console.error(`✗ ${result.error}`);
			}

			const exitCode = exitManager.setExitCode({
				command: "scan",
				error: result.error,
			});
			result.exitCode = exitCode;
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
		}

		return result;
	}
}

export async function scanCommand(options: CLIOptions): Promise<void> {
	const command = new ScanCommand(options);
	await command.execute();
}

```

---

## src/commands/validate.ts

```typescript
import chalk from "chalk";
import ora, { type Ora } from "ora";
import { ActionPinner } from "../core/pinner.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { CLIOptions, GitHubAction } from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { mapLimit } from "../utils/concurrency.js";
import { exitManager } from "../utils/exit-manager.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";

export class ValidateCommand {
	private logger: Logger;
	private pinner: ActionPinner;

	constructor(
		private options: CLIOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ??
			new ConsoleLogger(options.verbose, process.env.NO_COLOR === "true");
		this.options = mergeOptions(options, {}, getEnvOptions());
		const pinnerOptions: any = {
			maxConcurrency: this.options.maxConcurrency ?? 5,
			useGitResolverFirst: this.options.useGitResolverFirst ?? true,
			logger: this.logger,
		};

		// Only add optional properties if they are defined
		if (this.options.gitProtocol !== undefined) {
			pinnerOptions.protocol = this.options.gitProtocol;
		}
		if (this.options.sshKeyPath !== undefined) {
			pinnerOptions.sshKeyPath = this.options.sshKeyPath;
		}
		if (this.options.knownHostsPath !== undefined) {
			pinnerOptions.knownHostsPath = this.options.knownHostsPath;
		}
		if (this.options.includePRRefs !== undefined) {
			pinnerOptions.includePRRefs = this.options.includePRRefs;
		}
		if (this.options.unsafeAllowInsecureSSL !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSL =
				this.options.unsafeAllowInsecureSSL;
		}
		if (this.options.unsafeAllowInsecureSSH !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSH =
				this.options.unsafeAllowInsecureSSH;
		}

		this.pinner = new ActionPinner(this.options.githubToken, pinnerOptions);

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Validate command initialized with options",
			this.options,
		);
	}

	private isPinned(action: GitHubAction): boolean {
		// SHA means pinned (40-char hex string)
		return !!(action.sha && /^[a-f0-9]{40}$/i.test(action.sha));
	}

	private formatActionReference(action: GitHubAction): string {
		return `${action.owner}/${action.repo}@${action.ref || action.version || action.sha || "unknown"}`;
	}

	async execute(): Promise<ValidateCommandResult> {
		let spinner: Ora | undefined;
		const result: ValidateCommandResult = {
			success: false,
			warnings: [],
			data: {
				valid: 0,
				unpinned: 0,
				invalid: 0,
				offenders: [],
			},
		};

		try {
			spinner = ora("Validating workflows...").start();

			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
			);

			const scanResults = await scanner.scanWorkflows();

			if (scanResults.length === 0) {
				if (spinner?.isSpinning) {
					spinner.succeed("No workflow files found.");
				} else {
					this.logger.info("No workflow files found.");
				}
				result.success = true;
				return result;
			}

			const maxConcurrency = this.options.maxConcurrency ?? 5;
			let processedCount = 0;
			const totalActions = scanResults.reduce(
				(sum, r) => sum + r.actions.length,
				0,
			);

			for (const scanResult of scanResults) {
				if (scanResult.actions.length === 0) continue;

				// Process actions with concurrency control
				await mapLimit(scanResult.actions, maxConcurrency, async (action) => {
					if (!action) return;

					processedCount++;

					if (spinner) {
						spinner.text = `Validating action ${processedCount}/${totalActions}: ${action.uses}`;
					}

					if (!this.isPinned(action)) {
						// Not pinned (using tag or branch)
						result.data.unpinned++;
						result.data.offenders.push({
							file: scanResult.file,
							action: this.formatActionReference(action),
							issue: "unpinned",
						});

						if (this.options.verbose) {
							this.logger.warn(
								`Unpinned: ${action.uses} in ${scanResult.file}:${action.line}`,
							);
						}
					} else {
						// Pinned with SHA - validate it exists
						const isValid = await this.pinner.validatePinnedAction(action);

						if (isValid) {
							result.data.valid++;
							if (this.options.verbose) {
								this.logger.success(
									`Valid: ${action.uses} in ${scanResult.file}:${action.line}`,
								);
							}
						} else {
							result.data.invalid++;
							result.data.offenders.push({
								file: scanResult.file,
								action: this.formatActionReference(action),
								issue: "invalid",
							});
							this.logger.error(
								`Invalid SHA: ${action.uses} in ${scanResult.file}:${action.line}`,
							);
						}
					}
				});
			}

			if (spinner?.isSpinning) {
				spinner.succeed("Validation completed");
			}

			// Generate summary
			const hasIssues = result.data.unpinned > 0 || result.data.invalid > 0;

			console.log("\n" + chalk.bold("Validation Summary:"));
			console.log(chalk.green(`  ✓ Valid: ${result.data.valid}`));

			if (result.data.unpinned > 0) {
				console.log(chalk.yellow(`  ⚠ Unpinned: ${result.data.unpinned}`));
			}

			if (result.data.invalid > 0) {
				console.log(chalk.red(`  ✗ Invalid: ${result.data.invalid}`));
			}

			// List offenders in non-verbose mode
			if (!this.options.verbose && result.data.offenders.length > 0) {
				console.log("\n" + chalk.bold("Issues found:"));

				// Group by file
				const byFile = new Map<
					string,
					Array<{ action: string; issue: string }>
				>();
				for (const offender of result.data.offenders) {
					if (!byFile.has(offender.file)) {
						byFile.set(offender.file, []);
					}
					byFile.get(offender.file)!.push({
						action: offender.action,
						issue: offender.issue,
					});
				}

				for (const [file, issues] of byFile) {
					console.log(chalk.gray(`\n  ${file}:`));
					for (const { action, issue } of issues) {
						const icon = issue === "unpinned" ? "⚠" : "✗";
						const color = issue === "unpinned" ? chalk.yellow : chalk.red;
						console.log(color(`    ${icon} ${action} (${issue})`));
					}
				}
			}

			if (hasIssues) {
				console.log(
					"\n" + chalk.yellow('💡 Run "pinsha pin" to fix unpinned actions'),
				);
			} else {
				console.log(
					"\n" + chalk.green("🎉 All actions are properly pinned and valid!"),
				);
			}

			// Use ExitManager for consistent exit codes
			result.exitCode = exitManager.setExitCode({
				command: "validate",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: result.data.unpinned,
				vulnerableCount: result.data.invalid, // Treat invalid SHAs as vulnerable
			});

			if (result.exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${result.exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = !hasIssues || !this.options.strictMode;
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Validation failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(result.error);

			result.exitCode = exitManager.setExitCode({
				command: "validate",
				error: result.error,
			});
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
		}

		return result;
	}
}

export async function validateCommand(options: CLIOptions): Promise<void> {
	const command = new ValidateCommand(options);
	await command.execute();
}

```

---

## src/config/config-loader.ts

```typescript
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { ConfigOptions } from "../types/index.js";

const ConfigSchema = z
	.object({
		workflowsPath: z.string().optional(),
		githubToken: z.string().optional(),
		excludeActions: z.array(z.string()).optional(),
		includeOnlyActions: z.array(z.string()).optional(),
		outputFormat: z.enum(["json", "markdown", "console", "html"]).optional(),
		outputFile: z.string().optional(),
		dryRun: z.boolean().optional(),
		verbose: z.boolean().optional(),
		ignoreFiles: z.array(z.string()).optional(),
		autoFix: z.boolean().optional(),
		validateOnly: z.boolean().optional(),
		strictMode: z.boolean().optional(),
		maxConcurrency: z.number().optional(),
		// Git resolver options
		gitProtocol: z.enum(["https", "ssh"]).optional(),
		sshKeyPath: z.string().optional(),
		knownHostsPath: z.string().optional(),
		includePRRefs: z.boolean().optional(),
		unsafeAllowInsecureSSL: z.boolean().optional(),
		unsafeAllowInsecureSSH: z.boolean().optional(),
		useGitResolverFirst: z.boolean().optional(),
	})
	.strict();

export class ConfigLoader {
	private static readonly CONFIG_FILES = [
		".pinsha.yml",
		".pinsha.yaml",
		".pinsha.json",
		"pinsha.config.js",
		"pinsha.config.mjs",
	];

	async loadConfig(configPath?: string): Promise<ConfigOptions> {
		let config: ConfigOptions = {};

		if (configPath) {
			config = await this.loadConfigFile(configPath);
		} else {
			config = await this.findAndLoadConfig();
		}

		// Load environment variables
		const envConfig = this.loadEnvConfig();

		// Merge configs (env vars override file config)
		return { ...config, ...envConfig };
	}

	private async loadConfigFile(configPath: string): Promise<ConfigOptions> {
		try {
			const absolutePath = path.resolve(configPath);
			const ext = path.extname(absolutePath);

			if (ext === ".js" || ext === ".mjs") {
				const module = (await import(absolutePath)) as {
					default?: ConfigOptions;
				};
				return this.validateConfig(module.default ?? {});
			}

			const content = await fs.readFile(absolutePath, "utf-8");

			if (ext === ".json") {
				return this.validateConfig(JSON.parse(content) as ConfigOptions);
			}

			if (ext === ".yml" || ext === ".yaml") {
				return this.validateConfig(parseYaml(content) as ConfigOptions);
			}

			throw new Error(`Unsupported config file format: ${ext}`);
		} catch (error) {
			throw new Error(`Failed to load config file ${configPath}: ${error}`);
		}
	}

	private async findAndLoadConfig(): Promise<ConfigOptions> {
		for (const filename of ConfigLoader.CONFIG_FILES) {
			const filePath = path.resolve(process.cwd(), filename);

			try {
				await fs.access(filePath);
				return await this.loadConfigFile(filePath);
			} catch {
				// File doesn't exist, continue to next
			}
		}

		return {};
	}

	private loadEnvConfig(): ConfigOptions {
		const config: ConfigOptions = {};

		if (process.env.PINSHA_GITHUB_TOKEN) {
			config.githubToken = process.env.PINSHA_GITHUB_TOKEN;
		}

		if (process.env.GITHUB_TOKEN && !config.githubToken) {
			config.githubToken = process.env.GITHUB_TOKEN;
		}

		if (process.env.PINSHA_WORKFLOWS_PATH) {
			config.workflowsPath = process.env.PINSHA_WORKFLOWS_PATH;
		}

		if (process.env.PINSHA_OUTPUT_FORMAT) {
			config.outputFormat =
				(process.env[
					"PINSHA_OUTPUT_FORMAT"
				] as ConfigOptions["outputFormat"]) || "console";
		}

		if (process.env.PINSHA_DRY_RUN) {
			config.dryRun = process.env.PINSHA_DRY_RUN === "true";
		}

		if (process.env.PINSHA_VERBOSE) {
			config.verbose = process.env.PINSHA_VERBOSE === "true";
		}

		if (process.env.PINSHA_STRICT_MODE) {
			config.strictMode = process.env.PINSHA_STRICT_MODE === "true";
		}

		return config;
	}

	private validateConfig(config: unknown): ConfigOptions {
		try {
			const parsed = ConfigSchema.parse(config);
			// Remove undefined values to satisfy exactOptionalPropertyTypes
			const result: any = {};
			for (const key of Object.keys(parsed)) {
				const value = (parsed as any)[key];
				if (value !== undefined) {
					result[key] = value;
				}
			}
			return result as ConfigOptions;
		} catch (error) {
			if (error instanceof z.ZodError) {
				const issues = error.issues
					.map((issue) => {
						const path = issue.path.length > 0 ? issue.path.join(".") : "root";
						let message = issue.message;
						
						// Provide more helpful messages for common issues
						if (issue.code === "invalid_type") {
							const expected = (issue as any).expected || "valid type";
							const received = (issue as any).received || "invalid type";
							message = `Expected ${expected}, but got ${received}`;
						}
						
						return `  - ${path}: ${message}`;
					})
					.join("\n");
				throw new Error(
					`Invalid configuration:\n${issues}\n\n` +
					`Please check your configuration file against the schema.\n` +
					`Run 'pinsha init' to generate a valid configuration template.`
				);
			}
			throw error;
		}
	}

	async saveConfig(
		config: ConfigOptions,
		format: "json" | "yaml" = "yaml",
	): Promise<void> {
		const validated = this.validateConfig(config);
		const filename = format === "json" ? ".pinsha.json" : ".pinsha.yml";
		const filePath = path.resolve(process.cwd(), filename);

		let content: string;
		if (format === "json") {
			content = JSON.stringify(validated, null, 2);
		} else {
			const yaml = await import("yaml");
			content = yaml.stringify(validated);
		}

		await fs.writeFile(filePath, content, "utf-8");
	}
}

```

---

## src/core/pinner.ts

```typescript
import { DocumentRegistry } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import type { ActionRef, ResolutionMap } from "../ast/types.js";
import { applyEdits, PinPlanVisitor } from "../ast/visitor.js";
import {
	Resolver,
	type ResolverMetrics,
	type ResolverOptions,
} from "../resolvers/resolver-interface.js";
import type { GitHubAction, PinnedAction, PinResult } from "../types";
import { filterActions } from "../utils/action-filter.js";
import {
	type GitResolver,
	type GitResolverOptions,
	HybridGitResolver,
} from "../utils/git-resolver.js";
import { getBaseRepo, getResolutionCacheKey, getRepoKey } from "../utils/repo-utils.js";
import { validateGheBaseUrl } from "../utils/url-utils.js";

interface ActionFailure {
	action: string;
	reason: string;
}

interface PinStatistics {
	attempted: number;
	pinned: number;
	skipped: {
		local: number;
		docker: number;
		alreadyPinned: number;
		dynamic: number;
	};
	failed: number;
}

export class ActionPinner {
	private maxConcurrency = 5;
	private gitResolver: GitResolver;
	private resolver: Resolver;
	private registry: DocumentRegistry;
	private irBuilder: IRBuilder;
	private metricsInterval?: NodeJS.Timeout;
	private filterOptions: { excludeActions?: string[]; includeOnlyActions?: string[] };
	private logger?: any;

	constructor(
		githubToken?: string,
		options?: {
			baseUrl?: string;
			maxConcurrency?: number;
			useGitResolverFirst?: boolean;
			logger?: any;
			protocol?: "https" | "ssh";
			sshKeyPath?: string;
			knownHostsPath?: string;
			includePRRefs?: boolean;
			unsafeAllowInsecureSSL?: boolean;
			unsafeAllowInsecureSSH?: boolean;
			metricsCallback?: (metrics: ResolverMetrics) => void;
			excludeActions?: string[];
			includeOnlyActions?: string[];
		},
	) {
		this.maxConcurrency = options?.maxConcurrency ?? this.maxConcurrency;
		this.logger = options?.logger;
		
		// Store filter options
		this.filterOptions = {};
		if (options?.excludeActions) {
			this.filterOptions.excludeActions = options.excludeActions;
		}
		if (options?.includeOnlyActions) {
			this.filterOptions.includeOnlyActions = options.includeOnlyActions;
		}

		// Configure git resolver with ALL available options
		const gitOptions: GitResolverOptions = {
			timeout: 30000,
			maxRetries: 3,
		};

		// Pass through logger
		if (options?.logger) {
			gitOptions.logger = options.logger;
		}

		// Handle baseUrl - validate and normalize
		if (options?.baseUrl) {
			try {
				const validatedUrl = validateGheBaseUrl(options.baseUrl);
				gitOptions.baseUrl = validatedUrl;
				options.logger?.debug(`Using GitHub Enterprise Server: ${validatedUrl}`);
			} catch (error) {
				const errorMsg = error instanceof Error ? error.message : String(error);
				throw new Error(`Invalid GitHub Enterprise Server URL: ${errorMsg}`);
			}
		}

		// Authentication
		if (githubToken) {
			gitOptions.githubToken = githubToken;
		}

		// SSH configuration
		if (options?.protocol) {
			gitOptions.protocol = options.protocol;
		}
		if (options?.sshKeyPath) {
			gitOptions.sshKeyPath = options.sshKeyPath;
		}
		if (options?.knownHostsPath) {
			gitOptions.knownHostsPath = options.knownHostsPath;
		}

		// PR refs support
		if (options?.includePRRefs !== undefined) {
			gitOptions.includePRRefs = options.includePRRefs;
		}

		// Security options (with warnings)
		if (options?.unsafeAllowInsecureSSL) {
			gitOptions.unsafeAllowInsecureSSL = true;
			options.logger?.warn(
				"⚠️  WARNING: SSL certificate verification is disabled!",
			);
		}
		if (options?.unsafeAllowInsecureSSH) {
			gitOptions.unsafeAllowInsecureSSH = true;
			options.logger?.warn("⚠️  WARNING: SSH host key checking is disabled!");
		}

		this.gitResolver = new HybridGitResolver(gitOptions);

		// Initialize unified resolver with all options
		const resolverOptions: ResolverOptions = {
			maxRetries: 3,
			maxConcurrency: this.maxConcurrency,
			positiveTTL: 5 * 60 * 1000, // 5 minutes for successful resolutions
			negativeTTL: 30 * 1000, // 30 seconds for failed resolutions
		};
		
		// Only add optional properties if they are defined
		if (githubToken) {
			resolverOptions.githubToken = githubToken;
		}
		if (options?.baseUrl) {
			resolverOptions.baseUrl = options.baseUrl;
		}
		if (this.gitResolver) {
			resolverOptions.gitResolver = this.gitResolver;
		}
		if (options?.useGitResolverFirst !== undefined) {
			resolverOptions.useGitFirst = options.useGitResolverFirst;
		}
		if (options?.logger) {
			resolverOptions.logger = options.logger;
		}

		this.resolver = new Resolver(resolverOptions);

		// Set up metrics callback if provided
		if (options?.metricsCallback) {
			// Periodically emit metrics with cleanup support
			this.metricsInterval = setInterval(() => {
				options.metricsCallback!(this.resolver.getMetrics());
			}, 5000);
		}

		// Initialize AST components
		this.registry = new DocumentRegistry();
		this.irBuilder = new IRBuilder();
	}

	async pinActions(
		fileContent: string,
		_actions: Array<GitHubAction>,
		dryRun = false,
		filePath = "",
	): Promise<
		PinResult & {
			failures?: Array<ActionFailure>;
			statistics?: PinStatistics;
			partialSuccess?: boolean;
		}
	> {
		// Use AST-based pinning
		return this.pinActionsAST(fileContent, filePath, dryRun);
	}

	/**
	 * AST-based pinning implementation
	 */
	async pinActionsAST(
		fileContent: string,
		filePath: string,
		dryRun = false,
	): Promise<
		PinResult & {
			failures?: Array<ActionFailure>;
			statistics?: PinStatistics;
			partialSuccess?: boolean;
		}
	> {
		// Parse the file using AST
		const cached = this.registry.load(filePath, fileContent);
		const { actions: actionRefs, errors } = this.irBuilder.build(cached);

		if (errors.length > 0) {
			return {
				file: filePath,
				originalContent: fileContent,
				updatedContent: fileContent,
				actionsPinned: [],
				actionsSkipped: [],
				actionsFailed: [],
				success: false,
				error: `Parse errors: ${errors.join(", ")}`,
			};
		}

		// Apply filters to actions
		const filteredActions = filterActions(actionRefs, this.filterOptions);
		
		// Build resolutions for filtered actions that need pinning
		const resolutions = await this.buildResolutions(filteredActions);

		// Create pin plan using visitor with filtered actions
		const visitor = new PinPlanVisitor({
			filePath,
			content: fileContent,
			eol: cached.eol,
			resolutions,
		});
		const plan = visitor.visit(filteredActions);

		// Apply edits if not dry run
		let updatedContent = fileContent;
		if (!dryRun && plan.statistics.planned > 0) {
			updatedContent = applyEdits(fileContent, plan.editPlanner);
		}

		// Convert results to match existing interface
		const pinnedActions: PinnedAction[] = plan.pinned.map((action) => ({
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			ref: action.ref || "",
			version: action.version || "",
			sha: action.sha || "",
			originalVersion: action.version || action.ref || "",
			line: action.line || 1,
			column: action.column || 1,
			raw: action.uses,
			kind: action.kind as any,
			refType: "sha" as const,
		}));

		const statistics: PinStatistics = {
			attempted: plan.statistics.attempted,
			pinned: plan.statistics.planned,
			skipped: {
				local: 0,
				docker: 0,
				alreadyPinned: 0,
				dynamic: 0,
			},
			failed: plan.statistics.failed,
		};

		// Count skip reasons
		for (const { reason } of plan.skipped) {
			switch (reason) {
				case "local":
					statistics.skipped.local++;
					break;
				case "docker":
					statistics.skipped.docker++;
					break;
				case "already-pinned":
					statistics.skipped.alreadyPinned++;
					break;
				case "dynamic":
					statistics.skipped.dynamic++;
					break;
			}
		}

		const success = plan.statistics.failed === 0;
		const partialSuccess =
			plan.statistics.planned > 0 && plan.statistics.failed > 0;

		return {
			file: filePath,
			originalContent: fileContent,
			updatedContent,
			actionsPinned: pinnedActions,
			actionsSkipped: plan.skipped.map((s) => ({
				action: this.convertActionRefToGitHubAction(s.action),
				reason: s.reason as any,
			})),
			actionsFailed: plan.failed.map((f) => ({
				action: this.convertActionRefToGitHubAction(f.action),
				error: f.error,
			})),
			success,
			statistics,
			partialSuccess,
			...(plan.failed.length > 0 && {
				failures: plan.failed.map((f) => ({
					action: f.action.uses,
					reason: f.error,
				})),
			}),
		};
	}

	/**
	 * Build resolutions map for actions
	 */
	private async buildResolutions(actions: ActionRef[]): Promise<ResolutionMap> {
		const resolutions: ResolutionMap = new Map();
		const toResolve: Array<{ action: ActionRef; key: string }> = [];

		// Collect actions that need resolution
		for (const action of actions) {
			// Skip if already pinned, local, docker, or dynamic
			if (
				(action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) ||
				action.kind === "local" ||
				action.kind === "docker" ||
				action.isDynamic
			) {
				continue;
			}

			const ref = action.version || action.ref || "main";
			const key = getResolutionCacheKey(action.owner, action.repo, ref);

			// Skip if already resolved
			if (!resolutions.has(key)) {
				toResolve.push({ action, key });
			}
		}

		// Group by repository for batch resolution
		const byRepo = new Map<
			string,
			Array<{ action: ActionRef; key: string; ref: string }>
		>();
		for (const { action, key } of toResolve) {
			const repoKey = getRepoKey(action.owner, action.repo);
			const ref = action.version || action.ref || "main";

			if (!byRepo.has(repoKey)) {
				byRepo.set(repoKey, []);
			}
			byRepo.get(repoKey)!.push({ action, key, ref });
		}

		// Resolve in batches
		for (const [repoKey, items] of byRepo) {
			const [owner, repo] = repoKey.split("/");
			const refs = [...new Set(items.map((i) => i.ref))];

			try {
				// Use unified resolver which handles caching and negative TTLs
				const resolved = await this.resolver.resolveBatch(
					owner || "",
					repo || "",
					refs,
				);
				for (const { key, ref } of items) {
					const response = resolved.get(ref);
					if (response) {
						resolutions.set(key, response.sha);
					}
				}
			} catch (error) {
				// Log error but continue with other repos
				const errorMsg = error instanceof Error ? error.message : String(error);
				if (this.logger?.warn) {
					this.logger.warn(`Could not resolve ${repoKey}: ${errorMsg}`);
				} else {
					// Fallback if no logger provided
					console.warn(`⚠️  Could not resolve ${repoKey}: ${errorMsg}`);
				}
			}
		}

		return resolutions;
	}

	/**
	 * Convert ActionRef to GitHubAction for compatibility
	 */
	private convertActionRefToGitHubAction(action: ActionRef): GitHubAction {
		return {
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			ref: action.ref || "",
			version: action.version || "",
			sha: action.sha || "",
			line: action.line || 1,
			column: action.column || 1,
			raw: action.uses,
			kind: action.kind as any,
			refType: action.refType as any,
			isDynamic: action.isDynamic,
			pinnedBy: action.pinnedBy,
		} as GitHubAction;
	}

	/**
	 * Validate if an action is properly pinned to a SHA
	 */
	async validatePinnedAction(action: GitHubAction): Promise<boolean> {
		if (!action.sha) return false;

		// STRICT MODE: Only accept 40-char SHAs
		if (!/^[a-f0-9]{40}$/i.test(action.sha)) {
			return false; // Short SHAs are not considered pinned
		}

		// Verify the SHA actually exists in the repository
		try {
			const owner = action.owner;
			const repo = getBaseRepo(action.repo);
			if (!owner || !repo) return false;
			
			// Use the new validateSha method for proper validation
			return await this.resolver.validateSha(owner, repo, action.sha);
		} catch {
			// If we can't verify, assume it's invalid
			return false;
		}
	}

	/**
	 * Resolve an action to its SHA (for test compatibility)
	 */
	async resolveToSha(action: GitHubAction): Promise<string | undefined> {
		// Create a minimal ActionRef from GitHubAction
		const actionRef: ActionRef = {
			uses: action.uses,
			owner: action.owner,
			repo: action.repo,
			...(action.ref && { ref: action.ref }),
			...(action.version && { version: action.version }),
			...(action.sha && { sha: action.sha }),
			kind: action.kind as any,
			refType: action.refType as any,
			...(action.isDynamic && { isDynamic: action.isDynamic }),
			binding: {
				docIndex: 0,
				path: [],
				nodeRange: { start: 0, end: 0 },
				valueRange: { start: 0, end: 0 },
				style: "plain",
				isAlias: false,
				eol: "\n",
			},
		};

		// Use buildResolutions to resolve
		const resolutions = await this.buildResolutions([actionRef]);
		const ref = action.version || action.ref || "main";
		const key = getResolutionCacheKey(action.owner, action.repo, ref);
		return resolutions.get(key);
	}

	/**
	 * Get full SHA from short SHA (not supported without API)
	 */
	async getFullSha(
		_owner: string,
		_repo: string,
		_shortSha: string,
	): Promise<string | null> {
		// Short SHAs cannot be expanded without API access
		return null;
	}

	/**
	 * Clean up resources
	 */
	destroy(): void {
		// Clean up metrics interval to prevent memory leak
		if (this.metricsInterval) {
			clearInterval(this.metricsInterval);
			delete this.metricsInterval;
		}
		
		// Clean up registry cache
		this.registry.clear();
		
		// Clean up resolver caches
		if (this.resolver && typeof this.resolver.clearCaches === "function") {
			this.resolver.clearCaches();
		}
		
		// Clean up git resolver if it has a destroy method
		if (
			"destroy" in this.gitResolver &&
			typeof this.gitResolver.destroy === "function"
		) {
			this.gitResolver.destroy();
		}
	}
}

```

---

## src/core/scanner.ts

```typescript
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

```

---

## src/reporters/base-reporter.ts

```typescript
import type { ScanReport } from "../types/index.js";
import {
	formatTimestamp,
	getMetrics,
	type ReportMetrics,
} from "../utils/report-metrics.js";

export abstract class BaseReporter {
	abstract generate(report: ScanReport): string;

	protected getReportMetrics(report: ScanReport): ReportMetrics {
		// Check if it's a ScanReport (has 'results' property)
		if ("results" in report) {
			// ScanReport already has summary with securityScore and recommendations
			return {
				securityScore: report.summary.securityScore,
				recommendations: report.summary.recommendations,
			};
		}

		// It's a PinshaReport
		return getMetrics(report);
	}

	protected formatTimestamp(timestamp: string | Date): string {
		return formatTimestamp(timestamp);
	}
}

```

---

## src/reporters/console-reporter.ts

```typescript
import chalk from "chalk";
import stripAnsi from "strip-ansi";
import { table } from "table";
import type { ScanReport, ScanResult } from "../types/index.js";
import { BaseReporter } from "./base-reporter.js";

export class ConsoleReporter extends BaseReporter {
	private readonly noColor: boolean;

	constructor(options: { noColor?: boolean } = {}) {
		super();
		this.noColor = options.noColor || !process.stdout.isTTY;

		if (this.noColor) {
			chalk.level = 0;
		}
	}

	generate(report: ScanReport): string {
		const output: Array<string> = [];
		const metrics = this.getReportMetrics(report);

		output.push(this.generateHeader());
		output.push(this.generateSummary(report, metrics.securityScore));
		output.push(this.generateDetails(report));
		output.push(this.generateFooter(metrics.recommendations));

		return output.filter(Boolean).join("\n");
	}

	private generateHeader(): string {
		const header = chalk.bold.cyan("\n🔒 Pinsha Security Scan Report\n");
		const timestamp = chalk.gray(
			`Generated: ${this.formatTimestamp(new Date())}\n`,
		);
		return header + timestamp;
	}

	private generateSummary(report: ScanReport, score: number): string {
		const scoreColor =
			score >= 80 ? chalk.green : score >= 60 ? chalk.yellow : chalk.red;

		const summaryTitle = chalk.bold("\n📊 Summary\n");

		const summaryData = [
			["Metric", "Value"],
			["Security Score", scoreColor.bold(`${score}/100`)],
			["Total Workflows", report.totalFiles.toString()],
			["Total Actions", report.totalActions.toString()],
			[
				"Pinned Actions",
				report.totalPinned > 0
					? chalk.green(report.totalPinned.toString())
					: "0",
			],
			[
				"Unpinned Actions",
				report.totalUnpinned > 0
					? chalk.yellow(report.totalUnpinned.toString())
					: "0",
			],
		];

		const tableOutput = table(summaryData, {
			columns: {
				0: { width: 20 },
				1: { width: 15, alignment: "right" },
			},
		});

		return summaryTitle + tableOutput;
	}

	private generateDetails(report: ScanReport): string {
		if (!report.results || report.results.length === 0) {
			return chalk.yellow("\nNo workflow files found.\n");
		}

		const output: Array<string> = [chalk.bold("\n📁 Workflow Details:\n")];

		for (const result of report.results) {
			output.push(this.generateWorkflowDetails(result));
		}

		return output.join("\n");
	}

	private generateWorkflowDetails(result: ScanResult): string {
		const output: Array<string> = [];
		const hasIssues = result.unpinnedCount > 0;

		const status = hasIssues ? chalk.yellow("⚠") : chalk.green("✓");

		output.push(`${status} ${chalk.bold(result.file)}`);

		if (result.actions.length === 0) {
			output.push(chalk.gray("  No actions found"));
			return output.join("\n");
		}

		for (const action of result.actions) {
			const isPinned = !!action.sha;
			const statusIcon = isPinned ? chalk.green("✓") : chalk.yellow("⚠");
			const statusText = isPinned
				? chalk.green("Pinned")
				: chalk.yellow("Unpinned");

			// Show full action name
			output.push(`  ${action.uses}`);

			// Show status and vulnerabilities on the next line(s)
			const statusLine = `    ${statusIcon} ${statusText}`;

			output.push(statusLine);

			output.push(""); // Empty line between actions for readability
		}

		return output.join("\n");
	}

	private generateFooter(recommendations: Array<string>): string {
		const output: Array<string> = [chalk.bold("\n💡 Recommendations:\n")];

		for (const recommendation of recommendations) {
			const text = this.noColor ? stripAnsi(recommendation) : recommendation;
			output.push(`  • ${text}`);
		}

		output.push("\n" + chalk.gray("Generated with: pinsha scan"));
		output.push(chalk.gray("For help: pinsha scan --help\n"));

		return output.join("\n");
	}
}

```

---

## src/reporters/json-reporter.ts

```typescript
import type { ScanReport } from "../types/index.js";
import { BaseReporter } from "./base-reporter.js";

export interface JsonReportOutput {
	schemaVersion: string;
	generator: {
		name: string;
		version: string;
	};
	metadata: {
		timestamp: string;
		securityScore?: number;
		recommendations?: Array<string>;
	};
	report: ScanReport;
}

export class JsonReporter extends BaseReporter {
	private readonly compact: boolean;
	private readonly includeMetrics: boolean;
	private readonly version: string;

	constructor(
		options: {
			compact?: boolean;
			includeMetrics?: boolean;
			version?: string;
		} = {},
	) {
		super();
		this.compact = options.compact ?? false;
		this.includeMetrics = options.includeMetrics ?? true;
		this.version = options.version || "1.0.0";
	}

	generate(report: ScanReport): string {
		const metrics = this.includeMetrics ? this.getReportMetrics(report) : null;

		const output: JsonReportOutput = {
			schemaVersion: "1.0.0",
			generator: {
				name: "pinsha",
				version: this.version,
			},
			metadata: {
				timestamp: this.formatTimestamp(report.timestamp),
				securityScore: metrics?.securityScore ?? 0,
				recommendations: metrics?.recommendations ?? [],
			},
			report,
		};

		if (!this.includeMetrics) {
			delete output.metadata.securityScore;
			delete output.metadata.recommendations;
		}

		return this.compact
			? JSON.stringify(output)
			: JSON.stringify(output, null, 2);
	}

	generateSimple(report: ScanReport): string {
		return this.compact
			? JSON.stringify(report)
			: JSON.stringify(report, null, 2);
	}
}

```

---

## src/reporters/markdown-reporter.ts

```typescript
import type { ScanReport, ScanResult } from "../types";
import { escapeMarkdown } from "../utils/report-metrics.js";
import { BaseReporter } from "./base-reporter.js";

export class MarkdownReporter extends BaseReporter {
	private readonly includeToc: boolean;

	constructor(options: { includeToc?: boolean } = {}) {
		super();
		this.includeToc = options.includeToc ?? true;
	}

	generate(report: ScanReport): string {
		const output: Array<string> = [];
		const metrics = this.getReportMetrics(report);
		const workflowFiles = report.results;

		output.push("# 🔒 Pinsha Security Scan Report\n");
		output.push(`> Generated: ${this.formatTimestamp(report.timestamp)}\n`);

		const badge = this.generateScoreBadge(metrics.securityScore);
		output.push(badge + "\n");

		if (this.includeToc && workflowFiles && workflowFiles.length > 3) {
			output.push(this.generateToc(workflowFiles));
		}

		output.push(this.generateSummary(report, metrics.securityScore));
		output.push(this.generateDetails(report));
		output.push(this.generateRecommendations(metrics.recommendations));
		output.push(this.generateLegend());
		output.push(this.generateFooter());

		return output.join("\n");
	}

	private generateScoreBadge(score: number): string {
		let color: string;
		let label: string;

		if (score >= 90) {
			color = "brightgreen";
			label = "excellent";
		} else if (score >= 70) {
			color = "green";
			label = "good";
		} else if (score >= 50) {
			color = "yellow";
			label = "needs improvement";
		} else if (score >= 30) {
			color = "orange";
			label = "poor";
		} else {
			color = "red";
			label = "critical";
		}

		return `![Security Score](https://img.shields.io/badge/Security_Score-${score}%25_${label.replace(" ", "_")}-${color})`;
	}

	private generateToc(workflowFiles: Array<ScanResult>): string {
		const output: Array<string> = ["## 📑 Table of Contents\n"];

		output.push("- [Summary](#-summary)");
		output.push("- [Workflow Details](#-workflow-details)");

		for (const workflow of workflowFiles) {
			const anchor = workflow.file.toLowerCase().replace(/[^a-z0-9]/g, "-");
			const escapedPath = escapeMarkdown(workflow.file);
			output.push(`  - [${escapedPath}](#${anchor})`);
		}

		output.push("- [Recommendations](#-recommendations)\n");

		return output.join("\n");
	}

	private generateSummary(report: ScanReport, score: number): string {
		const output: Array<string> = ["## 📊 Summary\n"];

		output.push(`**Security Score:** ${score}/100\n`);
		output.push("| Metric | Value | Status |");
		output.push("|--------|-------|--------|");
		output.push(`| Total Workflows | ${report.totalFiles} | - |`);
		output.push(`| Total Actions | ${report.totalActions} | - |`);
		output.push(`| Pinned Actions | ${report.totalPinned} | ✅ |`);
		output.push(
			`| Unpinned Actions | ${report.totalUnpinned} | ${report.totalUnpinned > 0 ? "⚠️" : "✅"} |`,
		);

		return output.join("\n") + "\n";
	}

	private generateDetails(report: ScanReport): string {
		const workflowFiles = report.results;

		if (!workflowFiles || workflowFiles.length === 0) {
			return "## 📁 Workflow Details\n\n*No workflow files found.*\n";
		}

		const output: Array<string> = ["## 📁 Workflow Details\n"];

		for (const workflow of workflowFiles) {
			const anchor = workflow.file.toLowerCase().replace(/[^a-z0-9]/g, "-");
			output.push(`<a id="${anchor}"></a>`);
			output.push(this.generateWorkflowDetails(workflow));
		}

		return output.join("\n");
	}

	private generateWorkflowDetails(workflow: ScanResult): string {
		const output: Array<string> = [];
		const hasIssues = workflow.unpinnedCount > 0;
		const status = hasIssues ? "⚠️" : "✅";

		const escapedPath = escapeMarkdown(workflow.file);
		output.push(`### ${status} \`${escapedPath}\`\n`);

		if (workflow.actions.length === 0) {
			output.push("*No actions found in this workflow.*\n");
			return output.join("\n");
		}

		output.push("| Action | Status |");
		output.push("|--------|--------|");

		for (const action of workflow.actions) {
			const isPinned = !!action.sha;
			const statusIcon = isPinned ? "✅ Pinned" : "⚠️ Unpinned";

			const escapedUses = escapeMarkdown(action.uses);

			output.push(`| \`${escapedUses}\` | ${statusIcon} |`);
		}

		return output.join("\n") + "\n";
	}

	private generateRecommendations(recommendations: Array<string>): string {
		const output: Array<string> = ["## 💡 Recommendations\n"];

		for (const recommendation of recommendations) {
			const escaped = escapeMarkdown(recommendation);
			output.push(`- ${escaped}`);
		}

		return output.join("\n") + "\n";
	}

	private generateLegend(): string {
		const output: Array<string> = ["## 📋 Legend\n"];

		output.push("| Icon | Meaning |");
		output.push("|------|---------|");
		output.push("| ✅ | Secure/Pinned |");
		output.push("| ⚠️ | Warning/Unpinned |");
		output.push("| 🔴 | Critical/Vulnerable |");

		return output.join("\n") + "\n";
	}

	private generateFooter(): string {
		const output: Array<string> = ["---\n"];
		output.push(
			"*Generated by [Pinsha](https://github.com/yochaiakoka/pinsha) - Keep your GitHub Actions secure*",
		);

		return output.join("\n");
	}
}

```

---

## src/resolvers/resolver-interface.ts

```typescript
/**
 * Unified Resolver Interface
 * Single boundary for all ref→SHA resolution with deterministic behavior
 */

import { retry } from "@octokit/plugin-retry";
import { throttling } from "@octokit/plugin-throttling";
import { Octokit } from "@octokit/rest";
import { getResolutionKey } from "../utils/action-key.js";
import type { GitResolver } from "../utils/git-resolver.js";
import { sanitizeToken } from "../utils/sanitize";
import { TTLCache } from "../utils/ttl-cache.js";

/**
 * Typed error codes for resolution failures
 */
export enum ResolverErrorCode {
	NOT_FOUND = "NOT_FOUND",
	FORBIDDEN = "FORBIDDEN",
	RATE_LIMITED = "RATE_LIMITED",
	INVALID_REF = "INVALID_REF",
	NETWORK_ERROR = "NETWORK_ERROR",
	TIMEOUT = "TIMEOUT",
	INTERNAL_ERROR = "INTERNAL_ERROR",
}

/**
 * Structured error with actionable hints
 */
export class ResolverError extends Error {
	constructor(
		public code: ResolverErrorCode,
		public override message: string,
		public hint?: string,
		public override cause?: Error,
	) {
		super(message);
		this.name = "ResolverError";
	}

	/**
	 * Generate user-friendly error message with hint
	 */
	toUserMessage(): string {
		const parts = [this.message];
		if (this.hint) {
			parts.push(`Hint: ${this.hint}`);
		}
		return parts.join("\n");
	}

	/**
	 * Safe error for logging (no secrets)
	 */
	toSafeError(): { code: string; message: string; hint?: string } {
		const safeError: { code: string; message: string; hint?: string } = {
			code: this.code,
			message: sanitizeToken(this.message),
		};
		if (this.hint !== undefined) {
			safeError.hint = this.hint;
		}
		return safeError;
	}
}

/**
 * Resolution request
 */
export interface ResolveRequest {
	owner: string;
	repo: string;
	ref: string;
	host?: string; // For GHE support
}

/**
 * Resolution response
 */
export interface ResolveResponse {
	sha: string;
	ref: string;
	owner: string;
	repo: string;
	cached: boolean;
	resolvedBy: "http" | "git" | "cache";
}

/**
 * Resolver options
 */
export interface ResolverOptions {
	githubToken?: string;
	baseUrl?: string; // GHE support
	gitResolver?: GitResolver;
	useGitFirst?: boolean;
	maxRetries?: number;
	maxConcurrency?: number;
	positiveTTL?: number; // Success cache TTL (ms)
	negativeTTL?: number; // Failure cache TTL (ms)
	logger?: ResolverLogger;
}

/**
 * Resolver logger interface
 */
export interface ResolverLogger {
	debug(message: string, context?: Record<string, any>): void;
	info(message: string, context?: Record<string, any>): void;
	warn(message: string, context?: Record<string, any>): void;
	error(message: string, error?: Error): void;
}

/**
 * Resolver metrics
 */
export interface ResolverMetrics {
	totalRequests: number;
	cacheHits: number;
	cacheMisses: number;
	httpResolutions: number;
	gitResolutions: number;
	failures: number;
	rateLimitHits: number;
	averageLatencyMs: number;
}

/**
 * Unified Resolver Implementation
 * Pure, idempotent, no side effects
 */
export class Resolver {
	private octokit?: Octokit;
	private gitResolver: GitResolver | undefined;
	private positiveCache: TTLCache<string, string>;
	private negativeCache: TTLCache<string, boolean>;
	private metrics: ResolverMetrics;
	private logger: ResolverLogger;

	constructor(private options: ResolverOptions = {}) {
		// Initialize Octokit with throttling and retry
		if (options.githubToken) {
			const OctokitWithPlugins = Octokit.plugin(throttling, retry);
			this.octokit = new OctokitWithPlugins({
				auth: options.githubToken,
				baseUrl: options.baseUrl || "https://api.github.com",
				throttle: {
					onRateLimit: (retryAfter, _options, _octokit, retryCount) => {
						this.metrics.rateLimitHits++;
						this.logger.warn(
							`Rate limit hit, retrying after ${retryAfter}s (attempt ${retryCount})`,
						);
						return retryCount < 3;
					},
					onSecondaryRateLimit: (retryAfter, _options, _octokit, retryCount) => {
						this.logger.warn(
							`Secondary rate limit hit, retrying after ${retryAfter}s`,
						);
						return retryCount < 2;
					},
				},
				retry: {
					doNotRetry: ["429"], // Let throttling handle rate limits
					retries: options.maxRetries ?? 3,
				},
			});
		}

		this.gitResolver = options.gitResolver;

		// Initialize caches
		this.positiveCache = new TTLCache<string, string>({
			ttl: options.positiveTTL ?? 5 * 60 * 1000, // 5 minutes
			maxAge: (options.positiveTTL ?? 5 * 60 * 1000) * 2,
			maxSize: 1000,
		});

		this.negativeCache = new TTLCache<string, boolean>({
			ttl: options.negativeTTL ?? 30 * 1000, // 30 seconds
			maxAge: (options.negativeTTL ?? 30 * 1000) * 2,
			maxSize: 500,
		});

		// Initialize metrics
		this.metrics = {
			totalRequests: 0,
			cacheHits: 0,
			cacheMisses: 0,
			httpResolutions: 0,
			gitResolutions: 0,
			failures: 0,
			rateLimitHits: 0,
			averageLatencyMs: 0,
		};

		// Logger with defaults
		this.logger = options.logger ?? {
			debug: () => {},
			info: () => {},
			warn: console.warn.bind(console),
			error: console.error.bind(console),
		};
	}

	/**
	 * Resolve a single ref to SHA
	 * Pure function - no file writes, no side effects
	 */
	async resolve(request: ResolveRequest): Promise<ResolveResponse | null> {
		const startTime = Date.now();
		this.metrics.totalRequests++;

		const { owner, repo, ref, host } = request;
		const key = getResolutionKey(owner, repo, ref, host);

		// Check positive cache
		const cached = this.positiveCache.get(key);
		if (cached !== undefined) {
			this.metrics.cacheHits++;
			this.updateLatency(Date.now() - startTime);
			return {
				sha: cached,
				ref,
				owner,
				repo,
				cached: true,
				resolvedBy: "cache",
			};
		}

		// Check negative cache
		if (this.negativeCache.get(key) !== undefined) {
			this.metrics.cacheHits++;
			this.updateLatency(Date.now() - startTime);
			return null;
		}

		this.metrics.cacheMisses++;

		// Try resolution strategies
		try {
			let sha: string | null = null;
			let resolvedBy: "http" | "git" = "http";

			// Choose strategy order based on options
			if (this.options.useGitFirst && this.gitResolver) {
				sha = await this.resolveViaGit(owner, repo, ref);
				if (sha) {
					resolvedBy = "git";
					this.metrics.gitResolutions++;
				}
			}

			// Try HTTP if git failed or not tried
			if (!sha && this.octokit) {
				sha = await this.resolveViaHttp(owner, repo, ref);
				if (sha) {
					resolvedBy = "http";
					this.metrics.httpResolutions++;
				}
			}

			// Try git as fallback if HTTP failed
			if (!sha && !this.options.useGitFirst && this.gitResolver) {
				sha = await this.resolveViaGit(owner, repo, ref);
				if (sha) {
					resolvedBy = "git";
					this.metrics.gitResolutions++;
				}
			}

			if (sha) {
				// Cache positive result
				this.positiveCache.set(key, sha);
				this.updateLatency(Date.now() - startTime);
				return {
					sha,
					ref,
					owner,
					repo,
					cached: false,
					resolvedBy,
				};
			}

			// Cache negative result
			this.negativeCache.set(key, true);
			this.metrics.failures++;
			this.updateLatency(Date.now() - startTime);
			return null;
		} catch (error) {
			// Cache negative result on error
			this.negativeCache.set(key, true);
			this.metrics.failures++;
			this.updateLatency(Date.now() - startTime);
			throw this.normalizeError(error as Error, owner, repo, ref);
		}
	}

	/**
	 * Batch resolve multiple refs for the same repo
	 */
	async resolveBatch(
		owner: string,
		repo: string,
		refs: string[],
	): Promise<Map<string, ResolveResponse>> {
		const results = new Map<string, ResolveResponse>();
		const uncached: string[] = [];

		// Check caches first
		for (const ref of refs) {
			const key = getResolutionKey(owner, repo, ref);
			const cached = this.positiveCache.get(key);
			if (cached !== undefined) {
				results.set(ref, {
					sha: cached,
					ref,
					owner,
					repo,
					cached: true,
					resolvedBy: "cache",
				});
				this.metrics.cacheHits++;
			} else if (this.negativeCache.get(key) === undefined) {
				uncached.push(ref);
			}
		}

		// Resolve uncached refs
		if (uncached.length > 0) {
			// Use Promise.allSettled for concurrent resolution
			const promises = uncached.map((ref) =>
				this.resolve({ owner, repo, ref }),
			);
			const settled = await Promise.allSettled(promises);

			for (let i = 0; i < uncached.length; i++) {
				const result = settled[i];
				const ref = uncached[i];
				if (result && ref && result.status === "fulfilled" && result.value) {
					results.set(ref, result.value);
				}
			}
		}

		return results;
	}

	/**
	 * Resolve via GitHub API
	 */
	private async resolveViaHttp(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		if (!this.octokit) {
			return null;
		}

		try {
			// Try to get commit
			const { data } = await this.octokit.repos.getCommit({
				owner,
				repo,
				ref,
			});
			return data.sha;
		} catch (error: any) {
			// Try as tag
			if (error.status === 404) {
				try {
					const { data } = await this.octokit.git.getRef({
						owner,
						repo,
						ref: `tags/${ref}`,
					});
					return data.object.sha;
				} catch {
					// Tag not found either
				}
			}
			this.logger.debug(`HTTP resolution failed for ${owner}/${repo}@${ref}`, {
				error: error.message,
			});
			return null;
		}
	}

	/**
	 * Resolve via git ls-remote
	 */
	private async resolveViaGit(
		owner: string,
		repo: string,
		ref: string,
	): Promise<string | null> {
		if (!this.gitResolver) {
			return null;
		}

		try {
			return await this.gitResolver.resolveRef(owner, repo, ref);
		} catch (error) {
			this.logger.debug(`Git resolution failed for ${owner}/${repo}@${ref}`, {
				error: (error as Error).message,
			});
			return null;
		}
	}

	/**
	 * Normalize errors into structured ResolverError
	 */
	private normalizeError(
		error: Error,
		owner: string,
		repo: string,
		ref: string,
	): ResolverError {
		const context = `${owner}/${repo}@${ref}`;

		// GitHub API errors
		if ("status" in error) {
			const status = (error as any).status;
			switch (status) {
				case 404:
					return new ResolverError(
						ResolverErrorCode.NOT_FOUND,
						`Repository or ref not found: ${context}`,
						"Check that the repository exists and the ref is valid",
						error,
					);
				case 403:
					return new ResolverError(
						ResolverErrorCode.FORBIDDEN,
						`Access forbidden: ${context}`,
						"Check your GitHub token permissions",
						error,
					);
				case 429:
					return new ResolverError(
						ResolverErrorCode.RATE_LIMITED,
						`Rate limit exceeded for ${context}`,
						"Wait for rate limit reset or use a different token",
						error,
					);
				default:
					return new ResolverError(
						ResolverErrorCode.NETWORK_ERROR,
						`HTTP error ${status}: ${context}`,
						undefined,
						error,
					);
			}
		}

		// Network errors
		if (
			error.message.includes("ENOTFOUND") ||
			error.message.includes("ECONNREFUSED")
		) {
			return new ResolverError(
				ResolverErrorCode.NETWORK_ERROR,
				`Network error resolving ${context}`,
				"Check your internet connection and GitHub API access",
				error,
			);
		}

		// Timeout
		if (error.message.includes("timeout")) {
			return new ResolverError(
				ResolverErrorCode.TIMEOUT,
				`Timeout resolving ${context}`,
				"The operation took too long. Try again later.",
				error,
			);
		}

		// Default
		return new ResolverError(
			ResolverErrorCode.INTERNAL_ERROR,
			`Failed to resolve ${context}: ${error.message}`,
			undefined,
			error,
		);
	}

	/**
	 * Update average latency metric
	 */
	private updateLatency(latencyMs: number): void {
		const total = this.metrics.totalRequests;
		const current = this.metrics.averageLatencyMs;
		this.metrics.averageLatencyMs = (current * (total - 1) + latencyMs) / total;
	}

	/**
	 * Get current metrics
	 */
	getMetrics(): ResolverMetrics {
		return { ...this.metrics };
	}

	/**
	 * Validate that a SHA exists in the repository
	 * @returns true if SHA exists, false otherwise
	 */
	async validateSha(owner: string, repo: string, sha: string): Promise<boolean> {
		// Only validate full 40-char SHAs
		if (!/^[a-f0-9]{40}$/i.test(sha)) {
			return false;
		}

		const key = `validate:${owner}/${repo}@${sha}`;
		
		// Check cache first
		if (this.positiveCache.get(key) !== undefined) {
			return true;
		}

		try {
			if (this.gitResolver) {
				// Try git first if available
				const result = await this.gitResolver.resolveRef(owner, repo, sha);
				if (result === sha) {
					this.positiveCache.set(key, sha); // Cache using default TTL
					return true;
				}
			}

			if (this.octokit) {
				// Try API
				const { data } = await this.octokit.git.getCommit({
					owner,
					repo,
					commit_sha: sha,
				});
				if (data.sha === sha) {
					this.positiveCache.set(key, sha); // Cache using default TTL
					return true;
				}
			}
		} catch (error) {
			this.logger.debug(`SHA validation failed for ${owner}/${repo}@${sha}`);
		}

		return false;
	}

	/**
	 * Clear all caches
	 */
	clearCaches(): void {
		this.positiveCache.destroy();
		this.negativeCache.destroy();
	}

	/**
	 * Test resolver connectivity
	 */
	async testConnectivity(): Promise<{
		http: boolean;
		git: boolean;
		errors: string[];
	}> {
		const errors: string[] = [];
		let httpOk = false;
		let gitOk = false;

		// Test HTTP
		if (this.octokit) {
			try {
				await this.octokit.repos.get({
					owner: "actions",
					repo: "checkout",
				});
				httpOk = true;
			} catch (error) {
				errors.push(`HTTP test failed: ${(error as Error).message}`);
			}
		}

		// Test Git
		if (this.gitResolver) {
			try {
				await this.gitResolver.resolveRef("actions", "checkout", "main");
				gitOk = true;
			} catch (error) {
				errors.push(`Git test failed: ${(error as Error).message}`);
			}
		}

		return { http: httpOk, git: gitOk, errors };
	}
}

```

---

## src/types/index.ts

```typescript
export interface WorkflowFile {
	path: string;
	content: string;
	name: string;
}

export interface GitHubAction {
	uses: string;
	owner: string;
	ref: string;
	repo: string;
	version: string;
	sha?: string | undefined;
	line: number;
	column: number;
	raw: string;
	subpath?: string;
	kind?:
		| "step"
		| "reusable-workflow"
		| "docker"
		| "local-action"
		| "local-reusable-workflow"
		| "dynamic";
	baseRepo?: string;
	pinnedBy?: "sha" | "digest" | null;
	refType?: "sha" | "digest" | "tag" | "branch" | "dynamic" | "unknown";
	refNormalized?: string;
	isDynamic?: boolean;
}

export interface PinnedAction extends GitHubAction {
	sha: string;
	originalVersion: string;
}

export interface ScanResult {
	file: string;
	actions: Array<GitHubAction>;
	unpinnedCount: number;
	pinnedCount: number;
	parseErrors?: Array<string>;
}

export interface ScanReport {
	timestamp: string;
	totalFiles: number;
	totalActions: number;
	totalUnpinned: number;
	totalPinned: number;
	results: Array<ScanResult>;
	summary: {
		securityScore: number;
		recommendations: Array<string>;
	};
}

export interface PinResult {
	file: string;
	originalContent: string;
	updatedContent: string;
	actionsPinned: Array<PinnedAction>;
	actionsSkipped: Array<{
		action: GitHubAction;
		reason: "local" | "docker" | "already-pinned" | "excluded" | "dynamic";
	}>;
	actionsFailed: Array<{
		action: GitHubAction;
		error: string;
	}>;
	success: boolean;
	error?: string;
}

export interface ConfigOptions {
	workflowsPath?: string;
	githubToken?: string | undefined;
	excludeActions?: Array<string>;
	includeOnlyActions?: Array<string>;
	outputFormat?: "json" | "markdown" | "console" | "html";
	outputFile?: string;
	dryRun?: boolean;
	verbose?: boolean;
	ignoreFiles?: Array<string>;
	autoFix?: boolean;
	validateOnly?: boolean;
	strictMode?: boolean;
	maxConcurrency?: number;
	// Git resolver options
	gitProtocol?: "https" | "ssh";
	sshKeyPath?: string;
	knownHostsPath?: string;
	includePRRefs?: boolean;
	unsafeAllowInsecureSSL?: boolean;
	unsafeAllowInsecureSSH?: boolean;
	useGitResolverFirst?: boolean;
}

export interface CLIOptions extends ConfigOptions {
	config?: string;
}

```

---

## src/utils/action-filter.ts

```typescript
/**
 * Action filtering utilities
 * Implements include/exclude logic for actions based on patterns
 */

import type { ActionRef } from "../ast/types.js";
import type { GitHubAction } from "../types/index.js";

/**
 * Check if an action matches a filter pattern
 * Patterns can be:
 * - Exact match: actions/checkout
 * - Wildcard owner: asterisk/checkout
 * - Wildcard repo: actions/asterisk
 * - Full wildcard: asterisk/asterisk
 */
function matchesPattern(action: string, pattern: string): boolean {
	// Normalize to lowercase for case-insensitive matching
	const actionLower = action.toLowerCase();
	const patternLower = pattern.toLowerCase();
	
	// Exact match
	if (actionLower === patternLower) {
		return true;
	}
	
	// Convert pattern to regex
	const regexPattern = patternLower
		.split("*")
		.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
		.join(".*");
	
	const regex = new RegExp(`^${regexPattern}$`);
	return regex.test(actionLower);
}

/**
 * Get the action identifier for filtering
 * Format: owner/repo (without subpath or ref)
 */
function getActionIdentifier(action: ActionRef | GitHubAction): string {
	const repo = action.repo.split("/")[0]; // Remove subpath if present
	return `${action.owner}/${repo}`;
}

/**
 * Filter actions based on include/exclude patterns
 */
export function filterActions<T extends ActionRef | GitHubAction>(
	actions: T[],
	options: {
		excludeActions?: string[];
		includeOnlyActions?: string[];
	},
): T[] {
	if (!options.excludeActions?.length && !options.includeOnlyActions?.length) {
		return actions;
	}
	
	return actions.filter((action) => {
		// Skip local and docker actions from filtering
		if (action.kind === "local" || 
		    action.kind === "local-action" || 
		    action.kind === "local-reusable-workflow" ||
		    action.kind === "docker") {
			return true;
		}
		
		const identifier = getActionIdentifier(action);
		
		// If includeOnlyActions is specified, only include matching actions
		if (options.includeOnlyActions?.length) {
			const included = options.includeOnlyActions.some((pattern) =>
				matchesPattern(identifier, pattern)
			);
			if (!included) {
				return false;
			}
		}
		
		// Check exclude patterns
		if (options.excludeActions?.length) {
			const excluded = options.excludeActions.some((pattern) =>
				matchesPattern(identifier, pattern)
			);
			if (excluded) {
				return false;
			}
		}
		
		return true;
	});
}

/**
 * Check if a single action should be filtered out
 */
export function shouldFilterAction(
	action: ActionRef | GitHubAction,
	options: {
		excludeActions?: string[];
		includeOnlyActions?: string[];
	},
): boolean {
	const filtered = filterActions([action], options);
	return filtered.length === 0;
}

/**
 * Create a filter message for skipped actions
 */
export function getFilterReason(
	action: ActionRef | GitHubAction,
	options: {
		excludeActions?: string[];
		includeOnlyActions?: string[];
	},
): string | null {
	// Skip local and docker actions
	if (action.kind === "local" || 
	    action.kind === "local-action" || 
	    action.kind === "local-reusable-workflow" ||
	    action.kind === "docker") {
		return null;
	}
	
	const identifier = getActionIdentifier(action);
	
	// Check includeOnlyActions first
	if (options.includeOnlyActions?.length) {
		const included = options.includeOnlyActions.some((pattern) =>
			matchesPattern(identifier, pattern)
		);
		if (!included) {
			return `Action ${identifier} not in include list`;
		}
	}
	
	// Check excludeActions
	if (options.excludeActions?.length) {
		const excluded = options.excludeActions.some((pattern) =>
			matchesPattern(identifier, pattern)
		);
		if (excluded) {
			return `Action ${identifier} is excluded`;
		}
	}
	
	return null;
}
```

---

## src/utils/action-key.ts

```typescript
/**
 * Canonical action key utilities
 * Provides consistent action identification across scan, pin, cache, and reports
 */

import type { ActionRef } from "../ast/types.js";
import type { GitHubAction } from "../types/index.js";

/**
 * Generate canonical key for an action
 * Format: owner/repo[/subpath]@ref
 * This ensures consistent caching and deduplication
 */
export function getActionKey(action: ActionRef | GitHubAction): string {
	const owner = action.owner.toLowerCase();
	const repo = "repo" in action ? action.repo : "";

	// Extract base repo and subpath
	const repoParts = repo.split("/");
	const baseRepo = repoParts[0];
	const subpath = repoParts.slice(1).join("/");

	// Build the key
	let key = `${owner}/${baseRepo}`;
	if (subpath) {
		key += `/${subpath}`;
	}

	// Add the ref part
	if ("sha" in action && action.sha) {
		key += `@${action.sha}`;
	} else if ("ref" in action && action.ref) {
		key += `@${normalizeRef(action.ref)}`;
	} else if ("version" in action && action.version) {
		key += `@${action.version}`;
	}

	return key;
}

/**
 * Generate cache key for resolution
 * Format: [host:]owner/repo@ref (no subpath for resolution)
 * Host is included for GHE support to avoid cache collisions
 */
export function getResolutionKey(
	owner: string,
	repo: string,
	ref: string,
	host?: string,
): string {
	const prefix = host && host !== "github.com" ? `${host}:` : "";
	return `${prefix}${owner.toLowerCase()}/${repo.toLowerCase()}@${normalizeRef(ref)}`;
}

/**
 * Normalize ref for consistent caching
 * - Remove refs/heads/ and refs/tags/ prefixes
 * - Lowercase for consistency
 * - Trim whitespace
 */
export function normalizeRef(ref: string): string {
	if (!ref) return "";

	let normalized = ref.trim();

	// Remove refs/* prefixes
	if (normalized.startsWith("refs/heads/")) {
		normalized = normalized.slice("refs/heads/".length);
	} else if (normalized.startsWith("refs/tags/")) {
		normalized = normalized.slice("refs/tags/".length);
	}

	// Don't lowercase SHAs (they're case-sensitive hex)
	if (!/^[a-f0-9]{7,40}$/i.test(normalized)) {
		normalized = normalized.toLowerCase();
	}

	return normalized;
}

/**
 * Parse action string into components
 * Handles: owner/repo[/subpath]@ref
 */
export function parseActionString(uses: string): {
	owner: string;
	repo: string;
	subpath?: string;
	ref: string;
} | null {
	// Handle special cases
	if (
		uses.startsWith("docker://") ||
		uses.startsWith("./") ||
		uses.startsWith("../")
	) {
		return null;
	}

	const match = /^([^/]+)\/([^@]+)@(.+)$/.exec(uses);
	if (!match) return null;

	const [, owner, repoPath, ref] = match;

	if (!owner || !repoPath || !ref) return null;

	// Extract repo and subpath
	const pathParts = repoPath.split("/");
	const repo = pathParts[0] || "";
	const subpath =
		pathParts.length > 1 ? pathParts.slice(1).join("/") : undefined;

	if (!repo) return null;

	// Only include subpath if it exists
	const result: { owner: string; repo: string; subpath?: string; ref: string } =
		{
			owner,
			repo,
			ref,
		};

	if (subpath !== undefined) {
		result.subpath = subpath;
	}

	return result;
}

/**
 * Check if two actions are the same (ignoring ref differences)
 */
export function isSameAction(
	a: ActionRef | GitHubAction,
	b: ActionRef | GitHubAction,
): boolean {
	const aOwner = a.owner.toLowerCase();
	const bOwner = b.owner.toLowerCase();

	if (aOwner !== bOwner) return false;

	// Compare repo (including subpath)
	const aRepo = "repo" in a ? a.repo : "";
	const bRepo = "repo" in b ? b.repo : "";

	return aRepo.toLowerCase() === bRepo.toLowerCase();
}

/**
 * Group actions by repository for batch resolution
 */
export function groupActionsByRepo<T extends ActionRef | GitHubAction>(
	actions: T[],
): Map<string, T[]> {
	const groups = new Map<string, T[]>();

	for (const action of actions) {
		// Skip local, docker, and dynamic actions
		if (
			action.kind === "local" ||
			action.kind === "docker" ||
			action.kind === "dynamic"
		) {
			continue;
		}

		// Group by owner/repo (not including subpath or ref)
		const baseRepo = action.repo.split("/")[0];
		if (!baseRepo) continue;

		const key = `${action.owner.toLowerCase()}/${baseRepo.toLowerCase()}`;

		if (!groups.has(key)) {
			groups.set(key, []);
		}
		const group = groups.get(key);
		if (group) {
			group.push(action);
		}
	}

	return groups;
}

```

---

## src/utils/command-result.ts

```typescript
export interface CommandResult<T = unknown> {
	success: boolean;
	data?: T;
	error?: string;
	warnings: Array<string>;
	exitCode?: number;
}

export interface ScanCommandResult extends CommandResult {
	data: {
		totalFiles: number;
		totalActions: number;
		totalUnpinned: number;
		totalPinned: number;
		totalVulnerable: number;
		securityScore: number;
	};
}

export interface PinCommandResult extends CommandResult {
	data: {
		attempted: number;
		pinned: number;
		skipped: number;
		failed: number;
		details: Array<{
			file: string;
			action: string;
			status: "pinned" | "skipped" | "failed";
			reason?: string;
			sha?: string;
		}>;
	};
}

export interface ValidateCommandResult extends CommandResult {
	data: {
		valid: number;
		unpinned: number;
		invalid: number;
		offenders: Array<{
			file: string;
			action: string;
			issue: "unpinned" | "invalid";
		}>;
	};
}

export interface InitCommandResult extends CommandResult {
	data: {
		configPath: string;
		format: "json" | "yaml";
	};
}

```

---

## src/utils/concurrency.ts

```typescript
export async function mapLimit<T, R>(
	items: Array<T>,
	limit: number,
	fn: (item: T | undefined, index: number) => Promise<R>,
): Promise<Array<R>> {
	const results = new Array<R>(items.length);
	let nextIndex = 0;

	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (nextIndex < items.length) {
				const currentIndex = nextIndex++;
				if (currentIndex >= items.length) break;
				results[currentIndex] = await fn(items[currentIndex], currentIndex);
			}
		},
	);

	await Promise.all(workers);
	return results;
}

```

---

## src/utils/exit-manager.ts

```typescript
/**
 * Unified exit code management for consistent CI behavior
 */

export enum ExitCode {
	SUCCESS = 0,
	GENERAL_ERROR = 1,
	COMMAND_ERROR = 2,
	NO_CHANGES = 0, // No unpinned actions found
	PARTIAL_SUCCESS = 3, // Some actions pinned, some failed
	STRICT_MODE_VIOLATION = 4, // Unpinned or vulnerable actions in strict mode
	VULNERABILITY_FOUND = 5, // Vulnerable actions detected
	CONFIGURATION_ERROR = 6, // Invalid configuration
	AUTHENTICATION_ERROR = 7, // GitHub token issues
	NETWORK_ERROR = 8, // Network/API issues
	VALIDATION_ERROR = 9, // Validation failed
}

export interface ExitContext {
	unpinnedCount?: number;
	vulnerableCount?: number;
	failedCount?: number;
	pinnedCount?: number;
	strictMode?: boolean;
	command: string;
	error?: Error | string;
}

export class ExitManager {
	private static instance: ExitManager;
	private exitCode: number = ExitCode.SUCCESS;
	private reasons: string[] = [];

	static getInstance(): ExitManager {
		if (!ExitManager.instance) {
			ExitManager.instance = new ExitManager();
		}
		return ExitManager.instance;
	}

	/**
	 * Determine and set the appropriate exit code based on context
	 */
	setExitCode(context: ExitContext): number {
		this.reasons = [];

		// Configuration or auth errors take precedence
		if (context.error) {
			const errorStr = String(context.error).toLowerCase();
			if (errorStr.includes("config") || errorStr.includes("invalid option")) {
				this.exitCode = ExitCode.CONFIGURATION_ERROR;
				this.reasons.push(`Configuration error: ${context.error}`);
				return this.exitCode;
			}
			if (errorStr.includes("auth") || errorStr.includes("token") || errorStr.includes("401")) {
				this.exitCode = ExitCode.AUTHENTICATION_ERROR;
				this.reasons.push(`Authentication error: ${context.error}`);
				return this.exitCode;
			}
			if (errorStr.includes("network") || errorStr.includes("timeout") || errorStr.includes("econnrefused")) {
				this.exitCode = ExitCode.NETWORK_ERROR;
				this.reasons.push(`Network error: ${context.error}`);
				return this.exitCode;
			}
		}

		// Command-specific logic
		switch (context.command) {
			case "scan":
				if (context.vulnerableCount && context.vulnerableCount > 0) {
					this.exitCode = ExitCode.VULNERABILITY_FOUND;
					this.reasons.push(`Found ${context.vulnerableCount} vulnerable action(s)`);
				} else if (context.strictMode && context.unpinnedCount && context.unpinnedCount > 0) {
					this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
					this.reasons.push(`Strict mode: ${context.unpinnedCount} unpinned action(s)`);
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
				break;

			case "pin":
				if (context.failedCount && context.failedCount > 0) {
					if (context.pinnedCount && context.pinnedCount > 0) {
						this.exitCode = ExitCode.PARTIAL_SUCCESS;
						this.reasons.push(
							`Partial success: pinned ${context.pinnedCount}, failed ${context.failedCount}`
						);
					} else {
						this.exitCode = ExitCode.COMMAND_ERROR;
						this.reasons.push(`Failed to pin ${context.failedCount} action(s)`);
					}
				} else if (context.pinnedCount === 0 && context.unpinnedCount === 0) {
					this.exitCode = ExitCode.NO_CHANGES;
					this.reasons.push("No changes needed - all actions already pinned");
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
				break;

			case "validate":
				if (context.strictMode) {
					if (context.unpinnedCount && context.unpinnedCount > 0) {
						this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
						this.reasons.push(`Validation failed: ${context.unpinnedCount} unpinned action(s)`);
					} else if (context.vulnerableCount && context.vulnerableCount > 0) {
						this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
						this.reasons.push(`Validation failed: ${context.vulnerableCount} vulnerable action(s)`);
					} else {
						this.exitCode = ExitCode.SUCCESS;
					}
				} else {
					if (context.unpinnedCount && context.unpinnedCount > 0) {
						this.exitCode = ExitCode.VALIDATION_ERROR;
						this.reasons.push(`Validation warning: ${context.unpinnedCount} unpinned action(s)`);
					} else {
						this.exitCode = ExitCode.SUCCESS;
					}
				}
				break;

			default:
				if (context.error) {
					this.exitCode = ExitCode.GENERAL_ERROR;
					this.reasons.push(String(context.error));
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
		}

		process.exitCode = this.exitCode;
		return this.exitCode;
	}

	/**
	 * Get the current exit code
	 */
	getExitCode(): number {
		return this.exitCode;
	}

	/**
	 * Get human-readable exit summary
	 */
	getExitSummary(): string {
		if (this.reasons.length === 0) {
			return "Success";
		}
		return this.reasons.join("; ");
	}

	/**
	 * Reset for testing
	 */
	reset(): void {
		this.exitCode = ExitCode.SUCCESS;
		this.reasons = [];
		process.exitCode = undefined;
	}
}

// Export singleton instance
export const exitManager = ExitManager.getInstance();
```

---

## src/utils/file-utils.ts

```typescript
import * as fs from "node:fs/promises";
import * as path from "node:path";

export async function ensureDir(dirPath: string): Promise<void> {
	await fs.mkdir(dirPath, { recursive: true });
}

export async function ensureDirFor(filePath: string): Promise<void> {
	const dir = path.dirname(filePath);
	await ensureDir(dir);
}

export async function fileExists(filePath: string): Promise<boolean> {
	try {
		await fs.access(filePath);
		return true;
	} catch {
		return false;
	}
}

export async function backupFile(
	filePath: string,
): Promise<string | undefined> {
	if (await fileExists(filePath)) {
		const backupPath = `${filePath}.bak`;
		await fs.copyFile(filePath, backupPath);
		return backupPath;
	}
	return undefined;
}

export function detectLineEnding(content: string): "\n" | "\r\n" {
	const crlfIndex = content.indexOf("\r\n");
	return crlfIndex !== -1 ? "\r\n" : "\n";
}

export function preserveLineEndings(original: string, updated: string): string {
	const originalEnding = detectLineEnding(original);
	const updatedEnding = detectLineEnding(updated);

	if (originalEnding !== updatedEnding) {
		if (originalEnding === "\r\n") {
			return updated.replace(/\n/g, "\r\n");
		} else {
			return updated.replace(/\r\n/g, "\n");
		}
	}

	return updated;
}

export async function writeFileIfChanged(
	filePath: string,
	newContent: string,
): Promise<boolean> {
	try {
		const existingContent = await fs.readFile(filePath, "utf-8");
		if (existingContent === newContent) {
			return false;
		}
	} catch {
		// File doesn't exist, proceed to write
	}

	await ensureDirFor(filePath);
	await fs.writeFile(filePath, newContent, "utf-8");
	return true;
}

```

---

## src/utils/format.ts

```typescript
/**
 * Utilities for handling output formats
 */

export type OutputFormat = "json" | "markdown" | "console" | "html";
export type NormalizedFormat = "json" | "markdown" | "console";

const VALID_FORMATS: Array<OutputFormat> = [
	"json",
	"markdown",
	"console",
	"html",
];
const DEFAULT_FORMAT: NormalizedFormat = "console";

/**
 * Normalizes output format, converting 'html' to 'markdown' and validating input
 * @param format The requested output format
 * @returns The normalized format
 */
export function normalizeOutputFormat(
	format: string | undefined,
): NormalizedFormat {
	if (!format) {
		return DEFAULT_FORMAT;
	}

	const lowerFormat = format.toLowerCase();

	if (!VALID_FORMATS.includes(lowerFormat as OutputFormat)) {
		return DEFAULT_FORMAT;
	}

	// HTML is rendered as markdown
	if (lowerFormat === "html") {
		return "markdown";
	}

	return lowerFormat as NormalizedFormat;
}

/**
 * Checks if a format string is valid
 * @param format The format to check
 * @returns True if the format is valid
 */
export function isValidFormat(format: string): format is OutputFormat {
	return VALID_FORMATS.includes(format.toLowerCase() as OutputFormat);
}

/**
 * Gets a user-friendly format name for display
 * @param format The format
 * @returns Display name
 */
export function getFormatDisplayName(
	format: OutputFormat | NormalizedFormat,
): string {
	switch (format) {
		case "json":
			return "JSON";
		case "markdown":
			return "Markdown";
		case "console":
			return "Console";
		case "html":
			return "HTML (Markdown)";
		default:
			// TypeScript exhaustiveness check - should never reach here
			return "Unknown";
	}
}

```

---

## src/utils/git-resolver.ts

```typescript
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

```

---

## src/utils/logger.ts

```typescript
import chalk from "chalk";
import type { CLIOptions } from "../types";
import { sanitizeOptions, sanitizeToken } from "./sanitize.js";

export interface Logger {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
	success(message: string): void;
	debug(message: string): void;
	debugOptions(message: string, options: CLIOptions): void;
	debugToken(message: string, token: string | undefined): void;
}

export class ConsoleLogger implements Logger {
	constructor(
		private verbose = false,
		private noColor = false,
	) {
		if (this.noColor) {
			chalk.level = 0;
		}
	}

	info(message: string): void {
		console.log(message);
	}

	warn(message: string): void {
		console.warn(chalk.yellow(`⚠ ${message}`));
	}

	error(message: string): void {
		console.error(chalk.red(`✗ ${message}`));
	}

	success(message: string): void {
		console.log(chalk.green(`✓ ${message}`));
	}

	debug(message: string): void {
		if (this.verbose) {
			console.log(chalk.gray(`[DEBUG] ${message}`));
		}
	}

	debugOptions(message: string, options: Record<string, unknown>): void {
		if (this.verbose) {
			const sanitized = sanitizeOptions(options);
			console.log(
				chalk.gray(`[DEBUG] ${message}: ${JSON.stringify(sanitized, null, 2)}`),
			);
		}
	}

	debugToken(message: string, token: string | undefined): void {
		if (this.verbose) {
			const sanitized = sanitizeToken(token);
			console.log(chalk.gray(`[DEBUG] ${message}: ${sanitized}`));
		}
	}
}

export class SilentLogger implements Logger {
	info(): void {
		// Silent logger - no output
	}
	warn(): void {
		// Silent logger - no output
	}
	error(): void {
		// Silent logger - no output
	}
	success(): void {
		// Silent logger - no output
	}
	debug(): void {
		// Silent logger - no output
	}
	debugOptions(): void {
		// Silent logger - no output
	}
	debugToken(): void {
		// Silent logger - no output
	}
}

```

---

## src/utils/options.ts

```typescript
import type { CLIOptions, ConfigOptions } from "../types/index.js";

export function mergeOptions(
	cliOptions: Partial<CLIOptions>,
	configOptions: ConfigOptions = {},
	envOptions: Partial<CLIOptions> = {},
): CLIOptions {
	// Precedence: CLI > ENV > Config > Defaults
	const defaults: Partial<CLIOptions> = {
		workflowsPath: ".github/workflows",
		outputFormat: "console",
		dryRun: false,
		verbose: false,
		strictMode: false,
		ignoreFiles: [],
		excludeActions: [],
		includeOnlyActions: [],
		maxConcurrency: 5,
		useGitResolverFirst: true,
		gitProtocol: "https",
		includePRRefs: false,
		unsafeAllowInsecureSSL: false,
		unsafeAllowInsecureSSH: false,
	};

	// Merge with proper precedence
	const merged = {
		...defaults,
		...configOptions,
		...envOptions,
		...cliOptions,
	};

	// Handle --no-git-resolver flag (Commander.js sets gitResolver: false)
	if ("gitResolver" in cliOptions && cliOptions.gitResolver === false) {
		merged.useGitResolverFirst = false;
	}

	// Handle array merging (don't concatenate, use most specific)
	if (cliOptions.ignoreFiles?.length) {
		merged.ignoreFiles = cliOptions.ignoreFiles;
	} else if (envOptions.ignoreFiles?.length) {
		merged.ignoreFiles = envOptions.ignoreFiles;
	} else if (configOptions.ignoreFiles?.length) {
		merged.ignoreFiles = configOptions.ignoreFiles;
	}

	if (cliOptions.excludeActions?.length) {
		merged.excludeActions = cliOptions.excludeActions;
	} else if (envOptions.excludeActions?.length) {
		merged.excludeActions = envOptions.excludeActions;
	} else if (configOptions.excludeActions?.length) {
		merged.excludeActions = configOptions.excludeActions;
	}

	if (cliOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = cliOptions.includeOnlyActions;
	} else if (envOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = envOptions.includeOnlyActions;
	} else if (configOptions.includeOnlyActions?.length) {
		merged.includeOnlyActions = configOptions.includeOnlyActions;
	}

	return merged as CLIOptions;
}

export function getEnvOptions(): Partial<CLIOptions> {
	const env: Partial<CLIOptions> = {};

	if (process.env.GITHUB_TOKEN) {
		env.githubToken = process.env.GITHUB_TOKEN;
	}

	if (process.env.PINSHA_WORKFLOWS_PATH) {
		env.workflowsPath = process.env.PINSHA_WORKFLOWS_PATH;
	}

	if (process.env.PINSHA_VERBOSE === "true") {
		env.verbose = true;
	}

	if (process.env.PINSHA_STRICT_MODE === "true") {
		env.strictMode = true;
	}

	if (process.env.PINSHA_DRY_RUN === "true") {
		env.dryRun = true;
	}

	if (process.env.PINSHA_MAX_CONCURRENCY) {
		const concurrency = parseInt(process.env.PINSHA_MAX_CONCURRENCY, 10);
		if (!isNaN(concurrency) && concurrency > 0) {
			env.maxConcurrency = concurrency;
		}
	}

	// Git resolver environment variables
	if (
		process.env.PINSHA_GIT_PROTOCOL === "ssh" ||
		process.env.PINSHA_GIT_PROTOCOL === "https"
	) {
		env.gitProtocol = process.env.PINSHA_GIT_PROTOCOL as "ssh" | "https";
	}

	if (process.env.PINSHA_SSH_KEY_PATH) {
		env.sshKeyPath = process.env.PINSHA_SSH_KEY_PATH;
	}

	if (process.env.PINSHA_KNOWN_HOSTS_PATH) {
		env.knownHostsPath = process.env.PINSHA_KNOWN_HOSTS_PATH;
	}

	if (process.env.PINSHA_INCLUDE_PR_REFS === "true") {
		env.includePRRefs = true;
	}

	if (process.env.PINSHA_NO_GIT_RESOLVER === "true") {
		env.useGitResolverFirst = false;
	}

	return env;
}

```

---

## src/utils/position-mapper.ts

```typescript
/**
 * Position mapping utilities for converting byte offsets to line/column
 */

import type { LineCounter } from "yaml";

export interface Position {
	line: number;
	column: number;
}

/**
 * Convert byte offset to line/column position using YAML LineCounter
 * @param offset - Byte offset in the document
 * @param lineCounter - YAML LineCounter instance
 * @returns Position with 1-based line and column numbers
 */
export function offsetToPosition(offset: number, lineCounter: LineCounter): Position {
	const pos = lineCounter.linePos(offset);
	return {
		line: pos.line,
		column: pos.col,
	};
}

/**
 * Convert byte offset to line/column position by walking the string
 * Fallback for when LineCounter is not available
 * @param offset - Byte offset in the document
 * @param content - Full document content
 * @returns Position with 1-based line and column numbers
 */
export function offsetToPositionFallback(offset: number, content: string): Position {
	let line = 1;
	let column = 1;
	
	for (let i = 0; i < Math.min(offset, content.length); i++) {
		if (content[i] === '\n') {
			line++;
			column = 1;
		} else {
			column++;
		}
	}
	
	return { line, column };
}
```

---

## src/utils/ref-classifier.ts

```typescript
/**
 * Centralized Ref Classification
 * Single source of truth for determining ref types across scanner and pinner
 */

export type RefType =
	| "sha"
	| "short-sha"
	| "tag"
	| "branch"
	| "digest"
	| "dynamic"
	| "unknown";

export interface RefClassification {
	type: RefType;
	isPinned: boolean; // true ONLY for 40-char SHA or sha256 digest
	value: string;
	normalized: string;
	confidence: "high" | "medium" | "low";
	metadata?: {
		isSemver?: boolean;
		isAnnotated?: boolean;
		length?: number;
		rejectionReason?: string; // Why this ref is rejected/skipped
	};
}

/**
 * Classify a ref string
 * This is the single source of truth for ref classification
 */
export function classifyRef(ref: string): RefClassification {
	if (!ref) {
		return {
			type: "unknown",
			isPinned: false,
			value: ref,
			normalized: "",
			confidence: "low",
		};
	}

	const trimmed = ref.trim();

	// Check for dynamic expressions first
	if (trimmed.includes("${{") && trimmed.includes("}}")) {
		return {
			type: "dynamic",
			isPinned: false,
			value: ref,
			normalized: ref,
			confidence: "high",
		};
	}

	// Docker digest (sha256:...)
	if (/^sha256:[a-f0-9]{64}$/i.test(trimmed)) {
		return {
			type: "digest",
			isPinned: true,
			value: ref,
			normalized: trimmed.toLowerCase(),
			confidence: "high",
		};
	}

	// Full SHA (40 hex characters)
	if (/^[a-f0-9]{40}$/i.test(trimmed)) {
		return {
			type: "sha",
			isPinned: true,
			value: ref,
			normalized: trimmed.toLowerCase(),
			confidence: "high",
			metadata: { length: 40 },
		};
	}

	// Short SHA (7-39 hex characters)
	// POLICY: Short SHAs are NEVER considered pinned - they must be rejected/skipped
	// We cannot reliably expand them and they don't guarantee immutability
	if (/^[a-f0-9]{7,39}$/i.test(trimmed)) {
		return {
			type: "short-sha",
			isPinned: false, // Policy: reject short SHAs, never pinned
			value: ref,
			normalized: trimmed.toLowerCase(),
			confidence: "high",
			metadata: { 
				length: trimmed.length,
				rejectionReason: "Short SHAs are not accepted. Use full 40-character SHA."
			},
		};
	}

	// Remove refs/* prefixes for normalization
	let normalized = trimmed;
	let hadPrefix = false;

	if (normalized.startsWith("refs/tags/")) {
		normalized = normalized.slice("refs/tags/".length);
		hadPrefix = true;
	} else if (normalized.startsWith("refs/heads/")) {
		normalized = normalized.slice("refs/heads/".length);
		hadPrefix = true;
	} else if (normalized.startsWith("refs/pull/")) {
		// PR refs
		return {
			type: "branch", // Treat PR refs as branches
			isPinned: false,
			value: ref,
			normalized: trimmed,
			confidence: "high",
		};
	}

	// Semver-like tags (with or without v prefix)
	const semverPattern = /^v?\d+(\.\d+)?(\.\d+)?(-[\w.-]+)?(\+[\w.-]+)?$/;
	if (semverPattern.test(normalized)) {
		return {
			type: "tag",
			isPinned: false,
			value: ref,
			normalized,
			confidence: hadPrefix ? "high" : "medium",
			metadata: { isSemver: true },
		};
	}

	// Known branch patterns
	const knownBranches = [
		"main",
		"master",
		"develop",
		"development",
		"staging",
		"production",
		"release",
		"hotfix",
		"feature",
		"bugfix",
		"patch",
	];

	// Check exact match
	if (knownBranches.includes(normalized.toLowerCase())) {
		return {
			type: "branch",
			isPinned: false,
			value: ref,
			normalized,
			confidence: "high",
		};
	}

	// Check branch naming patterns
	const branchPatterns = [
		/^(release|feature|bugfix|hotfix|patch|chore|docs|style|refactor|perf|test|build|ci)\/.+/,
		/^(dev|prod|qa|uat)$/i,
		/^dependabot\/.+/,
		/^renovate\/.+/,
		/^greenkeeper\/.+/,
	];

	for (const pattern of branchPatterns) {
		if (pattern.test(normalized)) {
			return {
				type: "branch",
				isPinned: false,
				value: ref,
				normalized,
				confidence: "high",
			};
		}
	}

	// Date-based tags (e.g., 2024.01.15, 20240115)
	if (/^\d{4}[.-]?\d{2}[.-]?\d{2}/.test(normalized)) {
		return {
			type: "tag",
			isPinned: false,
			value: ref,
			normalized,
			confidence: "medium",
		};
	}

	// If it had a refs/tags/ prefix, treat as tag
	if (hadPrefix && trimmed.startsWith("refs/tags/")) {
		return {
			type: "tag",
			isPinned: false,
			value: ref,
			normalized,
			confidence: "high",
		};
	}

	// Default: treat as tag (most common for actions)
	// This is safer than treating unknowns as branches
	return {
		type: "tag",
		isPinned: false,
		value: ref,
		normalized,
		confidence: "low",
	};
}

/**
 * Check if a ref should be pinned
 * Central logic for determining what needs pinning
 * 
 * PINNING POLICY:
 * - Only accept 40-character Git commit SHAs for actions
 * - Only accept sha256 digests for Docker images
 * - Reject short SHAs with clear explanation
 * - Skip dynamic expressions with explanation
 */
export function shouldPin(classification: RefClassification): boolean {
	// Already properly pinned (40-char SHA or digest)
	if (classification.isPinned) {
		return false;
	}

	// Dynamic refs cannot be pinned - skip with explanation
	if (classification.type === "dynamic") {
		return false;
	}

	// Short SHAs must be rejected - not expanded
	if (classification.type === "short-sha") {
		return false; // Skip, don't try to pin
	}

	// Unknown refs are risky, should be pinned
	if (classification.type === "unknown") {
		return true;
	}

	// Everything else that's not pinned should be pinned
	return !classification.isPinned;
}

/**
 * Get a human-readable description of the ref
 */
export function describeRef(classification: RefClassification): string {
	switch (classification.type) {
		case "sha":
			return `SHA (${classification.value})`;
		case "short-sha":
			return `Short SHA (${classification.metadata?.length} chars) - Cannot expand without API access`;
		case "tag":
			if (classification.metadata?.isSemver) {
				return `Semver tag (${classification.value})`;
			}
			return `Tag (${classification.value})`;
		case "branch":
			return `Branch (${classification.value})`;
		case "digest":
			return `Docker digest`;
		case "dynamic":
			return `Dynamic expression`;
		case "unknown":
			return `Unknown ref (${classification.value})`;
		default:
			return classification.value;
	}
}

/**
 * Check if two refs are equivalent
 * Handles normalization and prefix differences
 */
export function areRefsEquivalent(ref1: string, ref2: string): boolean {
	const class1 = classifyRef(ref1);
	const class2 = classifyRef(ref2);

	// Different types are never equivalent
	if (class1.type !== class2.type) {
		return false;
	}

	// Compare normalized values
	return class1.normalized === class2.normalized;
}

/**
 * Extract ref from uses string
 * Handles owner/repo@ref format
 */
export function extractRefFromUses(uses: string): string | null {
	// Skip docker and local actions
	if (
		uses.startsWith("docker://") ||
		uses.startsWith("./") ||
		uses.startsWith("../")
	) {
		return null;
	}

	const match = /@(.+)$/.exec(uses);
	return match?.[1] ?? null;
}

/**
 * Build uses string with new ref
 * Preserves the structure of the original uses string
 */
export function buildUsesWithRef(uses: string, newRef: string): string {
	const atIndex = uses.lastIndexOf("@");
	if (atIndex === -1) {
		return `${uses}@${newRef}`;
	}
	return `${uses.slice(0, atIndex)}@${newRef}`;
}

```

---

## src/utils/repo-utils.ts

```typescript
/**
 * Utilities for handling repository paths and subpaths
 */

/**
 * Extract the base repository name from a full repo path
 * @param repoPath Full repository path potentially including subpath (e.g., "repo/subdir/action")
 * @returns Base repository name (e.g., "repo")
 */
export function getBaseRepo(repoPath: string): string {
	const parts = repoPath.split("/");
	return parts[0] || repoPath;
}

/**
 * Extract the subpath from a full repo path
 * @param repoPath Full repository path potentially including subpath
 * @returns Subpath or undefined if no subpath
 */
export function getSubpath(repoPath: string): string | undefined {
	const parts = repoPath.split("/");
	return parts.length > 1 ? parts.slice(1).join("/") : undefined;
}

/**
 * Build a full uses string from components
 * @param owner Action owner
 * @param repo Repository name (may include subpath)
 * @param ref Reference (SHA, tag, branch)
 * @returns Full uses string
 */
export function buildUsesString(owner: string, repo: string, ref: string): string {
	return `${owner}/${repo}@${ref}`;
}

/**
 * Get the repository key for resolution
 * @param owner Action owner
 * @param repo Repository name (full path with potential subpath)
 * @returns Repository key for API/git resolution (owner/base-repo)
 */
export function getRepoKey(owner: string, repo: string): string {
	const baseRepo = getBaseRepo(repo);
	return `${owner}/${baseRepo}`;
}

/**
 * Get the resolution key for caching
 * @param owner Action owner
 * @param repo Repository name (full path with potential subpath)
 * @param ref Reference to resolve
 * @returns Resolution cache key
 */
export function getResolutionCacheKey(owner: string, repo: string, ref: string): string {
	const repoKey = getRepoKey(owner, repo);
	return `${repoKey}@${ref}`;
}
```

---

## src/utils/report-metrics.ts

```typescript
import type { ScanReport } from "../types/index.js";

export interface ReportMetrics {
	securityScore: number;
	recommendations: Array<string>;
}

export function calculateSecurityScore(report: ScanReport): number {
	const totalActions = report.totalActions;
	if (totalActions === 0) return 100;

	const pinnedPercentage = (report.totalPinned / totalActions) * 100;

	const pinnedScore = pinnedPercentage * 0.5;

	return Math.max(0, Math.min(100, Math.round(pinnedScore)));
}

export function generateRecommendations(report: ScanReport): Array<string> {
	const recommendations: Array<string> = [];
	const { totalActions, totalPinned } = report;

	const unpinnedCount = totalActions - totalPinned;
	if (unpinnedCount > 0) {
		recommendations.push(
			`⚠️  High Priority: ${unpinnedCount} unpinned action${unpinnedCount > 1 ? "s" : ""}. Run 'pinsha pin' to secure them.`,
		);
	}

	if (totalPinned > 0 && totalPinned < totalActions) {
		const pinnedPercentage = Math.round((totalPinned / totalActions) * 100);
		recommendations.push(
			`📊 Progress: ${pinnedPercentage}% of actions are pinned. Consider implementing an org-wide pinning policy.`,
		);
	}

	if (recommendations.length === 0) {
		recommendations.push("✅ Excellent! All actions are pinned and secure.");
	}

	return recommendations;
}

export function getMetrics(report: ScanReport): ReportMetrics {
	return {
		securityScore: calculateSecurityScore(report),
		recommendations: generateRecommendations(report),
	};
}

export function formatTimestamp(timestamp: string | Date): string {
	const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
	return date.toISOString();
}

export function escapeMarkdown(text: string): string {
	return text.replace(/([\\`*_{}[\]()#+\-.!|])/g, "\\$1");
}

export function truncateText(text: string, maxLength: number): string {
	if (text.length <= maxLength) return text;
	return text.substring(0, maxLength - 3) + "...";
}

```

---

## src/utils/sanitize.ts

```typescript
/**
 * Utility functions for sanitizing sensitive data
 */

/**
 * Sanitizes a GitHub token for safe display in logs
 * @param token The GitHub token to sanitize
 * @returns The sanitized token with most characters replaced
 */
export function sanitizeToken(token: string | undefined): string {
	if (!token) {
		return "<no-token>";
	}

	// For very short tokens (likely test tokens), just show stars
	if (token.length <= 8) {
		return "***";
	}

	// Show first 4 and last 4 characters with stars in between
	const firstChars = token.slice(0, 4);
	const lastChars = token.slice(-4);
	const middleLength = Math.max(3, token.length - 8);
	const middle = "*".repeat(Math.min(middleLength, 20)); // Cap at 20 stars for readability

	return `${firstChars}${middle}${lastChars}`;
}

/**
 * Sanitizes options object to remove or mask sensitive data
 * @param options The options object to sanitize
 * @returns A deep copy of the options with sensitive data masked
 */
export function sanitizeOptions<T extends Record<string, any>>(options: T): T {
	const sanitized = { ...options };

	// List of sensitive keys to sanitize (all lowercase for comparison)
	const sensitiveKeys = [
		"githubtoken",
		"token",
		"apikey",
		"password",
		"secret",
	];

	for (const key in sanitized) {
		const value = sanitized[key];

		// Check if this key is sensitive (case-insensitive)
		const keyLower = key.toLowerCase();
		if (sensitiveKeys.some((sensitive) => keyLower.includes(sensitive))) {
			if (typeof value === "string") {
				sanitized[key] = sanitizeToken(value) as any;
			}
		}

		// Recursively sanitize nested objects (whether the current key is sensitive or not)
		if (typeof value === "object" && value !== null && !Array.isArray(value)) {
			sanitized[key] = sanitizeOptions(value);
		}
	}

	return sanitized;
}

/**
 * Creates a safe string representation of an error
 * @param error The error to sanitize
 * @returns A string representation with sensitive data removed
 */
export function sanitizeError(error: unknown): string {
	if (!error) {
		return "Unknown error";
	}

	let message: string;
	if (error instanceof Error) {
		message = error.message;
	} else if (typeof error === "string") {
		message = error;
	} else {
		message = String(error);
	}

	// Remove potential tokens from error messages
	// GitHub tokens typically start with ghp_, ghs_, or github_pat_
	message = message.replace(/gh[ps]_[A-Za-z0-9_]+/g, "<github-token>");
	message = message.replace(/github_pat_[A-Za-z0-9_]+/g, "<github-token>");

	// Remove other potential sensitive patterns
	message = message.replace(/Bearer [A-Za-z0-9\-._~+/]+=*/g, "Bearer <token>");
	message = message.replace(/token=[A-Za-z0-9\-._~+/]+/gi, "token=<redacted>");

	return message;
}

```

---

## src/utils/ttl-cache.ts

```typescript
/**
 * Time-based LRU cache with TTL and size limits
 */

interface CacheEntry<V> {
	value: V;
	timestamp: number;
	accessCount: number;
	lastAccessed: number;
}

export interface CacheOptions {
	maxSize?: number; // Maximum number of entries
	ttl?: number; // Time to live in milliseconds
	maxAge?: number; // Max age regardless of access (milliseconds)
	onEvict?: (
		key: string,
		value: unknown,
		reason: "ttl" | "size" | "maxAge",
	) => void;
}

interface Metrics {
	hits: number;
	misses: number;
	evictions: number;
	hitRate: number;
	size: number;
	maxSize: number;
}

export class TTLCache<K extends string | number, V> {
	private cache = new Map<K, CacheEntry<V>>();
	private accessOrder: Array<K> = [];
	private readonly maxSize: number;
	private readonly ttl: number;
	private readonly maxAge: number;
	private readonly onEvict:
		| ((key: string, value: unknown, reason: "ttl" | "size" | "maxAge") => void)
		| undefined;

	// Metrics
	private hits = 0;
	private misses = 0;
	private evictions = 0;

	constructor(options: CacheOptions = {}) {
		this.maxSize = options.maxSize ?? 1000; // Default 1000 entries
		this.ttl = options.ttl ?? 5 * 60 * 1000; // Default 5 minutes
		this.maxAge = options.maxAge ?? 60 * 60 * 1000; // Default 1 hour
		this.onEvict = options.onEvict;

		// Start cleanup interval
		this.startCleanupInterval();
	}

	get(key: K): V | undefined {
		const entry = this.cache.get(key);

		if (!entry) {
			this.misses++;
			return undefined;
		}

		const now = Date.now();
		const age = now - entry.timestamp;
		const sinceLastAccess = now - entry.lastAccessed;

		// Check if expired by TTL or max age
		if (sinceLastAccess > this.ttl || age > this.maxAge) {
			this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			this.misses++;
			return undefined;
		}

		// Update access info
		entry.accessCount++;
		entry.lastAccessed = now;

		// Move to end of access order (most recently used)
		this.updateAccessOrder(key);

		this.hits++;
		return entry.value;
	}

	set(key: K, value: V): void {
		const now = Date.now();

		// Check if we need to evict entries
		if (!this.cache.has(key) && this.cache.size >= this.maxSize) {
			this.evictLRU();
		}

		const entry: CacheEntry<V> = {
			value,
			timestamp: now,
			accessCount: 1,
			lastAccessed: now,
		};

		this.cache.set(key, entry);
		this.updateAccessOrder(key);
	}

	has(key: K): boolean {
		const entry = this.cache.get(key);
		if (!entry) return false;

		const now = Date.now();
		const age = now - entry.timestamp;
		const sinceLastAccess = now - entry.lastAccessed;

		// Check if expired
		if (sinceLastAccess > this.ttl || age > this.maxAge) {
			this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			return false;
		}

		return true;
	}

	delete(key: K, reason: "ttl" | "size" | "maxAge" = "ttl"): boolean {
		const entry = this.cache.get(key);
		if (!entry) return false;

		if (this.onEvict) {
			this.onEvict(String(key), entry.value, reason);
		}

		this.cache.delete(key);
		const index = this.accessOrder.indexOf(key);
		if (index > -1) {
			this.accessOrder.splice(index, 1);
		}

		this.evictions++;
		return true;
	}

	clear(): void {
		this.cache.clear();
		this.accessOrder = [];
		this.hits = 0;
		this.misses = 0;
		this.evictions = 0;
	}

	get size(): number {
		return this.cache.size;
	}

	getMetrics(): Metrics {
		const total = this.hits + this.misses;
		return {
			hits: this.hits,
			misses: this.misses,
			evictions: this.evictions,
			hitRate: total > 0 ? this.hits / total : 0,
			size: this.cache.size,
			maxSize: this.maxSize,
		};
	}

	private updateAccessOrder(key: K): void {
		const index = this.accessOrder.indexOf(key);
		if (index > -1) {
			this.accessOrder.splice(index, 1);
		}
		this.accessOrder.push(key);
	}

	private evictLRU(): void {
		if (this.accessOrder.length === 0) return;

		// Find least recently used
		const lruKey = this.accessOrder[0];
		if (lruKey !== undefined) {
			this.delete(lruKey, "size");
		}
	}

	private cleanupExpired(): void {
		const now = Date.now();
		const keysToDelete: Array<K> = [];

		for (const [key, entry] of this.cache.entries()) {
			const age = now - entry.timestamp;
			const sinceLastAccess = now - entry.lastAccessed;

			if (sinceLastAccess > this.ttl || age > this.maxAge) {
				keysToDelete.push(key);
			}
		}

		for (const key of keysToDelete) {
			const entry = this.cache.get(key);
			if (entry) {
				const age = now - entry.timestamp;
				this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			}
		}
	}

	private cleanupInterval?: NodeJS.Timeout | undefined;

	private startCleanupInterval(): void {
		// Run cleanup every minute or TTL/10, whichever is smaller
		const interval = Math.min(60000, this.ttl / 10);

		this.cleanupInterval = setInterval(() => {
			this.cleanupExpired();
		}, interval);

		// Ensure interval doesn't prevent process from exiting
		this.cleanupInterval.unref();
	}

	destroy(): void {
		if (this.cleanupInterval) {
			clearInterval(this.cleanupInterval);
		}
		this.cleanupInterval = undefined;
		this.clear();
	}
}

/**
 * Async version of TTL cache that supports promise-based values
 */
export class AsyncTTLCache<K extends string | number, V> {
	private cache = new Map<K, Promise<V>>();
	private ttlCache: TTLCache<K, V>;

	constructor(options: CacheOptions = {}) {
		this.ttlCache = new TTLCache(options);
	}

	async get(key: K, factory: () => Promise<V>): Promise<V> {
		// Check TTL cache first
		const cached = this.ttlCache.get(key);
		if (cached !== undefined) {
			return cached;
		}

		// Check if we have a pending promise
		if (this.cache.has(key)) {
			try {
				const value = await this.cache.get(key)!;
				this.ttlCache.set(key, value);
				return value;
			} catch (error) {
				// If promise rejected, remove it and try again
				this.cache.delete(key);
				throw error;
			}
		}

		// Create new promise
		const promise = factory().then(
			(value) => {
				this.ttlCache.set(key, value);
				this.cache.delete(key); // Remove promise once resolved
				return value;
			},
			(error: unknown) => {
				this.cache.delete(key); // Remove promise on error
				throw error;
			},
		);

		this.cache.set(key, promise);
		return promise;
	}

	clear(): void {
		this.cache.clear();
		this.ttlCache.clear();
	}

	destroy(): void {
		this.clear();
		this.ttlCache.destroy();
	}
}

```

---

## src/utils/url-utils.ts

```typescript
/**
 * URL validation and normalization utilities
 */

/**
 * Validate and normalize a GitHub Enterprise Server base URL
 * @param url The URL to validate
 * @returns Normalized hostname or throws error
 */
export function validateGheBaseUrl(url: string): string {
	// Remove leading/trailing whitespace
	const trimmed = url.trim();
	
	if (!trimmed) {
		throw new Error("GitHub Enterprise Server URL cannot be empty");
	}
	
	// Remove protocol if present
	let hostname = trimmed.replace(/^https?:\/\//i, "");
	
	// Remove trailing slashes and paths
	hostname = hostname.replace(/\/.*$/, "");
	
	// Validate hostname format
	if (!isValidHostname(hostname)) {
		throw new Error(
			`Invalid GitHub Enterprise Server hostname: ${hostname}\n` +
			`Expected format: github.company.com or ghe.company.internal`
		);
	}
	
	// Warn if it looks like github.com
	if (hostname === "github.com" || hostname === "api.github.com") {
		throw new Error(
			`baseUrl should not be set for github.com\n` +
			`Remove the --base-url option to use the default GitHub API`
		);
	}
	
	return hostname;
}

/**
 * Check if a string is a valid hostname
 */
function isValidHostname(hostname: string): boolean {
	// Basic hostname validation
	const hostnameRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
	
	if (!hostnameRegex.test(hostname)) {
		return false;
	}
	
	// Check for invalid characters
	if (hostname.includes("..") || hostname.includes("--")) {
		return false;
	}
	
	// Check length (max 253 chars for FQDN)
	if (hostname.length > 253) {
		return false;
	}
	
	return true;
}

/**
 * Build the API URL for a GitHub Enterprise Server
 * @param hostname The GHE hostname
 * @returns Full API URL
 */
export function buildGheApiUrl(hostname: string): string {
	return `https://${hostname}/api/v3`;
}

/**
 * Check if a URL is a GitHub Enterprise Server URL
 * @param url The URL to check
 * @returns True if it's a GHE URL
 */
export function isGheUrl(url: string): boolean {
	const normalized = url.toLowerCase();
	return !normalized.includes("github.com") && 
	       !normalized.includes("githubusercontent.com");
}
```

---

## src/utils/version.ts

```typescript
import * as fs from "node:fs/promises";

/**
 * Get the package version from package.json
 * Cached to avoid repeated file reads
 */
let cachedVersion: string | undefined;

export async function getPackageVersion(): Promise<string> {
	if (cachedVersion) {
		return cachedVersion;
	}

	try {
		const packageJsonPath = new URL("../../package.json", import.meta.url);
		const content = await fs.readFile(packageJsonPath, "utf-8");
		const pkg = JSON.parse(content) as { version: string };
		cachedVersion = pkg.version;
		return cachedVersion;
	} catch {
		// Fallback if package.json can't be read
		return "1.0.0";
	}
}
```

---

## tsconfig.json

```json
{
	"compilerOptions": {
		"target": "ES2022",
		"module": "esnext",
		"moduleResolution": "bundler",
		"lib": ["ES2022"],
		"rootDir": "./src",
		"outDir": "./dist",

		"strict": true,
		"exactOptionalPropertyTypes": true,
		"noUncheckedIndexedAccess": true,
		"noImplicitOverride": true,
		"noImplicitReturns": true,
		"noFallthroughCasesInSwitch": true,
		"noUnusedLocals": true,
		"noUnusedParameters": true,
		"forceConsistentCasingInFileNames": true,

		"useUnknownInCatchVariables": true,
		"useDefineForClassFields": true,
		"alwaysStrict": true,

		"esModuleInterop": true,
		"allowSyntheticDefaultImports": true,
		"verbatimModuleSyntax": true,

		"resolveJsonModule": true,
		"isolatedModules": true,
		"declaration": true,
		"declarationMap": true,
		"sourceMap": true,
		"noEmitOnError": true,

		"types": ["node"],
		"skipLibCheck": false,
		"allowUnusedLabels": false,
		"allowUnreachableCode": false
	},
	"include": ["src/**/*"],
	"exclude": ["node_modules", "dist", "coverage"]
}

```

---

## tsconfig.test.json

```json
{
	"extends": "./tsconfig.json",
	"compilerOptions": {
		"types": ["vitest/globals", "node"],
		"noEmit": true
	},
	"include": [
		"src/**/__tests__/**/*.ts",
		"src/**/*.test.ts",
		"src/**/*.spec.ts",
		"vitest.config.ts"
	],
	"exclude": ["node_modules", "dist"]
}

```

---

## vitest.config.ts

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globals: true,
		environment: "node",
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html", "lcov"],
			all: true,
			include: ["src/**/*.ts"],
			exclude: [
				"src/**/*.test.ts",
				"src/**/*.spec.ts",
				"src/types/**",
				"src/**/*.d.ts",
				"dist/**",
			],
			thresholds: {
				lines: 80,
				functions: 80,
				branches: 80,
				statements: 80,
			},
		},
		include: ["src/**/*.test.ts", "src/**/*.spec.ts"],
		testTimeout: 10000,
		hookTimeout: 10000,
	},
});

```

---

