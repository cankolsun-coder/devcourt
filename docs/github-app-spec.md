# GitHub App Specification

## Initial permissions

- Metadata: read
- Contents: read; write only after Controlled Fix phase
- Pull requests: read/write
- Issues: read/write
- Checks: read/write
- Actions: read
- Deployments: read

## Webhooks

- installation
- installation_repositories
- push
- pull_request
- pull_request_review
- check_run
- check_suite
- workflow_run
- issues

## Safety

- Verify every webhook signature.
- Store installation IDs, not long-lived installation tokens.
- Mint short-lived tokens per operation.
- Repository access must be explicitly selected by the customer.
- Default to read-only audit mode.
