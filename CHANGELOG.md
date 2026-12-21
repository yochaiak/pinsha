# Changelog

## Unreleased

## 1.10.0 · 2026-12-21

- Select workflows and action manifests changed from a local Git base with `--changed-from` on `scan`, `pin`, `update` and `validate`.
- Treat a valid empty change selection as a successful no-op in strict checks and previews.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.10.0)

## 1.9.0 · 2026-12-21

- Save a versioned JSON review report from the same run that produces a pin patch or dry run.
- Protect workflows from report destinations that reach them through a directory alias.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.9.0)

## 1.8.0 · 2026-12-21

- Select specific workflow and action files with repeatable `--file` flags on `scan`, `pin`, `update` and `validate`.
- Resolve floating refs across files in batches so pin previews make fewer Git requests.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.8.0)

## 1.7.0 · 2026-12-21

- Use repository discovery and explicit manifests with `pin`, `update` and `validate`.
- Include local composite and reusable workflow dependencies in online validation with `--trace-local`.
- Install the matching GitHub archive directly from each release quick start.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.7.0)

## 1.6.0 · 2026-12-21

- Find repository manifests and trace local calls through the standalone GitHub Action.
- Export online validation results, including target checks and lookup diagnostics, as versioned JSON.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.6.0)

## 1.5.1 · 2026-12-21

- Export offline SARIF 2.1.0 reports for GitHub code scanning and other SARIF consumers.
- Use GitHub Actions job summaries and step outputs to see scan totals and baseline changes.
- Point the guide's Action examples at the tested reporting bundle.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.5.1)

## 1.4.0 · 2026-12-21

- Preview a deliberate update from an existing pin to one exact tag or full commit SHA with `pinsha update`.
- Let the standalone GitHub Action compare the pull request checkout with a separate trusted base checkout, without installing project dependencies.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.4.0)

## 1.3.0 · 2026-12-21

- Scan repository workflow files and local action manifests together with `scan --repository`.
- Trace local composite actions and reusable workflows to their callers with `scan --trace-local`.
- Verify pinned action and workflow paths with the opt-in `validate --check-targets` mode.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.3.0)

## 1.2.0 · 2026-12-21

- Save and apply a Git patch containing the exact reviewed pins with `pin --patch`.
- Keep verified release tags visible in comments with `pin --annotate-version`.
- Get specific explanations for lookup failures, including authentication, rate limits and missing or inaccessible refs.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.2.0)

## 1.1.0 · 2026-12-21

- Run strict scans through a scan-only GitHub Action with no project dependencies.
- Display findings at their source locations with `scan --github-annotations`.
- Compare a scan with an explicit trusted JSON baseline and fail on new unpinned references.
- Follow the new CI guide for reusable workflows, GitHub lockfiles and Dependabot.

[Release notes](https://github.com/yochaiak/pinsha/releases/tag/v1.1.0)

## 1.0.1 · 2026-12-21

- Install the public npm package with `npm install -D @yochaiak/pinsha@1.0.1`. The executable remains `pinsha`. All scanning, pinning and validation behavior is unchanged.
- Test the scoped package outside the checkout and verify the scoped archive name during publication. [Release notes and checksum](https://github.com/yochaiak/pinsha/releases/tag/v1.0.1)

## 1.0.0 · 2026-12-21

First tagged GitHub release. [Release notes and installation](https://github.com/yochaiak/pinsha/releases/tag/v1.0.0)

- Scan local workflows, reusable workflow calls, subpath actions and composite manifests. Report file and line locations with console, JSON and Markdown output.
- Resolve GitHub.com tags and branches in bounded batches, reuse lookups within a run and verify historical commit SHAs with the API.
- Preview exact edits and update literal references without reformatting surrounding YAML. Refuse ambiguous edits, abbreviated commit IDs and unsafe file replacements.
- Enforce full commit SHAs in CI with `scan --strict-mode`. Choose `validate --strict-mode` to also check availability.
- Try the shared parser in the [browser playground](https://yochaiak.github.io/pinsha/#playground). No workflow upload is required.

### Migrating from the untagged checkout

Use Node.js 22.12 or newer. Install the release archive or run `npm ci` and `npm run build` to compile the checkout. The executable is `dist/bin.js`. Pass `--config` for YAML or JSON settings. Regenerate old sample files containing unsupported fields such as `vulnerabilities`. JSON schema 2.0.0 reports `pinCoverage` and removes the old estimated security score. [Review the exit codes](docs/guide.md#exit-codes) before updating CI.
