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