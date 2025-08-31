/**
 * URL validation and normalization utilities
 */

/**
 * Validate and normalize a GitHub Enterprise Server base URL
 * @param url The URL to validate
 * @returns Normalized hostname or throws error
 */
export function validateGheBaseUrl(url: string): string {
	// Remove leading/trailing whitespace
	const trimmed = url.trim();
	
	if (!trimmed) {
		throw new Error("GitHub Enterprise Server URL cannot be empty");
	}
	
	// Remove protocol if present
	let hostname = trimmed.replace(/^https?:\/\//i, "");
	
	// Remove trailing slashes and paths
	hostname = hostname.replace(/\/.*$/, "");
	
	// Validate hostname format
	if (!isValidHostname(hostname)) {
		throw new Error(
			`Invalid GitHub Enterprise Server hostname: ${hostname}\n` +
			`Expected format: github.company.com or ghe.company.internal`
		);
	}
	
	// Warn if it looks like github.com
	if (hostname === "github.com" || hostname === "api.github.com") {
		throw new Error(
			`baseUrl should not be set for github.com\n` +
			`Remove the --base-url option to use the default GitHub API`
		);
	}
	
	return hostname;
}

/**
 * Check if a string is a valid hostname
 */
function isValidHostname(hostname: string): boolean {
	// Basic hostname validation
	const hostnameRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
	
	if (!hostnameRegex.test(hostname)) {
		return false;
	}
	
	// Check for invalid characters
	if (hostname.includes("..") || hostname.includes("--")) {
		return false;
	}
	
	// Check length (max 253 chars for FQDN)
	if (hostname.length > 253) {
		return false;
	}
	
	return true;
}

/**
 * Build the API URL for a GitHub Enterprise Server
 * @param hostname The GHE hostname
 * @returns Full API URL
 */
export function buildGheApiUrl(hostname: string): string {
	return `https://${hostname}/api/v3`;
}

/**
 * Check if a URL is a GitHub Enterprise Server URL
 * @param url The URL to check
 * @returns True if it's a GHE URL
 */
export function isGheUrl(url: string): boolean {
	const normalized = url.toLowerCase();
	return !normalized.includes("github.com") && 
	       !normalized.includes("githubusercontent.com");
}