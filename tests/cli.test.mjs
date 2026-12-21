import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const bin = fileURLToPath(new URL(pkg.bin.pinsha, root));
const sha = "a".repeat(40);
const workflow = ".github/workflows/build.yml";
const source = `jobs:
  build:
    steps:
      - uses: 'demo/tools/setup@v1' # keep this
`;

// Run the compiled executable in an isolated checkout. Do not pass through the
// host's credentials, Pinsha environment variables or Git executable.
function project(t) {
	const cwd = mkdtempSync(join(tmpdir(), "pinsha test "));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	function write(name, text) {
		const path = join(cwd, name);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, text);
	}
	function read(name) {
		return readFileSync(join(cwd, name), "utf8");
	}
	function run(
		args,
		{ status = 0, env = {}, entry = bin, offlineAPI = false } = {},
	) {
		const preload = offlineAPI ? ["--import", "./github.mjs"] : [];
		const result = spawnSync(process.execPath, [...preload, entry, ...args], {
			cwd,
			env: {
				SystemRoot: process.env.SystemRoot,
				PATH: "",
				NO_COLOR: "1",
				...env,
			},
			encoding: "utf8",
			timeout: 15_000,
		});
		assert.ifError(result.error);
		assert.equal(
			result.status,
			status,
			`pinsha ${args.join(" ")}\n${result.stdout}\n${result.stderr}`,
		);
		return result;
	}
	write(workflow, source);
	// Return one deterministic tag and commit through Octokit's actual HTTP
	// boundary. Every other lookup is a local 404, never a live GitHub request.
	write(
		"github.mjs",
		`
		globalThis.fetch = async (url) => {
			const endpoint = decodeURIComponent(String(url));
			const base = "https://api.github.com/repos/demo/tools/git/";
			if (endpoint === base + "ref/tags/v1") {
				return Response.json({ref: "refs/tags/v1", object: {type: "commit", sha: "${sha}"}});
			}
			if (endpoint === base + "commits/${sha}") return Response.json({sha: "${sha}"});
			return Response.json({message: "Not found"}, {status: 404});
		};
	`,
	);
	return { cwd, write, read, run };
}

test("the package bin runs outside the checkout via a path containing spaces", (t) => {
	const { cwd, run } = project(t);
	let entry = bin;
	if (process.platform !== "win32") {
		entry = join(cwd, "linked pinsha");
		symlinkSync(bin, entry);
	}
	assert.equal(run(["--version"], { entry }).stdout.trim(), pkg.version);
	const { stdout } = run(["--help"], { entry });
	for (const command of ["scan", "pin", "validate", "init"])
		assert.ok(stdout.includes(command));
});

test("strict scan still emits a single JSON document and sends diagnostics to stderr", (t) => {
	const { run, write } = project(t);
	// A checkout cannot redirect a scan through an implicit configuration.
	write(".pinsha.yml", "outputFile: unexpected.json\n");
	const { stdout, stderr } = run(
		["scan", "-o", "json", "--verbose", "--strict-mode"],
		{
			status: 4,
			env: { GITHUB_TOKEN: "private-test-token" },
		},
	);
	assert.doesNotMatch(stdout + stderr, /private-test-token/);
	assert.match(stderr, /DEBUG/);
	const { generator, report } = JSON.parse(stdout);
	assert.equal(generator.version, pkg.version);
	assert.equal(report.totalUnpinned, 1);
	assert.equal(report.results[0].actions[0].line, 4);
	assert.equal(report.summary.pinCoverage, 0);
});

test("annotations are opt-in and remain separate from reports and exit codes", (t) => {
	const { run, write } = project(t);
	const scan = ["scan", "--strict-mode", "-o", "json"];
	const plain = run(scan, { status: 4 });
	assert.equal(plain.stderr, "");
	const annotated = run([...scan, "--github-annotations"], { status: 4 });
	assert.deepEqual(
		JSON.parse(annotated.stdout).report.results,
		JSON.parse(plain.stdout).report.results,
	);
	assert.match(
		annotated.stderr,
		/^::error file=\.github\/workflows\/build.yml,line=4,col=15::.*demo\/tools\/setup@v1/,
	);

	write(".pinsha.yml", "githubAnnotations: true\n");
	const markdown = run(["scan", "-c", ".pinsha.yml", "-o", "markdown"]);
	assert.match(markdown.stderr, /^::warning file=/);
	assert.doesNotMatch(markdown.stdout, /::warning/);
	assert.match(markdown.stdout, /Pinsha workflow report/);

	write(workflow, source.replace("@v1", `@${sha}`));
	assert.equal(run([...scan, "--github-annotations"]).stderr, "");
	write(workflow, "name: test\njobs: [");
	const broken = run(["scan", "--github-annotations", "-o", "json"], {
		status: 1,
	});
	assert.match(
		broken.stderr,
		/^::error file=\.github\/workflows\/build.yml,line=2,col=\d+::.*YAML/,
	);
	assert.ok(JSON.parse(broken.stdout).report.results[0].parseErrors.length);
});

test("explicit flags override environment variables, which override config files", (t) => {
	const { run, write } = project(t);
	write("custom workflows/ci.yaml", source.replace("@v1", `@${sha}`));
	write(
		"pinsha settings.yml",
		"workflowsPath: custom workflows\nstrictMode: true\noutputFormat: json\n",
	);
	const config = ["--config", "pinsha settings.yml", "scan"];
	assert.equal(JSON.parse(run(config).stdout).report.totalPinned, 1);

	const env = {
		PINSHA_WORKFLOWS_PATH: ".github/workflows",
		PINSHA_OUTPUT_FORMAT: "markdown",
		PINSHA_STRICT_MODE: "false",
	};
	assert.match(run(config, { env }).stdout, /Pinsha workflow report/);
	const flags = [...config, "-o", "json", "--strict-mode"];
	assert.equal(
		JSON.parse(run(flags, { status: 4, env }).stdout).report.totalUnpinned,
		1,
	);
	assert.equal(
		JSON.parse(run([...flags, "-w", "custom workflows"], { env }).stdout).report
			.totalPinned,
		1,
	);
});

for (const [format, name] of [
	["yaml", ".pinsha.yml"],
	["json", ".pinsha.json"],
]) {
	test(`init creates usable ${format} config and refuses to replace it`, (t) => {
		const { run, read, write } = project(t);
		const args = ["init", "--format", format];
		run(args, { env: { GITHUB_TOKEN: "private-test-token" } });
		assert.doesNotMatch(read(name), /private-test-token/);
		const scan = run(["scan", "-c", name, "-o", "json"]);
		assert.equal(JSON.parse(scan.stdout).report.totalUnpinned, 1);
		write(name, "local changes");
		assert.match(run(args, { status: 1 }).stderr, /already exists/);
		assert.equal(read(name), "local changes");
	});
}

test("invalid options, config, and workflow syntax fail with useful diagnostics", (t) => {
	const { run, write, read } = project(t);
	assert.match(
		run(["scan", "--max-concurrency", "0"], { status: 1 }).stderr,
		/maxConcurrency/,
	);
	write("bad.json", '{"githubToken": "private-test-token"');
	const config = run(["scan", "-c", "bad.json"], { status: 1 });
	assert.match(config.stderr, /bad.json/);
	assert.doesNotMatch(config.stderr, /private-test-token/);
	write(workflow, "jobs: [\n");
	const file = "scan reports/report.json";
	const scan = run(["scan", "-o", "json", "-f", file], { status: 1 });
	assert.equal(scan.stdout, "");
	assert.match(scan.stderr, /build\.yml/);
	assert.ok(JSON.parse(read(file)).report.results[0].parseErrors.length);
});

test("version comments preserve user notes and distinguish annotated tags from version-shaped branches", (t) => {
	const { run, read, write } = project(t);
	const tagObject = "b".repeat(40);
	write(
		"github.mjs",
		`
		globalThis.fetch = async (url) => {
			const endpoint = decodeURIComponent(String(url));
			const base = "https://api.github.com/repos/demo/tools/git/";
			if (endpoint === base + "ref/tags/v1.2.3") {
				return Response.json({ref: "refs/tags/v1.2.3", object: {type: "tag", sha: "${tagObject}"}});
			}
			if (endpoint === base + "tags/${tagObject}") {
				return Response.json({object: {type: "commit", sha: "${sha}"}});
			}
			if (endpoint === base + "ref/heads/v4.5.6") {
				return Response.json({ref: "refs/heads/v4.5.6", object: {type: "commit", sha: "${sha}"}});
			}
			return Response.json({message: "Not found"}, {status: 404});
		};
	`,
	);
	const file = `\uFEFFjobs:
  build:
    steps:
      - uses: "demo/tools/setup@v1.2.3"
      - uses: demo/tools@v1.2.3 # keep this
      - uses: demo/tools@v4.5.6
`.replaceAll("\n", "\r\n");
	write(workflow, file);
	const args = ["pin", "--no-git-resolver", "--annotate-version"];
	const offline = { offlineAPI: true };
	const preview = run([...args, "--dry-run"], offline);
	assert.ok(preview.stdout.includes(`demo/tools/setup@${sha} # v1.2.3`));
	assert.match(preview.stderr, /Skipped version comment.*Existing comment/);
	assert.match(preview.stderr, /Skipped version comment.*branch/);
	assert.equal(read(workflow), file);

	write("pinsha.yml", "annotateVersion: true\n");
	run(["fix", "--no-git-resolver", "-c", "pinsha.yml"], offline);
	const expected = file
		.replace('@v1.2.3"', `@${sha}" # v1.2.3`)
		.replace(/@v[0-9.]+/g, `@${sha}`);
	assert.equal(read(workflow), expected);
	const repeated = run(args, offline);
	assert.equal(repeated.stderr, "");
	assert.equal(read(workflow), expected);
});

test("preview, fix, strict scan, and validation agree on a subpath reference", (t) => {
	const { run, read, write } = project(t);
	const offline = { offlineAPI: true };
	run(["validate", "--strict-mode"], { ...offline, status: 4 });
	const preview = run(["pin", "--dry-run", "--no-git-resolver"], offline);
	assert.ok(preview.stdout.includes(`demo/tools/setup@${sha}`));
	assert.equal(read(workflow), source);
	run(["--no-git-resolver", "fix"], offline);
	assert.equal(read(workflow), source.replace("@v1", `@${sha}`));
	const scan = run(["scan", "-o", "json", "--strict-mode"]);
	assert.equal(JSON.parse(scan.stdout).report.summary.pinCoverage, 100);
	run(["validate", "--strict-mode"], offline);
	write(workflow, source.replace("@v1", `@${"b".repeat(40)}`));
	run(["validate", "--strict-mode"], { ...offline, status: 4 });
});

test("failed and partially successful pin operations have distinct exit codes", (t) => {
	const { run, write, read } = project(t);
	const missing = source.replace("@v1", "@missing");
	write(workflow, missing);
	const args = ["pin", "--no-git-resolver"];
	run(args, { status: 2, offlineAPI: true });
	assert.equal(read(workflow), missing);
	write(".github/workflows/extra.yml", source);
	run(args, { status: 3, offlineAPI: true });
	assert.equal(read(workflow), missing);
	assert.equal(
		read(".github/workflows/extra.yml"),
		source.replace("@v1", `@${sha}`),
	);
});

test("strict baseline checks use the trusted checkout even when a PR changes a stored report", (t) => {
	const base = project(t);
	const head = project(t);
	base.run(["scan", "-o", "json", "-f", "base.json"]);
	const trusted = join(base.cwd, "base.json");
	const command = [
		"scan",
		"--strict-mode",
		"-o",
		"json",
		"--baseline",
		trusted,
	];

	head.write(workflow, `# Moved down a line\n${source}`);
	const unchanged = JSON.parse(head.run(command).stdout).report;
	assert.deepEqual(unchanged.baseline, { new: 0, existing: 1, resolved: 0 });
	assert.equal(unchanged.results[0].actions[0].baselineStatus, "existing");
	assert.equal(unchanged.totalUnpinned, 1);

	head.write(workflow, `${source}      - uses: demo/tools/setup@v1\n`);
	// A PR could try to bless its duplicate finding in a checked-in report.
	head.run(["scan", "-o", "json", "-f", "base.json"]);
	head.write(".pinsha.yml", "baseline: base.json\n");
	const env = { PINSHA_BASELINE: "base.json" };
	const compared = JSON.parse(
		head.run(command, { status: 4, env }).stdout,
	).report;
	assert.deepEqual(compared.baseline, { new: 1, existing: 1, resolved: 0 });
	assert.deepEqual(
		compared.results[0].actions.map((row) => row.baselineStatus),
		["existing", "new"],
	);

	const plain = JSON.parse(
		head.run(["scan", "--strict-mode", "-o", "json"], { status: 4, env })
			.stdout,
	).report;
	assert.equal(plain.totalUnpinned, 2);
	assert.equal("baseline" in plain, false);
	assert.equal("baselineStatus" in plain.results[0].actions[0], false);
	assert.match(
		head.run(["scan", "-c", ".pinsha.yml"], { status: 1 }).stderr,
		/baseline/,
	);
	assert.match(
		head.run(["scan", "--baseline="], { status: 1 }).stderr,
		/baseline/,
	);
});
