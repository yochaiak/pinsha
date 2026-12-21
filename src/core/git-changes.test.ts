import { execFileSync } from "node:child_process";
import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	symlink,
	unlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changedPaths } from "./git-changes.js";

function git(...args: string[]): string {
	return execFileSync(
		"git",
		[
			"-c",
			"user.name=Pinsha Fixture",
			"-c",
			"user.email=fixture@example.invalid",
			"-c",
			"core.hooksPath=/dev/null",
			"-c",
			"commit.gpgSign=false",
			...args,
		],
		{ encoding: "utf8", stdio: "pipe" },
	).trim();
}

async function write(path: string, text = "initial\n") {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
}

function commit(name = "base") {
	git("add", "-A");
	git("commit", "--quiet", "--allow-empty", "-m", name);
	return git("rev-parse", "HEAD");
}

describe("local Git changes", () => {
	const original = process.cwd();
	let root: string;
	let repo: string;
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha-git-"));
		repo = join(root, "working tree");
		await mkdir(repo);
		process.chdir(repo);
		vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
		vi.stubEnv("GIT_CONFIG_GLOBAL", join(root, "unused"));
		git("init", "-q", "-b", "main");
	});

	afterEach(async () => {
		process.chdir(original);
		vi.unstubAllEnvs();
		await rm(root, { recursive: true, force: true });
	});

	it("returns a sorted comparison with the final tracked contents and nonignored new files", async () => {
		const renamed = ".github/workflows/build 日本語.yml";
		await write(".gitignore", "ignored/\n");
		for (const name of [
			"old.yml",
			"removed.yml",
			"untouched.yml",
			"working.yml",
			"branch.yml",
			"reverted.yml",
		])
			await write(name);
		const base = commit();
		git("tag", "-a", "review", "-m", "base tag");
		await write("branch.yml", "committed on branch\n");
		commit("next");
		await mkdir(".github/workflows", { recursive: true });
		git("mv", "old.yml", renamed);
		await write("staged.yml");
		await write("reverted.yml", "staged but undone in the worktree\n");
		git("add", "staged.yml", "reverted.yml");
		await write("reverted.yml");
		await unlink("removed.yml");
		await write("working.yml", "unstaged edit\n");
		await write("other tools/action.yaml");
		await write("ignored/action.yml");
		await write("untouched.yml");
		const index = await readFile(".git/index");
		const expected = [
			renamed,
			"branch.yml",
			"other tools/action.yaml",
			"staged.yml",
			"working.yml",
		];
		const deleted = vi.fn(async (_file: string) => {});
		expect(await changedPaths(base, { checkDeleted: deleted })).toEqual(
			expected,
		);
		expect(deleted.mock.calls.flat().sort()).toEqual([
			"old.yml",
			"removed.yml",
		]);
		expect(await changedPaths("review")).toEqual(expected);
		expect(await changedPaths("HEAD~1")).toEqual(expected);
		expect(await changedPaths("main")).toEqual(
			expected.filter((path) => path !== "branch.yml"),
		);
		expect(await readFile(".git/index")).toEqual(index);
	});

	it("rejects hidden eligible edits and honors an explicit checkout root", async () => {
		const workflow = ".github/workflows/test.yml";
		await write(workflow);
		await write("action.yml");
		commit();
		git("update-index", "--assume-unchanged", workflow);
		git("update-index", "--skip-worktree", "action.yml");
		process.chdir(root);
		for (const candidate of [workflow, "action.yml"]) {
			await expect(
				changedPaths("HEAD", {
					cwd: repo,
					eligible: (file) => file === candidate,
				}),
			).rejects.toThrow("skip-worktree");
		}
		expect(
			await changedPaths("HEAD", { cwd: repo, eligible: () => false }),
		).toEqual([]);
	});

	it("checks deleted names for directory replacements without returning missing files", async () => {
		await write("action.yml");
		commit();
		await unlink("action.yml");
		await mkdir("action.yml");
		const check = vi.fn(async (_file: string) => {
			throw new Error("not a regular file");
		});
		await expect(changedPaths("HEAD", { checkDeleted: check })).rejects.toThrow(
			"not a regular file",
		);
		expect(check).toHaveBeenCalledExactlyOnceWith("action.yml");
		expect(await changedPaths("HEAD")).toEqual([]);
	});

	it.runIf(process.platform !== "win32")(
		"retains type changes and NUL-separated names for discovery",
		async () => {
			await write("action.yml");
			commit();
			await unlink("action.yml");
			await symlink("removed-target", "action.yml");
			await write("line\nbreak.yml");
			expect(await changedPaths("HEAD")).toEqual([
				"action.yml",
				"line\nbreak.yml",
			]);
		},
	);

	it("reports missing, ambiguous, option-shaped and non-commit bases without exposing the raw input", async () => {
		await write("private.txt");
		commit();
		git("tag", "main");
		for (const base of [
			"",
			" ",
			"--help",
			"missing",
			"main",
			"HEAD:private.txt",
			"HEAD..HEAD",
			"bad\0name",
		]) {
			await expect(changedPaths(base)).rejects.toThrow(
				/one unambiguous local Git commit/,
			);
		}
		await expect(changedPaths("private-secret")).rejects.not.toThrow(
			"private-secret",
		);
	});

	it("requires a checkout root and a commit but supports linked worktrees", async () => {
		await expect(changedPaths("HEAD")).rejects.toThrow("checkout root");
		commit();
		await mkdir("nested");
		process.chdir("nested");
		await expect(changedPaths("HEAD")).rejects.toThrow("checkout root");
		process.chdir(repo);
		const other = join(root, "linked");
		git("worktree", "add", "--quiet", "--detach", other, "HEAD");
		process.chdir(other);
		await write("new file.yml");
		vi.stubEnv("GIT_DIR", join(repo, ".git"));
		vi.stubEnv("GIT_WORK_TREE", repo);
		expect(await changedPaths("HEAD")).toEqual(["new file.yml"]);
		process.chdir(root);
		await expect(changedPaths("HEAD")).rejects.toThrow("checkout root");
	});

	it("allows available shallow commits but never substitutes HEAD for missing history", async () => {
		const base = commit();
		await write("added.yml");
		commit("next");
		const shallow = join(root, "shallow");
		git("clone", "--quiet", "--depth=1", pathToFileURL(repo).href, shallow);
		process.chdir(shallow);
		expect(await changedPaths("HEAD")).toEqual([]);
		await expect(changedPaths(base)).rejects.toThrow("shallow");
	});

	it("refuses sparse and unresolved worktrees before returning a partial file list", async () => {
		await write("item.yml");
		commit();
		git("config", "core.sparseCheckout", "true");
		await expect(changedPaths("HEAD")).rejects.toThrow(/sparse/i);
		git("config", "core.sparseCheckout", "false");
		git("switch", "-qc", "other");
		await write("item.yml", "side\n");
		commit("side");
		git("switch", "-q", "main");
		await write("item.yml", "main\n");
		commit("main");
		expect(() => git("merge", "other")).toThrow();
		await expect(changedPaths("HEAD")).rejects.toThrow("unmerged");
	});

	it("does not run configured filters, diff drivers or filesystem monitors", async () => {
		await write(".gitattributes", "*.yml filter=local diff=local\n");
		await write("item.yml");
		commit();
		const marker = "echo called > marker";
		git("config", "filter.local.required", "true");
		for (const key of [
			"filter.local.clean",
			"filter.local.process",
			"diff.external",
			"diff.local.textconv",
			"core.fsmonitor",
		])
			git("config", key, marker);
		await write("item.yml", "changed\n");
		expect(await changedPaths("HEAD")).toEqual(["item.yml"]);
		expect(await changedPaths("HEAD")).toEqual(["item.yml"]);
	});

	it("fails closed on unrepresentable filter overrides or an unavailable Git executable", async () => {
		commit();
		git("config", "filter.unsafe=key.clean", "cat");
		await expect(changedPaths("HEAD")).rejects.toThrow("disable Git filters");
		vi.stubEnv("PATH", "");
		await expect(changedPaths("HEAD")).rejects.toThrow("Git is required");
	});
});
