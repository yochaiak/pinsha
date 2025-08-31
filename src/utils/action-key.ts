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
