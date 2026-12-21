import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	linkSync,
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
	function run(status, inputs = {}, runner = {}) {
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
			...runner,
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

function runnerFiles(workspace) {
	const dir = dirname(workspace);
	const env = {
		GITHUB_OUTPUT: join(dir, "outputs"),
		GITHUB_STEP_SUMMARY: join(dir, "summary"),
	};
	writeFileSync(env.GITHUB_OUTPUT, "");
	writeFileSync(env.GITHUB_STEP_SUMMARY, "");
	return {
		env,
		outputs: () => readFileSync(env.GITHUB_OUTPUT, "utf8"),
		summary: () => readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"),
	};
}

test("the Action appends a compact summary and exposes declared scan counts", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs, summary } = runnerFiles(workspace);
	writeFileSync(env.GITHUB_STEP_SUMMARY, "Earlier summary\n\n");
	writeFileSync(env.GITHUB_OUTPUT, "earlier=value\n");
	write(
		file,
		`${pinned}      - uses: ./local\n      - uses: docker://alpine\n`,
	);
	run(0, {}, env);
	assert.equal(
		outputs(),
		"earlier=value\ncomplete=true\nfiles=1\npinned=1\nunpinned=0\nskipped=2\npin-coverage=100\n",
	);
	assert.match(summary(), /^Earlier summary\n\n### Pinsha/);
	assert.match(summary(), /Pin coverage 100%/);
	assert.match(summary(), /\| 1 \| 1 \| 0 \| 2 \|/);
	assert.doesNotMatch(summary(), /Baseline/);
	assert.deepEqual(Object.keys(action.outputs), [
		"complete",
		"files",
		"pinned",
		"unpinned",
		"skipped",
		"pin-coverage",
		"new",
		"existing",
		"resolved",
	]);
});

test("strict failures still publish counts without interpolating untrusted content", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs, summary } = runnerFiles(workspace);
	write(".github/workflows/[foreign text](link).yml", source);
	const { stderr } = run(4, {}, env);
	assert.match(stderr, /::error file=/);
	assert.equal(
		outputs(),
		"complete=true\nfiles=1\npinned=0\nunpinned=1\nskipped=0\npin-coverage=0\n",
	);
	assert.match(summary(), /Strict check failed/);
	assert.doesNotMatch(summary(), /foreign text|link|demo\/actions/);
	assert.ok(Buffer.byteLength(summary()) < 1024);
});

test("runner files receive the same trusted baseline totals as the console", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs, summary } = runnerFiles(workspace);
	write(`checkouts/trusted/${file}`, source);
	write(`checkouts/candidate/${file}`, pinned);
	const { stdout } = run(0, comparison, env);
	assert.match(stdout, /0 new · 0 existing · 1 resolved/);
	assert.match(outputs(), /new=0\nexisting=0\nresolved=1\n$/);
	assert.match(summary(), /\| New \| Existing \| Resolved \|/);
	assert.match(summary(), /\| 0 \| 0 \| 1 \|/);
});

test("malformed, missing and empty scans never present zero findings", (t) => {
	const { workspace, write, run } = project(t);
	function incomplete(status, inputs) {
		const { env, outputs, summary } = runnerFiles(workspace);
		run(status, inputs, env);
		assert.equal(outputs(), "complete=false\n");
		assert.match(summary(), /Scan incomplete/);
		assert.doesNotMatch(summary(), /\| 0 |secret|100%/);
	}
	incomplete(1, comparison);
	write(".github/workflows/README.md", "no workflows");
	incomplete(1, {});
	incomplete(0, { "strict-mode": "false" });
	write(file, "jobs: [secret");
	incomplete(1, {});
});

test("summary opt-out and absent runner files preserve independent outputs", (t) => {
	const { workspace, write, run } = project(t);
	write(file, source);
	const { env, outputs, summary } = runnerFiles(workspace);
	run(4, { "job-summary": "false" }, env);
	assert.equal(summary(), "");
	assert.match(outputs(), /unpinned=1/);
	run(4, {}, { GITHUB_OUTPUT: env.GITHUB_OUTPUT });
	assert.equal(outputs().match(/complete=true/g).length, 2);
	run(4, {}, { GITHUB_STEP_SUMMARY: env.GITHUB_STEP_SUMMARY });
	assert.match(summary(), /Strict check failed/);
	assert.match(
		run(1, { "job-summary": "maybe" }).stderr,
		/job-summary must be/,
	);
});

test("runner writes cannot modify project files or replace an existing exit code", (t) => {
	const { workspace, write, run } = project(t);
	write(file, source);
	const hardlink = join(dirname(workspace), "outside");
	linkSync(join(workspace, file), hardlink);
	const { stderr } = run(
		4,
		{},
		{ GITHUB_STEP_SUMMARY: join(workspace, file), GITHUB_OUTPUT: hardlink },
	);
	assert.match(stderr, /GITHUB_STEP_SUMMARY/);
	assert.match(stderr, /GITHUB_OUTPUT/);
	assert.equal(readFileSync(join(workspace, file), "utf8"), source);
	const missing = join(dirname(workspace), "missing");
	run(4, {}, { GITHUB_OUTPUT: missing, GITHUB_STEP_SUMMARY: "relative.md" });
	assert.equal(existsSync(missing), false);
	assert.equal(existsSync(join(workspace, "relative.md")), false);
});

function composite(...uses) {
	return `runs:\n  using: composite\n  steps:\n${uses.map((ref) => `    - uses: ${ref}\n`).join("")}`;
}
const trace = { "trace-local": "true" };
const remote = "demo/tools@v1";
const nested = "tools/shared/action.yaml";

test("tracing is opt-in and reports each nested finding once with the caller path", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs } = runnerFiles(workspace);
	write(file, source.replace("demo/actions/setup@v1", "./tools/setup"));
	write(
		"tools/setup/action.yml",
		composite("./tools/shared", "./tools/shared"),
	);
	write(nested, composite(remote));
	assert.match(run(0).stdout, /1 workflow file/);
	const { stdout, stderr } = run(4, trace, env);
	assert.match(
		stdout,
		/Called from .github\/workflows\/build.yml:4 → tools\/setup\/action.yml:4/,
	);
	assert.match(
		stderr,
		/^::error file=tools\/shared\/action.yaml,line=4,.*Called from .github\/workflows\/build.yml:4/,
	);
	assert.equal(stderr.match(/::error/g).length, 1);
	assert.match(outputs(), /files=3\npinned=0\nunpinned=1\nskipped=3/);
});

test("custom workflow roots can trace reusable workflows and stop at JavaScript and Docker leaf actions", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs } = runnerFiles(workspace);
	write(
		"ci/entry.yml",
		"jobs:\n  call:\n    uses: ./.github/workflows/build.yml\n",
	);
	write(
		file,
		"on: workflow_call\njobs:\n  run:\n    steps:\n      - uses: ./js\n      - uses: ./container\n",
	);
	write("js/action.yml", "runs: { using: node24, main: index.js }\n");
	write("js/index.js", "throw new Error('Do not run me');");
	write(
		"container/action.yaml",
		"runs: { using: docker, image: Dockerfile }\n",
	);
	const { stdout, stderr } = run(0, { ...trace, "workflows-path": "ci" }, env);
	assert.match(stdout, /Called from ci\/entry.yml:3/);
	assert.match(stdout, /js\/action.yml/);
	assert.match(stdout, /container\/action.yaml/);
	assert.equal(stderr, "");
	assert.equal(
		outputs(),
		"complete=true\nfiles=4\npinned=0\nunpinned=0\nskipped=3\n",
	);
});

test("repository mode checks exact manifest paths once and skips unrelated YAML", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs } = runnerFiles(workspace);
	write(file, pinned);
	write("action.yml", composite(remote));
	write(".github/actions/local/action.yaml", composite(remote));
	write("custom setup/action.yml", composite(remote));
	write(nested, composite(remote));
	write("custom setup/other.yml", "invalid: [");
	run(0);
	const { stdout } = run(
		4,
		{
			repository: "true",
			manifests: `custom setup/action.yml\r\n${nested}\r\n\r\n./${nested}\r\naction.yml\r\n`,
		},
		env,
	);
	assert.match(stdout, /custom setup\/action.yml/);
	assert.match(outputs(), /files=5\npinned=1\nunpinned=4/);
});

test("unsafe scopes and conflicting inputs fail with actionable diagnostics", (t) => {
	const { workspace, write, run } = project(t);
	write(file, pinned);
	for (const [inputs, reason] of [
		[{ repository: "yes" }, /repository must be true or false/],
		[{ "trace-local": "1" }, /trace-local must be true or false/],
		[
			{ repository: "true", "workflows-path": ".github/workflows" },
			/Omit workflows-path/,
		],
		[{ repository: "true", "workflows-path": "other" }, /Omit workflows-path/],
		[{ ...trace, manifests: nested }, /manifests input requires repository/],
		[
			{ repository: "true", manifests: "missing/action.yml" },
			/manifest not found/,
		],
		[
			{ repository: "true", manifests: "config.yml" },
			/action.yml or action.yaml/,
		],
		[
			{ repository: "true", manifests: "tools/../action.yaml" },
			/repository-relative/,
		],
		[
			{ repository: "true", manifests: "/elsewhere/action.yml" },
			/repository-relative/,
		],
	]) {
		const { env, outputs } = runnerFiles(workspace);
		assert.match(run(1, inputs, env).stderr, reason);
		assert.equal(outputs(), "complete=false\n");
	}
	symlinkSync(
		dirname(workspace),
		join(workspace, "outside"),
		process.platform === "win32" ? "junction" : "dir",
	);
	assert.match(
		run(1, { repository: "true", manifests: "outside/action.yml" }).stderr,
		/symbolic link/,
	);
});

test("a cycle is an incomplete scan even in advisory mode", (t) => {
	const { workspace, write, run } = project(t);
	const { env, outputs, summary } = runnerFiles(workspace);
	write(file, source.replace("demo/actions/setup@v1", "./tools/shared"));
	write(nested, composite("./tools/shared"));
	const { stderr } = run(1, { ...trace, "strict-mode": "false" }, env);
	assert.match(
		stderr,
		/::error file=tools\/shared\/action.yaml,line=4,.*cycle/,
	);
	assert.equal(outputs(), "complete=false\n");
	assert.match(summary(), /Scan incomplete/);
});

test("both checkouts trace nested refs in the selected manifests using the same relative scope", (t) => {
	const { workspace, write, run } = project(t);
	const inputs = {
		...comparison,
		...trace,
		repository: "true",
		manifests: "extra/action.yml",
	};
	for (const root of Object.values(comparison)) {
		write(`${root}/${file}`, pinned);
		write(`${root}/extra/action.yml`, composite("./tools/shared"));
		write(`${root}/${nested}`, composite(remote));
	}
	const known = runnerFiles(workspace);
	assert.equal(run(0, inputs, known.env).stderr, "");
	assert.match(known.outputs(), /new=0\nexisting=1\nresolved=0/);

	write(`checkouts/candidate/${nested}`, composite(remote, remote));
	const added = runnerFiles(workspace);
	const { stderr } = run(4, inputs, added.env);
	assert.match(
		stderr,
		/::error file=tools\/shared\/action.yaml,line=5,.*Called from extra\/action.yml:4/,
	);
	assert.doesNotMatch(stderr, /checkouts\//);
	assert.match(added.outputs(), /new=1\nexisting=1\nresolved=0/);
	assert.match(added.summary(), /\| 1 \| 1 \| 0 \|/);

	write(`checkouts/trusted/${nested}`, composite("./missing"));
	const incomplete = runnerFiles(workspace);
	const failed = run(1, { ...inputs, "strict-mode": "false" }, incomplete.env);
	assert.equal(failed.stdout, "");
	assert.match(
		failed.stderr,
		/Invalid baseline.*trace incomplete.*tools\/shared\/action.yaml:4/,
	);
	assert.equal(incomplete.outputs(), "complete=false\n");
	assert.match(incomplete.summary(), /Scan incomplete/);

	write("checkouts/candidate/another/action.yml", composite(remote));
	assert.match(
		run(1, { ...inputs, manifests: "another/action.yml" }).stderr,
		/baseline-workspace.*manifest not found/,
	);
});
