import type { ScanReport } from "../types/index.js";
import type { Reporter } from "./base-reporter.js";

export const SCAN_SCHEMA_VERSION = "2.0.0";

export class JsonReporter implements Reporter {
	constructor(private readonly version: string) {}

	generate(report: ScanReport): string {
		return JSON.stringify(
			{
				schemaVersion: SCAN_SCHEMA_VERSION,
				generator: { name: "pinsha", version: this.version },
				metadata: { timestamp: report.timestamp, ...report.summary },
				report,
			},
			null,
			2,
		);
	}
}
