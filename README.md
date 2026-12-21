[![Pinsha — Pin GitHub Actions to a full SHA](https://raw.githubusercontent.com/yochaiak/pinsha/main/site/banner.png)](https://yochaiak.github.io/pinsha/)

[![CI](https://github.com/yochaiak/pinsha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/yochaiak/pinsha/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yochaiak/pinsha?color=226642)](https://github.com/yochaiak/pinsha/releases/latest)
[![Node.js 22.12+](https://img.shields.io/badge/Node.js-22.12%2B-255843)](https://nodejs.org/)
[![MIT](https://img.shields.io/badge/license-MIT-444)](https://github.com/yochaiak/pinsha/blob/main/LICENSE)
[![Sponsor](https://img.shields.io/badge/%E2%99%A5-Sponsor-bc3455)](https://github.com/sponsors/yochaiak)

**[Try the scanner](https://yochaiak.github.io/pinsha/#playground)** · [CLI guide](https://yochaiak.github.io/pinsha/docs.html) · [CI example](https://yochaiak.github.io/pinsha/docs.html#continuous-integration) · [Release notes](https://github.com/yochaiak/pinsha/releases)

A tag like `@v7` can point to different code tomorrow. **Pinsha** finds floating GitHub Actions references, resolves each one to a full commit SHA, and edits only the reference in your YAML.

```diff
-      - uses: 'actions/checkout@v7' # Fetch the repository
+      - uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1' # Fetch the repository
```

## Get started

With **Node.js 22.12+**, install the [verified GitHub release archive](https://github.com/yochaiak/pinsha/releases/tag/v1.10.0) in your project. It provides the `pinsha` command.

```sh
npm install -D https://github.com/yochaiak/pinsha/releases/download/v1.10.0/yochaiak-pinsha-1.10.0.tgz
npx pinsha scan
npx pinsha pin --dry-run
```

If the same release is available on npm, you can use `npm install -D "@yochaiak/pinsha@1.10.0"`. [Check npm availability](https://www.npmjs.com/package/@yochaiak/pinsha?activeTab=versions)

Review the proposed commits. When you're ready to edit the files, run the following commands and check the final diff before committing. A tag can move between runs.

```sh
npx pinsha pin
git diff -- .github/workflows
npx pinsha validate --strict-mode
```

| Command | What it does | Network |
| --- | --- | --- |
| `scan` | Shows the file, line, reference and pin coverage. Supports JSON, Markdown and SARIF. | Offline |
| `pin --dry-run` | Previews the commits that would replace tags and branches. Use `--patch` to save the edits and `--report-json` to record the same review. | Git or GitHub API |
| `pin` | Rewrites resolvable refs in place, preserving comments, quotes and line endings. | Git or GitHub API |
| `update` | Prepares a reviewed patch from an existing SHA to a specified tag or SHA. | Git and GitHub API |
| `validate` | Verifies pinned commits, optionally checks target paths, and can export the results as JSON. | GitHub API |
| `init` | Creates a starter YAML or JSON configuration without overwriting an existing file. | Offline |

## Check pull requests

Add this job to your workflow to check pins on every pull request. The action installs no project dependencies and scans without a GitHub API token.

```yaml
jobs:
  action-pins:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: yochaiak/pinsha@158448e0be172716065c650ab50e27c52f0cb3ff # action/v1.10.0
```

The action uses strict mode, adds annotations and writes a job summary by default. During migration, the action and CLI can compare with a trusted baseline and fail only on new findings. [CI setup, baseline and SARIF examples](https://yochaiak.github.io/pinsha/docs.html#continuous-integration)

## Choose what to check

```sh
npx pinsha scan -o json > actions.json
npx pinsha scan -o markdown -f reports/actions.md
npx pinsha scan -w .github/actions
npx pinsha scan --file .github/workflows/ci.yml --file tools/setup/action.yml
npx pinsha scan --changed-from HEAD --strict-mode
npx pinsha scan --repository --trace-local --strict-mode
npx pinsha pin --repository --patch > pinsha.patch
npx pinsha validate --repository --trace-local --check-targets --strict-mode
npx pinsha pin --dry-run --include-only-actions 'actions/*'
npx pinsha init
npx pinsha scan --config .pinsha.yml
```

The default directory is `.github/workflows`. Use `--config` to load YAML or JSON explicitly. Flags override environment variables, which override config values. Set `GITHUB_TOKEN` in the environment for private repositories or higher API limits.

Pinsha checks remote steps, subpath actions, reusable workflows and composite manifests in the selected directory. Use `scan --trace-local` to trace local composite actions and reusable workflow calls, and `validate --check-targets` to verify that the requested remote files exist at the pinned SHAs. Docker images are outside the pin check. Short SHAs need a full SHA supplied by the maintainer. Dynamic references require manual review and fail strict checks.

**Scope.** Pinsha targets GitHub.com. Pinning fixes a reference to a particular commit. It cannot tell you whether that code is trustworthy or free of vulnerabilities. [Read the reference rules](https://yochaiak.github.io/pinsha/docs.html#reference-rules) and [GitHub’s action security guidance](https://docs.github.com/en/actions/reference/security/secure-use#using-third-party-actions).

## Support Pinsha

If Pinsha saves you time reviewing workflow changes, [sponsor Yochai Akoka on GitHub](https://github.com/sponsors/yochaiak). The Sponsors page covers Yochai’s open-source work. Mention Pinsha to let him know which tool helped.

A small failing workflow makes a great contribution. [Open an issue](https://github.com/yochaiak/pinsha/issues/new/choose), [contribute a fix](https://github.com/yochaiak/pinsha/blob/main/CONTRIBUTING.md), or [report a security problem privately](https://github.com/yochaiak/pinsha/security/advisories/new).

[MIT License](https://github.com/yochaiak/pinsha/blob/main/LICENSE) © Yochai Akoka
