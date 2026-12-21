/** GitHub resolves a subdirectory action against its containing repository. */
export function getBaseRepo(repoPath: string): string {
	const separator = repoPath.indexOf("/");
	return separator === -1 ? repoPath : repoPath.slice(0, separator);
}

export function getRepoKey(owner: string, repo: string): string {
	return `${owner}/${getBaseRepo(repo)}`;
}
