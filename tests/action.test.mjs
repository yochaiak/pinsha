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

const comparison = {
	"workspace-path": "checkouts/candidate",
	"baseline-workspace": "checkouts/trusted",
};

test("comparison accepts a moved line, blocks a new duplicate and reports a resolution", (t) => {
	const { workspace, write, run } = project(t);
	const candidate = `checkouts/candidate/${file}`;
	const trusted = `checkouts/trusted/${file}`;
	write(trusted, source);
	write(candidate, `# moved\n${source}`);
	const known = run(0, comparison);
	assert.match(known.stdout, /0 new · 1 existing · 0 resolved/);
	assert.equal(known.stderr, "");

	// None of the candidate's files can expand the trusted allowance.
	const duplicate = `${source}      - uses: demo/actions/setup@v1\n`;
	write(candidate, duplicate);
	write(`checkouts/candidate/checkouts/trusted/${file}`, duplicate);
	write(
		"checkouts/candidate/.pinsha.yml",
		"baseline: forged.json\nstrictMode: false\n",
	);
	write("checkouts/candidate/forged.json", "{}");
	write(
		"checkouts/candidate/package.json",
		'{"scripts":{"preinstall":"exit 1"}}',
	);
	const before = readdirSync(workspace, { recursive: true });
	const finding = run(4, comparison);
	assert.match(finding.stdout, /1 new · 1 existing · 0 resolved/);
	assert.match(
		finding.stderr,
		/^::error file=\.github\/workflows\/build\.yml,line=5,col=15::.*demo\/actions\/setup@v1/,
	);
	assert.equal(finding.stderr.match(/::error/g).length, 1);
	assert.doesNotMatch(finding.stdout + finding.stderr, /checkouts\//);
	assert.deepEqual(readdirSync(workspace, { recursive: true }), before);
	assert.equal(readFileSync(join(workspace, trusted), "utf8"), source);
	assert.equal(readFileSync(join(workspace, candidate), "utf8"), duplicate);
	assert.match(
		run(0, { ...comparison, "strict-mode": "false" }).stderr,
		/^::warning file=/,
	);
	assert.equal(
		run(4, { ...comparison, "github-annotations": "false" }).stderr,
		"",
	);

	write(candidate, pinned);
	assert.match(run(0, comparison).stdout, /0 new · 0 existing · 1 resolved/);
});

test("custom workflow directories are relative to each selected checkout", (t) => {
	const { write, run } = project(t);
	const inputs = {
		"workspace-path": "candidate",
		"baseline-workspace": "trusted\\base",
		"workflows-path": "ci workflows/nested",
	};
	write("trusted/base/ci workflows/nested/ci.yml", pinned);
	write("candidate/ci workflows/nested/ci.yml", source);
	const { stdout, stderr } = run(4, inputs);
	assert.match(stdout, /1 new · 0 existing · 0 resolved/);
	assert.match(stderr, /^::error file=ci workflows\/nested\/ci.yml,line=4,/);
	assert.match(
		run(4, { ...inputs, "baseline-workspace": "" }).stderr,
		/^::error file=ci workflows\/nested\/ci.yml,line=4,/,
	);
});

test("the workflow tree may start at either checkout root", (t) => {
	const { write, run } = project(t);
	write("candidate/build.yml", source);
	write("candidate-base/build.yml", source);
	const { stdout, stderr } = run(0, {
		"workspace-path": "candidate",
		"baseline-workspace": "candidate-base",
		"workflows-path": ".",
	});
	assert.match(stdout, /0 new · 1 existing · 0 resolved/);
	assert.equal(stderr, "");
});

test("missing, empty or malformed trusted inputs fail even without strict mode", (t) => {
	const { write, run } = project(t);
	const advisory = { ...comparison, "strict-mode": "false" };
	write(`checkouts/candidate/${file}`, source);
	assert.match(
		run(1, advisory).stderr,
		/baseline-workspace directory not found/,
	);
	write("checkouts/trusted/README.md", "missing workflows");
	assert.match(
		run(1, advisory).stderr,
		/baseline-workspace.*Workflow directory not found/,
	);
	write("checkouts/trusted/.github/workflows/README.md", "empty scan");
	assert.match(run(1, advisory).stderr, /Invalid baseline.*No workflow files/);
	write(`checkouts/trusted/${file}`, source);
	write("checkouts/trusted/.github/workflows/broken.yml", "jobs: [");
	const invalid = run(1, advisory);
	assert.match(invalid.stderr, /Invalid baseline.*broken.yml/);
	assert.equal(invalid.stdout, "");
	assert.doesNotMatch(invalid.stderr, /::error file=/);
});

test("an incomplete candidate scan never marks trusted findings resolved", (t) => {
	const { write, run } = project(t);
	write(`checkouts/trusted/${file}`, source);
	write("checkouts/candidate/.github/workflows/README.md", "no workflows");
	const empty = run(1, { ...comparison, "strict-mode": "false" });
	assert.match(empty.stderr, /No workflow files/);
	assert.doesNotMatch(empty.stdout, /resolved/);
	write(`checkouts/candidate/${file}`, "jobs: [");
	const malformed = run(1, comparison);
	assert.match(malformed.stderr, /::error file=\.github\/workflows\/build.yml/);
	assert.doesNotMatch(malformed.stdout, /resolved/);
});

test("checkout roots cannot escape or overlap each other", (t) => {
	const { write, run } = project(t);
	write(`checkouts/candidate/${file}`, pinned);
	write(`checkouts/trusted/${file}`, pinned);
	for (const [candidate, trusted] of [
		[".", "checkouts/trusted"],
		["checkouts/candidate", "."],
		["checkouts", "checkouts/trusted"],
		["checkouts/candidate", "checkouts"],
		["checkouts/candidate", "checkouts/./candidate/"],
	]) {
		assert.match(
			run(1, { "workspace-path": candidate, "baseline-workspace": trusted })
				.stderr,
			/non-overlapping/,
		);
	}
	for (const [name, path] of [
		["workspace-path", "../outside"],
		["baseline-workspace", "checkouts/../../outside"],
		["workspace-path", "/absolute"],
		["baseline-workspace", "C:\\absolute"],
		["baseline-workspace", " "],
	]) {
		assert.match(
			run(1, { ...comparison, [name]: path }).stderr,
			/must be a directory relative/,
		);
	}
});

test("reject links and junctions in a checkout root, its parents or the workflow tree", (t) => {
	const { workspace, write, run } = project(t);
	const type = process.platform === "win32" ? "junction" : "dir";
	write(`checkouts/candidate/${file}`, pinned);
	write(`checkouts/trusted/${file}`, source);
	symlinkSync(join(workspace, "checkouts"), join(workspace, "alias"), type);
	assert.match(
		run(1, { ...comparison, "workspace-path": "alias/candidate" }).stderr,
		/symbolic link/,
	);
	symlinkSync(
		join(workspace, "checkouts/candidate"),
		join(workspace, "forged"),
		type,
	);
	assert.match(
		run(1, { ...comparison, "baseline-workspace": "forged" }).stderr,
		/symbolic link/,
	);
	symlinkSync(
		dirname(workspace),
		join(workspace, "checkouts/trusted/.github/workflows/outside"),
		type,
	);
	assert.match(run(1, comparison).stderr, /baseline-workspace.*symbolic link/);
});
