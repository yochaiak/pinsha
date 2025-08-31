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