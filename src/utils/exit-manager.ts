/** Stable CLI exit codes for scripts and CI. */
export enum ExitCode {
	SUCCESS = 0,
	GENERAL_ERROR = 1,
	COMMAND_ERROR = 2,
	PARTIAL_SUCCESS = 3,
	STRICT_MODE_VIOLATION = 4,
}

export interface ExitContext {
	command: "scan" | "pin" | "validate";
	error?: Error | string;
	strictMode?: boolean;
	unpinnedCount?: number;
	invalidCount?: number;
	failedCount?: number;
	pinnedCount?: number;
}

function codeFor(context: ExitContext): ExitCode {
	if (context.error !== undefined) return ExitCode.GENERAL_ERROR;
	if (context.command === "pin" && context.failedCount) {
		return context.pinnedCount
			? ExitCode.PARTIAL_SUCCESS
			: ExitCode.COMMAND_ERROR;
	}
	if (context.strictMode && (context.unpinnedCount || context.invalidCount)) {
		return ExitCode.STRICT_MODE_VIOLATION;
	}
	return ExitCode.SUCCESS;
}

export const exitManager = {
	setExitCode(context: ExitContext): ExitCode {
		const code = codeFor(context);
		process.exitCode = code;
		return code;
	},
};
