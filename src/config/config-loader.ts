import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { ConfigOptions } from "../types/index.js";

const ConfigSchema = z
	.object({
		workflowsPath: z.string().optional(),
		githubToken: z.string().optional(),
		excludeActions: z.array(z.string()).optional(),
		includeOnlyActions: z.array(z.string()).optional(),
		outputFormat: z.enum(["json", "markdown", "console", "html"]).optional(),
		outputFile: z.string().optional(),
		dryRun: z.boolean().optional(),
		verbose: z.boolean().optional(),
		ignoreFiles: z.array(z.string()).optional(),
		autoFix: z.boolean().optional(),
		validateOnly: z.boolean().optional(),
		strictMode: z.boolean().optional(),
		maxConcurrency: z.number().optional(),
		// Git resolver options
		gitProtocol: z.enum(["https", "ssh"]).optional(),
		sshKeyPath: z.string().optional(),
		knownHostsPath: z.string().optional(),
		includePRRefs: z.boolean().optional(),
		unsafeAllowInsecureSSL: z.boolean().optional(),
		unsafeAllowInsecureSSH: z.boolean().optional(),
		useGitResolverFirst: z.boolean().optional(),
	})
	.strict();

export class ConfigLoader {
	private static readonly CONFIG_FILES = [
		".pinsha.yml",
		".pinsha.yaml",
		".pinsha.json",
		"pinsha.config.js",
		"pinsha.config.mjs",
	];

	async loadConfig(configPath?: string): Promise<ConfigOptions> {
		let config: ConfigOptions = {};

		if (configPath) {
			config = await this.loadConfigFile(configPath);
		} else {
			config = await this.findAndLoadConfig();
		}

		// Load environment variables
		const envConfig = this.loadEnvConfig();

		// Merge configs (env vars override file config)
		return { ...config, ...envConfig };
	}

	private async loadConfigFile(configPath: string): Promise<ConfigOptions> {
		try {
			const absolutePath = path.resolve(configPath);
			const ext = path.extname(absolutePath);

			if (ext === ".js" || ext === ".mjs") {
				const module = (await import(absolutePath)) as {
					default?: ConfigOptions;
				};
				return this.validateConfig(module.default ?? {});
			}

			const content = await fs.readFile(absolutePath, "utf-8");

			if (ext === ".json") {
				return this.validateConfig(JSON.parse(content) as ConfigOptions);
			}

			if (ext === ".yml" || ext === ".yaml") {
				return this.validateConfig(parseYaml(content) as ConfigOptions);
			}

			throw new Error(`Unsupported config file format: ${ext}`);
		} catch (error) {
			throw new Error(`Failed to load config file ${configPath}: ${error}`);
		}
	}

	private async findAndLoadConfig(): Promise<ConfigOptions> {
		for (const filename of ConfigLoader.CONFIG_FILES) {
			const filePath = path.resolve(process.cwd(), filename);

			try {
				await fs.access(filePath);
				return await this.loadConfigFile(filePath);
			} catch {
				// File doesn't exist, continue to next
			}
		}

		return {};
	}

	private loadEnvConfig(): ConfigOptions {
		const config: ConfigOptions = {};

		if (process.env.PINSHA_GITHUB_TOKEN) {
			config.githubToken = process.env.PINSHA_GITHUB_TOKEN;
		}

		if (process.env.GITHUB_TOKEN && !config.githubToken) {
			config.githubToken = process.env.GITHUB_TOKEN;
		}

		if (process.env.PINSHA_WORKFLOWS_PATH) {
			config.workflowsPath = process.env.PINSHA_WORKFLOWS_PATH;
		}

		if (process.env.PINSHA_OUTPUT_FORMAT) {
			config.outputFormat =
				(process.env[
					"PINSHA_OUTPUT_FORMAT"
				] as ConfigOptions["outputFormat"]) || "console";
		}

		if (process.env.PINSHA_DRY_RUN) {
			config.dryRun = process.env.PINSHA_DRY_RUN === "true";
		}

		if (process.env.PINSHA_VERBOSE) {
			config.verbose = process.env.PINSHA_VERBOSE === "true";
		}

		if (process.env.PINSHA_STRICT_MODE) {
			config.strictMode = process.env.PINSHA_STRICT_MODE === "true";
		}

		return config;
	}

	private validateConfig(config: unknown): ConfigOptions {
		try {
			const parsed = ConfigSchema.parse(config);
			// Remove undefined values to satisfy exactOptionalPropertyTypes
			const result: any = {};
			for (const key of Object.keys(parsed)) {
				const value = (parsed as any)[key];
				if (value !== undefined) {
					result[key] = value;
				}
			}
			return result as ConfigOptions;
		} catch (error) {
			if (error instanceof z.ZodError) {
				const issues = error.issues
					.map((issue) => {
						const path = issue.path.length > 0 ? issue.path.join(".") : "root";
						let message = issue.message;
						
						// Provide more helpful messages for common issues
						if (issue.code === "invalid_type") {
							const expected = (issue as any).expected || "valid type";
							const received = (issue as any).received || "invalid type";
							message = `Expected ${expected}, but got ${received}`;
						}
						
						return `  - ${path}: ${message}`;
					})
					.join("\n");
				throw new Error(
					`Invalid configuration:\n${issues}\n\n` +
					`Please check your configuration file against the schema.\n` +
					`Run 'pinsha init' to generate a valid configuration template.`
				);
			}
			throw error;
		}
	}

	async saveConfig(
		config: ConfigOptions,
		format: "json" | "yaml" = "yaml",
	): Promise<void> {
		const validated = this.validateConfig(config);
		const filename = format === "json" ? ".pinsha.json" : ".pinsha.yml";
		const filePath = path.resolve(process.cwd(), filename);

		let content: string;
		if (format === "json") {
			content = JSON.stringify(validated, null, 2);
		} else {
			const yaml = await import("yaml");
			content = yaml.stringify(validated);
		}

		await fs.writeFile(filePath, content, "utf-8");
	}
}
