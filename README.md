# Pinsha 🔒

[![npm version](https://img.shields.io/npm/v/pinsha.svg)](https://www.npmjs.com/package/pinsha)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/node/v/pinsha.svg)](https://nodejs.org)

> Pin your GitHub Actions to full commit SHAs for maximum supply-chain security

A CLI tool that enforces GitHub Actions security best practices by pinning all actions to their full 40-character commit SHAs.

## 🚀 Features

- **🔍 Scan** - Detect unpinned GitHub Actions in your workflows
- **📌 Pin** - Automatically pin actions to their current commit SHAs
- **✅ Validate** - Verify all actions are properly pinned with full 40-character SHAs
- **🔐 Secure** - Strict SHA-only policy (design decision: no short SHA expansion)
- **🌐 Enterprise Ready** - Full GitHub Enterprise Server (GHES) support via Git
- **⚡ Fast** - Parallel resolution with intelligent caching
- **🎯 Precise** - Structure-aware YAML parsing with position-preserving replacements
- **🔧 Flexible** - Git-based resolution with CDN fallback for public repos

## 📋 Requirements

- **Node.js**: >= 18.0.0 (for ES modules and fetch API)
- **Git**: Required for primary resolution method
- **GitHub Token**: Optional, for authenticating Git HTTPS to private repos
- **SSH Key**: Alternative to token for private repository access

## 🛠️ Installation

### Global Installation (Recommended)
```bash
npm install -g pinsha
```

### Local Installation
```bash
npm install --save-dev pinsha
```

### Using npx (No Installation)
```bash
npx pinsha scan
```

## 🎯 Quick Start

```bash
# Scan workflows for unpinned actions
pinsha scan

# Preview changes without applying (recommended first step)
pinsha pin --dry-run

# Pin all actions (modifies files in place)
pinsha pin

# Validate all actions are properly pinned
pinsha validate

# Fail CI if validation fails (exit code 1 on issues)
pinsha validate --strict-mode
```

## 📖 Commands

### `scan` - Security Analysis

Scan your workflows for unpinned actions and generate security reports.

```bash
pinsha scan [options]
```

**Options:**
- `-w, --workflows-path <path>` - Path to workflows directory (default: `.github/workflows`)
- `-o, --output-format <format>` - Output format: `console` (default), `json`, `markdown`
- `-f, --output-file <path>` - Save report to file
- `--exclude-actions <actions...>` - Actions to exclude (e.g., `actions/checkout`)
- `--include-only-actions <actions...>` - Only scan specific actions
- `--max-concurrency <n>` - Limit concurrent operations (default: 5)

**Exit Codes:**
- `0` - Success
- `1` - Error occurred

### `pin` - Automatic Pinning

Pin all unpinned actions to their current commit SHAs. **Warning:** This modifies files in place unless `--dry-run` is used.

```bash
pinsha pin [options]
```

**Options:**
- `-w, --workflows-path <path>` - Path to workflows directory
- `-d, --dry-run` - Preview changes without applying them (recommended)
- `--exclude-actions <actions...>` - Actions to exclude from pinning
- `--include-only-actions <actions...>` - Only pin specific actions
- `--github-token <token>` - GitHub token for HTTPS authentication

**Exit Codes:**
- `0` - Success (all actions pinned or already pinned)
- `1` - Error occurred or some actions failed to resolve

**What Gets Pinned:**
- ✅ Branch references (e.g., `main`, `master`)
- ✅ Tags (e.g., `v1`, `v1.2.3`)
- ❌ Short SHAs (rejected by design - must specify full SHA)
- ❌ Local actions (`./.github/actions/*`) - detected but skipped
- ❌ Docker actions - skipped unless already using digest
- ❌ Dynamic expressions (`${{ matrix.action }}`) - unresolvable

### `validate` - Compliance Check

Validate that all actions are properly pinned to full 40-character SHAs.

```bash
pinsha validate [options]
```

**Options:**
- `-w, --workflows-path <path>` - Path to workflows directory
- `--strict-mode` - Exit with code 1 if any issues found
- `-v, --verbose` - Show detailed validation results

**Exit Codes:**
- `0` - All actions properly pinned (or `--strict-mode` not set)
- `1` - Issues found with `--strict-mode` enabled

### `init` - Configuration Setup

Create a configuration file for persistent settings.

```bash
pinsha init [options]
```

**Options:**
- `--format <format>` - Config format: `yaml` (default) or `json`

## ⚙️ Configuration

### Configuration File

Create `.pinsha.yml` or `.pinsha.json` in your project root:

```yaml
# .pinsha.yml
workflowsPath: .github/workflows
excludeActions:
  - dependabot/*
maxConcurrency: 10
gitProtocol: https  # or ssh
useGitResolverFirst: true  # default: true
includePRRefs: true  # default: true - set false for faster resolution
verbose: false
strictMode: false

# For GitHub Enterprise Server (hostname only)
# baseUrl: github.enterprise.com

# SSH Configuration (when gitProtocol: ssh)
# sshKeyPath: ~/.ssh/id_rsa
# knownHostsPath: ~/.ssh/known_hosts

# Unsafe options (not recommended for production)
# unsafeAllowInsecureSSL: false
# unsafeAllowInsecureSSH: false
```

### Environment Variables

```bash
# Authentication (for private repos via HTTPS)
export GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx

# Git Protocol Selection
export PINSHA_GIT_PROTOCOL=ssh  # or https
export PINSHA_SSH_KEY_PATH=~/.ssh/id_rsa

# GitHub Enterprise Server (hostname only, no protocol)
export PINSHA_BASE_URL=github.enterprise.com

# Resolution Options
export PINSHA_USE_GIT_RESOLVER_FIRST=true
export PINSHA_INCLUDE_PR_REFS=false  # Set false for faster resolution

# CI Options
export PINSHA_STRICT_MODE=true
export PINSHA_MAX_CONCURRENCY=20
```

## 🔧 Resolution Methods

Pinsha uses two methods to resolve action references to SHAs:

### 1. **Git Resolver** (Primary)
- Uses `git ls-remote` for accurate, real-time resolution
- Supports both HTTPS and SSH protocols
- Works with private repositories (with proper authentication)
- Works with GitHub Enterprise Server
- Resolves branches, tags, and PR refs (when enabled)
- **Authentication:**
  - HTTPS: Uses GitHub token via `http.extraheader`
  - SSH: Uses SSH key authentication

### 2. **CDN Fallback** (Limited)
- Activates when Git resolver fails
- Uses GitHub.com's raw content CDN and limited unauthenticated API calls
- **Limitations:**
  - ❌ No private repository support
  - ❌ No GitHub Enterprise Server support
  - ❌ No PR ref resolution
  - ❌ May have stale data (CDN cache)
  - ❌ Subject to rate limits

### Authentication Matrix

| Repository Type | Protocol | Authentication Method | Configuration |
|----------------|----------|----------------------|---------------|
| Public | HTTPS | None required | Default |
| Public | SSH | SSH key | `--git-protocol ssh` |
| Private | HTTPS | GitHub token | `GITHUB_TOKEN` env var |
| Private | SSH | SSH key | `--git-protocol ssh` |
| GHES | HTTPS | Token + baseUrl | Token + `--base-url` |
| GHES | SSH | SSH key + baseUrl | SSH + `--base-url` |

## 🔐 Security Policy

### No Short SHA Expansion

Pinsha **intentionally refuses** to expand short SHAs (7-39 characters), even though technically possible via API. This is a security design decision:

- **Immutability**: Only full 40-character SHAs guarantee cryptographic commit identity
- **Collision Safety**: Short SHAs can become ambiguous as repositories grow
- **Policy Enforcement**: Forces explicit, unambiguous action pinning

If you have short SHAs in your workflows, you must manually replace them with full SHAs.

### Format Preservation

Pinsha preserves your workflow formatting:
- ✅ Comments on the same line as `uses:` statements
- ✅ Original indentation (spaces/tabs)
- ✅ Line endings (LF/CRLF)
- ✅ YAML structure and anchors
- ⚠️ Complex YAML constructs are preserved but not fully CST-reconstructed

### Token Security

- Tokens are injected into Git via `http.extraheader` (present in Git process environment)
- Tokens are sanitized from all log output
- Never commit tokens to your repository
- Use SSH keys for enhanced security when possible

## 🏢 GitHub Enterprise Server

GHES is fully supported via the Git resolver:

```bash
# Set hostname only (no protocol or path)
export PINSHA_BASE_URL=github.enterprise.com
pinsha scan

# Or in configuration
baseUrl: github.enterprise.com  # hostname only!
```

**Important:**
- Provide hostname only (e.g., `github.enterprise.com`)
- Do NOT include protocol (`https://`) or API paths (`/api/v3`)
- CDN fallback does not work with GHES - Git resolver only
- For self-signed certificates, set `GIT_SSL_CAINFO` or `GIT_SSL_CAPATH`

## 📊 Output Formats

### Console (Default)
```
✓ Scan completed
┌─────────────────┬────────┐
│ Total Workflows │ 5      │
│ Total Actions   │ 23     │
│ Pinned Actions  │ 18     │
│ Unpinned        │ 5      │
│ Security Score  │ 78/100 │
└─────────────────┴────────┘
```

### JSON
```json
{
  "schemaVersion": "1.0.0",
  "report": {
    "timestamp": "2024-01-15T10:30:00Z",
    "totalFiles": 5,
    "totalActions": 23,
    "totalPinned": 18,
    "totalUnpinned": 5,
    "results": [...]
  }
}
```

### Markdown
```markdown
# 🔒 Pinsha Security Scan Report
**Security Score:** 78/100
```

## 🚦 CI/CD Integration

### GitHub Actions
```yaml
name: Security Check
on: [push, pull_request]

jobs:
  pinsha:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@b4ffde65f46336ab88eb53be808477a3936bae11
      
      - uses: actions/setup-node@60edb5dd545a775178f52524783378180af0d1f8
        with:
          node-version: '18'
      
      - run: npm install -g pinsha
      
      - name: Validate Actions
        run: pinsha validate --strict-mode
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

### Pre-commit Hook
```yaml
# .pre-commit-config.yaml
repos:
  - repo: local
    hooks:
      - id: pinsha-validate
        name: Validate GitHub Actions are pinned
        entry: pinsha validate --strict-mode
        language: system
        files: '^\.github/workflows/.*\.ya?ml$'
```

## ⚡ Performance & Limits

### Concurrency
- Default: 5 concurrent operations
- Tune with `--max-concurrency` based on your network and API limits
- Higher values may trigger rate limiting

### Repository Size Limits
- Git output capped at 50MB per repository
- Large repos with >150k refs may hit limits
- Solution: Disable PR refs (`--no-include-pr-refs`) or use targeted resolution

### PR Refs Performance Impact
- Including PR refs significantly increases resolution time
- Default: `true` (comprehensive but slower)
- For faster scans: `--no-include-pr-refs` or set `includePRRefs: false`

## 🔍 Troubleshooting

### Common Error Codes

| Code | Meaning | Solution |
|------|---------|----------|
| `AUTH` | Authentication failed | Check GitHub token or SSH key |
| `NOT_FOUND` | Repository not found | Verify repo exists and access rights |
| `NETWORK` | Network error | Check connection and proxy settings |
| `TIMEOUT` | Operation timed out | Increase timeout or reduce concurrency |
| `SSL` | SSL certificate error | Set `GIT_SSL_CAINFO` for custom CAs |
| `SSH` | SSH connection failed | Check SSH key and known_hosts |
| `GIT_MISSING` | Git not installed | Install Git |
| `DNS` | DNS resolution failed | Check network/DNS configuration |
| `SHORT_SHA` | Short SHA detected | Replace with full 40-char SHA |
| `OUTPUT_LIMIT` | Git output too large | Disable PR refs or use filters |

### Private Repository Access

**HTTPS with Token:**
```bash
export GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx
pinsha pin
```

**SSH with Key:**
```bash
pinsha pin --git-protocol ssh \
  --ssh-key-path ~/.ssh/id_rsa \
  --known-hosts-path ~/.ssh/known_hosts
```

### GitHub Enterprise Certificates

For self-signed certificates:
```bash
export GIT_SSL_CAINFO=/path/to/ca-bundle.crt
# or
export GIT_SSL_CAPATH=/path/to/ca-certs/
pinsha pin
```

### Proxy Configuration

Git respects standard proxy environment variables:
```bash
export HTTP_PROXY=http://proxy.company.com:8080
export HTTPS_PROXY=http://proxy.company.com:8080
pinsha pin
```

## 🛡️ Security Best Practices

- **Always use full 40-character SHAs** - Never rely on short SHAs
- **Review changes before applying** - Use `--dry-run` first
- **Run under version control** - Ensure you can revert if needed
- **Rotate tokens regularly** - Don't use long-lived tokens
- **Prefer SSH over HTTPS tokens** - More secure for automated workflows
- **Pin your own workflows** - Apply pinning to your CI/CD definitions too
- **Validate in CI** - Add `pinsha validate --strict-mode` to your pipeline

## 📝 Limitations

- **Local actions** (`./.github/actions/*`) - Detected but cannot be pinned
- **Docker actions** - Currently skipped unless already using digest (digest pinning planned)
- **Dynamic expressions** (`${{ matrix.action }}`) - Cannot resolve runtime expressions
- **CDN fallback** - No private repos, no GHES, may be stale
- **Short SHA expansion** - Intentionally not supported (security decision)

## 🤝 Contributing

Contributions are welcome! Please see our [Contributing Guide](CONTRIBUTING.md).

```bash
# Development setup
git clone https://github.com/yochaiakoka/pinsha.git
cd pinsha
npm install
npm run dev

# Run tests
npm test
npm run test:coverage

# Build
npm run build
```

## 📄 License

MIT © [Yochai Akoka](https://github.com/yochaiak)

## 🔗 Links

- [NPM Package](https://www.npmjs.com/package/pinsha)
- [GitHub Repository](https://github.com/yochaiak/pinsha)
- [Issue Tracker](https://github.com/yochaiak/pinsha/issues)
- [Security](https://github.com/yochaiak/pinsha/security)
- [Changelog](CHANGELOG.md)

---

Made with ❤️ for the DevSecOps community