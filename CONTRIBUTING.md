# Contributing to Pinsha

A minimal example of a workflow that Pinsha handles incorrectly is a useful contribution. Remove real secrets, organization names and private paths. For security issues use [private reporting](SECURITY.md).

## Run a local checkout

Use Node.js 24 for development. CI also checks Node.js 22 and 26.

```sh
git clone https://github.com/yochaiak/pinsha.git
cd pinsha
npm ci
npm run dev -- scan
npm run check
```

`npm run check` runs Biome, type checking, Vitest with coverage, the production build, compiled CLI tests, a strict scan of this repository and the website build. Unit tests use fixtures and mocked transports. They need no GitHub account. `npm run test:package` additionally installs an archive in a temporary project using Bash and the npm registry.

## Find the right place to make a change

| Area | Start here |
| --- | --- |
| Command flags and config | [CLI](src/cli.ts) and [configuration](src/config/config-loader.ts) |
| Finding workflows | [WorkflowScanner](src/core/scanner.ts) |
| Parsing, aliases and edits | [YAML parser](src/ast/ir-builder.ts) and [edit planner](src/ast/edit-planner.ts) |
| Git and API lookups | [Resolver](src/resolvers/resolver-interface.ts) and [Git transport](src/utils/git-resolver.ts) |
| Writing and reporting | [Commands](src/commands) and [reporters](src/reporters) |
| Browser demo | [In-memory scanner](src/playground/scan.ts) and [site](site) |

Keep tags case-sensitive, batch remote lookups, and avoid changing unrelated bytes. Add a regression test close to the affected module. For edits, assert both the exact output and the result of a second pass. Cover error exits and stderr separately from machine-readable stdout.

## Preview the docs

Edit [docs/guide.md](docs/guide.md) to change both the GitHub guide and the documentation page. The landing page, styles, fonts and illustrations live under `site/`. From the repo root, run the following commands.

```sh
npm run build:site
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

Open [the local site](http://127.0.0.1:8080/) and test an unpinned workflow, a pinned one, and a YAML error. The generated worker and HTML guide are ignored by Git. Keep pasted data in the browser.

## Before a pull request

- Run `npm run format`, `npm run check` and `git diff --check`.
- For scanner performance changes, compare `npm run bench` results on the same machine. The script reports medians after a warm-up, excluding fixture generation and network operations.
- Explain the user-visible change, how you tested it and any limitations. Update the guide for changed defaults, flags or exit codes.
- Keep changelog notes under **Unreleased**. Maintainers handle [releases](RELEASE.md).

If your change affects the website, include desktop and mobile screenshots. By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
