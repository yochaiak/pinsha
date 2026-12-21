import { writeFile } from "node:fs/promises";
import { stringify } from "yaml";
import type { ConfigOptions } from "../types/index.js";

export async function initCommand(format: "json" | "yaml"): Promise<void> {
	const config: ConfigOptions = {
		workflowsPath: ".github/workflows",
		outputFormat: "console",
		strictMode: false,
		ignoreFiles: [],
		excludeActions: [],
		includeOnlyActions: [],
		maxConcurrency: 5,
	};
	const filename = format === "yaml" ? ".pinsha.yml" : ".pinsha.json";
	const content =
		format === "yaml"
			? `# Pinsha • https://yochaiak.github.io/pinsha/docs.html\n# Pass this file with --config. Keep tokens in GITHUB_TOKEN.\n${stringify(config)}`
			: `${JSON.stringify(config, null, 2)}\n`;
	try {
		await writeFile(filename, content, { flag: "wx" });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST")
			throw new Error(
				`${filename} already exists. Edit it or move it before running init.`,
			);
		throw error;
	}
	console.log(`Created ${filename}. Try: pinsha scan --config ${filename}`);
}
