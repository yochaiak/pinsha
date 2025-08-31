import chalk from "chalk";
import type { CLIOptions } from "../types";
import { sanitizeOptions, sanitizeToken } from "./sanitize.js";

export interface Logger {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
	success(message: string): void;
	debug(message: string): void;
	debugOptions(message: string, options: CLIOptions): void;
	debugToken(message: string, token: string | undefined): void;
}

export class ConsoleLogger implements Logger {
	constructor(
		private verbose = false,
		private noColor = false,
	) {
		if (this.noColor) {
			chalk.level = 0;
		}
	}

	info(message: string): void {
		console.log(message);
	}

	warn(message: string): void {
		console.warn(chalk.yellow(`⚠ ${message}`));
	}

	error(message: string): void {
		console.error(chalk.red(`✗ ${message}`));
	}

	success(message: string): void {
		console.log(chalk.green(`✓ ${message}`));
	}

	debug(message: string): void {
		if (this.verbose) {
			console.log(chalk.gray(`[DEBUG] ${message}`));
		}
	}

	debugOptions(message: string, options: Record<string, unknown>): void {
		if (this.verbose) {
			const sanitized = sanitizeOptions(options);
			console.log(
				chalk.gray(`[DEBUG] ${message}: ${JSON.stringify(sanitized, null, 2)}`),
			);
		}
	}

	debugToken(message: string, token: string | undefined): void {
		if (this.verbose) {
			const sanitized = sanitizeToken(token);
			console.log(chalk.gray(`[DEBUG] ${message}: ${sanitized}`));
		}
	}
}

export class SilentLogger implements Logger {
	info(): void {
		// Silent logger - no output
	}
	warn(): void {
		// Silent logger - no output
	}
	error(): void {
		// Silent logger - no output
	}
	success(): void {
		// Silent logger - no output
	}
	debug(): void {
		// Silent logger - no output
	}
	debugOptions(): void {
		// Silent logger - no output
	}
	debugToken(): void {
		// Silent logger - no output
	}
}
