# Cloudflare Deployment Plan

This repository currently keeps the executable core dependency-free. Cloudflare adapters will be added after the local decision engine is stable.

## Planned resources

- API Worker
- Case Workflow binding
- Per-case Agent/Durable Object
- Sandbox container binding
- R2 evidence bucket
- Queue for audit events
- Hyperdrive binding for Supabase Postgres

## Workflow rule

All side effects must occur inside named retriable workflow steps. Operations outside a workflow step must be pure because workflow instances may replay lifecycle code.

## Sandbox rule

A customer repository is cloned only inside an isolated sandbox. The sandbox receives task-scoped credentials and is destroyed after artifacts have been exported.
