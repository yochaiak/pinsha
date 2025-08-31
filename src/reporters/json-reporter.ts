import type { ScanReport } from "../types/index.js";
import { BaseReporter } from "./base-reporter.js";

export interface JsonReportOutput {
	schemaVersion: string;
	generator: {
		name: string;
		version: string;
	};
	metadata: {
		timestamp: string;
		securityScore?: number;
		recommendations?: Array<string>;
	};
	report: ScanReport;
}

export class JsonReporter extends BaseReporter {
	private readonly compact: boolean;
	private readonly includeMetrics: boolean;
	private readonly version: string;

	constructor(
		options: {
			compact?: boolean;
			includeMetrics?: boolean;
			version?: string;
		} = {},
	) {
		super();
		this.compact = options.compact ?? false;
		this.includeMetrics = options.includeMetrics ?? true;
		this.version = options.version || "1.0.0";
	}

	generate(report: ScanReport): string {
		const metrics = this.includeMetrics ? this.getReportMetrics(report) : null;

		const output: JsonReportOutput = {
			schemaVersion: "1.0.0",
			generator: {
				name: "pinsha",
				version: this.version,
			},
			metadata: {
				timestamp: this.formatTimestamp(report.timestamp),
				securityScore: metrics?.securityScore ?? 0,
				recommendations: metrics?.recommendations ?? [],
			},
			report,
		};

		if (!this.includeMetrics) {
			delete output.metadata.securityScore;
			delete output.metadata.recommendations;
		}

		return this.compact
			? JSON.stringify(output)
			: JSON.stringify(output, null, 2);
	}

	generateSimple(report: ScanReport): string {
		return this.compact
			? JSON.stringify(report)
			: JSON.stringify(report, null, 2);
	}
}
