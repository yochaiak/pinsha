import type { ScanReport } from "../types/index.js";

export interface Reporter {
	generate(report: ScanReport): string;
}
