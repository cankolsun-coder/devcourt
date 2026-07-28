# Security Model

## Non-negotiable controls

- GitHub App installation tokens, never customer PATs.
- Least-privilege repository permissions.
- One sandbox identity per organization and case.
- No production secrets in normal builder sandboxes.
- Outbound network deny-by-default with explicit allowlists.
- Protected-path rules enforced before and after execution.
- Every command recorded with exit code, stdout/stderr digest, actor, and timestamp.
- Immutable evidence hashes.
- Human approval for payment, auth, database migration, inventory, CRM-send, campaign, and infrastructure changes.
- No direct push to protected branches.
- No AI verdict may override a failed deterministic gate.

## Threat model

Primary threats include prompt injection from repository content, malicious dependencies, secret exfiltration, cross-tenant data access, unsafe shell commands, supply-chain attacks, compromised agent output, fraudulent evidence, and unauthorized production deployment.

## Initial mitigation roadmap

- Command allowlist and denied fragments
- Path policy checks
- Sandbox isolation
- Network egress policies
- Secret-reference system
- Signed webhook validation
- Tenant-scoped database RLS
- Artifact checksums
- Branch protection and required checks
- Human approval interrupt
