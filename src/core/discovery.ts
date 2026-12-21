import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Minimatch } from "minimatch";

const workflows = ".github/workflows";
const actions = ".github/actions";
const workflowName = /\.ya?ml$/i;
const manifestName = /^action\.ya?ml$/;

/** Keep scan keys portable and never let an explicit input change the root. */
function repositoryPath(input: string): string {
	const value = path.sep === "\\" ? input.replaceAll("\\", "/") : input;
	if (
		!value ||
		value.startsWith("/") ||
		/[\\:\p{Cc}]/u.test(value) ||
		value
			.split("/")
			.some((part) => part === ".." || part.toLowerCase() === ".git")
	)
		throw new Error(
			`Expected a repository-relative path inside the checkout: ${input}`,
		);
	return path.posix.normalize(value).replace(/\/$/, "");
}

/** Repository discovery never follows links, including on the way to a file. */
export class RepositoryDiscovery {
	private readonly ignore: Minimatch[];
	private realRoot?: string;

	constructor(
		ignoreFiles: string[] = [],
		private readonly root = process.cwd(),
	) {
		this.ignore = ignoreFiles.map(
			(pattern) => new Minimatch(pattern, { dot: true }),
		);
	}

	isIgnored(file: string, workflowRoot = workflows): boolean {
		const relative = file.startsWith(`${workflowRoot}/`)
			? file.slice(workflowRoot.length + 1)
			: undefined;
		return this.ignore.some(
			(pattern) =>
				pattern.match(file) ||
				(relative !== undefined && pattern.match(relative)),
		);
	}

	private async check(file: string, directory: boolean): Promise<string> {
		const full = path.join(this.root, file);
		const stat = await fs.lstat(full);
		if (stat.isSymbolicLink())
			throw new Error(`Refusing to follow symbolic link: ${file}`);
		if (directory ? !stat.isDirectory() : !stat.isFile())
			throw new Error(
				`Expected a ${directory ? "directory" : "regular file"}: ${file}`,
			);
		this.realRoot ??= await fs.realpath(this.root);
		const target = path.relative(this.realRoot, await fs.realpath(full));
		if (path.isAbsolute(target) || target.split(path.sep)[0] === "..")
			throw new Error(`Path escapes the repository: ${file}`);
		return target.split(path.sep).join("/") || ".";
	}

	private async exists(file: string, directory: boolean): Promise<boolean> {
		// Check parents first. A link in .github, or in a custom manifest's
		// parent directory, must fail before trying to open its children.
		let prefix = "";
		try {
			for (const part of file.split("/")) {
				prefix = path.posix.join(prefix, part);
				// A differently cased path can resolve on a developer's checkout
				// and silently select the same file twice. Match Linux CI exactly.
				if ((await this.check(prefix, directory || prefix !== file)) !== prefix)
					return false;
			}
			return true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
			throw error;
		}
	}

	async find(input: string): Promise<string | undefined> {
		const file = repositoryPath(input);
		return (await this.exists(file, false)) ? file : undefined;
	}

	private async walk(
		root: string,
		files: Set<string>,
		manifests: boolean,
	): Promise<void> {
		const visit = async (dir: string): Promise<void> => {
			const entries = await fs.readdir(path.join(this.root, dir), {
				withFileTypes: true,
			});
			for (const entry of entries) {
				const file = path.posix.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (
						entry.name === "node_modules" ||
						entry.name.toLowerCase() === ".git" ||
						(!manifests &&
							entry.name.startsWith(".") &&
							entry.name !== ".github")
					)
						continue;
					await this.check(file, true);
					await visit(file);
					continue;
				}
				if (this.isIgnored(file, manifests ? workflows : root)) continue;
				if (entry.isSymbolicLink())
					throw new Error(`Refusing to follow symbolic link: ${file}`);
				if (
					manifests
						? !manifestName.test(entry.name)
						: !workflowName.test(entry.name)
				)
					continue;
				files.add(repositoryPath(await this.check(file, false)));
			}
		};
		await visit(root);
	}

	/** Check each path component before using a nested checkout as a root. */
	async directory(input: string, label: string): Promise<string> {
		const dir = repositoryPath(input);
		if (!(await this.exists(dir, true)))
			throw new Error(`${label} directory not found: ${dir}`);
		return dir;
	}

	/** Select one workflow tree, with the same checkout boundary as manifests. */
	async workflowFiles(input: string): Promise<string[]> {
		const dir = await this.directory(input, "Workflow");
		const files = new Set<string>();
		await this.walk(dir, files, false);
		return [...files].sort();
	}

	/** Exact selections must all be usable. Never widen to adjacent files or silently skip a requested input. */
	async selectedFiles(inputs: string[]): Promise<string[]> {
		if (!inputs.length) throw new Error("--file requires at least one path.");
		const files = new Set<string>();
		for (const input of inputs) {
			const file = repositoryPath(input);
			const name = path.posix.basename(file);
			const workflow =
				file.startsWith(`${workflows}/`) && workflowName.test(name);
			if (/[\\/]\.?$/.test(input) || (!workflow && !manifestName.test(name)))
				throw new Error(
					`--file requires a .yml or .yaml file under ${workflows}, or an action.yml or action.yaml manifest: ${input}`,
				);
			if (files.has(file)) continue;
			if (this.isIgnored(file))
				throw new Error(`Selected file is ignored by ignoreFiles: ${file}`);
			if (!(await this.exists(file, false)))
				throw new Error(
					`Selected file not found: ${file}. Check the path and its exact case.`,
				);
			files.add(file);
		}
		return [...files].sort();
	}

	async files(manifests: string[] = []): Promise<string[]> {
		const files = new Set<string>();
		if (await this.exists(workflows, true))
			await this.walk(workflows, files, false);
		if (await this.exists(actions, true)) await this.walk(actions, files, true);
		for (const name of ["action.yml", "action.yaml"]) {
			if (!this.isIgnored(name) && (await this.find(name))) files.add(name);
		}
		for (const input of manifests) {
			const file = repositoryPath(input);
			if (!manifestName.test(path.posix.basename(file)))
				throw new Error(
					`--manifest requires a path to action.yml or action.yaml: ${input}`,
				);
			if (files.has(file) || this.isIgnored(file)) continue;
			if (!(await this.find(file)))
				throw new Error(`Action manifest not found: ${file}`);
			files.add(file);
		}
		return [...files].sort();
	}
}
