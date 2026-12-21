#!/usr/bin/env node
import { setupCLI } from "./cli.js";
import { sanitizeError } from "./utils/sanitize.js";

try {
	const cli = await setupCLI();
	await cli.parseAsync();
} catch (error) {
	console.error(`pinsha: ${sanitizeError(error)}`);
	process.exitCode = 1;
}
