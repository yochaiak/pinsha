import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const pins = new Map();
const failures = [];

for (const file of ["README.md", "docs/guide.md"]) {
	const lines = (await readFile(file, "utf8")).split(/\r?\n/);
	let examples = 0;
	for (const [index, line] of lines.entries()) {
		const location = `${file}:${index + 1}`;
		// Match plain and quoted uses values and inline Markdown examples.
		// Exclude the scoped npm package @yochaiak/pinsha@VERSION.
		const refs = line.matchAll(
			/(?<![\w@./-])yochaiak\/pinsha@([^\s"'`,\]}]*)/gi,
		);
		for (const [, ref] of refs) {
			examples++;
			if (!/^[0-9a-f]{40}$/i.test(ref)) {
				failures.push(
					`${location} needs a full 40-character action commit SHA.`,
				);
				continue;
			}
			const sha = ref.toLowerCase();
			const locations = pins.get(sha) ?? [];
			locations.push(location);
			pins.set(sha, locations);
		}
		if (/\buses\s*:\s*["']?yochaiak\/pinsha(?=$|[\s"',\]}])/i.test(line))
			failures.push(`${location} is missing the action commit SHA.`);
	}
	if (!examples)
		failures.push(`${file} has no pinned yochaiak/pinsha example.`);
}

// Read Git objects directly, without checking out or executing the example.
async function object(type, spec) {
	const { stdout } = await run(
		"git",
		["--no-replace-objects", "cat-file", type, spec],
		{
			encoding: "buffer",
			maxBuffer: 8 * 1024 * 1024,
			env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
		},
	);
	return stdout;
}

const files = ["action.yml", "action/index.mjs"];
const current = await Promise.all(files.map((file) => readFile(file)));
for (const [sha, locations] of pins) {
	const source = `${locations.join(", ")} (${sha})`;
	const type = await object("-t", sha).catch(() => undefined);
	if (type?.toString().trim() !== "commit") {
		failures.push(
			`${source} does not identify a local commit. Check the SHA and fetch full history with fetch-depth: 0.`,
		);
		continue;
	}
	for (const [index, file] of files.entries()) {
		const blob = await object("blob", `${sha}:${file}`).catch(() => undefined);
		if (!blob?.equals(current[index]))
			failures.push(`${source} references a missing or outdated ${file}.`);
	}
}

if (failures.length) {
	console.error(failures.join("\n"));
	console.error(
		"Pin every example to a reviewed commit containing the current action.yml and action/index.mjs.",
	);
	process.exitCode = 1;
} else {
	console.log(
		"Verified the documented Pinsha action commits against the current action files.",
	);
}
