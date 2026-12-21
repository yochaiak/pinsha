# Pinsha CLI guide

Use `scan` to find moving references, `pin` to replace them, and `validate` to look up the resulting commits on GitHub. You can also [try the scanner in your browser](https://yochaiak.github.io/pinsha/#playground) without installing anything.

## Install

Use Node.js 22.12 or newer. From the root of your project, install the verified archive from [GitHub Releases](https://github.com/yochaiak/pinsha/releases/tag/v1.10.0). The executable is called `pinsha`.

If you installed the original v1.0.0 GitHub archive, run `npm uninstall pinsha` before installing the scoped package. Both provide the same executable.

```sh
npm install -D https://github.com/yochaiak/pinsha/releases/download/v1.10.0/yochaiak-pinsha-1.10.0.tgz
npx pinsha --version
```

Commit `package.json` and `package-lock.json` so teammates and CI install the same archive with `npm ci`. Scanning works offline after installation. Pinning uses Git by default and falls back to the GitHub.com API. Validation uses the API directly.

### Install from npm

When the matching release appears on npm, this command installs the same package. Use the GitHub archive while registry publication is pending. [Package versions on npm](https://www.npmjs.com/package/@yochaiak/pinsha?activeTab=versions)

```sh
npm install -D "@yochaiak/pinsha@1.10.0"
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

`-o` or `--output-format` accepts `console`, `json`, `markdown` or `sarif`. Diagnostics use stderr. `-f` or `--output-file` writes a report and creates missing parent directories. Strict mode still produces a report when it finds unpinned references.

Use `--github-annotations` on a GitHub-hosted check to show findings and YAML errors at their source locations. Pinsha limits annotation volume and keeps the complete findings in the report. JSON and Markdown output stay available.

JSON schema `2.0.0` includes file paths, action references, one-based line and column numbers, per-file parse errors, and totals under `report`. `report.summary.pinCoverage` is the percentage of in-scope references pinned to a full SHA. Skipped references count toward `totalActions` only. Coverage is `null` when there are no eligible references or parsing failed. It measures pinning only.

### Discover repository manifests

`--repository` starts from the project root. It includes workflows under `.github/workflows`, root-level action manifests, and `action.yml` or `action.yaml` files under `.github/actions`. Add `--manifest` for an action manifest elsewhere. Repeat the flag for additional files.

```sh
npx pinsha scan --repository --strict-mode
npx pinsha scan --repository --manifest tools/setup/action.yml -o markdown
```

Repository discovery reports each matching file once, excludes unrelated YAML and applies the configured ignore patterns. Use `-w` by itself for an explicit scan directory.

### Review pins across the repository

Use the same `--repository` and `--manifest` flags with `scan`, `pin`, `update` and `validate` to work on the same files. For example, the following commands include standard workflows, repository action manifests and an explicitly selected composite.

```sh
npx pinsha scan --repository --manifest tools/setup/action.yml
npx pinsha pin --repository --manifest tools/setup/action.yml --patch > pinsha.patch
```

Review a nonempty patch and apply it with `git apply --check pinsha.patch` and `git apply pinsha.patch`. Then validate the same files and follow local calls when you need to inspect additional dependencies.

```sh
npx pinsha validate --repository --manifest tools/setup/action.yml \
  --trace-local --check-targets --strict-mode
```

Repository discovery and explicit manifests are opt-in. `--trace-local` is available on the read-only scan and validate commands. Include a traced composite explicitly with `--manifest` before you edit it.

### Review selected files

Run from the checkout root and repeat `--file` to select the workflow or action files you want to review. You can use the same paths with `scan`, `pin`, `update` and `validate`.

```sh
npx pinsha scan --file .github/workflows/ci.yml --file tools/setup/action.yml
npx pinsha pin --file .github/workflows/ci.yml --file tools/setup/action.yml \
  --patch > pinsha.patch
```

Use `.yml` or `.yaml` paths under `.github/workflows`, or select a file named `action.yml` or `action.yaml` elsewhere in the checkout. Use checkout-relative paths with exact spelling and case. The same file is included once. Pinsha rejects selections matched by `ignoreFiles`.

Use `--file` by itself to choose the scope. For repository-wide discovery use `--repository` and optional `--manifest` flags. For a custom workflow directory use `-w`. Remove custom `workflowsPath` settings and `PINSHA_WORKFLOWS_PATH` overrides before selecting individual files.

`scan` and `validate` can use the selected files as starting points with `--trace-local`. To edit a local dependency with `pin` or `update`, select its file explicitly.

### Review files changed from a Git base

Run from the root of a Git working tree. Pass `--changed-from` a local commit, branch, or tag. `HEAD` limits the review to working-tree changes since the current commit. Use a locally available branch such as `origin/main` to compare the current working tree directly with that revision.

```sh
npx pinsha scan --changed-from HEAD --strict-mode
npx pinsha pin --changed-from origin/main --patch \
  --report-json pinsha-review.json > pinsha.patch
```

Pinsha compares the current file contents with the chosen commit. The selection includes committed differences, staged and unstaged changes, and untracked files outside Git's ignore rules. A rename selects the destination. Pinsha skips deleted files. Eligible paths are YAML files under `.github/workflows` and files named `action.yml` or `action.yaml` inside the checkout. `ignoreFiles` still applies.

`update` and `validate` accept the same selector. `scan` and `validate` can add `--trace-local` to follow local dependencies from the selected files. If no eligible files changed, all four commands complete successfully with an empty selection. Use a full working tree with locally available Git history and resolve merge conflicts before running the comparison. A missing base or unsafe selected file fails the command.

For files with executable Git filters, Pinsha compares checked-out content directly with the committed file. Clear any `assume-unchanged` or `skip-worktree` flags on eligible paths before comparing.

Choose one scope selector per run. To check what would run across the whole repository, keep a separate CI check using `scan --repository --trace-local --strict-mode`. Use the full matching scope when comparing scan results with `--baseline`.

### Trace local action calls

Add `--trace-local` to show callers of checked-in composite actions and reusable workflows. It follows local paths from the checkout root, reports a shared dependency once and shows where it was called. Select `--repository` as well to scan manifests that have no caller in the workflow directory.

```sh
npx pinsha scan --trace-local --strict-mode
npx pinsha scan --repository --trace-local -o json
```

A missing target, cycle, unsupported local path or traversal limit leaves the scan incomplete and returns exit code 1. Ordinary strict findings return 4. Recognized JavaScript and Docker manifests are endpoints because they declare no composite steps. The JSON report can include `trace.callers` for direct callers, `trace.path` for one complete caller chain and `trace.errors` when the trace is incomplete. This offline check reads manifests. It leaves runner behavior and remote workflow contents to GitHub.

## Pin

`pin` and its alias `fix` replace a remote tag or branch with the resolved 40-character commit SHA. `-d` and `--dry-run` use the same edit planner without writing files.

```sh
npx pinsha pin -d --include-only-actions 'actions/*'
npx pinsha pin --exclude-actions 'my-org/*'
npx pinsha pin --no-git-resolver --dry-run
```

Pinsha groups lookups by repository, reuses results for repeated references and prefers a tag when a branch has the same name. It edits the literal ref inside `uses`, leaving quotes, existing comments, subpaths and line endings in place. Shared anchors can represent several uses with one source edit.

A parse failure stops the command before edits begin. Each changed file is checked again before replacement. Other errors can leave some successful edits in place. Always check the exit code and diff.

### Apply exactly what you reviewed

From the project root, save a Git patch to preview a set of pins. The command writes the patch to stdout and sends diagnostics to stderr. It leaves workflow files untouched. An empty patch with exit code 0 means there are no edits to apply.

```sh
npx pinsha pin --patch > pinsha.patch
```

Review the patch and the resolved commits. For a nonempty patch, use the following commands to check and apply it without contacting GitHub, then verify the workflow references.

```sh
git apply --check pinsha.patch
git apply pinsha.patch
npx pinsha scan --strict-mode
```

The patch contains the SHA you reviewed even if the upstream tag has moved. If the workflow context changed and Git rejects the patch, create a new preview and review it again. Unresolved or unsafe edits withhold the whole patch. Review surrounding lines before sharing a patch because they can contain private information.

### Save a JSON review report

Use `--report-json` with `--patch` or `--dry-run` to record the results of that preview. To save a patch and a report together, run one command so both files use the same resolutions.

```sh
npx pinsha pin --file .github/workflows/ci.yml --patch \
  --report-json pinsha-review.json > pinsha.patch
```

The report includes source locations, original references, proposed commits and any references that need further review. Its `schemaVersion` is `1.0.0`. A complete, nonempty patch includes a `report.patchSha256` digest so CI can verify that the patch matches the report. The JSON counts each selected reference, including a skipped row for each YAML alias that gets its value from a pinned anchor. Check `report.complete` for unresolved or manual references, including in advisory dry runs.

If Pinsha cannot save the requested report, it withholds the patch. Review the report and proposed commits, then check and apply a nonempty patch.

```sh
git apply --check pinsha.patch
git apply pinsha.patch
```

Keep both files as CI artifacts if you need a record of what was reviewed. Use a separate report path so previewing changes cannot replace a workflow or action manifest.

### Keep release version comments

Add `--annotate-version` to keep the verified release tag beside the resolved commit. It works with direct pinning, dry runs and patches.

```sh
npx pinsha pin --annotate-version --patch > pinsha.patch
```

A verified exact SemVer tag such as `v7.0.1` can become a same-line comment. Existing comments are preserved. Branches, moving major tags such as `v7` and YAML values where a comment cannot be safely placed still pin when resolvable. Pinsha explains skipped comments on stderr. [How Dependabot handles version comments](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories#github-actions)

## Update a reviewed pin

Choose one repository, the full SHA you already use, and an exact version tag or full destination SHA. For example, use the command below to prepare an intentional upgrade of an older `actions/checkout` pin.

```sh
npx pinsha update actions/checkout \
  --from 11bd71901bbe5b1630ceea73d27597364c9af683 \
  --to v7.0.1 --annotate-version > checkout.patch
```

Pinsha verifies the destination for each matching action or reusable workflow path. It shows affected locations and a commit-comparison link on stderr and writes only the patch to stdout. Inspect the comparison, release notes and patch. When ready, run `git apply --check checkout.patch` and `git apply checkout.patch`. Run strict validation after applying it.

Only the selected repository and old SHA are eligible. Pass `-w` to choose a directory. Existing comments are preserved, so review any comment that referred to the old pin. `--annotate-version` can add the verified exact tag when the line has no comment and the YAML permits a safe edit. A matching SHA already equal to the destination produces no patch and exits 0. A missing match, failed lookup or unsafe edit returns 2.

## Validate

`validate` checks full SHAs against GitHub.com. Each distinct repository and SHA pair is checked once per run. Unpinned or unverifiable references are reported. Add `--strict-mode` to fail the command for either condition.

```sh
npx pinsha validate --strict-mode --max-concurrency 3
```

An unavailable API, exhausted rate limit or insufficient access can produce an unverified result. This lookup establishes that GitHub returns the commit in that repository context. It cannot establish branch ancestry, author trust, the existence of an action at a subpath or the safety of its code.

Pin and validate can show these lookup codes in their diagnostics. They keep the same exit codes.

| Diagnostic | What to check |
| --- | --- |
| `unresolved_ref` | Review the ref spelling, case and supported forms. Use an explicit full commit SHA for abbreviated IDs. |
| `not_found_or_inaccessible` | Check repository and ref spelling and whether your token can read the source repository. GitHub can use the same response for both cases. |
| `authentication_failed` | Check that the process has a valid `GITHUB_TOKEN` or `PINSHA_GITHUB_TOKEN`. |
| `access_denied` | Check repository access, organization SSO authorization and token permissions. |
| `rate_limited` | Use the suggested retry time if shown, lower concurrency or use a read token with a higher limit. |
| `network_error` | Check network access and retry. Keep TLS and SSH verification enabled. |
| `api_error` | Check GitHub's status and retry if the API error is transient. |

### Check pinned target paths

```sh
npx pinsha validate --strict-mode --check-targets
```

After checking the full commit SHA, this option reads GitHub tree metadata for the referenced path. A step action needs an `action.yml` or `action.yaml` file at its root or subdirectory. A reusable workflow needs the exact file under `.github/workflows`. Paths are case-sensitive. The option checks that the referenced file exists and uses the same lookup diagnostics and strict exit code as commit validation. Review the source and action behavior separately.

Use `--repository` and repeatable `--manifest` to include repository action files. Add `--trace-local` to check pinned references in local composite actions and reusable workflows that callers reach. An incomplete scan stops before GitHub lookups.

### Export validation results

```sh
npx pinsha validate --check-targets --strict-mode -o json -f validation.json
```

Use `-o json` to emit a validation report. Without `-f`, JSON goes to stdout and diagnostics go to stderr. The top-level `schemaVersion` is `1.0.0` and `command` is `validate`. `report.results` records each reference's path, line, column, pin status and validation outcome. Failed lookups can include a reason code, a target path and retry guidance. Check `report.complete` before relying on the totals. Invalid input returns 1 without running online lookups. Strict policy failures keep exit code 4.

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

Pinsha examines selected files directly by default. Use `--trace-local` to follow local references, and `--check-targets` with validation to check file existence in a remote repository. Pinsha does not download third-party workflow contents, scan for CVEs, or validate the entire GitHub Actions schema.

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

### Scan workflows and action manifests together

Run from the repository root. The first command checks workflow YAML in `.github/workflows` and files named `action.yml` or `action.yaml` at the root and under `.github/actions`. The second adds two manifests stored elsewhere.

```sh
npx pinsha scan --repository --strict-mode
npx pinsha scan --repository --manifest tools/setup/action.yml --manifest tools/test/action.yaml
```

Each selected path appears once in the report. A floating reference inside a composite action fails strict mode just like a floating workflow step. The standard directories are optional. Explicit manifest paths must exist inside the checkout. Use repository-relative paths with the exact spelling and case, without symlinks or `..`. Discovery skips `.git` and `node_modules` directories.

With `--repository`, `ignoreFiles` also matches repository-relative paths such as `.github/actions/fixtures/**` and `tools/test/action.yaml`. Workflow-relative patterns still work. Use the same scope, manifests and filters for both scans when comparing with `--baseline`.

`scan`, `pin`, `update` and `validate` accept repository discovery. Use `--manifest` with `--repository`. For a single directory, use `-w` on its own. Remove custom `workflowsPath` settings and `PINSHA_WORKFLOWS_PATH` overrides before using `--repository`.

### Environment variables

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

### Choose a policy

| Goal | Use |
| --- | --- |
| Review literal SHA pins in source before merging | Run `pinsha scan --strict-mode` as a pull request check. It checks action steps and reusable workflow calls in the files it scans. |
| Enforce pinned action code when GitHub runs a workflow | Enable GitHub's full-SHA policy. GitHub accepts dependencies locked by its workflow lockfile for onboarded workflows. The full-SHA policy permits version tags on reusable workflow calls. |
| Keep readable tags while locking what GitHub runs | Generate the GitHub workflow dependency lockfile and enable GitHub's lockfile policy where available. Pin reusable workflow calls to a full SHA separately. |
| Keep reviewed pins current | Enable Dependabot version updates for the `github-actions` ecosystem and review each proposed commit before merging. |

Pinsha's strict scan checks literal source. It can flag a tag whose code GitHub resolves through a workflow lockfile. Choose the scan when your team requires literal pins in the source files. When your policy uses a lockfile, use GitHub's enforcement for the dependencies it covers and review reusable workflow calls in source. [GitHub's SHA policy](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository) · [Workflow dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles)

Use GitHub's `gh actions-lock --verify-local` for an offline check that source refs match their lockfile entries. Use `gh actions-lock --verify` with appropriate read access when you need an upstream check. Treat a local `./` action separately when planning adoption. GitHub's generator can migrate a repository-owned action to `$/` so the lockfile covers its dependencies. [GitHub's lockfile verifier and limits](https://github.com/github/gh-actions-lock/tree/main/verify#offline-check)

### Use the scan-only GitHub Action

Save this as `.github/workflows/pinsha.yml` to run Pinsha on pull requests from any project. The action bundles the scanner, runs offline after checkout and needs only read access for the checkout step.

```yaml
name: Check action pins
on: [pull_request]
permissions:
  contents: read
jobs:
  pinsha:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: yochaiak/pinsha@158448e0be172716065c650ab50e27c52f0cb3ff # action/v1.10.0
```

The default `workflows-path` is `.github/workflows`. Set it to another directory relative to the checkout to scan that directory. The `strict-mode` and `github-annotations` inputs default to `true`. Set `strict-mode: "false"` to report findings without failing the check. GitHub-hosted Linux, macOS and Windows runners are covered by the action's smoke tests.

Set `repository: "true"` to include action manifests as well as workflows, and `trace-local: "true"` to follow local calls and show their callers. When using repository discovery, omit `workflows-path`. To include additional action manifests, provide one checkout-relative path per line under `manifests`.

The action writes scan totals to the GitHub Actions job summary when the runner provides a summary file. Set `job-summary: "false"` to skip the summary and keep step outputs available. Assign the step an `id` to read its outputs in later steps.

| Output | Value |
| --- | --- |
| `complete` | `true` when the action checked at least one workflow and finished the scan. A strict policy failure still has a complete scan. |
| `files`, `pinned`, `unpinned`, `skipped` | Counts from a complete scan. |
| `pin-coverage` | Numeric percentage without a percent sign, when the scan has eligible references. |
| `new`, `existing`, `resolved` | Counts from a complete baseline comparison. |

An incomplete scan reports `complete=false` and leaves the counts unset.

### Check a repository with the CLI

After committing the dev dependency and lockfile, save this as `.github/workflows/pinsha.yml`. Scanning runs offline after dependency installation.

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
      - run: npx --no-install pinsha scan --strict-mode --github-annotations
```

For a separate online check in a trusted job, use `npx --no-install pinsha validate --strict-mode` with a suitable GitHub token. Review changes to the lockfile, workflow and configuration together.

### Upload SARIF to GitHub code scanning

Generate a SARIF 2.1.0 report with `pinsha scan -o sarif`. It includes floating references, dynamic references and locations relative to the checkout. Parser and trace failures appear as tool execution notifications. A baseline includes all current findings and marks each as new or unchanged.

Commit Pinsha as a dev dependency and add this example on a trusted branch where your repository supports code scanning. The upload step uses the checked-out source to calculate fingerprints for the findings.

```yaml
name: Pinsha code scanning
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  upload:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: npm ci --ignore-scripts
      - run: npx --no-install pinsha scan -o sarif -f "$RUNNER_TEMP/pinsha.sarif"
      - uses: github/codeql-action/upload-sarif@536ab0cf61cdc964bbc218ac93b5274e7c297b2c # v4
        with:
          sarif_file: ${{ runner.temp }}/pinsha.sarif
          category: pinsha
```

This job reports findings. Use the strict scan workflow for merge enforcement. Some private repositories need GitHub Code Security to ingest SARIF. Review exported file paths before sharing the report. [GitHub SARIF support and fingerprinting](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support) · [Upload a SARIF file](https://docs.github.com/en/code-security/how-tos/scan-code-for-vulnerabilities/integrate-with-existing-tools/uploading-a-sarif-file-to-github)

### Enforce only new findings during migration

With the GitHub Action, check out the base revision into a trusted directory and the pull request into a separate candidate directory. Keep both paths relative to the runner workspace. Configure the action to scan from the candidate and compare it with the base. The action scans both checkouts in memory.

```yaml
name: Check new unpinned actions
on: [pull_request]
permissions:
  contents: read
jobs:
  pinsha:
    runs-on: ubuntu-latest
    steps:
      - name: Check out the base revision
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: trusted
          persist-credentials: false
      - name: Check out the pull request merge
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          path: candidate
          persist-credentials: false
      - uses: yochaiak/pinsha@158448e0be172716065c650ab50e27c52f0cb3ff # action/v1.10.0
        with:
          workspace-path: candidate
          baseline-workspace: trusted
          repository: "true"
          trace-local: "true"
```

Keep the two checkout roots separate. The optional `workflows-path` is relative to each checkout. The action annotates new findings and reports baseline totals. Protect the workflow and baseline selection through your repository's reviewed CI policy.

Repository discovery, local tracing and explicit manifests use the same scope in each checkout. A listed manifest must be present in both checkouts. Review scope changes and remove an explicit path when its old manifest is no longer part of the check.

#### Use a JSON baseline with the CLI

Generate a baseline with an ordinary JSON scan from the trusted base revision. Compare it with the candidate checkout using the same Pinsha version, working-directory convention, scan scope and policy. `--baseline` reports new, existing and resolved findings. With strict mode, a new floating reference returns exit code 4. Invalid baseline input or an incomplete scan returns exit code 1.

The following workflow checks out both revisions and stores the baseline outside the candidate tree. It installs a fixed Pinsha version in a separate directory and reads workflow files without running project code.

```yaml
name: Check new unpinned actions
on: [pull_request]
permissions:
  contents: read
jobs:
  pinsha:
    runs-on: ubuntu-latest
    steps:
      - name: Check out the base revision
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: base
          persist-credentials: false
      - name: Check out the pull request merge
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          path: candidate
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          package-manager-cache: false
      - name: Install Pinsha
        run: npm --prefix "$RUNNER_TEMP/pinsha-tool" install --ignore-scripts --no-audit https://github.com/yochaiak/pinsha/releases/download/v1.10.0/yochaiak-pinsha-1.10.0.tgz
      - name: Read the trusted baseline
        working-directory: base
        run: |
          "$RUNNER_TEMP/pinsha-tool/node_modules/.bin/pinsha" scan -o json -f "$RUNNER_TEMP/pinsha-base.json"
      - name: Check the candidate
        working-directory: candidate
        run: |
          "$RUNNER_TEMP/pinsha-tool/node_modules/.bin/pinsha" scan --strict-mode --github-annotations --baseline "$RUNNER_TEMP/pinsha-base.json"
```

Require review for changes to the check and its policy. Keep its workflow definition in a ruleset-managed required workflow when your organization supports one. Generate the baseline from the branch the PR targets. Each unpinned occurrence counts, even when multiple steps use the same ref. Changing line numbers keeps a finding in the baseline. Renaming its file counts as resolving the previous finding and introducing a new one. Remove `--baseline` when the backlog is clear and you want to enforce every reference.

### Adopt with reusable workflows

This caller can live at `.github/workflows/ci.yml`. Its local reusable workflow runs from the same commit as the caller.

```yaml
name: CI
on: [pull_request]
permissions:
  contents: read
jobs:
  verify:
    uses: ./.github/workflows/verify.yml
```

Save the following reusable workflow at `.github/workflows/verify.yml` to verify the checkout on pull requests.

```yaml
name: Verify checkout
on: workflow_call
permissions:
  contents: read
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - run: git status --short
```

Run `pinsha scan --strict-mode` from the repository root to check both files. If you move the reusable workflow into another repository, use `OWNER/REPO/.github/workflows/verify.yml@FULL_COMMIT_SHA` in the caller. The caller's GitHub lockfile does not pin that call. The called workflow's repository manages its own dependencies. [Reuse workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows) · [Lockfile coverage](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles)

### Keep pins current

Save this as `.github/dependabot.yml` or add the update entry to your existing file.

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

An inline version comment, such as `# v7.0.1` in the example above, keeps the intended release visible next to the commit. Review the upstream changes and the new SHA in the pull request, then check its Pinsha result before merging. [Dependabot support for Actions](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories#github-actions) · [Reviewing Dependabot pull requests](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/managing-pull-requests-for-dependency-updates)

An update from checkout v7.0.0 to v7.0.1 can show both the commit and release label changing.

```diff
-      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7.0.0
+      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Completed. Inspect the report for findings when strict mode is off. |
| `1` | Invalid input, configuration, YAML, baseline or another command error. Strict and baseline checks also fail if no files match, except for a valid empty Git change selection. |
| `2` | Pinning failed without successful edits, patch export withheld incomplete edits, or an exact update found no eligible match or could not be prepared. |
| `3` | Pinning had both successful and failed edits. Inspect the diff. |
| `4` | Strict mode found an unpinned reference or validation could not verify a commit. With a scan baseline, only new findings trigger this exit. |

## Troubleshooting

**No workflows found.** Run from the project root, check `-w` and inspect `ignoreFiles`. A matching file with only local steps is valid and has no pin coverage.

**Could not resolve a ref.** Check spelling and case, verify repository access, and retry with `--verbose`. Use `--no-git-resolver` to isolate Git configuration issues.

**Unexpected file changes.** Inspect `git diff` and stop other formatters while pinning. Pinsha rejects symbolic links to workflow files and refuses to replace a workflow if it detects a concurrent change.

**Need help with a workflow?** [Open an issue](https://github.com/yochaiak/pinsha/issues/new/choose) with a minimal, redacted example. [Report security concerns privately](https://github.com/yochaiak/pinsha/security/advisories/new).
