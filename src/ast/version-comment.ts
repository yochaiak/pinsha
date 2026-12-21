import type { ResolvedRef, VersionComment } from "../types/index.js";
import type { ActionRef } from "./types.js";

// A moving v1 or v1.2 is intentionally insufficient. Numeric prerelease
// identifiers forbid leading zeroes, while build metadata permits them.
const exactSemver =
	/^v?(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isExactVersion(tag: string): boolean {
	const version = exactSemver.exec(tag);
	return Boolean(
		version && !version[1]?.split(".").some((part) => /^0\d+$/.test(part)),
	);
}

export function planVersionComment(
	action: ActionRef,
	ref: string,
	kind: ResolvedRef["kind"],
	content: string,
): VersionComment {
	// Ref classification alone cannot distinguish a tag from a same-named branch.
	if (kind === "branch") return { skipped: "Resolved to a branch." };
	if (kind !== "tag") return { skipped: "No verified tag." };
	const tag = ref.replace(/^refs\/tags\//, "");
	if (!isExactVersion(tag))
		return { skipped: "Tag is not an exact SemVer release." };

	const { inFlow, anchorName, style, valueRange } = action.binding;
	if (inFlow) return { skipped: "Flow-style YAML." };
	if (anchorName) return { skipped: "Anchored YAML value." };
	if (style === "blockLiteral" || style === "blockFolded")
		return { skipped: "Block scalar." };

	// A '#' is safe only after a complete, literal, single-line uses entry.
	// Keep spacing, comments and line endings outside the replacement.
	const { start, end } = valueRange;
	const quote = style === "single" ? "'" : style === "double" ? '"' : "";
	const prefix = content.slice(content.lastIndexOf("\n", start - 1) + 1, start);
	if (
		content.slice(start, end) !== `${quote}${action.uses}${quote}` ||
		!/^[ \t]*(?:-[ \t]+)?(?:uses|'uses'|"uses")[ \t]*:[ \t]+$/i.test(prefix)
	)
		return { skipped: "Ambiguous or multiline YAML value." };
	const newline = content.indexOf("\n", end);
	const suffix = content.slice(end, newline === -1 ? content.length : newline);
	if (/^[ \t]*#/.test(suffix)) return { skipped: "Existing comment." };
	if (!/^[ \t]*\r?$/.test(suffix)) return { skipped: "Ambiguous YAML suffix." };
	return { tag };
}
