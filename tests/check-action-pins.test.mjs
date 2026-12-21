import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
	new URL("../scripts/check-action-pins.mjs", import.meta.url),
);

function fixture(t) {
	const cwd = mkdtempSync(join(tmpdir(), "pinsha action docs "));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const options = {
		cwd,
		encoding: "utf8",
		env: {
			PATH: process.env.PATH,
			SystemRoot: process.env.SystemRoot,
			HOME: cwd,
			XDG_CONFIG_HOME: cwd,
			GIT_CONFIG_NOSYSTEM: "1",
		},
	};
	function git(...args) {
		return execFileSync("git", args, options).trim();
	}
	function write(file, text) {
		writeFileSync(join(cwd, file), text);
	}
	mkdirSync(join(cwd, "docs"));
	mkdirSync(join(cwd, "action"));
	git("init", "--quiet", "--object-format=sha1");
	write("action.yml", "runs: { using: node24, main: action/index.mjs }\n");
	write("action/index.mjs", "throw new Error('Do not execute the bundle');\n");
	git("add", "action.yml", "action/index.mjs");
	git(
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.com",
		"commit",
		"-qm",
		"Bundle",
	);
	const sha = git("rev-parse", "HEAD");
	write(
		"README.md",
		`npm i "@yochaiak/pinsha@1.2.3"\n- uses: yochaiak/pinsha@${sha} # v1\n`,
	);
	write("docs/guide.md", `uses: 'YochaiaK/Pinsha@${sha.toUpperCase()}'\n`);
	function check(status) {
		const result = spawnSync(process.execPath, [script], options);
		assert.ifError(result.error);
		assert.equal(result.status, status, result.stderr);
		return result.stderr;
	}
	return { check, git, sha, write };
}

test("only matching action bytes pass, independently of the npm package version", (t) => {
	const { check, write } = fixture(t);
	check(0);
	write("action/index.mjs", "updated bundle\n");
	const stale = check(1);
	assert.match(
		stale,
		/README\.md:2, docs\/guide\.md:1.*outdated action\/index\.mjs/,
	);
	assert.doesNotMatch(stale, /outdated action\.yml/);
	write("action.yml", "new inputs\n");
	assert.match(check(1), /outdated action\.yml/);
});

test("each document must demonstrate a full pin and every occurrence is checked", (t) => {
	const { check, sha, write } = fixture(t);
	write("README.md", 'npm install "@yochaiak/pinsha@1.2.3"\n');
	assert.match(check(1), /README\.md has no pinned/);
	write("README.md", `uses: yochaiak/pinsha@${sha}\n`);
	write(
		"docs/guide.md",
		[
			`uses: yochaiak/pinsha@${sha}`,
			'uses: "yochaiak/pinsha@main"',
			"uses: yochaiak/pinsha",
			`uses: yochaiak/pinsha@${sha}a`,
			"Check `yochaiak/pinsha@deadbee`.",
		].join("\n"),
	);
	const invalid = check(1);
	for (const line of [2, 3, 4, 5])
		assert.ok(invalid.includes(`docs/guide.md:${line}`));
});

test("missing history and noncommit Git objects do not qualify as pins", (t) => {
	const { check, git, write } = fixture(t);
	write("README.md", `uses: yochaiak/pinsha@${"0".repeat(40)}\n`);
	write(
		"docs/guide.md",
		`uses: yochaiak/pinsha@${git("rev-parse", "HEAD^{tree}")}\n`,
	);
	const invalid = check(1);
	assert.match(invalid, /README\.md:1.*fetch-depth: 0/);
	assert.match(invalid, /docs\/guide\.md:1.*local commit/);
});
