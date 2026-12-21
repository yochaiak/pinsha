# Pinsha CLI guide

Use `scan` to find moving references, `pin` to replace them, and `validate` to look up the resulting commits on GitHub. You can also [try the scanner in your browser](https://yochaiak.github.io/pinsha/#playground) without installing anything.

## Install

Use Node.js 22.12 or newer. From the root of your project, install [`@yochaiak/pinsha` from npm](https://www.npmjs.com/package/@yochaiak/pinsha). The executable is called `pinsha`.

If you installed the original v1.0.0 GitHub archive, run `npm uninstall pinsha` before installing the scoped package. Both provide the same executable.

```sh
npm install -D "@yochaiak/pinsha@1.0.1"
npx pinsha --version
```

Commit `package.json` and `package-lock.json` so teammates and CI install the same archive with `npm ci`. Scanning works offline after installation. Pinning uses Git by default and falls back to the GitHub.com API. Validation uses the API directly.

### Install from GitHub

[GitHub Releases](https://github.com/yochaiak/pinsha/releases/tag/v1.0.1) provides the same package and a SHA-256 checksum. If you prefer to install directly from GitHub, use the following command.

```sh
npm install -D https://github.com/yochaiak/pinsha/releases/download/v1.0.1/yochaiak-pinsha-1.0.1.tgz
```

## First run

Start from a clean working tree. Check which actions need attention and preview their target commits.

```sh
npx pinsha scan
npx pinsha pin --dry-run
```

Review the target repository and commit for each action. Apply the changes and check the final diff. A branch or tag can move between the preview and the write.

```sh
npx pinsha pin
git diff -- .github/workflows
npx pinsha validate --strict-mode
```

A version tag can point to different commits over time. A full SHA identifies one commit. You still need to review the code you pin and update it as new fixes arrive. See [GitHub’s guidance on third-party actions](https://docs.github.com/en/actions/reference/security/secure-use#using-third-party-actions).

## Scan

`scan` reads `.github/workflows` by default. Use `-w` to choose a directory. Pinsha reads `.yml` and `.yaml` files recursively, including nested `.github` folders. It skips other hidden directories and `node_modules`. File counts include all matching YAML files in the selected directory.

```sh
npx pinsha scan --strict-mode
npx pinsha scan -w .github/actions
npx pinsha scan -o json > pinsha.json
npx pinsha scan -o markdown -f reports/actions.md
```

`-o` or `--output-format` accepts `console`, `json` or `markdown`. Diagnostics use stderr. `-f` or `--output-file` writes a report and creates missing parent directories. Strict mode still produces a report when it finds unpinned references.

JSON schema `2.0.0` includes file paths, action references, one-based line and column numbers, per-file parse errors, and totals under `report`. `report.summary.pinCoverage` is the percentage of in-scope references pinned to a full SHA. Skipped references count toward `totalActions` only. Coverage is `null` when there are no eligible references or parsing failed. It measures pinning only.

## Pin

`pin` and its alias `fix` replace a remote tag or branch with the resolved 40-character commit SHA. `-d` and `--dry-run` use the same edit planner without writing files.

```sh
npx pinsha pin -d --include-only-actions 'actions/*'
npx pinsha pin --exclude-actions 'my-org/*'
npx pinsha pin --no-git-resolver --dry-run
```

Pinsha groups lookups by repository, reuses results for repeated references and prefers a tag when a branch has the same name. It edits the literal ref inside `uses`, leaving quotes, existing comments, subpaths and line endings in place. Shared anchors can represent several uses with one source edit.

A parse failure stops the command before edits begin. Each changed file is checked again before replacement. Other errors can leave some successful edits in place. Always check the exit code and diff.

## Validate

`validate` checks full SHAs against GitHub.com. Each distinct repository and SHA pair is checked once per run. Unpinned or unverifiable references are reported. Add `--strict-mode` to fail the command for either condition.

```sh
npx pinsha validate --strict-mode --max-concurrency 3
```

An unavailable API, exhausted rate limit or insufficient access can produce an unverified result. This lookup establishes that GitHub returns the commit in that repository context. It cannot establish branch ancestry, author trust, the existence of an action at a subpath or the safety of its code.

## Reference rules

| Reference | What Pinsha does |
| --- | --- |
| `owner/repo@v1` or `@main` | Reports it as unpinned and resolves it when pinning. |
| `owner/repo/path@ref` | Looks up the base repository and retains the path. |
| `owner/repo/.github/workflows/ci.yml@ref` | Checks the job-level reusable workflow. |
| `runs.steps` in a composite action | Checks steps when the manifest is in the selected directory. |
| Full 40-character SHA | Counts as pinned and remains unchanged. |
| 7–39 hexadecimal characters | Requires a manually reviewed full SHA. Pinsha refuses to guess. |
| `./local` or `docker://image` | Skips the reference and excludes it from coverage. |
| Dynamic expression | Fails strict checks. Pinning warns and skips it, including when filters are set. |
| Ambiguous YAML edit | Leaves the value for manual review. This includes escaped refs and anchors shared with other data. |

Pinsha examines the selected files directly. It does not follow local action dependencies or download the contents of third-party workflows. It does not scan for CVEs or validate the entire GitHub Actions schema.

## Configuration

Generate a starter file. Choose YAML or JSON, then pass the file explicitly. This keeps a checkout from silently changing scan settings.

```sh
npx pinsha init
npx pinsha scan -c .pinsha.yml
```

Use `init --format json` for `.pinsha.json`. Existing files are left untouched. `-c` and `--config` accept YAML or JSON. JavaScript configuration files are unsupported. Paths are relative to the working directory. Unknown options fail validation.

```yaml
workflowsPath: .github/workflows
strictMode: true
outputFormat: console
maxConcurrency: 5
ignoreFiles:
  - "examples/**"
includeOnlyActions: []
excludeActions: []
```

Command-line flags take precedence over environment variables, then file settings, then defaults. Arrays replace earlier values. `--include-only-actions` and `--exclude-actions` match case-insensitive `owner/repo` names, including subpath actions. Quote `*` wildcards in the shell. Exclusions take precedence. `ignoreFiles` uses globs relative to the selected workflow directory.

| Setting | Environment variable |
| --- | --- |
| `workflowsPath` | `PINSHA_WORKFLOWS_PATH` |
| `strictMode` | `PINSHA_STRICT_MODE` |
| `outputFormat` | `PINSHA_OUTPUT_FORMAT` |
| `dryRun` | `PINSHA_DRY_RUN` |
| `verbose` | `PINSHA_VERBOSE` |
| `maxConcurrency` | `PINSHA_MAX_CONCURRENCY` |
| `gitProtocol` | `PINSHA_GIT_PROTOCOL` |
| `sshKeyPath` | `PINSHA_SSH_KEY_PATH` |
| `knownHostsPath` | `PINSHA_KNOWN_HOSTS_PATH` |
| `includePRRefs` | `PINSHA_INCLUDE_PR_REFS` |
| `useGitResolverFirst` | `PINSHA_NO_GIT_RESOLVER=true` selects API only. |

Boolean variables accept `true` or `false`. `--max-concurrency` allows 1–32 concurrent operations, default 5. `-v` or `--verbose` prints diagnostics. `outputFile` is available in config and as a flag.

## Authentication

Public repositories generally work without a token. For private repositories and higher API rate limits, provide `GITHUB_TOKEN` in the process environment. `PINSHA_GITHUB_TOKEN` takes precedence. Keep credentials out of configuration files, shell history and reports. Use a token with only the read access needed for the target repositories.

```sh
npx pinsha pin --git-protocol ssh --dry-run
npx pinsha pin --git-protocol ssh --ssh-key-path ~/.ssh/id_ed25519 --known-hosts-path ~/.ssh/known_hosts --dry-run
```

SSH applies to Git lookups only. The API still needs a token for private commits. `--include-pr-refs` opts in to resolving pull request refs. GitHub Enterprise Server hosts are outside the scope of this release. Keep TLS and SSH verification enabled. The two `--unsafe-allow-insecure-*` switches bypass those checks for Git and are unsuitable for CI.

## Continuous integration

After committing the dev dependency and lockfile, save this as `.github/workflows/pinsha.yml`. This check runs offline after dependency installation. It needs no API token for scanning.

```yaml
name: Check action pins
on: [push, pull_request]
permissions:
  contents: read
jobs:
  pinsha:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: npm ci --ignore-scripts
      - run: npx --no-install pinsha scan --strict-mode
```

For a separate online check in a trusted job, use `npx --no-install pinsha validate --strict-mode` with a suitable GitHub token. Review changes to the lockfile, workflow and configuration together.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Completed. Inspect the report for findings when strict mode is off. |
| `1` | Invalid input, configuration, YAML or another command error. Strict checks also fail if no files match. |
| `2` | Pinning failed without any successful edits. |
| `3` | Pinning had both successful and failed edits. Inspect the diff. |
| `4` | Strict mode found an unpinned reference or validation could not verify a commit. |

## Troubleshooting

**No workflows found.** Run from the project root, check `-w` and inspect `ignoreFiles`. A matching file with only local steps is valid and has no pin coverage.

**Could not resolve a ref.** Check spelling and case, verify repository access, and retry with `--verbose`. Use `--no-git-resolver` to isolate Git configuration issues.

**Unexpected file changes.** Inspect `git diff` and stop other formatters while pinning. Pinsha rejects symbolic links to workflow files and refuses to replace a workflow if it detects a concurrent change.

**Need help with a workflow?** [Open an issue](https://github.com/yochaiak/pinsha/issues/new/choose) with a minimal, redacted example. [Report security concerns privately](https://github.com/yochaiak/pinsha/security/advisories/new).
