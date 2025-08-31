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
