/**
 * Visitor Pattern for IR traversal
 * Base class and implementations for scanning and pinning
 */

import { getResolutionKey } from "../utils/action-key.js";
import { getBaseRepo } from "../utils/repo-utils.js";
import { EditPlanner, type PlannedEdit } from "./edit-planner.js";
import type { ActionRef, VisitorContext } from "./types.js";

/**
 * Base visitor class for IR traversal
 */
export abstract class IRVisitor<T = void> {
	protected context: VisitorContext;

	constructor(context: VisitorContext) {
		this.context = context;
	}

	/**
	 * Called for each action in the IR
	 */
	abstract onAction(action: ActionRef): void;

	/**
	 * Called after all actions have been visited
	 */
	abstract end(): T;

	/**
	 * Visit all actions in sequence
	 */
	visit(actions: ActionRef[]): T {
		for (const action of actions) {
			this.onAction(action);
		}
		return this.end();
	}
}

/**
 * Scanner visitor - collects statistics about actions
 */
export class ScannerVisitor extends IRVisitor<ScanStatistics> {
	private stats: ScanStatistics = {
		total: 0,
		pinned: 0,
		unpinned: 0,
		skipped: {
			local: 0,
			docker: 0,
			dynamic: 0,
			alreadyPinned: 0,
		},
		byType: {
			sha: 0,
			tag: 0,
			branch: 0,
			digest: 0,
			dynamic: 0,
			unknown: 0,
		},
	};

	onAction(action: ActionRef): void {
		this.stats.total++;

		// Count by kind
		if (action.kind === "local") {
			this.stats.skipped.local++;
			return;
		}

		if (action.kind === "docker") {
			// Docker with sha256 digest is considered pinned
			if (action.sha && action.refType === "digest") {
				this.stats.pinned++;
				this.stats.skipped.alreadyPinned++;
			} else {
				// Docker without digest is unpinned
				this.stats.unpinned++;
				this.stats.skipped.docker++;
			}
			return;
		}

		if (action.isDynamic || action.kind === "dynamic") {
			this.stats.skipped.dynamic++;
			this.stats.byType.dynamic++;
			return;
		}

		// Count by ref type
		this.stats.byType[action.refType]++;

		// Check if pinned (only full SHA is considered pinned)
		if (action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) {
			this.stats.pinned++;
			this.stats.skipped.alreadyPinned++;
		} else {
			this.stats.unpinned++;
		}
	}

	end(): ScanStatistics {
		return this.stats;
	}
}

export interface ScanStatistics {
	total: number;
	pinned: number;
	unpinned: number;
	skipped: {
		local: number;
		docker: number;
		dynamic: number;
		alreadyPinned: number;
	};
	byType: {
		sha: number;
		tag: number;
		branch: number;
		digest: number;
		dynamic: number;
		unknown: number;
	};
}

/**
 * Pin planning visitor - creates text edits for pinning actions
 */
export class PinPlanVisitor extends IRVisitor<PinPlan> {
	private editPlanner = new EditPlanner();
	private processedAnchors = new Set<string>();
	private statistics = {
		attempted: 0,
		planned: 0,
		skipped: 0,
		failed: 0,
		aliasesSkipped: 0,
	};
	private skipped: Array<{ action: ActionRef; reason: string }> = [];
	private failed: Array<{ action: ActionRef; error: string }> = [];
	private pinned: ActionRef[] = [];

	onAction(action: ActionRef): void {
		this.statistics.attempted++;

		// Skip dynamic actions
		if (action.isDynamic || action.kind === "dynamic") {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "dynamic" });
			return;
		}

		// Skip local actions
		if (action.kind === "local") {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "local" });
			return;
		}

		// Skip Docker actions (unless we support digest pinning)
		if (action.kind === "docker") {
			if (action.sha) {
				this.statistics.skipped++;
				this.skipped.push({ action, reason: "already-pinned" });
			} else {
				this.statistics.skipped++;
				this.skipped.push({ action, reason: "docker" });
			}
			return;
		}

		// Skip if already pinned (full SHA)
		if (action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) {
			this.statistics.skipped++;
			this.skipped.push({ action, reason: "already-pinned" });
			return;
		}

		// Handle aliases - only process the anchor once
		if (action.isAlias) {
			this.statistics.aliasesSkipped++;
			// Don't create edits for aliases, they'll be updated via their anchor
			return;
		}

		// If this is an anchor that we've already processed, skip
		if (action.anchorName && this.processedAnchors.has(action.anchorName)) {
			return;
		}

		// Get resolution for this action using canonical key
		const ref = action.version || action.ref || action.sha || "main";
		const baseRepo = getBaseRepo(action.repo);
		const key = getResolutionKey(action.owner, baseRepo, ref);
		const sha = this.context.resolutions?.get(key);

		if (!sha) {
			this.statistics.failed++;
			this.failed.push({ action, error: `No resolution found for ${key}` });
			return;
		}

		// Create edit for this action
		if (this.addEdit(action, sha)) {
			this.statistics.planned++;
			this.pinned.push({ ...action, sha });

			// Mark anchor as processed
			if (action.anchorName) {
				this.processedAnchors.add(action.anchorName);
			}
		} else {
			this.statistics.failed++;
			this.failed.push({ action, error: "Failed to create edit" });
		}
	}

	end(): PinPlan {
		return {
			editPlanner: this.editPlanner,
			statistics: this.statistics,
			skipped: this.skipped,
			failed: this.failed,
			pinned: this.pinned,
		};
	}

	/**
	 * Add a text edit for pinning an action
	 */
	private addEdit(action: ActionRef, sha: string): boolean {
		try {
			const { valueRange, style, docIndex } = action.binding;

			// Get the part before @ to preserve subpaths
			const leftAt = action.uses.split("@")[0];
			const newValue = `${leftAt}@${sha}`;

			// Create planned edit with style preservation
			const edit: PlannedEdit = {
				range: {
					start: valueRange.start,
					end: valueRange.end,
				},
				replacement: newValue,
				docIndex,
				preserveStyle: style,
			};

			this.editPlanner.addEdit(edit);
			return true;
		} catch {
			return false;
		}
	}
}

export interface PinPlan {
	editPlanner: EditPlanner;
	statistics: {
		attempted: number;
		planned: number;
		skipped: number;
		failed: number;
		aliasesSkipped: number;
	};
	skipped: Array<{ action: ActionRef; reason: string }>;
	failed: Array<{ action: ActionRef; error: string }>;
	pinned: ActionRef[];
}

/**
 * Apply text edits to content using the edit planner
 */
export function applyEdits(content: string, editPlanner: EditPlanner): string {
	try {
		editPlanner.validate();
		return editPlanner.apply(content);
	} catch (error) {
		const errorMsg = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Failed to apply changes to workflow file: ${errorMsg}\n` +
			`This may indicate a conflict or invalid edit. Please check the file manually.`
		);
	}
}
