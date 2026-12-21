import { describeFailure } from "../resolvers/lookup-failure.js";
import type {
	LookupFailure,
	PinResult,
	VersionComment,
} from "../types/index.js";
import { getResolutionKey } from "../utils/action-key.js";
import { classifyRef } from "../utils/ref-classifier.js";
import { EditPlanner } from "./edit-planner.js";
import type { ActionRef, VisitorContext } from "./types.js";
import { planVersionComment } from "./version-comment.js";

export abstract class IRVisitor<T = void> {
	constructor(protected context: VisitorContext) {}
	abstract onAction(action: ActionRef): void;
	abstract end(): T;
	visit(actions: ActionRef[]): T {
		for (const action of actions) this.onAction(action);
		return this.end();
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
	byType: Record<ActionRef["refType"], number>;
}

export class ScannerVisitor extends IRVisitor<ScanStatistics> {
	private stats: ScanStatistics = {
		total: 0,
		pinned: 0,
		unpinned: 0,
		skipped: { local: 0, docker: 0, dynamic: 0, alreadyPinned: 0 },
		byType: { sha: 0, tag: 0, branch: 0, digest: 0, dynamic: 0, unknown: 0 },
	};

	onAction(action: ActionRef): void {
		if (action.kind === "local" || action.kind === "docker") {
			this.stats.skipped[action.kind]++;
			return;
		}
		this.stats.total++;
		this.stats.byType[action.refType]++;
		// Dynamic references are not automatically editable. They still fail
		// a strict scan because their target cannot be verified statically.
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

type SkipReason = PinResult["actionsSkipped"][number]["reason"];

export interface PinPlan {
	editPlanner: EditPlanner;
	statistics: {
		attempted: number;
		planned: number;
		skipped: number;
		failed: number;
		aliasesSkipped: number;
	};
	skipped: Array<{ action: ActionRef; reason: SkipReason }>;
	failed: Array<Partial<LookupFailure> & { action: ActionRef; error: string }>;
	pinned: Array<ActionRef & { sha: string; versionComment?: VersionComment }>;
}

export class PinPlanVisitor extends IRVisitor<PinPlan> {
	private plan: PinPlan = {
		editPlanner: new EditPlanner(),
		statistics: {
			attempted: 0,
			planned: 0,
			skipped: 0,
			failed: 0,
			aliasesSkipped: 0,
		},
		skipped: [],
		failed: [],
		pinned: [],
	};

	private skip(action: ActionRef, reason: SkipReason): void {
		this.plan.skipped.push({ action, reason });
		this.plan.statistics.skipped++;
	}

	private fail(
		action: ActionRef,
		error: string,
		failure?: LookupFailure,
	): void {
		this.plan.failed.push({ action, error, ...failure });
		this.plan.statistics.failed++;
	}

	onAction(action: ActionRef): void {
		this.plan.statistics.attempted++;
		if (action.isDynamic || action.kind === "dynamic") {
			this.skip(action, "dynamic");
			return;
		}
		if (action.kind === "local" || action.kind === "docker") {
			this.skip(action, action.kind);
			return;
		}
		const { update } = this.context;
		if (!update && action.sha && /^[a-f0-9]{40}$/i.test(action.sha)) {
			this.skip(action, "already-pinned");
			return;
		}

		if (action.binding.sharedOutsideUses) {
			this.fail(
				action,
				"YAML anchor also used outside an action. Pin it manually.",
			);
			return;
		}
		if (action.isAlias) {
			if (!action.binding.aliasTargetPath) {
				this.fail(
					action,
					"YAML anchor is defined outside an action. Pin it manually.",
				);
				return;
			}
			// A direct uses: anchor is edited exactly once. Keep the alias intact.
			this.plan.statistics.aliasesSkipped++;
			this.plan.statistics.skipped++;
			return;
		}

		// Preserve the literal spelling of a mixed-case SHA for the source edit.
		const ref = update ? action.uses.slice(-40) : action.version || action.ref;
		if (!ref) {
			this.fail(action, "Missing action reference", { code: "unresolved_ref" });
			return;
		}
		if (classifyRef(ref).type === "short-sha") {
			this.fail(
				action,
				"Short SHA. Specify the full 40-character commit SHA.",
				{ code: "unresolved_ref" },
			);
			return;
		}
		const key = getResolutionKey(action.owner, action.repo, ref);
		const resolution = update ?? this.context.resolutions?.get(key);
		if (resolution && "code" in resolution) {
			this.fail(action, describeFailure(resolution), resolution);
			return;
		}
		if (!resolution || !/^[a-f0-9]{40}$/i.test(resolution.sha)) {
			const failure = { code: "unresolved_ref" } as const;
			this.fail(action, describeFailure(failure), failure);
			return;
		}
		const { sha } = resolution;

		// Replace just the literal ref. Never guess where a YAML escape, folded
		// line or repeated string might occur elsewhere in the document.
		const { valueRange, style, docIndex } = action.binding;
		const raw = this.context.content.slice(valueRange.start, valueRange.end);
		const quoted = style === "single" || style === "double";
		const literal = (quoted ? raw.slice(0, -1) : raw).trimEnd();
		if (!literal.endsWith(action.uses) || !action.uses.endsWith(`@${ref}`)) {
			this.fail(
				action,
				"Cannot safely edit this YAML scalar. Use a literal action reference.",
			);
			return;
		}
		const end = valueRange.start + literal.length;
		const versionComment = this.context.annotateVersion
			? planVersionComment(
					action,
					update?.tag ?? ref,
					resolution.kind,
					this.context.content,
				)
			: undefined;
		// Include the closing quote in the same edit so the comment stays outside.
		const tag = versionComment && "tag" in versionComment && versionComment.tag;
		this.plan.editPlanner.addEdit({
			range: { start: end - ref.length, end: tag ? valueRange.end : end },
			replacement: tag
				? `${sha}${this.context.content.slice(end, valueRange.end)} # ${tag}`
				: sha,
			docIndex,
		});
		this.plan.statistics.planned++;
		this.plan.pinned.push({
			...action,
			sha,
			...(versionComment && { versionComment }),
		});
	}

	end(): PinPlan {
		return this.plan;
	}
}

export function applyEdits(content: string, editPlanner: EditPlanner): string {
	return editPlanner.apply(content);
}
