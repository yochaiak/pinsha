import { getRepoKey } from "./repo-utils.js";

/** Repository names are case insensitive. Git ref names and namespaces are not. */
export function getResolutionKey(
	owner: string,
	repo: string,
	ref: string,
	host?: string,
): string {
	const prefix = host && host !== "github.com" ? `${host}:` : "";
	return `${prefix}${getRepoKey(owner, repo).toLowerCase()}@${ref}`;
}

export function isRepository(owner: string, repo: string): boolean {
	return (
		/^[a-z\d][a-z\d_-]*$/i.test(owner) &&
		/^[a-z\d_.-]+$/i.test(repo) &&
		repo !== "." &&
		repo !== ".."
	);
}

/** Reject control characters, Git glob syntax and ambiguous path components. */
export function isGitRef(ref: string): boolean {
	return (
		Boolean(ref) &&
		!/[\s\p{Cc}~^:?*[\\]|\.\.|@\{|\$\{\{/u.test(ref) &&
		!ref.endsWith(".") &&
		!ref
			.split("/")
			.some((part) => !part || part.startsWith(".") || part.endsWith(".lock"))
	);
}

/** Parse remote GitHub Actions references only. */
export function parseActionString(uses: string): {
	owner: string;
	repo: string;
	subpath?: string;
	ref: string;
} | null {
	const delimiter = uses.indexOf("@");
	if (delimiter < 0) return null;
	const [owner, repo, ...parts] = uses.slice(0, delimiter).split("/");
	const ref = uses.slice(delimiter + 1);
	if (!owner || !repo || !isRepository(owner, repo) || !isGitRef(ref))
		return null;
	if (
		parts.some(
			(part) =>
				!part || part === "." || part === ".." || /[\p{Cc}\\]/u.test(part),
		)
	)
		return null;
	return {
		owner,
		repo,
		ref,
		...(parts.length > 0 && { subpath: parts.join("/") }),
	};
}
