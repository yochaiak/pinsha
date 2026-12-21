export type RefType =
	"sha" | "short-sha" | "tag" | "branch" | "digest" | "dynamic" | "unknown";

export interface RefClassification {
	type: RefType;
	isPinned: boolean;
	value: string;
	normalized: string;
	confidence: "high" | "medium" | "low";
	metadata?: {
		isSemver?: boolean;
		length?: number;
		rejectionReason?: string;
	};
}

const semver = /^v?\d+(?:\.\d+){0,2}(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
const branchName =
	/^(?:main|master|develop|development|staging|production|dev|prod|qa|uat|release|hotfix|feature|bugfix|patch)$/i;
const branchPrefix =
	/^(?:release|feature|bugfix|hotfix|patch|chore|docs|style|refactor|perf|test|build|ci|dependabot|renovate|greenkeeper)\//;

/** A bare name may be either a tag or branch. Never use the heuristic for lookups. */
export function classifyRef(ref: string): RefClassification {
	const normalized = ref.trim();
	const base = {
		value: ref,
		normalized,
		isPinned: false,
		confidence: "high" as const,
	};
	if (!normalized) return { ...base, type: "unknown", confidence: "low" };
	if (normalized.includes("${{")) return { ...base, type: "dynamic" };
	if (/^sha256:[a-f0-9]{64}$/i.test(normalized)) {
		return {
			...base,
			type: "digest",
			isPinned: true,
			normalized: normalized.toLowerCase(),
		};
	}
	if (/^[a-f0-9]{40}$/i.test(normalized)) {
		return {
			...base,
			type: "sha",
			isPinned: true,
			normalized: normalized.toLowerCase(),
			metadata: { length: 40 },
		};
	}
	if (/^[a-f0-9]{7,39}$/i.test(normalized)) {
		return {
			...base,
			type: "short-sha",
			metadata: {
				length: normalized.length,
				rejectionReason:
					"Short SHAs are not accepted. Use a full 40-character SHA.",
			},
		};
	}

	// Explicit namespaces always win over guesses about the name.
	if (normalized.startsWith("refs/tags/")) {
		return {
			...base,
			type: "tag",
			metadata: {
				isSemver: semver.test(normalized.slice("refs/tags/".length)),
			},
		};
	}
	if (
		normalized.startsWith("refs/heads/") ||
		normalized.startsWith("refs/pull/") ||
		branchName.test(normalized) ||
		branchPrefix.test(normalized)
	) {
		return { ...base, type: "branch" };
	}
	if (semver.test(normalized)) {
		return {
			...base,
			type: "tag",
			confidence: "medium",
			metadata: { isSemver: true },
		};
	}
	return { ...base, type: "tag", confidence: "low" };
}

export function shouldPin(classification: RefClassification): boolean {
	return classification.type === "tag" || classification.type === "branch";
}

export function describeRef(classification: RefClassification): string {
	switch (classification.type) {
		case "sha":
			return `SHA (${classification.value})`;
		case "short-sha":
			return `Short SHA (${classification.metadata?.length} chars). Provide the full SHA.`;
		case "tag":
			return `${classification.metadata?.isSemver ? "Semver tag" : "Tag"} (${classification.value})`;
		case "branch":
			return `Branch (${classification.value})`;
		case "digest":
			return "Docker digest";
		case "dynamic":
			return "Dynamic expression";
		case "unknown":
			return `Unknown ref (${classification.value})`;
	}
}

export function areRefsEquivalent(ref1: string, ref2: string): boolean {
	return classifyRef(ref1).normalized === classifyRef(ref2).normalized;
}
