import type { BaselineCounts } from "../types/index.js";

export interface CommandResult<T = unknown> {
	success: boolean;
	data?: T;
	error?: string;
	warnings: Array<string>;
	exitCode?: number;
}

export interface ScanCommandResult extends CommandResult {
	data: {
		baseline?: BaselineCounts;
		totalFiles: number;
		totalActions: number;
		totalUnpinned: number;
		totalPinned: number;
		pinCoverage: number | null;
	};
}

export interface PinCommandResult extends CommandResult {
	data: {
		attempted: number;
		pinned: number;
		skipped: number;
		failed: number;
		details: Array<{
			file: string;
			action: string;
			status: "pinned" | "skipped" | "failed";
			reason?: string;
			sha?: string;
		}>;
	};
}

export interface ValidateCommandResult extends CommandResult {
	data: {
		valid: number;
		skipped: number;
		unpinned: number;
		invalid: number;
		offenders: Array<{
			file: string;
			action: string;
			line: number;
			issue: "unpinned" | "invalid";
		}>;
	};
}
