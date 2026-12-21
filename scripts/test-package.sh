#!/usr/bin/env bash
set -euo pipefail

version="$(node -p 'require("./package.json").version')"
archive="$PWD/yochaiak-pinsha-$version.tgz"
test "$(node -p 'require("./package.json").name')" = "@yochaiak/pinsha"
npm pack --silent
test -f "$archive"
# Test the real package and the npm bin link from outside the source tree.
sandbox="$(mktemp -d)"
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1], {recursive:true,force:true})" "$sandbox"' EXIT
cd "$sandbox"
echo '{"private":true}' > package.json
npm install --ignore-scripts --no-fund --no-audit "$archive"
cli=./node_modules/.bin/pinsha
test "$("$cli" --version)" = "$version"
test "$(npm exec --offline --no -- pinsha --version)" = "$version"
mkdir -p .github/workflows
echo 'jobs: {test: {steps: [{uses: actions/checkout@v7}]}}' > .github/workflows/ci.yml
"$cli" scan --output-format json > report.json
node -e 'require("node:assert/strict").equal(require("./report.json").report.totalUnpinned, 1)'
status=0
"$cli" scan --strict-mode || status=$?
test "$status" = 4
