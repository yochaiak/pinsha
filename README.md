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

With **Node.js 22.12+**, install the versioned package from [GitHub Releases](https://github.com/yochaiak/pinsha/releases/tag/v1.0.0) in your project.

```sh
npm install -D https://github.com/yochaiak/pinsha/releases/download/v1.0.0/pinsha-1.0.0.tgz
npx pinsha scan
npx pinsha pin --dry-run
```

Review the proposed commits. When you're ready to edit the files, run the following commands and check the final diff before committing. A tag can move between runs.

```sh
npx pinsha pin
git diff -- .github/workflows
npx pinsha validate --strict-mode
```

| Command | What it does | Network |
| --- | --- | --- |
| `scan` | Shows the file, line, reference and pin coverage. Supports JSON and Markdown. | Offline |
| `pin --dry-run` | Previews the exact commits that would replace tags and branches. | Git or GitHub API |
| `pin` | Rewrites resolvable refs in place, preserving comments, quotes and line endings. | Git or GitHub API |
| `validate` | Checks whether GitHub can return each pinned commit. | GitHub API |
| `init` | Creates a starter YAML or JSON configuration without overwriting an existing file. | Offline |

## Check pull requests

Commit `package.json` and `package-lock.json`, then add this job to your workflow. It checks the pin format on disk without a GitHub API token.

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
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: npm ci --ignore-scripts
      - run: npx --no-install pinsha scan --strict-mode
```

`--strict-mode` returns `4` for unpinned references. Strict validation also fails for unverifiable commits. Missing workflow files in strict mode and malformed YAML return `1`. [See all exit codes](https://yochaiak.github.io/pinsha/docs.html#exit-codes).

## Choose what to check

```sh
npx pinsha scan -o json > actions.json
npx pinsha scan -o markdown -f reports/actions.md
npx pinsha scan -w .github/actions
npx pinsha pin --dry-run --include-only-actions 'actions/*'
npx pinsha init
npx pinsha scan --config .pinsha.yml
```

The default directory is `.github/workflows`. Use `--config` to load YAML or JSON explicitly. Flags override environment variables, which override config values. Set `GITHUB_TOKEN` in the environment for private repositories or higher API limits.

Pinsha checks remote steps, subpath actions, reusable workflows and composite manifests in the selected directory. Local actions and Docker images are skipped. Short SHAs need a full SHA supplied by the maintainer. Dynamic references require manual review and fail strict checks.

**Scope.** Pinsha targets GitHub.com. Pinning fixes a reference to a particular commit. It cannot tell you whether that code is trustworthy or free of vulnerabilities. [Read the reference rules](https://yochaiak.github.io/pinsha/docs.html#reference-rules) and [GitHub’s action security guidance](https://docs.github.com/en/actions/reference/security/secure-use#using-third-party-actions).

## Support Pinsha

If Pinsha saves you time reviewing workflow changes, [sponsor Yochai Akoka on GitHub](https://github.com/sponsors/yochaiak). The Sponsors page covers Yochai’s open-source work. Mention Pinsha to let him know which tool helped.

A small failing workflow makes a great contribution. [Open an issue](https://github.com/yochaiak/pinsha/issues/new/choose), [contribute a fix](https://github.com/yochaiak/pinsha/blob/main/CONTRIBUTING.md), or [report a security problem privately](https://github.com/yochaiak/pinsha/security/advisories/new).

[MIT License](https://github.com/yochaiak/pinsha/blob/main/LICENSE) © Yochai Akoka
