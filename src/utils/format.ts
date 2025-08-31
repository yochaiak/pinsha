/**
 * Utilities for handling output formats
 */

export type OutputFormat = "json" | "markdown" | "console" | "html";
export type NormalizedFormat = "json" | "markdown" | "console";

const VALID_FORMATS: Array<OutputFormat> = [
	"json",
	"markdown",
	"console",
	"html",
];
const DEFAULT_FORMAT: NormalizedFormat = "console";

/**
 * Normalizes output format, converting 'html' to 'markdown' and validating input
 * @param format The requested output format
 * @returns The normalized format
 */
export function normalizeOutputFormat(
	format: string | undefined,
): NormalizedFormat {
	if (!format) {
		return DEFAULT_FORMAT;
	}

	const lowerFormat = format.toLowerCase();

	if (!VALID_FORMATS.includes(lowerFormat as OutputFormat)) {
		return DEFAULT_FORMAT;
	}

	// HTML is rendered as markdown
	if (lowerFormat === "html") {
		return "markdown";
	}

	return lowerFormat as NormalizedFormat;
}

/**
 * Checks if a format string is valid
 * @param format The format to check
 * @returns True if the format is valid
 */
export function isValidFormat(format: string): format is OutputFormat {
	return VALID_FORMATS.includes(format.toLowerCase() as OutputFormat);
}

/**
 * Gets a user-friendly format name for display
 * @param format The format
 * @returns Display name
 */
export function getFormatDisplayName(
	format: OutputFormat | NormalizedFormat,
): string {
	switch (format) {
		case "json":
			return "JSON";
		case "markdown":
			return "Markdown";
		case "console":
			return "Console";
		case "html":
			return "HTML (Markdown)";
		default:
			// TypeScript exhaustiveness check - should never reach here
			return "Unknown";
	}
}
