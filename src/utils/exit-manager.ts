/**
 * Unified exit code management for consistent CI behavior
 */

export enum ExitCode {
	SUCCESS = 0,
	GENERAL_ERROR = 1,
	COMMAND_ERROR = 2,
	NO_CHANGES = 0, // No unpinned actions found
	PARTIAL_SUCCESS = 3, // Some actions pinned, some failed
	STRICT_MODE_VIOLATION = 4, // Unpinned or vulnerable actions in strict mode
	VULNERABILITY_FOUND = 5, // Vulnerable actions detected
	CONFIGURATION_ERROR = 6, // Invalid configuration
	AUTHENTICATION_ERROR = 7, // GitHub token issues
	NETWORK_ERROR = 8, // Network/API issues
	VALIDATION_ERROR = 9, // Validation failed
}

export interface ExitContext {
	unpinnedCount?: number;
	vulnerableCount?: number;
	failedCount?: number;
	pinnedCount?: number;
	strictMode?: boolean;
	command: string;
	error?: Error | string;
}

export class ExitManager {
	private static instance: ExitManager;
	private exitCode: number = ExitCode.SUCCESS;
	private reasons: string[] = [];

	static getInstance(): ExitManager {
		if (!ExitManager.instance) {
			ExitManager.instance = new ExitManager();
		}
		return ExitManager.instance;
	}

	/**
	 * Determine and set the appropriate exit code based on context
	 */
	setExitCode(context: ExitContext): number {
		this.reasons = [];

		// Configuration or auth errors take precedence
		if (context.error) {
			const errorStr = String(context.error).toLowerCase();
			if (errorStr.includes("config") || errorStr.includes("invalid option")) {
				this.exitCode = ExitCode.CONFIGURATION_ERROR;
				this.reasons.push(`Configuration error: ${context.error}`);
				return this.exitCode;
			}
			if (errorStr.includes("auth") || errorStr.includes("token") || errorStr.includes("401")) {
				this.exitCode = ExitCode.AUTHENTICATION_ERROR;
				this.reasons.push(`Authentication error: ${context.error}`);
				return this.exitCode;
			}
			if (errorStr.includes("network") || errorStr.includes("timeout") || errorStr.includes("econnrefused")) {
				this.exitCode = ExitCode.NETWORK_ERROR;
				this.reasons.push(`Network error: ${context.error}`);
				return this.exitCode;
			}
		}

		// Command-specific logic
		switch (context.command) {
			case "scan":
				if (context.vulnerableCount && context.vulnerableCount > 0) {
					this.exitCode = ExitCode.VULNERABILITY_FOUND;
					this.reasons.push(`Found ${context.vulnerableCount} vulnerable action(s)`);
				} else if (context.strictMode && context.unpinnedCount && context.unpinnedCount > 0) {
					this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
					this.reasons.push(`Strict mode: ${context.unpinnedCount} unpinned action(s)`);
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
				break;

			case "pin":
				if (context.failedCount && context.failedCount > 0) {
					if (context.pinnedCount && context.pinnedCount > 0) {
						this.exitCode = ExitCode.PARTIAL_SUCCESS;
						this.reasons.push(
							`Partial success: pinned ${context.pinnedCount}, failed ${context.failedCount}`
						);
					} else {
						this.exitCode = ExitCode.COMMAND_ERROR;
						this.reasons.push(`Failed to pin ${context.failedCount} action(s)`);
					}
				} else if (context.pinnedCount === 0 && context.unpinnedCount === 0) {
					this.exitCode = ExitCode.NO_CHANGES;
					this.reasons.push("No changes needed - all actions already pinned");
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
				break;

			case "validate":
				if (context.strictMode) {
					if (context.unpinnedCount && context.unpinnedCount > 0) {
						this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
						this.reasons.push(`Validation failed: ${context.unpinnedCount} unpinned action(s)`);
					} else if (context.vulnerableCount && context.vulnerableCount > 0) {
						this.exitCode = ExitCode.STRICT_MODE_VIOLATION;
						this.reasons.push(`Validation failed: ${context.vulnerableCount} vulnerable action(s)`);
					} else {
						this.exitCode = ExitCode.SUCCESS;
					}
				} else {
					if (context.unpinnedCount && context.unpinnedCount > 0) {
						this.exitCode = ExitCode.VALIDATION_ERROR;
						this.reasons.push(`Validation warning: ${context.unpinnedCount} unpinned action(s)`);
					} else {
						this.exitCode = ExitCode.SUCCESS;
					}
				}
				break;

			default:
				if (context.error) {
					this.exitCode = ExitCode.GENERAL_ERROR;
					this.reasons.push(String(context.error));
				} else {
					this.exitCode = ExitCode.SUCCESS;
				}
		}

		process.exitCode = this.exitCode;
		return this.exitCode;
	}

	/**
	 * Get the current exit code
	 */
	getExitCode(): number {
		return this.exitCode;
	}

	/**
	 * Get human-readable exit summary
	 */
	getExitSummary(): string {
		if (this.reasons.length === 0) {
			return "Success";
		}
		return this.reasons.join("; ");
	}

	/**
	 * Reset for testing
	 */
	reset(): void {
		this.exitCode = ExitCode.SUCCESS;
		this.reasons = [];
		process.exitCode = undefined;
	}
}

// Export singleton instance
export const exitManager = ExitManager.getInstance();