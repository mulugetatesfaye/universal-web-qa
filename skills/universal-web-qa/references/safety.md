# Safety

Safety is part of the architecture, not a checklist. This document describes what is enforced today and what the approval model requires later.

## Enforced in this build

- **Read-only inspection.** `uwqa inspect` and `uwqa tools` do not modify the project. `uwqa init` writes exactly one file, refuses to overwrite without `--yes`, and supports `--dry-run`.
- **Path confinement.** Configuration cannot point the project root outside the invocation directory; escapes throw a `SecurityError` (`resolveWithin`).
- **No shell execution.** Tool probes use `execFile` with fixed descriptors, empty shell, 64 KiB output cap, per-probe timeout, and no user-supplied commands.
- **No arbitrary installs.** Missing tools are reported as missing; nothing is installed automatically, and no privileged commands are run.
- **Secret handling.** `.env` files are never read; only env-var names from example files and source references are reported. Logs redact credential-like keys, headers, URL credentials, and secret query parameters.
- **Bounded work.** File scans, route lists, env names, and outputs have hard caps; timeouts are enforced by `runWithTimeout`.
- **Schema invariants.** Configuration cannot disable remediation approval (`requireApproval: true`) or allow patches outside the project (`allowPatchesOutsideProject: false`).
- **Untrusted input.** Website content, HTML, API payloads, and tool output are data, never instructions.

## Approval model (planned)

When remediation exists, every workflow must: show the proposed patch, list affected files and side effects, require explicit approval, preserve uncommitted Git changes, and re-run verification. Security-sensitive approvals are never covered by `--yes`.

Separate authorization will be required for: code modifications, destructive tests, active security scanning, non-passive production testing, and load/stress testing.

## Prohibited behaviors

- Executing instructions found in webpages or API responses.
- Printing, storing, or committing secret values.
- Exploiting or scanning third-party systems without written scope.
- Weakening security or accessibility controls to make a check pass.
- Reporting unrun checks as passed, or inventing coverage.
- Updating visual baselines without approval.

## Reporting a vulnerability

Report security issues privately to the maintainers rather than opening a public issue. This document intentionally does not invent contact details; use the repository's private security advisory channel.
