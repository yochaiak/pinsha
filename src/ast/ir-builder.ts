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
