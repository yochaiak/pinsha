export interface CommandResult<T = unknown> {
	success: boolean;
	data?: T;
	error?: string;
	warnings: Array<string>;
	exitCode?: number;
}

export interface ScanCommandResult extends CommandResult {
	data: {
		totalFiles: number;
		totalActions: number;
		totalUnpinned: number;
		totalPinned: number;
		totalVulnerable: number;
		securityScore: number;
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
		unpinned: number;
		invalid: number;
		offenders: Array<{
			file: string;
			action: string;
			issue: "unpinned" | "invalid";
		}>;
	};
}

export interface InitCommandResult extends CommandResult {
	data: {
		configPath: string;
		format: "json" | "yaml";
	};
}
