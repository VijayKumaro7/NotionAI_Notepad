# Branching

`main` is the one integration branch. It is always buildable and deployable, CI
runs on every pull request into it, and nothing is committed to it directly.

Work happens on short-lived topic branches, named by the area they touch:

| Prefix          | Area                                                             | Lives in                                                         |
| --------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| `frontend/`     | UI, client logic, client tests, e2e                              | `client/`, `e2e/`, `vite.config.ts`, `playwright.config.ts`      |
| `backend/`      | API, auth, database, server logic and tests                      | `server/`, `drizzle/`, `drizzle.config.ts`, `patches/`           |
| `architecture/` | design docs, decisions, security model, standards                | `docs/`, `CLAUDE.md`, `README.md`, `SECURITY*.md`                |
| `cloud/`        | CI/CD, deployment, containers and proxy, environment, monitoring | `.github/`, `deploy/`, `render.yaml`, `netlify.toml`, `scripts/` |

Examples: `frontend/sidebar-rename-label`, `backend/ws-ping`, `cloud/audit-timeout`,
`architecture/branching-policy`.

A change that crosses areas takes the prefix of the area it is mostly about and
says which others it touches in the pull request. `shared/` (types and protocol
constants both sides import), `package.json`, the lockfile and the TypeScript
and test configs belong to no single area: a change there is a contract change,
so the pull request names both the client and the server effect.

## Why not four long-lived branches

The client, server and `shared/` code is one application. The tRPC router types
flow from server to client, and `shared/` constants (sync limits, collaboration
close codes, chat limits) must agree on both sides. Four long-lived branches by
area would each need the others' files to build, so they would either drift as
four copies or fail to build alone, and every cross-cutting change would take
two or three pull requests merged in lockstep. A prefix gives the same sorting
and ownership without that cost.

## Rules

- Branch from the latest `main`; keep a branch to one reviewable change.
- Merge `main` into a branch to resolve a conflict. Do not rebase or force-push
  a branch someone else may have checked out.
- Delete the branch once its pull request is merged. Tool branches are the
  exception: `automation/pr-visualization` is written by a workflow and must stay.
- Bot branches keep their own names (`dependabot/...`).
- Review ownership is in [`.github/CODEOWNERS`](../.github/CODEOWNERS), by the
  same areas as the table above.

## Settings that live outside the repository

These cannot be set from a pull request; the repository owner sets them in
GitHub: the default branch (`main`), branch protection on `main` (required
checks from `ci.yml` and `security.yml`, and "Require review from Code Owners"
if reviews should be required), and tag protection if `backup/*` tags are used.
