/**
 * Utility functions for sanitizing sensitive data
 */

/**
 * Sanitizes a GitHub token for safe display in logs
 * @param token The GitHub token to sanitize
 * @returns The sanitized token with most characters replaced
 */
export function sanitizeToken(token: string | undefined): string {
	if (!token) {
		return "<no-token>";
	}

	// For very short tokens (likely test tokens), just show stars
	if (token.length <= 8) {
		return "***";
	}

	// Show first 4 and last 4 characters with stars in between
	const firstChars = token.slice(0, 4);
	const lastChars = token.slice(-4);
	const middleLength = Math.max(3, token.length - 8);
	const middle = "*".repeat(Math.min(middleLength, 20)); // Cap at 20 stars for readability

	return `${firstChars}${middle}${lastChars}`;
}

/**
 * Sanitizes options object to remove or mask sensitive data
 * @param options The options object to sanitize
 * @returns A deep copy of the options with sensitive data masked
 */
export function sanitizeOptions<T extends Record<string, any>>(options: T): T {
	const sanitized = { ...options };

	// List of sensitive keys to sanitize (all lowercase for comparison)
	const sensitiveKeys = [
		"githubtoken",
		"token",
		"apikey",
		"password",
		"secret",
	];

	for (const key in sanitized) {
		const value = sanitized[key];

		// Check if this key is sensitive (case-insensitive)
		const keyLower = key.toLowerCase();
		if (sensitiveKeys.some((sensitive) => keyLower.includes(sensitive))) {
			if (typeof value === "string") {
				sanitized[key] = sanitizeToken(value) as any;
			}
		}

		// Recursively sanitize nested objects (whether the current key is sensitive or not)
		if (typeof value === "object" && value !== null && !Array.isArray(value)) {
			sanitized[key] = sanitizeOptions(value);
		}
	}

	return sanitized;
}

/**
 * Creates a safe string representation of an error
 * @param error The error to sanitize
 * @returns A string representation with sensitive data removed
 */
export function sanitizeError(error: unknown): string {
	if (!error) {
		return "Unknown error";
	}

	let message: string;
	if (error instanceof Error) {
		message = error.message;
	} else if (typeof error === "string") {
		message = error;
	} else {
		message = String(error);
	}

	// Remove potential tokens from error messages
	// GitHub tokens typically start with ghp_, ghs_, or github_pat_
	message = message.replace(/gh[ps]_[A-Za-z0-9_]+/g, "<github-token>");
	message = message.replace(/github_pat_[A-Za-z0-9_]+/g, "<github-token>");

	// Remove other potential sensitive patterns
	message = message.replace(/Bearer [A-Za-z0-9\-._~+/]+=*/g, "Bearer <token>");
	message = message.replace(/token=[A-Za-z0-9\-._~+/]+/gi, "token=<redacted>");

	return message;
}
