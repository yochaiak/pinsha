# Release Process

This project uses [Changesets](https://github.com/changesets/changesets) for version management and release automation.

## How to Release

### 1. During Development

When you make changes that should be included in the next release:

```bash
# Create a changeset for your changes
npm run changeset

# Select the type of change:
# - patch: Bug fixes and minor updates (1.0.0 -> 1.0.1)
# - minor: New features that are backward compatible (1.0.0 -> 1.1.0)
# - major: Breaking changes (1.0.0 -> 2.0.0)

# Write a description of your changes
# This will be included in the CHANGELOG
```

### 2. Automated Release Flow

When changesets are pushed to `main`:

1. **Changesets GitHub Action** creates/updates a "Version Packages" PR
2. This PR accumulates all changesets and shows what will be released
3. Review the PR to see:
   - Version bumps
   - CHANGELOG updates
   - All changes included

4. **Merge the PR** to trigger the release:
   - Updates version in package.json
   - Updates CHANGELOG.md
   - Publishes to npm
   - Creates GitHub release with notes

### 3. Manual Release (if needed)

```bash
# Update versions and changelog locally
npm run version

# Review changes
git diff

# Commit changes
git add .
git commit -m "chore: release"

# Push to trigger release
git push

# Publish to npm (usually done by CI)
npm run release
```

## Emergency Hotfix Process

For critical fixes that need immediate release:

```bash
# Create hotfix branch
git checkout -b hotfix/critical-fix

# Make your fix and commit
git add .
git commit -m "fix: critical issue"

# Create changeset
npm run changeset
# Select 'patch' for hotfix

# Push and create PR to main
git push origin hotfix/critical-fix

# After PR is merged, the automated release will handle the rest
```

## Version Strategy

- **Major (1.0.0 -> 2.0.0)**: Breaking changes
  - Removing features
  - Changing CLI arguments
  - Incompatible config changes

- **Minor (1.0.0 -> 1.1.0)**: New features
  - New commands
  - New options (backward compatible)
  - New output formats

- **Patch (1.0.0 -> 1.0.1)**: Bug fixes
  - Fixing bugs
  - Performance improvements
  - Documentation updates

## Pre-release Versions

For testing before official release:

```bash
# Create a pre-release changeset
npm run changeset pre enter rc

# Make changes and create changesets as normal
npm run changeset

# Release RC version (1.1.0-rc.0)
npm run version
npm run release

# Exit pre-release mode when ready
npm run changeset pre exit
```

## Troubleshooting

### Release PR not created
- Ensure changesets exist in `.changeset/` folder
- Check GitHub Actions for errors
- Verify `NPM_TOKEN` secret is set

### npm publish fails
- Check npm authentication: `npm whoami`
- Verify package.json is valid
- Ensure version doesn't already exist on npm

### Version not updating
- Run `npm run version` manually
- Check for uncommitted changesets
- Ensure you're on the main branch

## CI/CD Secrets Required

Configure these in GitHub repository settings:

- `NPM_TOKEN`: npm automation token for publishing
- `GITHUB_TOKEN`: Automatically provided by GitHub Actions