import type { ScanCommandResult } from "../utils/command-result.js";
import { ExitCode } from "../utils/exit-manager.js";

const incomplete = {
	outputs: "complete=false\n",
	summary:
		"### Pinsha\n\n**Scan incomplete.** Totals and pin coverage are unavailable. Check the scan logs for missing files or invalid inputs.\n",
};

function count(value: number): boolean {
	return Number.isSafeInteger(value) && value >= 0;
}

/** Only fixed labels and validated numbers cross the runner file boundary. */
export function actionSummary(result?: ScanCommandResult) {
	if (
		!result ||
		(result.exitCode !== ExitCode.SUCCESS &&
			result.exitCode !== ExitCode.STRICT_MODE_VIOLATION)
	)
		return incomplete;

	const {
		totalFiles,
		totalActions,
		totalPinned,
		totalUnpinned,
		pinCoverage,
		baseline,
	} = result.data;
	const skipped = totalActions - totalPinned - totalUnpinned;
	if (
		!totalFiles ||
		![totalFiles, totalActions, totalPinned, totalUnpinned, skipped].every(
			count,
		)
	)
		return incomplete;

	const outputs = [
		"complete=true",
		`files=${totalFiles}`,
		`pinned=${totalPinned}`,
		`unpinned=${totalUnpinned}`,
		`skipped=${skipped}`,
	];
	let coverage = "No remote references to check";
	if (totalPinned || totalUnpinned) {
		if (
			pinCoverage === null ||
			!Number.isFinite(pinCoverage) ||
			pinCoverage < 0 ||
			pinCoverage > 100
		)
			return incomplete;
		outputs.push(`pin-coverage=${pinCoverage}`);
		coverage = `Pin coverage ${pinCoverage}%`;
	}
	const status =
		result.exitCode === ExitCode.STRICT_MODE_VIOLATION
			? "Strict check failed"
			: "Scan complete";
	const summary = [
		"### Pinsha",
		"",
		`**${status}** · ${coverage}`,
		"",
		"| Files checked | Pinned | Unpinned | Skipped |",
		"| ---: | ---: | ---: | ---: |",
		`| ${totalFiles} | ${totalPinned} | ${totalUnpinned} | ${skipped} |`,
	];
	if (baseline) {
		const { new: added, existing, resolved } = baseline;
		if (
			![added, existing, resolved].every(count) ||
			added + existing !== totalUnpinned
		)
			return incomplete;
		outputs.push(
			`new=${added}`,
			`existing=${existing}`,
			`resolved=${resolved}`,
		);
		summary.push(
			"",
			"#### Baseline",
			"",
			"| New | Existing | Resolved |",
			"| ---: | ---: | ---: |",
			`| ${added} | ${existing} | ${resolved} |`,
		);
	}
	// The two fixed-size tables stay below 1 KiB for any supported counts.
	return {
		outputs: `${outputs.join("\n")}\n`,
		summary: `${summary.join("\n")}\n`,
	};
}
