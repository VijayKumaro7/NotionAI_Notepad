# Branch Migration Log

Every migration performed. **None have been performed.** No branch has been merged into `frontend`, `backend`, `architecture` or `cloud`, none of those four branches exists, and no original branch has been deleted or modified.

Decision 2026-12-04: option 3 (`main` plus area prefixes). No migration into four literal branches will be done; this log is complete unless branches are deleted later.

What was done on 2026-12-04, in order:

| Date       | Action                                                         | Branches                          | Result                                                                                                                                     |
| ---------- | -------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-04 | Read-only inventory of all remote and local branches           | 195 remote, 24 local-only scratch | Complete. The 24 local-only branches (`feat/next*`, `feat/next-item*`, `feat/llm-deadline`) have no commit that is not in `main`.          |
| 2026-12-04 | Local `backup/<branch>` tags created                           | 195                               | Created locally only. **Push refused: HTTP 403** on every attempt (one bulk push, then batches of 20). 0 backup tags exist on GitHub.      |
| 2026-12-04 | Tip SHAs of all branches recorded                              | 193 at the time                   | Committed as `docs/branch-backup-2026-12-04.txt` (now on `main` via PR #358). Re-take it before any deletion: 2 branches were added since. |
| 2026-12-04 | Content check of 8 branches with commits after their merged PR | 8                                 | 7 covered by other merged PRs; 1 (`claude/implement-todo-item-UspXU`, `f61cdc6`) superseded and archived by decision. See the report.      |
| 2026-12-04 | Content check of PRs #76, #77, #87, #93 against `main`         | 6 unrelated-history branches      | Content present on `main` (or obsolete); archive awaits approval.                                                                          |
| 2026-12-04 | `fix/region-probe-imds` checked                                | 1                                 | Patch-id identical to `91a33e4` on `main`. Follow-up PR #359 fixed a weak test that change left behind.                                    |
| 2026-12-04 | Branch prefix policy and CODEOWNERS                            | n/a                               | Merged as PR #360 (`docs/BRANCHING.md`, `.github/CODEOWNERS`).                                                                             |

## Per-branch migration records

Empty by design: with no destination branch and nothing merged into one, there is no per-branch record to write. Each of the 194 non-`main` branches is listed with its destination, commit count and status in [`BRANCH_MIGRATION_MAPPING.md`](BRANCH_MIGRATION_MAPPING.md). When migrations start, one row per branch goes here with: original branch, destination, commit SHAs moved, files changed, date, result.

## Mermaid

```mermaid
flowchart LR
  subgraph Originals["195 remote heads"]
    FE["101 branches: client / e2e work"]
    BE["70 branches: server / drizzle work"]
    AR["14 branches: docs / shared / dependency work"]
    CL["8 branches: CI / deploy work"]
    OT["1 manual review + main"]
  end
  FE -. already merged into .-> M[main]
  BE -. already merged into .-> M
  AR -. already merged into .-> M
  CL -. already merged into .-> M
  OT -.-> M
  M --> F["frontend/* topic branches"]
  M --> B["backend/* topic branches"]
  M --> A["architecture/* topic branches"]
  M --> C["cloud/* topic branches"]
```
