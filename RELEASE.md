# Releasing Pinsha

Release automation lives in [release.yml](.github/workflows/release.yml). A version tag builds and publishes a GitHub release. An explicit dispatch against that tag publishes the same archive to npm.

## Prepare

1. Update the version in `package.json` and `package-lock.json` with `npm version X.Y.Z --no-git-tag-version`. Preserve the package name `pinsha`.
2. Write `docs/releases/vX.Y.Z.md` and update `CHANGELOG.md`. Update versioned download URLs and examples in the README, guide and landing page.
3. Run `npm ci`, `npm run check`, `npm run test:package`, `npm audit` and `npm run bench`. Review `npm pack --dry-run` and the resolved actions with `node dist/bin.js validate --strict-mode`.
4. Merge the reviewed changes to `main`. Check the Node and operating system matrix and the Pages deployment before tagging.

## Publish to GitHub

From a clean, up-to-date `main` checkout, run the following commands.

```sh
version=$(node -p 'require("./package.json").version')
git tag -a "v$version" -m "Pinsha v$version"
git push origin "v$version"
```

Watch [Release](https://github.com/yochaiak/pinsha/actions/workflows/release.yml). The workflow checks the tag, tests the package outside the checkout, verifies action commits and attaches the tested tarball and SHA-256 checksum. Confirm both downloads and run the README install in a new project. A failed job can be rerun after resolving transient errors. For a source fix, use a new version.

## Publish the same archive to npm

Select the existing version tag when dispatching **Release**. Enable the npm input only when publication is intended. The workflow verifies the checksum, package name and version. The npm job needs publishing access through the repository's npm authentication or [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).

```sh
gh workflow run release.yml --ref "v$version" -f npm=true
```

Check `npm view "pinsha@$version" version dist.integrity` and install the published version in a fresh project. Keep GitHub archive instructions usable independently of registry access. Never commit tokens or print them in release logs.
