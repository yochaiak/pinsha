# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2024-12-30

### 🎉 Initial Release

#### Features
- **GitHub Actions Scanner**: Scan workflows for unpinned actions
- **Automated Pinning**: Pin actions to their current SHA with a single command
- **Action Filtering**: Include/exclude specific actions from operations
- **Multiple Output Formats**: Console, JSON, and Markdown reports
- **GitHub Enterprise Support**: Full support for GHE installations
- **Smart Caching**: Efficient resolution with TTL caches
- **Git & API Resolvers**: Dual resolution strategies for reliability
- **YAML Preservation**: Maintains formatting, quotes, and comments
- **Recursive Discovery**: Finds workflows in subdirectories
- **Docker Support**: Handles Docker actions with digest pinning

#### Architecture Highlights
- Unified resolver pattern for consistent ref→SHA resolution
- AST-based YAML processing for accurate source mapping
- Proper error handling with user-friendly messages
- TypeScript with strict mode for type safety
- Comprehensive configuration via CLI, config files, and environment variables

#### Security
- Only 40-character SHAs considered pinned (no short SHAs)
- SHA validation to ensure commits exist
- Rate limiting with exponential backoff
- Secure credential handling

#### Developer Experience
- Progress indicators for long operations
- Debug logging throughout
- Helpful validation messages
- Pre-push hooks for quality assurance

## [Unreleased]

<!-- Future changes will be documented here by changesets -->