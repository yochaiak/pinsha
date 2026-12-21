import { DocumentRegistry } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import type { ActionRef, ResolutionMap } from "../ast/types.js";
import { applyEdits, PinPlanVisitor } from "../ast/visitor.js";
import { apiFailure } from "../resolvers/lookup-failure.js";
import { Resolver } from "../resolvers/resolver-interface.js";
import type {
	GitHubAction,
	LookupResult,
	PinResult,
	PinUpdate,
} from "../types/index.js";
import { filterActions } from "../utils/action-filter.js";
import { getResolutionKey } from "../utils/action-key.js";
import { mapLimit } from "../utils/concurrency.js";
import type { GitResolverOptions } from "../utils/git-resolver.js";
import { getRepoKey } from "../utils/repo-utils.js";
import { type PendingRef, pendingRefs } from "./pin-refs.js";
import { toGitHubAction } from "./scanner.js";

interface PinnerOptions extends GitResolverOptions {
	annotateVersion?: boolean;
	maxConcurrency?: number;
	useGitResolverFirst?: boolean;
	excludeActions?: string[];
	includeOnlyActions?: string[];
}

/** Exact repository and full SHA scope, shared by selection and the final edit pass. */
export function matchesPin(
	action: ActionRef | GitHubAction,
	selection: Pick<PinUpdate, "repository" | "from">,
): boolean {
	return (
		(action.kind === "step" || action.kind === "reusable-workflow") &&
		action.sha === selection.from &&
		getRepoKey(action.owner, action.repo).toLowerCase() ===
			selection.repository.toLowerCase()
	);
}

export class ActionPinner {
	private readonly resolver: Resolver;
	private readonly registry = new DocumentRegistry();
	private readonly irBuilder = new IRBuilder();
	private prepared: ResolutionMap | undefined;

	constructor(
		githubToken?: string,
		private readonly options: PinnerOptions = {},
	) {
		this.resolver = new Resolver({ ...options, githubToken });
	}

	/** Never permit an update to fall back from a missing tag to a branch. */
	async resolveTag(
		owner: string,
		repo: string,
		tag: string,
	): Promise<LookupResult> {
		const ref = `refs/tags/${tag}`;
		const result = (await this.resolver.resolveBatch(owner, repo, [ref])).get(
			ref,
		);
		if (
			!result ||
			("sha" in result &&
				(result.kind !== "tag" || !/^[a-f0-9]{40}$/i.test(result.sha)))
		) {
			return { code: "unresolved_ref" };
		}
		return result;
	}

	async pinActions(
		fileContent: string,
		expectedActions?: GitHubAction[],
		dryRun = false,
		filePath = "",
		update?: PinUpdate,
	): Promise<PinResult> {
		const cached = this.registry.load(filePath, fileContent);
		const parsed = this.irBuilder.build(cached);
		if (parsed.errors.length)
			throw new Error(`Cannot parse workflow: ${parsed.errors.join(", ")}`);
		const actions = filterActions(parsed.actions, this.options);

		// Re-read the file for precise source ranges. Do not pin actions added or
		// changed after the initial scan.
		if (
			expectedActions &&
			(expectedActions.length !== actions.length ||
				expectedActions.some((a, i) => {
					const action = actions[i];
					return (
						!action ||
						a.uses !== action.uses ||
						(update &&
							(a.line !== action.line ||
								a.kind !== toGitHubAction(action).kind))
					);
				}))
		) {
			throw new Error(
				"Workflow actions changed during pinning. Review the changes and retry.",
			);
		}

		const selected = update
			? actions.filter((action) => matchesPin(action, update))
			: actions;
		const plan = new PinPlanVisitor({
			annotateVersion: this.options.annotateVersion ?? false,
			filePath,
			content: fileContent,
			eol: cached.eol,
			...(update
				? { update }
				: {
						resolutions:
							this.prepared ??
							(await this.buildResolutions(pendingRefs(actions))),
					}),
		}).visit(selected);

		let updatedContent = fileContent;
		if (plan.pinned.length) {
			// Exercise the same edit plan in preview and write mode.
			const candidate = applyEdits(fileContent, plan.editPlanner);
			const check = this.irBuilder.build(
				this.registry.load(filePath, candidate),
			);
			if (
				check.errors.length ||
				check.actions.length !== parsed.actions.length
			) {
				throw new Error("Refusing to save an invalid workflow after pinning.");
			}
			if (
				update &&
				!plan.failed.length &&
				parsed.actions.some((action, index) => {
					const expected = matchesPin(action, update)
						? action.uses.slice(0, -40) + update.sha
						: action.uses;
					return expected !== check.actions[index]?.uses;
				})
			) {
				throw new Error(
					"The edit did not preserve the expected workflow references.",
				);
			}
			if (!dryRun) updatedContent = candidate;
		}

		return {
			file: filePath,
			originalContent: fileContent,
			updatedContent,
			actionsPinned: plan.pinned.map((action) => ({
				...toGitHubAction(action),
				refType: "sha",
				pinnedBy: "sha",
				sha: action.sha,
				originalVersion: update?.from || action.ref || action.version || "",
				...(action.versionComment && { versionComment: action.versionComment }),
			})),
			actionsSkipped: plan.skipped.map(({ action, reason }) => ({
				action: toGitHubAction(action),
				reason,
			})),
			actionsFailed: plan.failed.map(({ action, ...failure }) => ({
				action: toGitHubAction(action),
				...failure,
			})),
			success: !plan.failed.length,
		};
	}

	/** Freeze the selected refs before the first file is edited. */
	async prepare(pending: PendingRef[]): Promise<void> {
		this.prepared = await this.buildResolutions(pending);
	}

	private async buildResolutions(
		pending: PendingRef[],
	): Promise<ResolutionMap> {
		const byRepo = new Map<
			string,
			{ owner: string; repo: string; refs: Set<string> }
		>();
		for (const { owner, repo, ref } of pending) {
			const key = getRepoKey(owner, repo).toLowerCase();
			const batch = byRepo.get(key) ?? { owner, repo, refs: new Set<string>() };
			batch.refs.add(ref);
			byRepo.set(key, batch);
		}

		const resolutions: ResolutionMap = new Map();
		await mapLimit(
			[...byRepo.values()],
			this.options.maxConcurrency ?? 5,
			async ({ owner, repo, refs }) => {
				try {
					const results = await this.resolver.resolveBatch(owner, repo, [
						...refs,
					]);
					for (const [ref, result] of results) {
						resolutions.set(getResolutionKey(owner, repo, ref), result);
					}
				} catch (error) {
					// A failed batch must not suppress another repository's edits.
					const failure = apiFailure(error);
					for (const ref of refs)
						resolutions.set(getResolutionKey(owner, repo, ref), failure);
				}
			},
		);
		return resolutions;
	}

	destroy(): void {
		this.prepared = undefined;
		this.registry.clear();
		this.resolver.clearCaches();
	}
}
