import type { ActionRef } from "../ast/types.js";
import { getBaseRepo } from "../utils/repo-utils.js";

export interface PendingRef {
	owner: string;
	repo: string;
	ref: string;
}

/** Keep only editable lookup keys, never source bindings or entire documents. */
export function pendingRefs(actions: readonly ActionRef[]): PendingRef[] {
	const pending: PendingRef[] = [];
	for (const action of actions) {
		const ref = action.ref || action.version;
		if (
			!ref ||
			action.isAlias ||
			action.binding.sharedOutsideUses ||
			action.sha ||
			action.isDynamic ||
			(action.kind !== "step" && action.kind !== "reusable-workflow") ||
			/^[a-f0-9]{7,40}$/i.test(ref)
		)
			continue;
		pending.push({ owner: action.owner, repo: getBaseRepo(action.repo), ref });
	}
	return pending;
}
