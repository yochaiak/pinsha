# Security policy

Report a suspected security issue through [GitHub’s private vulnerability reporting form](https://github.com/yochaiak/pinsha/security/advisories/new). Please avoid posting details in public issues until the maintainer has reviewed them.

Include the Pinsha and Node.js versions, operating system, command, a minimal redacted workflow and the impact you observed. Remove credentials, private URLs and internal paths. The current stable release is the focus for fixes.

## What Pinsha checks

Pinsha checks direct GitHub Actions references for full-length commit SHAs. Online validation asks GitHub.com for the named commit. A successful check does not establish provenance, ancestry, the existence of a subpath, or that an action is safe to run. Pinsha does not audit transitive dependencies or scan for CVEs.

## Running Pinsha safely

- Review an action’s source, the resolved commit and the final diff before committing changes. New code may be published under a moving tag between preview and write.
- Use offline `scan --strict-mode` when inspecting untrusted contributions. Do not give secrets to pull request code. Keep the workflow definition, dependencies and any explicit Pinsha config under review.
- Use a least-privileged read token in the environment when accessing private repositories. Keep Git TLS and SSH host verification enabled. Use trusted Git settings and SSH keys.
- Reports can contain filenames, private repository names and reference strings. Check them before publishing. The web playground processes YAML in memory. Avoid pasting secrets even into local tools.

See [GitHub’s secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) for additional guidance.
