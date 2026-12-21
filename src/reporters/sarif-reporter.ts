import { posix, win32 } from "node:path";
import {
	type CLIOptions,
	parseErrorPositions,
	type ScanReport,
	type SourcePosition,
} from "../types/index.js";
import { inlineText } from "../utils/format.js";
import { getRepoKey } from "../utils/repo-utils.js";
import { actionStatus } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import type { Reporter } from "./base-reporter.js";

const repository = "https://github.com/yochaiak/pinsha";
const baseId = "%SRCROOT%";
const rules = [
	{
		id: "pinsha/unpinned-ref",
		name: "UnpinnedActionReference",
		shortDescription: {
			text: "GitHub Actions reference lacks a full commit SHA",
		},
		help: {
			text: "Review the intended release, then replace its tag or branch with the full 40-character commit SHA. Preview the change with pinsha pin --dry-run.",
		},
	},
	{
		id: "pinsha/dynamic-ref",
		name: "DynamicActionReference",
		shortDescription: {
			text: "GitHub Actions reference contains an expression",
		},
		help: {
			text: "Inspect the possible targets and replace the expression with a static reference to a reviewed 40-character commit SHA.",
		},
	},
] as const;

/** SARIF locations are relative to the repository, even for scans of a subdirectory. */
function relativePath(
	file: string,
	workspace: string,
	directory = false,
): string {
	const paths = /^[a-z]:[\\/]|^\\\\/i.test(workspace) ? win32 : posix;
	const relative = paths.relative(workspace, paths.resolve(file));
	const segments = relative.split(paths.sep);
	if (
		(!relative && !directory) ||
		paths.isAbsolute(relative) ||
		segments.some((part) => part === ".." || /[\\:\p{Cc}]/u.test(part))
	)
		throw new Error(
			"SARIF requires paths inside the repository. Run the scan from the checkout root.",
		);
	return segments.map((part) => encodeURIComponent(part)).join("/");
}

function location(uri: string, position?: SourcePosition) {
	return {
		physicalLocation: {
			artifactLocation: { uri, uriBaseId: baseId },
			...(position && {
				region: { startLine: position.line, startColumn: position.column },
			}),
		},
	};
}

function notification(text: string, uri?: string, position?: SourcePosition) {
	return {
		level: "error",
		message: { text: inlineText(sanitizeError(text)) },
		...(uri && { locations: [location(uri, position)] }),
	};
}

export class SarifReporter implements Reporter {
	private readonly requireFiles: boolean;
	private readonly workspace = process.env.GITHUB_WORKSPACE || process.cwd();

	constructor(
		private readonly version: string,
		options: Pick<
			CLIOptions,
			"strictMode" | "baseline" | "workflowsPath" | "changedFrom"
		> = {},
	) {
		// Refuse out-of-scope directories before the scan reads any workflow.
		if (options.workflowsPath)
			relativePath(options.workflowsPath, this.workspace, true);
		this.requireFiles =
			options.baseline !== undefined ||
			(!!options.strictMode && options.changedFrom === undefined);
	}

	generate(report: ScanReport): string {
		const results = [];
		const notifications = [];
		if (this.requireFiles && !report.results.length)
			notifications.push(notification("No workflow files found."));
		for (const file of report.results) {
			const uri = relativePath(file.file, this.workspace);
			for (const error of file.parseErrors ?? []) {
				notifications.push(
					notification(
						`Cannot parse workflow. ${error}`,
						uri,
						file[parseErrorPositions]?.get(error),
					),
				);
			}
			for (const error of file.trace?.errors ?? [])
				notifications.push(
					notification(`Local trace incomplete. ${error.message}`, uri, error),
				);

			for (const action of file.actions) {
				const status = actionStatus(action);
				if (status === "Pinned" || status === "Skipped") continue;
				const dynamic = status === "Unpinned (dynamic)";
				const ruleIndex = dynamic ? 1 : 0;
				const text = dynamic
					? "Review the dynamic reference and replace it with a static commit SHA."
					: `Pin ${getRepoKey(action.owner, action.repo)} to a full 40-character commit SHA.`;
				results.push({
					ruleId: rules[ruleIndex].id,
					ruleIndex,
					level: "warning",
					message: { text: sanitizeError(text) },
					locations: [location(uri, action)],
					...(action.baselineStatus && {
						baselineState:
							action.baselineStatus === "existing" ? "unchanged" : "new",
					}),
				});
			}
		}

		// GitHub's upload-sarif action computes primaryLocationLineHash from
		// the checkout. Never substitute a hash of the mutable line number.
		const run = {
			tool: {
				driver: {
					name: "Pinsha",
					semanticVersion: this.version,
					informationUri: repository,
					rules: rules.map((rule) => ({
						...rule,
						defaultConfiguration: { level: "warning" },
						properties: {
							precision: "high",
							"problem.severity": "warning",
							tags: ["github-actions", "supply-chain"],
						},
					})),
				},
			},
			columnKind: "utf16CodeUnits",
			// SARIF section 3.14.14 permits omitting a machine-specific absolute URI.
			originalUriBaseIds: {
				[baseId]: { description: { text: "Repository root" } },
			},
			invocations: [
				{
					executionSuccessful: !notifications.length,
					toolExecutionNotifications: notifications,
				},
			],
			...(report.baseline && { properties: { baseline: report.baseline } }),
			results,
		};
		return JSON.stringify(
			{
				$schema: "https://json.schemastore.org/sarif-2.1.0.json",
				version: "2.1.0",
				runs: [run],
			},
			null,
			2,
		);
	}
}
