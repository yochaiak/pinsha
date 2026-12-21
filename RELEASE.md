# Releasing Pinsha

Release automation lives in [release.yml](.github/workflows/release.yml). A version tag builds and publishes a GitHub release. An explicit dispatch against that tag publishes the same archive to npm.

## Prepare

1. Update the version in `package.json` and `package-lock.json` with `npm version X.Y.Z --no-git-tag-version`. Keep the public npm package name `@yochaiak/pinsha` and the executable name `pinsha`.
2. Write `docs/releases/vX.Y.Z.md` and update `CHANGELOG.md`. Update the versioned npm install commands, download URLs and examples in the README, guide and landing page.
3. Run `npm ci` and `npm run build:action`. Commit the refreshed action bundle when it changes. Run `npm run check`, `npm run test:package`, `npm audit` and `npm run bench`. Review `npm pack --dry-run` and the resolved actions with `node dist/bin.js validate --strict-mode`.
4. Merge the reviewed changes to `main`. Check the Node and operating system matrix before tagging. Pages keeps the current site online while the new archive is unavailable.

## Publish to GitHub

From a clean, up-to-date `main` checkout, run the following commands.

```sh
version=$(node -p 'require("./package.json").version')
git tag -a "v$version" -m "Pinsha v$version"
git push origin "v$version"
```

Watch [Release](https://github.com/yochaiak/pinsha/actions/workflows/release.yml). The workflow checks the tag, tests the package outside the checkout, verifies action commits and attaches the tested tarball and SHA-256 checksum. Confirm both downloads and run the README install in a new project. A failed job can be rerun after resolving transient errors. For a source fix, use a new version.

The successful tag run triggers [Pages](https://github.com/yochaiak/pinsha/actions/workflows/pages.yml) to build the reviewed `main` branch. Check the live guide and archive link. If the release was published through a recovery dispatch, run `gh workflow run pages.yml --ref main` after the archive is public.

## Publish the same archive to npm

Select the existing version tag when dispatching **Release**. Enable the npm input when the archive is ready for publication. The workflow verifies the checksum, package name and version and publishes through [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).

Configure the npm trusted publisher for `yochaiak/pinsha`, `release.yml` and the GitHub `npm` environment, which accepts version tags. Enable direct npm publication. Once the connection is active, GitHub supplies the identity and npm generates provenance for the public release.

```sh
gh workflow run release.yml --ref "v$version" -f npm=true
```

The workflow waits for the version to become public and compares the downloaded npm archive byte for byte with the tested GitHub archive. If the version already exists on npm, dispatching the job verifies its bytes without publishing again. Check `npm view "@yochaiak/pinsha@$version" version dist.integrity` and install the published version in a fresh project. Keep GitHub archive instructions usable independently of registry access. Never commit tokens or print them in release logs.

If CI lacks npm publishing access, an authorized maintainer with [npm two-factor authentication](https://docs.npmjs.com/configuring-two-factor-authentication/) can publish the verified GitHub archive directly. From an empty directory, set `version` to the release number without the leading `v` and run these commands.

```sh
gh release download "v$version" -R yochaiak/pinsha -p "yochaiak-pinsha-$version.tgz" -p SHA256SUMS
shasum -a 256 -c SHA256SUMS
npm publish "./yochaiak-pinsha-$version.tgz" --access public --ignore-scripts
```

Confirm the package name and version before approving publication. Download the registry tarball with `npm pack "@yochaiak/pinsha@$version"` in a separate directory and compare its digest with the GitHub checksum.
