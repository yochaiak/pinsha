import chalk from "chalk";
import type { CLIOptions } from "../types/index.js";
import { inlineText } from "./format.js";
import { sanitizeOptions } from "./sanitize.js";

export interface Logger {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
	success(message: string): void;
	debug(message: string): void;
	debugOptions(message: string, options: CLIOptions): void;
}

/** stdout belongs to command output, especially JSON and Markdown reports. */
export class ConsoleLogger implements Logger {
	constructor(private readonly verbose = false) {}

	info(message: string): void {
		console.error(message);
	}

	warn(message: string): void {
		this.info(chalk.yellow(`⚠ ${inlineText(message)}`));
	}

	error(message: string): void {
		this.info(chalk.red(`✗ ${inlineText(message)}`));
	}

	success(message: string): void {
		this.info(chalk.green(`✓ ${inlineText(message)}`));
	}

	debug(message: string): void {
		if (this.verbose) this.info(chalk.gray(`[DEBUG] ${inlineText(message)}`));
	}

	debugOptions(message: string, options: CLIOptions): void {
		if (this.verbose)
			this.debug(`${message}: ${JSON.stringify(sanitizeOptions(options))}`);
	}
}
