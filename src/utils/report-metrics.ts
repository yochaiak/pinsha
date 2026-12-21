import type { CLIOptions, GitHubAction, ScanReport } from "../types/index.js";

export function actionStatus(action: GitHubAction) {
	switch (action.kind) {
		case "docker":
		case "local":
		case "local-action":
		case "local-reusable-workflow":
			return "Skipped";
		case "dynamic":
			return "Unpinned (dynamic)";
	}
	if (action.isDynamic) return "Unpinned (dynamic)";
	return action.sha && /^[a-f0-9]{40}$/i.test(action.sha)
		? "Pinned"
		: "Unpinned";
}

export const noChangedInputs =
	"No changed workflows or action manifests selected.";

type ScanScope = Pick<
	CLIOptions,
	"repository" | "traceLocal" | "files" | "changedFrom"
>;

function previewHint(scope: ScanScope): string {
	if (scope.files)
		return "Preview with 'pinsha pin --file PATH --patch'. Repeat --file for each affected workflow or action manifest.";
	if (scope.changedFrom !== undefined && !scope.traceLocal)
		return "Preview with 'pinsha pin --changed-from BASE --patch' using the same local Git commit.";
	if (scope.traceLocal)
		return "Preview with 'pinsha pin --patch' and explicitly select the affected workflow directories or action manifests.";
	if (scope.repository)
		return "Preview a patch with 'pinsha pin --repository --patch' and reuse any --manifest flags.";
	return "Preview changes with 'pinsha pin --dry-run' and review the resolved commits.";
}

export function getMetrics(
	report: Pick<ScanReport, "results" | "totalPinned" | "totalUnpinned">,
	scope: ScanScope = {},
): ScanReport["summary"] {
	const { results, totalUnpinned, totalPinned } = report;
	const total = totalPinned + totalUnpinned;
	if (results.some((result) => result.trace?.errors.length)) {
		return {
			pinCoverage: null,
			recommendations: [
				"Local trace incomplete. Resolve the reported local references and scan again.",
			],
		};
	}
	if (results.some((result) => result.parseErrors?.length)) {
		return {
			pinCoverage: null,
			recommendations: ["Fix the workflow parse errors and scan again."],
		};
	}
	if (total === 0) {
		if (scope.changedFrom !== undefined)
			return {
				pinCoverage: null,
				recommendations: [
					results.length
						? "No remote actions found. Check the --changed-from selection and filters."
						: noChangedInputs,
				],
			};
		return {
			pinCoverage: null,
			recommendations: [
				scope.files
					? "No remote actions found. Check the --file selection and filters."
					: "No remote actions found. Check the workflow path and filters.",
			],
		};
	}
	const recommendations: string[] = [];
	if (totalUnpinned) {
		const dynamic = results.reduce(
			(count, result) =>
				count +
				result.actions.filter(
					(action) => actionStatus(action) === "Unpinned (dynamic)",
				).length,
			0,
		);
		if (totalUnpinned > dynamic) recommendations.push(previewHint(scope));
		if (dynamic)
			recommendations.push(
				"Review dynamic references manually. Pinsha cannot resolve them.",
			);
	} else {
		const flags = [
			scope.files ? "--file PATH" : "",
			scope.changedFrom !== undefined ? "--changed-from BASE" : "",
			scope.repository ? "--repository" : "",
			scope.traceLocal ? "--trace-local" : "",
		]
			.filter(Boolean)
			.join(" ");
		recommendations.push(
			flags
				? `Run 'pinsha validate ${flags}' with the same discovery settings to check the pinned commits.`
				: "Run 'pinsha validate' to check that GitHub can resolve the pinned commits.",
		);
	}
	// Reserve 100% for complete coverage, even in very large repositories.
	const pinCoverage = totalUnpinned
		? Math.min(99.9, Math.round((totalPinned / total) * 1000) / 10)
		: 100;
	return { pinCoverage, recommendations };
}
