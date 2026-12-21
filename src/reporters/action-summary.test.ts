import { describe, expect, it } from "vitest";
import type { ScanCommandResult } from "../utils/command-result.js";
import { actionSummary } from "./action-summary.js";

const result: ScanCommandResult = {
	exitCode: 0,
	success: true,
	warnings: ["### untrusted notice"],
	data: {
		totalFiles: 2,
		totalActions: 5,
		totalPinned: 3,
		totalUnpinned: 1,
		pinCoverage: 75,
	},
};

describe("GitHub Actions summary", () => {
	it("exposes only fixed names and numbers with no raw diagnostics", () => {
		const { outputs, summary } = actionSummary(result);
		expect(outputs).toBe(
			"complete=true\nfiles=2\npinned=3\nunpinned=1\nskipped=1\npin-coverage=75\n",
		);
		expect(summary).toContain("**Scan complete** · Pin coverage 75%");
		expect(summary).toContain("| 2 | 3 | 1 | 1 |");
		expect(summary).not.toMatch(/untrusted|Baseline/);
	});

	it("retains baseline totals when strict policy fails", () => {
		const { outputs, summary } = actionSummary({
			...result,
			exitCode: 4,
			success: false,
			data: { ...result.data, baseline: { new: 1, existing: 0, resolved: 3 } },
		});
		expect(outputs).toContain("new=1\nexisting=0\nresolved=3\n");
		expect(summary).toContain("Strict check failed");
		expect(summary).toContain("| 1 | 0 | 3 |");
	});

	it("distinguishes skipped-only workflows from a failed scan", () => {
		const { outputs, summary } = actionSummary({
			...result,
			data: {
				...result.data,
				totalPinned: 0,
				totalUnpinned: 0,
				pinCoverage: null,
			},
		});
		expect(outputs).toContain("complete=true");
		expect(outputs).toContain("skipped=5");
		expect(outputs).not.toContain("pin-coverage");
		expect(summary).toContain("No remote references");
	});

	it("never emits counts for absent, incomplete or inconsistent results", () => {
		const incomplete = actionSummary();
		expect(incomplete.outputs).toBe("complete=false\n");
		expect(incomplete.summary).toContain("Scan incomplete");
		expect(
			actionSummary({ ...result, exitCode: 1, error: "[hidden](link)" }),
		).toEqual(incomplete);
		for (const update of [
			{ totalFiles: 0 },
			{ totalActions: 1 },
			{ totalUnpinned: -1 },
			{ pinCoverage: null },
			{ pinCoverage: Number.NaN },
			{ pinCoverage: 101 },
			{ pinCoverage: -1 },
			{ baseline: { new: 1, existing: 1, resolved: 0 } },
			{ baseline: { new: 1, existing: 0, resolved: 1.5 } },
		])
			expect(
				actionSummary({ ...result, data: { ...result.data, ...update } }),
			).toEqual(incomplete);
	});

	it("bounds the summary even for very large counts", () => {
		const max = Number.MAX_SAFE_INTEGER;
		const { outputs, summary } = actionSummary({
			...result,
			data: {
				totalFiles: max,
				totalActions: max,
				totalPinned: 0,
				totalUnpinned: max,
				pinCoverage: 0,
				baseline: { new: max, existing: 0, resolved: max },
			},
		});
		expect(outputs).toContain("complete=true");
		expect(Buffer.byteLength(summary)).toBeLessThan(1024);
	});
});
