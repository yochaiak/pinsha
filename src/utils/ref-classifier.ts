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
