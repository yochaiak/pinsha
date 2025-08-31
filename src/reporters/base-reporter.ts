import type { ScanReport } from "../types/index.js";
import {
	formatTimestamp,
	getMetrics,
	type ReportMetrics,
} from "../utils/report-metrics.js";

export abstract class BaseReporter {
	abstract generate(report: ScanReport): string;

	protected getReportMetrics(report: ScanReport): ReportMetrics {
		// Check if it's a ScanReport (has 'results' property)
		if ("results" in report) {
			// ScanReport already has summary with securityScore and recommendations
			return {
				securityScore: report.summary.securityScore,
				recommendations: report.summary.recommendations,
			};
		}

		// It's a PinshaReport
		return getMetrics(report);
	}

	protected formatTimestamp(timestamp: string | Date): string {
		return formatTimestamp(timestamp);
	}
}
