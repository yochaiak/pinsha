import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import {
	closeSync,
	mkdirSync,
	mkdtempSync,
	openSync,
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
		{
			status = 0,
			env = {},
			entry = bin,
			offlineAPI = false,
			stdout = "pipe",
		} = {},
	) {
		const preload = offlineAPI ? ["--import", "./github.mjs"] : [];
		const result = spawnSync(process.execPath, [...preload, entry, ...args], {
			cwd,
			stdio: ["pipe", stdout, "pipe"],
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
	for (const command of ["scan", "pin", "update", "validate", "init"])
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

test("SARIF export preserves strict, baseline and incomplete scan behavior offline", (t) => {
	const { run, read, write } = project(t);
	const baseline = "reports/trusted.json";
	run(["scan", "-o", "json", "-f", baseline]);
	const args = ["scan", "-o", "sarif", "--strict-mode", "--baseline", baseline];
	const existing = run(args);
	const prior = JSON.parse(existing.stdout).runs[0];
	assert.equal(prior.results[0].baselineState, "unchanged");
	assert.equal(prior.tool.driver.semanticVersion, pkg.version);
	const extra = ".github/workflows/next #1.yml";
	write(
		extra,
		`jobs:\n  test:\n    steps:\n      - uses: 'org/tools@\${{ matrix.tag }}'\n`,
	);
	const changed = run([...args, "--github-annotations", "--verbose"], {
		status: 4,
	});
	const report = JSON.parse(changed.stdout).runs[0];
	assert.equal(report.invocations[0].executionSuccessful, true);
	assert.equal(report.results[1].baselineState, "new");
	assert.equal(report.results[1].ruleId, "pinsha/dynamic-ref");
	assert.equal(
		report.results[1].locations[0].physicalLocation.artifactLocation.uri,
		".github/workflows/next%20%231.yml",
	);
	assert.match(changed.stderr, /::error file=.*next #1\.yml/);
	const saved = "reports/results.sarif";
	write("pinsha.yml", "outputFormat: sarif\n");
	const config = run([
		"scan",
		"-c",
		"pinsha.yml",
		"--baseline",
		baseline,
		"-f",
		saved,
	]);
	assert.equal(config.stdout, "");
	assert.equal(read(saved), changed.stdout);
	write(extra, "jobs:\n  test:\n    steps:\n      - uses: ./missing\n");
	const failed = run([...args, "--trace-local"], { status: 1 });
	const [invocation] = JSON.parse(failed.stdout).runs[0].invocations;
	assert.equal(invocation.executionSuccessful, false);
	assert.match(
		invocation.toolExecutionNotifications[0].message.text,
		/Local trace incomplete/,
	);
	assert.equal(read(workflow), source);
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

test("strict tracing finds floating refs outside discovery roots, then reports an incomplete trace", (t) => {
	const { run, write, read } = project(t);
	const called = ".github/workflows/shared.yml";
	const manifest = "local/setup/action.yaml";
	const root = `jobs:\n  build:\n    uses: $/${called}\n`;
	write(workflow, root);
	write(
		called,
		"on: workflow_call\njobs:\n  test:\n    steps:\n      - uses: ./local/setup\n",
	);
	write(
		manifest,
		"runs:\n  using: composite\n  steps:\n    - uses: demo/tools@v1\n",
	);
	const direct = ["scan", "--strict-mode", "-o", "json"];
	assert.equal(JSON.parse(run(direct).stdout).report.totalUnpinned, 0);
	const args = [...direct, "--trace-local"];
	const traced = run(args, { status: 4 });
	const report = JSON.parse(traced.stdout).report;
	assert.equal(report.totalUnpinned, 1);
	const nested = report.results.find((row) => row.file === manifest);
	assert.equal(nested.actions[0].line, 4);
	assert.deepEqual(
		nested.trace.path.map(({ file, line }) => [file, line]),
		[
			[workflow, 3],
			[called, 5],
		],
	);
	const scoped = run([...args, "--repository", "--manifest", manifest], {
		status: 4,
	});
	assert.equal(JSON.parse(scoped.stdout).report.totalUnpinned, 1);
	write(manifest, read(manifest).replace("v1", sha));
	assert.equal(JSON.parse(run(args).stdout).report.totalPinned, 1);
	write(manifest, read(manifest).replace(`demo/tools@${sha}`, "$/missing"));
	const incomplete = run([...args, "--github-annotations"], { status: 1 });
	assert.match(
		incomplete.stderr,
		/::error file=local\/setup\/action.yaml,line=4.*incomplete/,
	);
	assert.equal(JSON.parse(incomplete.stdout).report.summary.pinCoverage, null);
	assert.equal(read(workflow), root);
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
	const { cwd, run, read, write } = project(t);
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

	const expected = file
		.replace('@v1.2.3"', `@${sha}" # v1.2.3`)
		.replace(/@v[0-9.]+/g, `@${sha}`);
	const patch = run([...args, "--patch"], offline);
	assert.match(patch.stderr, /Skipped version comment.*branch/);
	assert.doesNotMatch(patch.stdout, /Skipped version comment/);
	assert.equal(read(workflow), file);
	applyPatch(cwd, patch.stdout, true);
	applyPatch(cwd, patch.stdout);
	assert.equal(read(workflow), expected);

	write(workflow, file);
	write("pinsha.yml", "annotateVersion: true\n");
	run(["fix", "--no-git-resolver", "-c", "pinsha.yml"], offline);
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

test("validation traces local calls only on request and includes each selected manifest once", (t) => {
	const { run, write } = project(t);
	const manifest = (uses) =>
		`runs:\n  using: composite\n  steps:\n    - uses: ${uses}\n`;
	const custom = "more tools/action.yml";
	const second = "other/action.yaml";
	const shared = "shared/action.yml";
	write(workflow, source.replace("demo/tools/setup@v1", "./shared"));
	write("action.yml", manifest("./shared"));
	write(custom, manifest("./shared"));
	write(second, manifest(`demo/tools@${sha}`));
	write(shared, manifest(`demo/tools@${sha}`));
	write("scan.yml", "traceLocal: true\n");
	const args = ["validate", "--strict-mode", "-o", "json", "-c", "scan.yml"];
	const offline = { offlineAPI: true };
	const ordinary = JSON.parse(run(args, offline).stdout).report;
	assert.equal(ordinary.totals.files, 1);
	assert.equal(ordinary.totals.skipped, 1);
	const scope = [
		...args,
		"--repository",
		"--manifest",
		custom,
		"--manifest",
		second,
		"--trace-local",
	];
	const { report } = JSON.parse(run(scope, offline).stdout);
	assert.deepEqual(
		report.results.map(({ file }) => file),
		[workflow, "action.yml", custom, second, shared],
	);
	assert.equal(report.totals.verified, 2);

	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	write(shared, manifest("./missing"));
	const failure = run(scope, { ...offline, status: 1 });
	const incomplete = JSON.parse(failure.stdout).report;
	assert.equal(incomplete.complete, false);
	assert.equal(incomplete.errors[0].file, shared);
	assert.match(
		failure.stderr,
		/Local trace incomplete at shared\/action.yml:4:13/,
	);
});

test("target existence is opt-in, case-sensitive and separate from commit-only validation", (t) => {
	const { run, write, read } = project(t);
	const pinned = source.replace("@v1", `@${sha}`);
	write(workflow, pinned);
	const root = "b".repeat(40);
	const setup = "c".repeat(40);
	write(
		"github.mjs",
		`
		globalThis.fetch = async (url) => {
			const base = "https://api.github.com/repos/demo/tools/git/";
			if (url === base + "commits/${sha}") {
				return Response.json({ sha: "${sha}", tree: {sha: "${root}"} });
			}
			if (url === base + "trees/${root}") {
				return Response.json({sha: "${root}", truncated:false, tree:[
					{path:"Setup", type:"tree", mode:"040000", sha:"${setup}"},
				]});
			}
			if (url === base + "trees/${setup}") {
				return Response.json({sha: "${setup}", truncated:false, tree:[
					{path:"action.yaml", type:"blob", mode:"100644", sha:"${sha}"},
				]});
			}
			return Response.json({}, {status:404});
		};
	`,
	);
	const offline = { offlineAPI: true };
	const args = ["validate", "--strict-mode"];
	const ordinary = run(args, offline);
	assert.match(ordinary.stdout, /^Verified 1/);
	assert.equal(ordinary.stderr, "");
	const missing = run([...args, "--check-targets"], { ...offline, status: 4 });
	assert.match(missing.stdout, /Commit and target existence.*Unverified 1/);
	assert.match(
		missing.stderr,
		/setup\/action\.yml or setup\/action\.yaml.*\[unresolved_ref\]/,
	);
	assert.equal(read(workflow), pinned);

	write(workflow, pinned.replace("tools/setup", "tools/Setup"));
	write("pinsha.yml", "checkTargets: true\n");
	const found = run([...args, "--verbose", "-c", "pinsha.yml"], offline);
	assert.match(found.stdout, /Commit and target existence.*Verified 1/);
	assert.match(found.stderr, /Found Setup\/action\.yaml/);
});

test("validation JSON matches its stable contract on stdout and in an atomic report", (t) => {
	const { run, write, read } = project(t);
	write(
		workflow,
		`jobs:
  test:
    steps:
      - uses: demo/tools@${sha}
      - uses: demo/tools/Missing@${sha}
      - uses: demo/private@${sha}
      - uses: demo/denied@${sha}
      - uses: demo/limited@${sha}
      - uses: demo/tools@v1
      - uses: \${{ matrix.action }}
      - uses: ./local
      - uses: docker://alpine:latest
`,
	);
	const tree = "b".repeat(40);
	write(
		"github.mjs",
		`
		globalThis.fetch = async url => {
			const api = "https://api.github.com/repos/demo/";
			if (url === api + "tools/git/commits/${sha}") {
				return Response.json({sha: "${sha}",tree:{sha:"${tree}"},message:"raw-response"});
			}
			if (url === api + "tools/git/trees/${tree}") {
				return Response.json({sha:"${tree}",truncated:false,tree:[{path:"action.yml",sha:"${sha}",type:"blob",mode:"100644"}]});
			}
			const status = url.includes("/limited/") ? 429 : url.includes("/denied/") ? 401 : 404;
			return Response.json({message:"raw-response " + process.env.GITHUB_TOKEN}, {
				status, headers: {"retry-after":"42","x-request-id":"sensitive"},
			});
		};
	`,
	);
	const expected = JSON.parse(
		readFileSync(new URL("tests/fixtures/validation-v1.json", root), "utf8"),
	);
	expected.generator.version = pkg.version;
	const options = {
		offlineAPI: true,
		env: { GITHUB_TOKEN: "private-test-token" },
	};
	const args = [
		"validate",
		"--check-targets",
		"-o",
		"json",
		"--max-concurrency",
		"1",
	];
	const strict = run([...args, "--strict-mode", "--verbose"], {
		...options,
		status: 4,
	});
	assert.deepEqual(JSON.parse(strict.stdout), expected);
	assert.match(strict.stderr, /\[authentication_failed\]/);
	assert.match(strict.stderr, /Retry in 42s/);
	assert.doesNotMatch(
		strict.stderr + strict.stdout,
		/private-test-token|raw-response|sensitive/,
	);
	assert.equal(run(args, options).stdout, strict.stdout);
	const filename = "reports dir/validation.json";
	const saved = run([...args, "--strict-mode", "-f", filename], {
		...options,
		status: 4,
	});
	assert.equal(saved.stdout, "");
	assert.equal(read(filename), strict.stdout);
	assert.match(saved.stderr, /Report saved/);
});

test("an input failure emits incomplete validation JSON and prevents network checks", (t) => {
	const { run, write, read } = project(t);
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	write(workflow, source.replace("@v1", `@${sha}`));
	const malformed = ".github/workflows/invalid.yml";
	write(malformed, "jobs: [");
	const args = ["validate", "--output-format", "json", "--strict-mode"];
	const offline = { status: 1, offlineAPI: true };
	const output = run(args, offline);
	const { report } = JSON.parse(output.stdout);
	assert.equal(report.complete, false);
	assert.deepEqual(report.results, []);
	assert.equal(report.totals.verified, 0);
	assert.equal(report.errors[0].code, "input_error");
	assert.equal(report.errors[0].file, malformed);
	assert.match(output.stderr, /Cannot parse/);
	const collision = run([...args, "--output-file", malformed], offline);
	assert.equal(collision.stdout, "");
	assert.match(collision.stderr, /Cannot overwrite/);
	assert.equal(read(malformed), "jobs: [");
});

test("pin and validate explain API failures on stderr without exposing request data", (t) => {
	const { run, write, read } = project(t);
	const env = { GITHUB_TOKEN: "private-test-token" };
	const offline = { offlineAPI: true, env };
	const secret = "https://user:password@proxy.example.com";
	write(
		"github.mjs",
		`
		globalThis.fetch = async () => Response.json({
			message: "raw-response " + process.env.GITHUB_TOKEN,
			documentation_url: "${secret}",
		}, {
			status: 401,
			headers: { deprecation: "true", sunset: "${secret}", link: '<${secret}>; rel="deprecation"' },
		});
	`,
	);
	const pin = run(["pin", "--verbose"], { ...offline, status: 2 });
	assert.match(
		pin.stderr,
		/build\.yml:4 .*demo\/tools\/setup@v1 .*\[authentication_failed\]/,
	);
	assert.match(pin.stdout, /Failed 1/);
	assert.doesNotMatch(pin.stdout, /authentication_failed/);
	assert.doesNotMatch(
		pin.stderr + pin.stdout,
		/private-test-token|password|raw-response|proxy\.example/,
	);
	assert.equal(read(workflow), source);

	write(workflow, source.replace("@v1", `@${sha}`));
	write(
		"github.mjs",
		`
		globalThis.fetch = async () => Response.json({ message: "raw-response" },
			{status: 429, headers: { "retry-after": "42" }});
	`,
	);
	const validate = run(["validate", "--strict-mode"], {
		...offline,
		status: 4,
	});
	assert.match(
		validate.stderr,
		/build\.yml:4 .*\[rate_limited\].*Retry in 42s/,
	);
	assert.match(validate.stdout, /Unverified 1/);
	assert.doesNotMatch(validate.stdout, /rate_limited/);
	assert.doesNotMatch(
		validate.stderr + validate.stdout,
		/private-test-token|raw-response/,
	);
});

test("failed and partially successful pin operations have distinct exit codes", (t) => {
	const { run, write, read } = project(t);
	const missing = source.replace("@v1", "@missing");
	write(workflow, missing);
	const args = ["pin", "--no-git-resolver"];
	const failure = run(args, { status: 2, offlineAPI: true });
	assert.match(
		failure.stderr,
		/\[not_found_or_inaccessible\].*or you lack access/i,
	);
	assert.equal(read(workflow), missing);
	write(".github/workflows/extra.yml", source);
	run(args, { status: 3, offlineAPI: true });
	assert.equal(read(workflow), missing);
	assert.equal(
		read(".github/workflows/extra.yml"),
		source.replace("@v1", `@${sha}`),
	);
});

test("repository scans check discovered and explicit manifests once with strict mode and baselines", (t) => {
	const { run, write, read } = project(t);
	const manifest =
		"runs:\n  using: composite\n  steps:\n    - uses: demo/tools@v1\n";
	const pinned = manifest.replace("@v1", `@${sha}`);
	const nested = ".github/actions/example/action.yaml";
	const custom = "additional tools/helper/action.yml";
	write(workflow, source.replace("@v1", `@${sha}`));
	write("action.yml", pinned);
	write(nested, manifest);
	write(custom, pinned);
	write(".github/actions/example/metadata.yml", "invalid: [");
	write("config.yml", "invalid: [");
	const normal = ["scan", "--strict-mode", "-o", "json"];
	assert.equal(JSON.parse(run(normal).stdout).report.totalFiles, 1);
	const selection = [
		...normal,
		"--repository",
		"--manifest",
		custom,
		"--manifest",
		"./action.yml",
		"--manifest",
		nested,
	];
	const { stdout, stderr } = run([...selection, "--github-annotations"], {
		status: 4,
	});
	const { report } = JSON.parse(stdout);
	assert.deepEqual(
		report.results.map(({ file }) => file),
		[nested, workflow, "action.yml", custom],
	);
	assert.equal(report.totalUnpinned, 1);
	assert.equal(report.results[0].actions[0].line, 4);
	assert.match(
		stderr,
		/::error file=\.github\/actions\/example\/action.yaml,line=4,/,
	);
	write("base.json", stdout);
	const compare = [...selection, "--baseline", "base.json"];
	assert.deepEqual(JSON.parse(run(compare).stdout).report.baseline, {
		new: 0,
		existing: 1,
		resolved: 0,
	});
	write(custom, manifest);
	assert.deepEqual(
		JSON.parse(run(compare, { status: 4 }).stdout).report.baseline,
		{ new: 1, existing: 1, resolved: 0 },
	);

	write(".pinsha.yml", `ignoreFiles: ["${custom}", ".github/actions/**"]\n`);
	assert.equal(
		JSON.parse(run([...selection, "-c", ".pinsha.yml"]).stdout).report
			.totalFiles,
		2,
	);
	assert.match(
		run([...selection, "-f", nested], { status: 1 }).stderr,
		/Cannot overwrite/,
	);
	assert.equal(read(nested), manifest);
});

test("repository discovery rejects missing or unsafe selections and incompatible CLI flags", (t) => {
	const { run } = project(t);
	for (const [args, reason] of [
		[["scan", "--manifest", "action.yml"], /requires scan --repository/],
		[["scan", "--repository", "-w", ".github/workflows"], /--workflows-path/],
		[
			["scan", "--repository", "--manifest", "missing/action.yml"],
			/manifest not found/,
		],
		[
			["scan", "--repository", "--manifest", "../action.yaml"],
			/repository-relative/,
		],
		[["pin", "--trace-local"], /unknown option/],
		[
			[
				"update",
				"demo/tools",
				"--from",
				sha,
				"--to",
				"v1.0.0",
				"--trace-local",
			],
			/unknown option/,
		],
		[["pin", "--manifest", "action.yml"], /requires pin --repository/],
		[
			["validate", "--manifest", "action.yml"],
			/requires validate --repository/,
		],
	]) {
		const result = run(args, { status: 1 });
		assert.equal(result.stdout, "");
		assert.match(result.stderr, reason);
	}
	assert.match(
		run(["scan", "--repository"], {
			env: { PINSHA_WORKFLOWS_PATH: "other" },
			status: 1,
		}).stderr,
		/workflowsPath/,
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

function applyPatch(cwd, patch, check = false, expectFailure = false) {
	const result = spawnSync(
		"git",
		["-c", "core.autocrlf=false", "apply", ...(check ? ["--check"] : []), "-"],
		{
			cwd,
			input: patch,
			encoding: "utf8",
			env: {
				SystemRoot: process.env.SystemRoot,
				PATH: process.env.PATH,
				GIT_CONFIG_GLOBAL: join(cwd, "empty-global-config"),
				GIT_CONFIG_NOSYSTEM: "1",
				GIT_CEILING_DIRECTORIES: dirname(cwd),
			},
			timeout: 15_000,
		},
	);
	assert.ifError(result.error);
	if (expectFailure) assert.notEqual(result.status, 0);
	else assert.equal(result.status, 0, result.stderr);
}

test("a saved patch pins the reviewed SHA offline with byte-exact context", (t) => {
	const { cwd, run, write, read } = project(t);
	const other = ".github/workflows/部署 review.yaml";
	const multiple = `\uFEFF${source}      - uses: &setup "demo/tools/setup@v1"
      - uses: *setup
      - run: |
          echo demo/tools/setup@v1
          echo two
          echo three
          echo four
          echo five
          echo six
          echo seven
      - uses: demo/tools/setup@v1`.replaceAll("\n", "\r\n");
	write(other, multiple);
	const args = ["pin", "--patch", "--no-git-resolver"];
	const offline = { offlineAPI: true };
	const { stdout: patch, stderr } = run([...args, "--verbose"], offline);
	assert.match(stderr, /Would pin 4/);
	assert.match(patch, /^diff --git /);
	assert.equal(patch.match(/^@@ /gm).length, 3);
	assert.equal(patch.match(/^\\ No newline at end of file$/gm).length, 2);
	assert.equal(read(workflow), source);
	assert.equal(read(other), multiple);
	assert.equal(run([...args, "--dry-run"], offline).stdout, patch);
	applyPatch(cwd, patch, true);

	// Changed context invalidates the review. Checking never edits either file.
	write(workflow, source.replace("build:", "release:"));
	applyPatch(cwd, patch, true, true);
	assert.equal(read(other), multiple);
	write(workflow, source);

	// Move the tag remotely after review. A new preview sees the new SHA,
	// whereas git apply can install the previously reviewed bytes offline.
	const moved = "b".repeat(40);
	write("github.mjs", read("github.mjs").replaceAll(sha, moved));
	assert.ok(run(args, offline).stdout.includes(moved));
	applyPatch(cwd, patch);
	assert.equal(read(workflow), source.replace("@v1", `@${sha}`));
	assert.equal(
		read(other),
		multiple.replaceAll(
			/(uses: (?:&setup )?["']?demo\/tools\/setup)@v1/g,
			`$1@${sha}`,
		),
	);
	run(["scan", "--strict-mode"]);
	assert.equal(run(["pin", "--patch"]).stdout, "");
});

test("a pin review uses the same lookups and exact patch bytes as an ordinary preview", (t) => {
	const { cwd, run, read, write } = project(t);
	const other = "tools/setup/action.yaml";
	const manifest =
		"runs:\n  using: composite\n  steps:\n    - uses: demo/tools@v1\n";
	write(other, manifest);
	write(
		"github.mjs",
		`${read("github.mjs")}
		import { appendFileSync } from "node:fs";
		const lookup = globalThis.fetch;
		globalThis.fetch = async (url) => {
			appendFileSync("lookups", decodeURIComponent(String(url)) + "\\n");
			return lookup(url);
		};`,
	);
	const offline = {
		offlineAPI: true,
		env: { GITHUB_TOKEN: "secret-test-token" },
	};
	const roots = ["--file", other, "--file", workflow, "--no-git-resolver"];
	const args = ["pin", "--patch", ...roots];
	const expected = run(args, offline).stdout;
	const requests = read("lookups");
	assert.equal(requests.match(/\/ref\/tags\/v1\n/g)?.length, 1);
	write("lookups", "");
	const path = "review files/pins.json";
	const { stdout, stderr } = run(
		[...args, "--report-json", path, "--verbose"],
		offline,
	);
	assert.equal(stdout, expected);
	assert.equal(read("lookups"), requests);
	applyPatch(cwd, stdout, true);
	assert.doesNotMatch(stderr + read(path), /secret-test-token/);
	const { schemaVersion, command, mode, generator, report } = JSON.parse(
		read(path),
	);
	assert.equal(schemaVersion, "1.0.0");
	assert.equal(command, "pin");
	assert.equal(mode, "patch");
	assert.deepEqual(generator, { name: "pinsha", version: pkg.version });
	assert.equal(report.complete, true);
	assert.equal(report.patchSha256, hash("sha256", stdout));
	assert.equal(report.totals.files, 2);
	assert.equal(report.totals.proposed, 2);
	assert.deepEqual(
		report.results.map(({ file, line, uses }) => [file, line, uses]),
		[
			[workflow, 4, "demo/tools/setup@v1"],
			[other, 4, "demo/tools@v1"],
		],
	);
	for (const row of report.results) {
		assert.equal(row.outcome, "proposed");
		assert.equal(row.sha, sha);
		assert.equal(row.commitUrl, `https://github.com/demo/tools/commit/${sha}`);
	}

	// A configured dry run is a preview too. Shared report options cannot
	// redirect this command's human-readable output or its JSON review.
	write("preview.yml", "dryRun: true\noutputFile: ignored.json\n");
	const dry = ["fix", "-c", "preview.yml", ...roots];
	const withoutReview = run(dry, offline);
	const reviewed = run([...dry, "--report-json", path], offline);
	assert.equal(reviewed.stdout, withoutReview.stdout);
	assert.match(reviewed.stdout, /Would pin 2/);
	const dryRun = JSON.parse(read(path));
	assert.equal(dryRun.mode, "dry-run");
	assert.equal(dryRun.report.patchSha256, undefined);
	assert.deepEqual(dryRun.report.results, report.results);
	assert.throws(() => read("ignored.json"), { code: "ENOENT" });
	assert.equal(read(workflow), source);
	assert.equal(read(other), manifest);
});

test("a partial pin review records the failed lookup but publishes no patch", (t) => {
	const { run, read, write } = project(t);
	const other = ".github/workflows/second.yml";
	const missing = source.replace("@v1", "@missing");
	write(other, missing);
	const path = "pins.json";
	const args = ["pin", "--patch", "--no-git-resolver", "--report-json", path];
	const result = run(args, { status: 2, offlineAPI: true });
	assert.equal(result.stdout, "");
	assert.match(result.stderr, /No patch emitted/);
	const { report } = JSON.parse(read(path));
	assert.equal(report.complete, false);
	assert.equal(report.patchSha256, undefined);
	assert.equal(report.totals.proposed, 1);
	assert.equal(report.totals.failed, 1);
	assert.equal(report.results[0].sha, sha);
	const failure = report.results[1];
	assert.equal(failure.file, other);
	assert.equal(failure.outcome, "failed");
	assert.equal(failure.code, "not_found_or_inaccessible");
	assert.equal(failure.sha, undefined);
	assert.equal(read(workflow), source);
	assert.equal(read(other), missing);

	// An invalid input replaces an earlier review, without attempting a lookup.
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	write(other, "jobs: [");
	assert.equal(run(args, { status: 1, offlineAPI: true }).stdout, "");
	const invalid = JSON.parse(read(path)).report;
	assert.equal(invalid.complete, false);
	assert.equal(invalid.errors[0].code, "input_error");
	assert.equal(invalid.errors[0].file, other);
	assert.deepEqual(invalid.results, []);
	assert.equal(invalid.patchSha256, undefined);
});

test("dry-run reviews distinguish manual work from skipped references without any lookups", (t) => {
	const { run, read, write } = project(t);
	const manual = source.replace("@v1", `@\${{ matrix.tag }}`);
	const mixed = `${manual}      - uses: ./local
      - uses: docker://alpine:3
      - uses: demo/tools@${sha}
`;
	write(workflow, mixed);
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	const args = ["pin", "--no-git-resolver", "--report-json", "review.json"];
	const offline = { offlineAPI: true };
	run([...args, "--dry-run"], offline);
	const { report } = JSON.parse(read("review.json"));
	assert.equal(report.complete, false);
	assert.equal(report.totals.manual, 1);
	assert.equal(report.totals.skipped, 3);
	assert.equal(report.totals.failed, 0);
	assert.deepEqual(
		report.results.map((row) => row.outcome),
		["manual", "skipped", "skipped", "skipped"],
	);
	assert.equal(report.results[0].code, "dynamic");
	assert.equal(run([...args, "--patch"], { ...offline, status: 2 }).stdout, "");
	assert.deepEqual(JSON.parse(read("review.json")).report, report);
	assert.equal(read(workflow), mixed);
});

test("review paths cannot trigger writes in direct pin mode or replace selected inputs", (t) => {
	const { run, read, write } = project(t);
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	const offline = { status: 1, offlineAPI: true };
	const args = ["pin", "--no-git-resolver", "--file", workflow];
	const path = "review.json";
	const direct = run([...args, "--report-json", path], offline);
	assert.equal(direct.stdout, "");
	assert.match(direct.stderr, /requires --patch or --dry-run/);
	assert.throws(() => read(path), { code: "ENOENT" });

	const config = "preview.json";
	const policy = JSON.stringify({ dryRun: true });
	write(config, policy);
	for (const output of [workflow, config]) {
		const collision = run(
			[...args, "-c", config, "--report-json", `./${output}`],
			offline,
		);
		assert.equal(collision.stdout, "");
		assert.match(collision.stderr, /Cannot overwrite/);
	}
	assert.equal(read(workflow), source);
	assert.equal(read(config), policy);
	write(config, JSON.stringify({ dryRun: true, pinReportPath: path }));
	assert.match(run([...args, "-c", config], offline).stderr, /pinReportPath/);
	assert.throws(() => read(path), { code: "ENOENT" });
});

test("a redirected patch and JSON review must use different files", (t) => {
	const { cwd, run, read, write } = project(t);
	const path = "review.json";
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	// Match the shell opening stdout before executing Pinsha, without launching a shell.
	const stdout = openSync(join(cwd, path), "w");
	try {
		const result = run(
			["pin", "--patch", "--no-git-resolver", "--report-json", path],
			{ stdout, status: 1, offlineAPI: true },
		);
		assert.match(result.stderr, /separate report path/);
	} finally {
		closeSync(stdout);
	}
	assert.equal(read(path), "");
	assert.equal(read(workflow), source);
});

function installUpdateFixture({ read, write }, release) {
	const tree = "d".repeat(40);
	write(
		"github.mjs",
		`${read("github.mjs")}
		const previous = globalThis.fetch;
		globalThis.fetch = async (url) => {
			const path = decodeURIComponent(String(url));
			const base = "https://api.github.com/repos/demo/tools/git/";
			if(path === base + "commits/${release}") return Response.json({sha:"${release}", tree:{sha:"${tree}"}});
			if(path === base + "trees/${tree}") return Response.json({sha:"${tree}", truncated:false, tree:[
				{path:"action.yml", type:"blob", mode:"100644", sha:"${sha}"}
			]});
			return previous(url);
		};`,
	);
}

function gitProject(t) {
	const fixture = project(t);
	const { cwd } = fixture;
	const env = {
		SystemRoot: process.env.SystemRoot,
		PATH: process.env.PATH,
		GIT_CONFIG_GLOBAL: join(cwd, "empty-global-config"),
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_CEILING_DIRECTORIES: dirname(cwd),
		GIT_TERMINAL_PROMPT: "0",
	};
	function git(...args) {
		const result = spawnSync(
			"git",
			[
				"-c",
				"core.autocrlf=false",
				"-c",
				"core.hooksPath=disabled-hooks",
				...args,
			],
			{ cwd, env, encoding: "utf8", timeout: 15_000 },
		);
		assert.ifError(result.error);
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	}
	git("init", "--quiet");
	function commit() {
		git("add", "--all");
		git(
			"-c",
			"user.name=Pinsha",
			"-c",
			"user.email=test@example.com",
			"commit",
			"--quiet",
			"-m",
			"fixture",
		);
		return git("rev-parse", "HEAD");
	}
	return { ...fixture, commit, offline: { env, offlineAPI: true } };
}

test("changed-file commands use the working tree plus new manifests without walking unchanged roots", (t) => {
	const { cwd, read, write, run, commit, offline } = gitProject(t);
	const custom = "extra tools/action.yaml";
	const nested = "local/action.yml";
	const unrelated = ".github/workflows/invalid.yml";
	const release = "b".repeat(40);
	const manifest =
		"runs:\n  using: composite\n  steps:\n    - uses: demo/tools@v1\n";
	write(unrelated, "jobs: [");
	write(nested, manifest);
	write("action.yml", manifest);
	installUpdateFixture({ read, write }, release);
	const base = commit();
	const entry = `${source.replace("/setup@", "@")}      - uses: ./local\n`;
	write(workflow, entry);
	write(custom, manifest);
	const scope = ["--changed-from", base, "--no-git-resolver"];
	const scan = ["scan", ...scope, "-o", "json", "--strict-mode"];
	const failing = { ...offline, status: 4 };
	const initial = JSON.parse(run(scan, failing).stdout).report;
	assert.deepEqual(
		initial.results.map(({ file }) => file),
		[workflow, custom],
	);
	assert.equal(initial.totalUnpinned, 2);
	const traced = JSON.parse(
		run([...scan, "--trace-local"], failing).stdout,
	).report;
	assert.equal(traced.totalUnpinned, 3);

	const pin = ["pin", ...scope, "--patch", "--report-json", "review.json"];
	const patch = run(pin, offline).stdout;
	assert.equal(JSON.parse(read("review.json")).report.totals.proposed, 2);
	assert.equal(patch.match(/^diff --git /gm).length, 2);
	assert.equal(read(workflow), entry);
	applyPatch(cwd, patch, true);
	applyPatch(cwd, patch);
	assert.equal(JSON.parse(run(scan, offline).stdout).report.totalPinned, 2);
	const validate = ["validate", ...scope, "-o", "json", "--strict-mode"];
	assert.equal(
		JSON.parse(run(validate, offline).stdout).report.totals.verified,
		2,
	);
	const inspected = JSON.parse(
		run([...validate, "--trace-local"], failing).stdout,
	).report;
	assert.equal(inspected.totals.unpinned, 1);

	const update = [
		"update",
		"demo/tools",
		"--from",
		sha,
		"--to",
		release,
		...scope,
	];
	const change = run(update, offline).stdout;
	assert.equal(change.match(/^diff --git /gm).length, 2);
	applyPatch(cwd, change, true);
	applyPatch(cwd, change);
	const unmatched = run(update, { ...offline, status: 2 });
	assert.match(unmatched.stderr, /No matching pins.*--changed-from/);
	assert.equal(unmatched.stdout, "");

	write(custom, manifest);
	run(["fix", ...scope], offline);
	assert.equal(read(custom), manifest.replace("@v1", `@${sha}`));
	assert.equal(read(workflow), entry.replace("@v1", `@${release}`));
	assert.equal(read(nested), manifest);
	assert.equal(read("action.yml"), manifest);
	assert.equal(read(unrelated), "jobs: [");
});

test("a valid empty comparison succeeds in strict mode and emits complete empty reports", (t) => {
	const { cwd, read, write, run, commit, offline } = gitProject(t);
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	write("action.yml", "runs: [");
	commit();
	rmSync(join(cwd, workflow));
	write("other.yml", "jobs: [");
	const scope = ["--changed-from", "HEAD", "--no-git-resolver"];
	const strict = [...scope, "--strict-mode", "--trace-local"];
	const scan = run(["scan", ...strict, "-o", "json"], offline);
	assert.match(scan.stderr, /No changed workflows/);
	assert.equal(JSON.parse(scan.stdout).report.totalFiles, 0);
	const sarif = JSON.parse(
		run(["scan", ...strict, "-o", "sarif"], offline).stdout,
	);
	assert.equal(sarif.runs[0].invocations[0].executionSuccessful, true);
	assert.deepEqual(sarif.runs[0].results, []);
	const checked = run(["validate", ...strict, "-o", "json"], offline);
	assert.match(checked.stderr, /No changed workflows/);
	const review = run(
		["pin", ...scope, "--patch", "--report-json", "review.json"],
		offline,
	);
	assert.equal(review.stdout, "");
	assert.match(review.stderr, /No changed workflows/);
	for (const output of [checked.stdout, read("review.json")]) {
		const { report } = JSON.parse(output);
		assert.equal(report.complete, true);
		assert.equal(report.totals.files, 0);
		assert.deepEqual(report.results, []);
		assert.equal(report.patchSha256, undefined);
	}
	const update = ["update", "demo/tools", ...scope, "--to", "v2.0.0", "--from"];
	const empty = run([...update, sha], offline);
	assert.equal(empty.stdout, "");
	assert.match(empty.stderr, /No changed workflows/);
	const invalid = run([...update, "v1"], { ...offline, status: 1 });
	assert.match(invalid.stderr, /--from requires/);
	assert.equal(invalid.stdout, "");
	assert.throws(() => read(workflow), { code: "ENOENT" });
	assert.equal(read("action.yml"), "runs: [");
});

test("comparison reports protect unchanged, deleted and aliased inputs including explicit config", (t) => {
	const { cwd, read, write, run, commit, offline } = gitProject(t);
	const gone = ".github/workflows/gone.yml";
	const config = "settings.json";
	write(gone, source);
	write(config, "{}");
	commit();
	rmSync(join(cwd, gone));
	const scope = ["--changed-from", "HEAD", "-c", config];
	const outputs = [
		["scan", "-o", "json", "-f", workflow],
		["scan", "-o", "json", "-f", config],
		["validate", "-o", "json", "-f", gone],
		["pin", "--patch", "--report-json", "tools/action.yaml"],
	];
	const alias = join(cwd, "alias");
	symlinkSync(
		join(cwd, ".github/workflows"),
		alias,
		process.platform === "win32" ? "junction" : "dir",
	);
	outputs.push(
		["scan", "-f", "alias/build.yml"],
		["scan", "-f", "alias/sub/new.yml"],
	);
	for (const args of outputs) {
		const rejected = run([...args, ...scope], { ...offline, status: 1 });
		assert.equal(rejected.stdout, "");
		assert.match(rejected.stderr, /Cannot overwrite an input/);
	}
	run(["scan", ...scope, "-f", "logs/report.yml"], offline);
	assert.match(read("logs/report.yml"), /No changed workflows/);
	assert.equal(read(workflow), source);
	assert.equal(read(config), "{}");
	for (const absent of [gone, "tools/action.yaml", "alias/sub/new.yml"])
		assert.throws(() => read(absent), { code: "ENOENT" });
});

test("exact selections limit scan, pin, update and validation to the named files", (t) => {
	const { cwd, write, read, run } = project(t);
	const custom = "extra tools/action.yaml";
	const nested = "local/action.yml";
	const release = "b".repeat(40);
	const manifest =
		"runs:\n  using: composite\n  steps:\n    - uses: demo/tools@v1\n";
	const entry = `${source.replace("/setup@", "@")}      - uses: ./local\n`;
	write(workflow, entry);
	write(custom, manifest);
	write(nested, manifest);
	write("action.yml", manifest);
	write(".github/workflows/other.yml", "jobs: [");
	installUpdateFixture({ read, write }, release);
	const selection = [
		"--file",
		custom,
		"--file",
		workflow,
		"--file",
		`./${custom}`,
	];
	const scan = ["scan", ...selection, "--strict-mode", "-o", "json"];
	const initial = run([...scan, "-f", "report.json"], { status: 4 });
	assert.equal(initial.stdout, "");
	const report = JSON.parse(read("report.json")).report;
	assert.deepEqual(
		report.results.map((row) => row.file),
		[workflow, custom],
	);
	assert.equal(report.totalUnpinned, 2);

	const offline = { offlineAPI: true };
	const pin = ["pin", "--no-git-resolver", ...selection];
	assert.match(run([...pin, "--dry-run"], offline).stdout, /Would pin 2/);
	const patch = run([...pin, "--patch"], offline).stdout;
	assert.equal(patch.match(/^diff --git /gm).length, 2);
	assert.equal(read(workflow), entry);
	assert.equal(read(custom), manifest);
	applyPatch(cwd, patch, true);
	applyPatch(cwd, patch);
	assert.equal(JSON.parse(run(scan).stdout).report.totalPinned, 2);
	const validate = ["validate", ...selection, "-o", "json", "--strict-mode"];
	const checked = JSON.parse(run(validate, offline).stdout).report;
	assert.equal(checked.totals.files, 2);
	assert.equal(checked.totals.verified, 2);

	const traced = JSON.parse(
		run([...scan, "--trace-local"], { status: 4 }).stdout,
	).report;
	assert.deepEqual(
		traced.results.map((row) => row.file),
		[workflow, custom, nested],
	);
	assert.equal(traced.totalUnpinned, 1);
	const inspected = JSON.parse(
		run([...validate, "--trace-local"], { status: 4, ...offline }).stdout,
	).report;
	assert.equal(inspected.totals.files, 3);
	assert.equal(inspected.totals.unpinned, 1);

	const update = [
		"update",
		"demo/tools",
		"--from",
		sha,
		"--to",
		release,
		"--no-git-resolver",
		...selection,
	];
	const change = run(update, offline).stdout;
	assert.equal(change.match(/^diff --git /gm).length, 2);
	applyPatch(cwd, change, true);
	applyPatch(cwd, change);
	assert.equal(read(workflow), entry.replace("@v1", `@${release}`));
	assert.equal(read(custom), manifest.replace("@v1", `@${release}`));

	// A manifest-only write must not widen the selection to workflows or local calls.
	write(custom, manifest);
	run(["fix", "--no-git-resolver", "--file", custom], offline);
	assert.equal(read(custom), manifest.replace("@v1", `@${sha}`));
	assert.equal(read("action.yml"), manifest);
	assert.equal(read(nested), manifest);
	assert.equal(read(".github/workflows/other.yml"), "jobs: [");
	assert.equal(read(workflow), entry.replace("@v1", `@${release}`));
});

test("a missing selected file prevents every lookup and edit, even with valid earlier inputs", (t) => {
	const { write, read, run } = project(t);
	const mixed = `${source}      - uses: demo/tools@${sha}\n`;
	write(workflow, mixed);
	write("github.mjs", "globalThis.fetch = () => process.exit(99);");
	const update = ["update", "demo/tools", "--from", sha, "--to", "v2.0.0"];
	for (const command of [
		["scan"],
		["pin"],
		update,
		["validate", "-o", "json"],
	]) {
		const result = run(
			[
				...command,
				"--no-git-resolver",
				"--file",
				workflow,
				"--file",
				"missing/action.yml",
			],
			{ status: 1, offlineAPI: true },
		);
		assert.match(result.stderr, /Selected file not found/);
		if (command[0] === "validate")
			assert.equal(JSON.parse(result.stdout).report.complete, false);
		else assert.equal(result.stdout, "");
		assert.equal(read(workflow), mixed);
	}
	write("scope.yml", "workflowsPath: elsewhere\n");
	assert.match(
		run(["scan", "--file", workflow, "-c", "scope.yml"], { status: 1 }).stderr,
		/custom workflowsPath/,
	);
	write(
		"scope.yml",
		"workflowsPath: .github/workflows\nignoreFiles: [build.yml]\n",
	);
	assert.match(
		run(["scan", "--file", workflow, "-c", "scope.yml"], { status: 1 }).stderr,
		/ignored by ignoreFiles/,
	);
});

test("pin and update patches cover only the reviewed workflow and manifest selection", (t) => {
	const { cwd, run, read, write } = project(t);
	const custom = "packages/extra action/action.yaml";
	const release = "b".repeat(40);
	const unrelated = "c".repeat(40);
	const manifest = `runs:
  using: composite
  steps:
    - uses: "demo/tools@v1"
    - uses: demo/tools@${unrelated}
    - uses: other/action@${sha}
    - uses: ./unselected
    - run: echo demo/tools@v1`;
	const inputs = new Map([
		[workflow, source.replace("/setup@", "@")],
		[".github/workflows/action.yml", source.replace("/setup@", "@")],
		[".github/actions/standard/action.yml", manifest],
		["action.yml", manifest],
		[custom, `\uFEFF${manifest.replaceAll("\n", "\r\n")}`],
	]);
	const untouched = new Map([
		["unselected/action.yml", manifest],
		["unrelated.yml", "broken: ["],
		["packages/extra action/test.yml", source],
		[".github/actions/ignored/action.yml", "runs: ["],
	]);
	for (const [path, content] of [...inputs, ...untouched]) write(path, content);
	write(
		"edits.yml",
		'traceLocal: true\nignoreFiles: [".github/actions/ignored/**"]\n',
	);
	installUpdateFixture({ read, write }, release);
	const offline = { offlineAPI: true };
	const scope = [
		"--repository",
		"--manifest",
		custom,
		"--manifest",
		"./action.yml",
		"--no-git-resolver",
		"-c",
		"edits.yml",
	];
	const pin = ["pin", ...scope];
	const preview = run([...pin, "--dry-run"], offline);
	assert.match(preview.stdout, /Would pin 5/);
	const patch = run([...pin, "--patch"], offline).stdout;
	assert.equal(patch.match(/^diff --git /gm).length, inputs.size);
	for (const [path, content] of inputs) assert.equal(read(path), content);
	applyPatch(cwd, patch, true);
	applyPatch(cwd, patch);
	function verify(commit) {
		for (const [path, content] of inputs)
			assert.equal(
				read(path),
				content.replace("demo/tools@v1", `demo/tools@${commit}`),
			);
		for (const [path, content] of untouched) assert.equal(read(path), content);
	}
	verify(sha);
	const update = [
		"update",
		"demo/tools",
		"--from",
		sha,
		"--to",
		release,
		...scope,
	];
	const { stdout: change, stderr } = run(update, offline);
	assert.match(stderr, /Would update 5 references in 5 files/);
	verify(sha);
	applyPatch(cwd, change, true);
	applyPatch(cwd, change);
	verify(release);

	// The direct writer uses exactly the same selection as the preview.
	for (const [path, content] of inputs) write(path, content);
	run(pin, offline);
	verify(sha);
});

test("pin and update fail before lookup on an unsafe repository input", (t) => {
	const { cwd, write, read, run } = project(t);
	const before = `${source}      - uses: demo/tools@${sha}\n`;
	write(workflow, before);
	write(
		"github.mjs",
		`
		import { writeFileSync } from "node:fs";
		globalThis.fetch = () => {
			writeFileSync("lookup", "unexpected");
			return Response.json({}, {status:404});
		};
	`,
	);
	write("bad/action.yml", "runs: { using: composite }");
	const checks = [
		[["--manifest", "bad/action.yml"], /Expected a composite/],
		[["--manifest", "../outside/action.yml"], /repository-relative/],
		[["-w", ".github/workflows"], /--workflows-path/],
	];
	const linked = join(cwd, "linked");
	symlinkSync(
		join(cwd, "bad"),
		linked,
		process.platform === "win32" ? "junction" : "dir",
	);
	checks.push([["--manifest", "linked/action.yml"], /symbolic link/]);
	for (const command of [
		["pin"],
		["update", "demo/tools", "--from", sha, "--to", "v2.0.0"],
	]) {
		for (const [args, reason] of checks) {
			const result = run(
				[...command, "--repository", "--no-git-resolver", ...args],
				{ status: 1, offlineAPI: true },
			);
			assert.equal(result.stdout, "");
			assert.match(result.stderr, reason);
			assert.equal(read(workflow), before);
			assert.throws(() => read("lookup"), { code: "ENOENT" });
		}
	}
});

test("patch mode withholds every file on unresolved or unsafe edits", (t) => {
	const { run, read, write } = project(t);
	const args = ["pin", "--patch", "--no-git-resolver"];
	const other = ".github/workflows/later.yml";
	for (const [unsafe, status, reason] of [
		[source.replace("@v1", "@missing"), 2, /@missing/],
		[source.replace("@v1", `@\${{ matrix.version }}`), 2, /dynamic/],
		[
			`${source.replace("uses: ", "uses: &tool ")}        with:\n          label: *tool\n`,
			2,
			/anchor/,
		],
		[
			"env:\n  TOOL: &tool demo/tools/setup@v1\njobs:\n  ci:\n    steps:\n      - uses: *tool\n",
			2,
			/anchor/,
		],
		[
			"shared: &step { uses: demo/tools/setup@v1 }\njobs:\n  ci:\n    steps: [*step]\n",
			2,
			/anchor/,
		],
		[
			source.replace("'demo/tools/setup@v1'", '"demo/tools/setup@v\\u0031"'),
			2,
			/scalar/,
		],
		["jobs: [\n", 1, /parse/],
	]) {
		write(other, unsafe);
		const output = run(args, { status, offlineAPI: true });
		assert.equal(output.stdout, "");
		assert.match(output.stderr, reason);
		assert.equal(read(workflow), source);
		assert.equal(read(other), unsafe);
	}
});

test("patch mode requires workflow paths below the project root", (t) => {
	const { run } = project(t);
	const outside = project(t);
	const result = run(
		["pin", "--patch", "-w", join(outside.cwd, ".github/workflows")],
		{ status: 1 },
	);
	assert.equal(result.stdout, "");
	assert.match(result.stderr, /current directory/);
	assert.equal(outside.read(workflow), source);
});

test("update freezes one verified annotated tag across target paths and offline application", (t) => {
	const { cwd, write, read, run } = project(t);
	const release = "b".repeat(40);
	const tag = "c".repeat(40);
	const root = "d".repeat(40);
	const target = "e".repeat(40);
	const github = "f".repeat(40);
	const jobs = "1".repeat(40);
	const api = `
		const entries = {
			"${root}": { setup: "${target}", ".github": "${github}" },
			"${github}": { workflows: "${jobs}" },
			"${target}": { "action.yml": null },
			"${jobs}": { "test.yml": null },
		};
		globalThis.fetch = async (url) => {
			const base = "https://api.github.com/repos/demo/tools/git/";
			const path = decodeURIComponent(url).slice(base.length);
			if (path === "ref/tags/v2.0.0") return Response.json({
				ref:"refs/tags/v2.0.0", object:{ type:"tag", sha:"${tag}" }
			});
			if (path === "tags/${tag}") return Response.json({ object:{ type:"commit", sha:"${release}" } });
			if (path === "commits/${release}") return Response.json({sha:"${release}", tree:{sha:"${root}"}});
			const id = path.slice("trees/".length);
			if (path.startsWith("trees/") && entries[id]) {
				const tree = Object.entries(entries[id]).map(([path,sha]) => sha
					? {path,sha,type:"tree",mode:"040000"}
					: {path,sha:"${sha}",type:"blob",mode:"100644"});
				return Response.json({sha:id,truncated:false,tree});
			}
			return Response.json({}, {status:404});
		};
	`;
	write("github.mjs", api);
	const original =
		`${source.replace("@v1", `@${sha}`)}      - uses: demo/tools/setup@${sha} # v1.0.0
      - uses: other/tools@${sha}
      - uses: demo/tools/setup@${jobs}
  reuse:
    uses: demo/tools/.github/workflows/test.yml@${sha}`.replaceAll(
			"\n",
			"\r\n",
		);
	write(workflow, original);
	const args = [
		"update",
		"demo/tools",
		"--from",
		sha,
		"--to",
		"v2.0.0",
		"--no-git-resolver",
		"--annotate-version",
	];
	const offline = { offlineAPI: true };
	const { stdout: patch, stderr } = run(args, offline);
	assert.match(patch, /^diff --git /);
	assert.ok(
		stderr.includes(
			`https://github.com/demo/tools/compare/${sha}...${release}`,
		),
	);
	assert.match(
		stderr,
		/build\.yml:9 .*demo\/tools\/\.github\/workflows\/test.yml/,
	);
	assert.match(stderr, /Would update 3 references in 1 file\./);
	assert.doesNotMatch(patch, /https:\/\/github.com|Would update/);
	assert.equal(read(workflow), original);
	applyPatch(cwd, patch, true);

	const moved = "2".repeat(40);
	write("github.mjs", api.replaceAll(release, moved));
	assert.ok(run(args, offline).stdout.includes(moved));
	applyPatch(cwd, patch);
	const expected = original
		.replaceAll(`demo/tools/setup@${sha}`, `demo/tools/setup@${release}`)
		.replace(`test.yml@${sha}`, `test.yml@${release} # v2.0.0`);
	assert.equal(read(workflow), expected);
	const stale = run(args, { status: 2, ...offline });
	assert.equal(stale.stdout, "");
	assert.match(stale.stderr, /No matching pins/);
});

test("update requires explicit selectors and withholds the patch on missing targets or tags", (t) => {
	const { run, write, read } = project(t);
	const old = "b".repeat(40);
	const original = source.replace("@v1", `@${old}`);
	write(workflow, original);
	const args = ["update", "demo/tools", "--from", old, "--no-git-resolver"];
	const offline = { offlineAPI: true };
	const noChange = run([...args, "--to", old], offline);
	assert.equal(noChange.stdout, "");
	assert.match(noChange.stderr, /No changes/);
	assert.match(run(args, { status: 1 }).stderr, /--to/);
	assert.match(
		run([...args, "--to", "main"], { status: 1 }).stderr,
		/exact SemVer/,
	);
	write(
		"github.mjs",
		`
		globalThis.fetch = async (url) => {
			if(decodeURIComponent(url).endsWith("/ref/heads/v1.0.0")) return Response.json({
				ref:"refs/heads/v1.0.0",object:{type:"commit",sha:"${sha}"}
			});
			if (url.endsWith("/commits/${sha}")) return Response.json({sha:"${sha}",tree:{sha:"${old}"}});
			return Response.json({message:"hidden"}, {status:404});
		};
	`,
	);
	for (const to of ["v1.0.0", sha]) {
		const failed = run([...args, "--to", to], { ...offline, status: 2 });
		assert.equal(failed.stdout, "");
		assert.match(failed.stderr, /\[not_found_or_inaccessible\]/);
		assert.doesNotMatch(failed.stderr, /hidden/);
		if (to === sha) assert.match(failed.stderr, /setup\/action.yml/);
		else assert.doesNotMatch(failed.stderr, /setup\/action.yml/);
	}
	assert.equal(read(workflow), original);
});
