import type { ActionRef } from "../ast/types.js";
import type { GitHubAction } from "../types/index.js";
import { getRepoKey } from "./repo-utils.js";

type Action = ActionRef | GitHubAction;
interface FilterOptions {
	excludeActions?: string[];
	includeOnlyActions?: string[];
}

type Matcher = (identifier: string) => boolean;

/**
 * Only * is special. Match literal segments in order, leaving the fixed
 * prefix and suffix intact. A failed match never backtracks over earlier ones.
 */
function wildcard(pattern: string): Matcher {
	const pieces = pattern.split(/\*+/);
	const prefix = pieces.shift() ?? "";
	const suffix = pieces.pop() ?? "";
	return (id) => {
		if (!id.startsWith(prefix) || !id.endsWith(suffix)) return false;
		let cursor = prefix.length;
		for (const literal of pieces) {
			const start = id.indexOf(literal, cursor);
			if (start === -1) return false;
			cursor = start + literal.length;
		}
		return cursor <= id.length - suffix.length;
	};
}

function compile(patterns?: string[]): Matcher | undefined {
	if (!patterns?.length) return undefined;
	const exact = new Set<string>();
	const wildcards: Matcher[] = [];
	for (const pattern of patterns) {
		const normalized = pattern.toLowerCase();
		if (normalized.includes("*")) wildcards.push(wildcard(normalized));
		else exact.add(normalized);
	}
	return (id) => exact.has(id) || wildcards.some((match) => match(id));
}

function createFilter(options: FilterOptions) {
	const include = compile(options.includeOnlyActions);
	const exclude = compile(options.excludeActions);

	return (action: Action) => {
		// Repository patterns apply only to statically identifiable GitHub refs.
		// A dynamic expression must stay visible to strict checks, even with */*.
		if (
			action.isDynamic ||
			action.refType === "dynamic" ||
			action.kind === "dynamic" ||
			action.kind === "docker" ||
			action.kind === "local" ||
			action.kind === "local-action" ||
			action.kind === "local-reusable-workflow"
		) {
			return null;
		}
		const id = getRepoKey(action.owner, action.repo).toLowerCase();
		if (include && !include(id)) return "not in include list";
		if (exclude?.(id)) return "is excluded";
		return null;
	};
}

export function filterActions<T extends Action>(
	actions: T[],
	options: FilterOptions,
): T[] {
	if (!options.excludeActions?.length && !options.includeOnlyActions?.length) {
		return actions;
	}
	const reason = createFilter(options);
	return actions.filter((action) => reason(action) === null);
}

export function shouldFilterAction(
	action: Action,
	options: FilterOptions,
): boolean {
	return createFilter(options)(action) !== null;
}

export function getFilterReason(
	action: Action,
	options: FilterOptions,
): string | null {
	const reason = createFilter(options)(action);
	return reason
		? `Action ${getRepoKey(action.owner, action.repo)} ${reason}`
		: null;
}
