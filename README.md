# edu-platform

Source repository for the project.

## Relation to Sprint 0
- `edu-platform-sprint0/` is the local dev-server and deployment workspace.
- `edu-platform/` is the source-code workspace.
- Keep the two roots separate.

## Layout
- `apps/` platform applications
- `packages/` shared contracts and libraries
- `services/` backend services
- `infra/` deployment and local-dev assets
- `design/` copied architecture docs for source-side context
- `docs/` implementation notes

## Current status
- Workspace and shared packages have a first pass.
- `apps/web` has a minimal Next.js-style shell.
- The rest of the platform apps still need official scaffolding in an IDE or generator.
