import * as fs from "node:fs/promises";

/**
 * Get the package version from package.json
 * Cached to avoid repeated file reads
 */
let cachedVersion: string | undefined;

export async function getPackageVersion(): Promise<string> {
	if (cachedVersion) {
		return cachedVersion;
	}

	try {
		const packageJsonPath = new URL("../../package.json", import.meta.url);
		const content = await fs.readFile(packageJsonPath, "utf-8");
		const pkg = JSON.parse(content) as { version: string };
		cachedVersion = pkg.version;
		return cachedVersion;
	} catch {
		// Fallback if package.json can't be read
		return "1.0.0";
	}
}