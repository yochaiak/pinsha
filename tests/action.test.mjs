import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { parse } from "yaml";

const root = new URL("../", import.meta.url);
const action = parse(readFileSync(new URL("action.yml", root), "utf8"));
const file = ".github/workflows/build.yml";
const source = `jobs:
  build:
    steps:
      - uses: demo/actions/setup@v1
`;
const pinned = source.replace("v1", "a".repeat(40));

function project(t) {
	const temp = mkdtempSync(join(tmpdir(), "pinsha action "));
	t.after(() => rmSync(temp, { recursive: true, force: true }));
	const workspace = join(temp, "checkout");
	const entry = join(temp, action.runs.main);
	// Copy just the declared entry outside the project. No source files,
	// node_modules, npm, Git, tokens, or configuration should be necessary.
	mkdirSync(workspace);
	mkdirSync(dirname(entry), { recursive: true });
	copyFileSync(new URL(action.runs.main, root), entry);

	function write(path, text) {
		const target = join(workspace, path);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, text);
	}
	function run(status, inputs = {}) {
		const env = {
			GITHUB_ACTIONS: "true",
			GITHUB_WORKSPACE: workspace,
			SystemRoot: process.env.SystemRoot,
			PATH: "",
			NO_COLOR: "1",
			// Inherited CLI settings must not alter the action's inputs.
			PINSHA_WORKFLOWS_PATH: "missing",
			PINSHA_STRICT_MODE: "false",
			PINSHA_OUTPUT_FORMAT: "json",
		};
		for (const [key, spec] of Object.entries(action.inputs)) {
			env[`INPUT_${key.toUpperCase()}`] = inputs[key] ?? spec.default;
		}
		const result = spawnSync(process.execPath, [entry], {
			cwd: temp,
			timeout: 15_000,
			env,
			encoding: "utf8",
		});
		assert.ifError(result.error);
		assert.equal(result.status, status, `${result.stdout}\n${result.stderr}`);
		return result;
	}
	return { workspace, write, run };
}

test("a pinned checkout passes without project setup or changes", (t) => {
	const { workspace, write, run } = project(t);
	assert.equal(action.runs.using, "node24");
	write(file, pinned);
	write(".pinsha.yml", "outputFile: unexpected.txt\n");
	const before = readdirSync(workspace, { recursive: true });
	const { stdout, stderr } = run(0);
	assert.match(stdout, /1 pinned/);
	assert.doesNotMatch(stderr, /::(?:error|warning)/);
	assert.deepEqual(readdirSync(workspace, { recursive: true }), before);
	assert.equal(readFileSync(join(workspace, file), "utf8"), pinned);
});

test("floating references fail with source annotations by default", (t) => {
	const { workspace, write, run } = project(t);
	write(file, source);
	const { stdout, stderr } = run(4);
	assert.match(stdout, /1 unpinned/);
	assert.match(
		stderr,
		/::error .*file=\.github\/workflows\/build\.yml.*line=4/,
	);
	assert.equal(readFileSync(join(workspace, file), "utf8"), source);
	assert.doesNotMatch(
		run(4, { "github-annotations": "false" }).stderr,
		/::error/,
	);
	assert.match(run(0, { "strict-mode": "false" }).stderr, /::warning/);
});

test("malformed YAML remains a command error even without strict mode", (t) => {
	const { write, run } = project(t);
	write(file, "jobs: [\n");
	assert.match(run(1).stderr, /::error .*file=\.github\/workflows\/build\.yml/);
	assert.match(
		run(1, { "strict-mode": "false" }).stderr,
		/Cannot parse workflow/,
	);
});

test("the scan is rooted in the workspace and accepts a custom directory", (t) => {
	const { write, run } = project(t);
	write("infrastructure workflows/build.yaml", pinned);
	assert.match(run(1).stderr, /Workflow directory not found/);
	assert.match(
		run(0, { "workflows-path": "infrastructure workflows" }).stdout,
		/1 pinned/,
	);
	write(".github/workflows/README.md", "No matching files");
	assert.match(run(1).stderr, /No workflow files found/);
});

test("reject absolute paths, parent traversal and malformed inputs", (t) => {
	const { run } = project(t);
	for (const path of [
		"/etc",
		"..\\private",
		"dir/../other",
		"C:\\temp",
		"dir\ninvalid",
	]) {
		assert.match(
			run(1, { "workflows-path": path }).stderr,
			/workflows-path must be/,
		);
	}
	assert.match(run(1, { "strict-mode": "off" }).stderr, /strict-mode must be/);
});

test("reject workspace symlinks", {
	skip: process.platform === "win32",
}, (t) => {
	const { workspace, run } = project(t);
	symlinkSync(dirname(workspace), join(workspace, "alias"), "dir");
	assert.match(run(1, { "workflows-path": "alias" }).stderr, /symbolic link/);
});
