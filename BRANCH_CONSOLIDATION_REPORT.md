# Branch Consolidation Report — analysis complete, migration not started

**Update 2026-12-04 (second request).** The repository now has **195 remote branches** (the 193 in the table below plus two of mine created since) and 24 local-only scratch branches. The full per-branch mapping, with destination, commit count and status for all 194 non-`main` branches, is in [`BRANCH_MIGRATION_MAPPING.md`](BRANCH_MIGRATION_MAPPING.md) and the log of what has been done is [`BRANCH_MIGRATION_LOG.md`](BRANCH_MIGRATION_LOG.md). The inventory table further down is the first-pass one and is superseded by the mapping file.

Result of the analysis: **185 Merged, 5 Pending, 2 Duplicate, 1 Archived, 1 Requires Manual Review.** By destination area: frontend 101, backend 70, architecture 14, cloud 8, 1 unresolved (`claude/codeql-alerts-hur004`, a merged PR whose diff lists no files here). 57 are mixed-purpose. Every one of the 185 Merged is already in `main`, so there is nothing to migrate, only to categorise.

**Decision 2026-12-04: option 3, final.** `main` stays the one integration branch and `frontend/`, `backend/`, `architecture/` and `cloud/` are topic-branch prefixes (`docs/BRANCHING.md`, `.github/CODEOWNERS`, both merged in PR #360). The four literal branches will not be created. Nothing needs migrating: all 185 branches in the Merged status are already in `main`. What remains is cleanup only: push `backup/*` tags from a machine with push access (HTTP 403 from this session), then delete the Merged branches in batches after approval, and decide the five Pending and one manual-review branches.

**Not done, and why (as it stood before that decision):**
1. The four branches do not exist, because of two blockers. First, **a branch named `frontend` cannot coexist with `frontend/<topic>`**: Git stores refs as paths, so creating `frontend` makes every `frontend/...` branch impossible, and the rules merged in PR #360 (`docs/BRANCHING.md`) use exactly those prefixes. The trailing slash in `frontend/` is not a valid branch name either. Second, the four would each hold the same tree as `main`, since nothing is left to merge into them (see section 5, options 1 and 2).
2. Backup tags cannot be pushed (HTTP 403), so no deletion has been approved or done.


Generated read-only from `origin` on 2026-12-04. Repo: `VijayKumaro7/NotionAI_Notepad`. 193 remote branches (192 + `main`), 356 PRs (335 merged, 21 closed unmerged), **0 open PRs**, 443 commits on `main`.

## 1. Findings that change the plan

1. **The app is one tightly coupled monorepo**, not four codebases. `client/` (193 files), `server/` (117), `shared/` (13) and `drizzle/` (29) share types and contracts: the tRPC router types flow server→client, `shared/` is imported by both, and `shared/sync.ts`, `shared/collab.ts` and `shared/chat.ts` are protocol constants both sides must agree on. Four long-lived branches split by responsibility means every cross-cutting change (a new procedure, a schema column, a shared constant) must land on 2-3 branches in lockstep, or the branches stop building. No single branch is deployable on its own.
2. **Almost nothing needs migrating.** 144 branches are already ancestors of `main`. Of the other 48, 40 have a *merged* PR (squash/rebase merged, so git does not see them as ancestors) and 8 are category C (no merged PR). 8 of the 40 also have commits pushed *after* their PR head, which must be checked before deletion (section 4).
3. **Six branches have unrelated history** (no merge base with `main`): `alert-autofix`, `alert-autofix-11`, `alert-autofix-12`, `fix/cookie-parse-import`, `fix/security-audit-timeout`, `dependabot/npm_and_yarn/production-655c99dda2`. They cannot be merged normally and diff against `main` as ~70k deleted lines. These look like history from before a repository re-import.
4. **`main` is the only integration point today** and is where CI (`ci.yml`, `security.yml`) and the required checks run. I could not read branch protection (API returned 403 for this token), so protection rules and the default branch must be changed by you in GitHub settings.
5. **Branch ownership is not what the target names imply.** Nearly every branch is `claude/*`, `feat/*` or `fix/*`, authored by Claude sessions or Dependabot and merged by you. `architecture` is not a code area here (it is `docs/`, `CLAUDE.md`, `SECURITY_*.md`, `drizzle/`), and `cloud` is thin: `.github/` (5 files), `deploy/nginx`, `render.yaml`, `netlify.toml`, `scripts/` (2).

## 2. Proposed target structure (needs your decision, see section 5)

| Target | Owns (by path) | Approx. size |
|---|---|---|
| `frontend` | `client/`, `e2e/`, `playwright.config.ts`, `vite.config.ts`, `components.json` | 193 files + e2e |
| `backend` | `server/`, `drizzle/`, `drizzle.config.ts`, `patches/` | 117 + 29 files |
| `architecture` | `docs/`, `CLAUDE.md`, `README.md`, `SECURITY*.md`, `VULNERABILITY_REGISTER.md`, `shared/` contracts docs | docs only |
| `cloud` | `.github/`, `deploy/`, `render.yaml`, `netlify.toml`, `scripts/`, `.gitleaksignore` | ~10 files |

Not owned by any one branch and must exist on all four to build: `shared/`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vitest*.ts`. This is the core problem with the split.

## 3. Branch inventory (all 192 non-`main` branches)

Category counts: A: in main (ancestor): 143; B: PR merged (squash), not an ancestor: 40; C: needs a human decision: 8

- **A**: every commit is already in `main`. Safe to delete after your approval; recovery tags are created first.
- **B**: its PR merged, but git cannot see the branch as merged (squash). Content is in `main` via the PR. For 32 of the 40 the branch tip equals the merged PR head, so nothing was pushed after the merge; the other 8 are listed in section 4.
- **C**: no merged PR; needs a decision.

| Cat | Branch | PRs | Commits ahead of main | Last commit | Note |
|---|---|---|---|---|---|
| A | `ccr-843c0353-x2ge1n` | #190,#187,#183,#182,#179,#177,#175,#172,#170,#168,#165,#164,#163,#162,#161,#158,#156,#155,#153,#152,#151,#150,#149 | 0 | 2026-10-27 |  |
| A | `claude/active-sessions-test` | #283 | 0 | 2026-11-12 |  |
| A | `claude/ai-insert-cursor` | #209 | 0 | 2026-11-01 |  |
| A | `claude/audit-ignore-picomatch` | #304 | 0 | 2026-11-18 |  |
| A | `claude/change-password-test` | #287 | 0 | 2026-11-13 |  |
| A | `claude/chat-switch-stale-reply` | #282 | 0 | 2026-11-12 |  |
| A | `claude/cloud-backup-list-load-error` | #247 | 0 | 2026-11-06 |  |
| A | `claude/collab-hook-room-reset` | #223 | 0 | 2026-11-03 |  |
| A | `claude/collab-queue-only-updates` | #222 | 0 | 2026-11-03 |  |
| A | `claude/collaborators-panel-load-errors` | #245 | 0 | 2026-11-06 |  |
| A | `claude/compassionate-hamilton-sjcjei` | #269,#267,#260,#258,#246,#244,#243,#236,#234 | 0 | 2026-11-11 |  |
| A | `claude/e2e-storage-blocked` | #250 | 0 | 2026-11-09 |  |
| A | `claude/editor-undo-external-changes` | #206 | 0 | 2026-11-01 |  |
| A | `claude/encryption-key-test` | #288 | 0 | 2026-11-13 |  |
| A | `claude/escape-tags-in-html-export` | #233 | 0 | 2026-11-03 |  |
| A | `claude/funny-shannon-e3dmz1` | #205,#203,#201,#200,#199,#194,#188,#186,#184,#154 | 0 | 2026-10-30 |  |
| A | `claude/gitleaks-download-retry` | #257 | 0 | 2026-11-09 |  |
| A | `claude/gitleaksignore-rotation-fixture` | #270 | 0 | 2026-11-10 |  |
| A | `claude/info-06-recaptcha-warning` | #253 | 0 | 2026-11-09 |  |
| A | `claude/key-import-atomic` | #216 | 0 | 2026-11-02 |  |
| A | `claude/line-markers-at-line-start` | #226 | 0 | 2026-11-03 |  |
| A | `claude/orphaned-versions` | #276 | 0 | 2026-11-12 |  |
| A | `claude/pending-invites-load-failed` | #259 | 0 | 2026-11-09 |  |
| A | `claude/permanent-delete-history` | #212 | 0 | 2026-11-02 |  |
| A | `claude/recently-deleted-busy-race` | #281 | 0 | 2026-11-12 |  |
| A | `claude/recently-deleted-test` | #299 | 0 | 2026-11-17 |  |
| A | `claude/remove-picomatch-ignore` | #313 | 0 | 2026-11-23 |  |
| A | `claude/restore-bin-protection` | #275 | 0 | 2026-11-11 |  |
| A | `claude/restore-cross-store-split` | #277 | 0 | 2026-11-12 |  |
| A | `claude/restore-into-existing-folder` | #237 | 0 | 2026-11-05 |  |
| A | `claude/restore-refreshes-editor` | #220 | 0 | 2026-11-03 |  |
| A | `claude/restore-reloads-bin` | #227 | 0 | 2026-11-03 |  |
| A | `claude/search-clear-restores` | #214 | 0 | 2026-11-02 |  |
| A | `claude/search-no-results` | #213 | 0 | 2026-11-02 |  |
| A | `claude/security-events-stdout` | #266 | 0 | 2026-11-10 |  |
| A | `claude/session-storage-blocked` | #256 | 0 | 2026-11-09 |  |
| A | `claude/share-modal-stale-replies` | #210 | 0 | 2026-11-01 |  |
| A | `claude/shared-with-me-load-error` | #240 | 0 | 2026-11-05 |  |
| A | `claude/sharp-archimedes-cvyw57` | #241,#230,#198,#197 | 0 | 2026-11-05 |  |
| A | `claude/sharp-brahmagupta-n7ckwv` | #280,#274,#249,#148,#147,#146,#143,#142,#141,#139,#136,#132,#131,#130,#127,#125,#117 | 0 | 2026-11-12 |  |
| A | `claude/shortcuts-reach-the-editor` | #225 | 0 | 2026-11-03 |  |
| A | `claude/sidebar-shows-live-title` | #252 | 0 | 2026-11-09 |  |
| A | `claude/storage-blocked-does-not-blank-the-app` | #239 | 0 | 2026-11-05 |  |
| A | `claude/sync-reloads-bin` | #228 | 0 | 2026-11-03 |  |
| A | `claude/tag-filter-follows-notes` | #265 | 0 | 2026-11-09 |  |
| A | `claude/tag-list-refresh` | #273 | 0 | 2026-11-11 |  |
| A | `claude/tags-refresh-on-restore-and-sync` | #268 | 0 | 2026-11-10 |  |
| A | `claude/template-back-abandon` | #285 | 0 | 2026-11-12 |  |
| A | `claude/template-back-button-leak` | #278 | 0 | 2026-11-12 |  |
| A | `claude/template-draft-abandon-test` | #286 | 0 | 2026-11-12 |  |
| A | `claude/template-selector-leak` | #271 | 0 | 2026-11-11 |  |
| A | `claude/two-factor-settings-test` | #292 | 0 | 2026-11-13 |  |
| A | `claude/upbeat-galileo-h2doxd` | #303,#301,#178,#176 | 0 | 2026-11-20 |  |
| A | `claude/version-history-feedback` | #211 | 0 | 2026-11-01 |  |
| A | `claude/version-restore-busy` | #279 | 0 | 2026-11-12 |  |
| A | `dependabot/github_actions/actions/dependency-review-action-5.0.1` | #343 | 0 | 2026-12-01 |  |
| A | `dependabot/npm_and_yarn/cookie-2.0.2` | #263 | 0 | 2026-11-10 |  |
| A | `dependabot/npm_and_yarn/development-01e3ec5298` | #218 | 0 | 2026-11-03 |  |
| A | `dependabot/npm_and_yarn/development-ce3bbbcbe1` | #345 | 0 | 2026-12-01 |  |
| A | `dependabot/npm_and_yarn/production-1029ef5006` | #344 | 0 | 2026-12-01 |  |
| A | `dependabot/npm_and_yarn/production-31c4f6a973` | #315 | 0 | 2026-11-24 |  |
| A | `dependabot/npm_and_yarn/production-b0467ed569` | #261 | 0 | 2026-11-10 |  |
| A | `feat/all-proxy-check` | #224 | 0 | 2026-11-03 |  |
| A | `feat/api-no-store` | #302 | 0 | 2026-11-18 |  |
| A | `feat/aws-checksum-check` | #255 | 0 | 2026-11-09 |  |
| A | `feat/aws-config-file-check` | #248 | 0 | 2026-11-07 |  |
| A | `feat/aws-container-credentials-check` | #290 | 0 | 2026-11-13 |  |
| A | `feat/aws-credentials-file-check` | #251 | 0 | 2026-11-07 |  |
| A | `feat/aws-default-region-check` | #284 | 0 | 2026-11-12 |  |
| A | `feat/aws-defaults-mode-check` | #293 | 0 | 2026-11-13 |  |
| A | `feat/aws-dualstack-check` | #235 | 0 | 2026-11-05 |  |
| A | `feat/aws-ec2-metadata-disabled-check` | #242 | 0 | 2026-11-06 |  |
| A | `feat/aws-endpoint-url-check` | #231 | 0 | 2026-11-04 |  |
| A | `feat/aws-profile-check` | #219 | 0 | 2026-11-02 |  |
| A | `feat/aws-region-check` | #208 | 0 | 2026-11-01 |  |
| A | `feat/aws-retry-check` | #272 | 0 | 2026-11-11 |  |
| A | `feat/aws-s3-us-east-1-check` | #238 | 0 | 2026-11-05 |  |
| A | `feat/aws-use-fips-check` | #232 | 0 | 2026-11-04 |  |
| A | `feat/aws-web-identity-check` | #289 | 0 | 2026-11-13 |  |
| A | `feat/collab-expiry-labels` | #338 | 0 | 2026-11-30 |  |
| A | `feat/collab-hold-room` | #319 | 0 | 2026-11-24 |  |
| A | `feat/collab-save-retry` | #318 | 0 | 2026-11-24 |  |
| A | `feat/crash-log` | #295 | 0 | 2026-11-15 |  |
| A | `feat/db-pool-idle` | #307 | 0 | 2026-11-23 |  |
| A | `feat/deleted-list-race` | #340 | 0 | 2026-11-30 |  |
| A | `feat/dialog-restore-focus` | #328 | 0 | 2026-11-25 |  |
| A | `feat/drop-failure` | #342 | 0 | 2026-11-30 |  |
| A | `feat/export-filename` | #333 | 0 | 2026-11-27 |  |
| A | `feat/flush-on-page-hide` | #321 | 0 | 2026-11-24 |  |
| A | `feat/folder-keyboard` | #334 | 0 | 2026-11-28 |  |
| A | `feat/footer-singular` | #329 | 0 | 2026-11-25 |  |
| A | `feat/forge-api-key-check` | #195 | 0 | 2026-10-28 |  |
| A | `feat/forge-model-check` | #196 | 0 | 2026-10-27 |  |
| A | `feat/forge-transcription-model-check` | #202 | 0 | 2026-10-28 |  |
| A | `feat/forgot-password-route` | #330 | 0 | 2026-11-25 |  |
| A | `feat/graceful-shutdown` | #296 | 0 | 2026-11-16 |  |
| A | `feat/http-proxy-check` | #221 | 0 | 2026-11-03 |  |
| A | `feat/icon-button-names` | #327 | 0 | 2026-11-25 |  |
| A | `feat/input-labels` | #337 | 0 | 2026-11-30 |  |
| A | `feat/invite-reply-address` | #347 | 0 | 2026-12-02 |  |
| A | `feat/keepalive-timeout` | #305 | 0 | 2026-11-22 |  |
| A | `feat/next-item10` | #352 | 0 | 2026-12-03 |  |
| A | `feat/next-item13` | #351 | 0 | 2026-12-03 |  |
| A | `feat/next-item14` | #353 | 0 | 2026-12-03 |  |
| A | `feat/next-item15` | #355 | 0 | 2026-12-03 |  |
| A | `feat/next-item17` | #356 | 0 | 2026-12-04 |  |
| A | `feat/next-item9` | #354 | 0 | 2026-12-03 |  |
| A | `feat/no-proxy-check` | #229 | 0 | 2026-11-03 |  |
| A | `feat/note-reorder` | #349 | 0 | 2026-12-03 |  |
| A | `feat/oauth-portal-url-check` | #215 | 0 | 2026-11-02 |  |
| A | `feat/offline-update-fold` | #320 | 0 | 2026-11-24 |  |
| A | `feat/outbound-timeout` | #308 | 0 | 2026-11-23 |  |
| A | `feat/outbound-tls-check` | #294 | 0 | 2026-11-14 |  |
| A | `feat/owner-open-id-check` | #191 | 0 | 2026-10-28 |  |
| A | `feat/page-titles` | #331 | 0 | 2026-11-25 |  |
| A | `feat/persistent-storage` | #322 | 0 | 2026-11-24 |  |
| A | `feat/plurals` | #336 | 0 | 2026-11-29 |  |
| A | `feat/problem-not-error` | #325 | 0 | 2026-11-24 |  |
| A | `feat/recently-deleted-labels` | #335 | 0 | 2026-11-28 |  |
| A | `feat/render-external-url-check` | #204 | 0 | 2026-10-30 |  |
| A | `feat/reorder-e2e` | #350 | 0 | 2026-12-03 |  |
| A | `feat/request-deadline` | #323 | 0 | 2026-11-24 |  |
| A | `feat/retention-steps` | #309 | 0 | 2026-11-23 |  |
| A | `feat/s3-timeout` | #324 | 0 | 2026-11-24 |  |
| A | `feat/search-focus-x` | #339 | 0 | 2026-11-30 |  |
| A | `feat/share-activity-refresh` | #346 | 0 | 2026-12-01 |  |
| A | `feat/shared-note-flush` | #341 | 0 | 2026-11-30 |  |
| A | `feat/sidebar-hover-focus` | #326 | 0 | 2026-11-25 |  |
| A | `feat/static-cache-headers` | #300 | 0 | 2026-11-17 |  |
| A | `feat/sync-too-large` | #332 | 0 | 2026-11-25 |  |
| A | `feat/tag-filter-reload-race` | #348 | 0 | 2026-12-02 |  |
| A | `feat/vite-credential-names-check` | #207 | 0 | 2026-11-01 |  |
| A | `feat/ws-client-reconnect` | #314 | 0 | 2026-11-23 |  |
| A | `feat/ws-client-wake` | #317 | 0 | 2026-11-24 |  |
| A | `feat/ws-join-failure` | #310 | 0 | 2026-11-23 |  |
| A | `feat/ws-null-payload` | #312 | 0 | 2026-11-23 |  |
| A | `feat/ws-ping` | #306 | 0 | 2026-11-23 |  |
| A | `feat/ws-upgrade-url` | #311 | 0 | 2026-11-23 |  |
| A | `feat/ws-upgrade-url-clean` | - | 0 | 2026-11-23 |  |
| A | `fix/aws-test-probes-hermetic` | #291 | 0 | 2026-11-13 |  |
| A | `fix/body-parser-lockfile` | #189 | 0 | 2026-10-25 |  |
| A | `fix/dompurify-audit` | #357 | 0 | 2026-12-04 |  |
| A | `fix/follow-redirects-override` | #185 | 0 | 2026-10-21 |  |
| B | `VijayKumaro7-patch-1` | #1 | 10 | 2026-03-06 | unrelated history (no merge base) |
| B | `agent-page-loading-issues-5969` | #8 | 40 | 2026-07-26 | unrelated history (no merge base) |
| B | `ccr-267c97b9-v3gdqn` | #138 | 301 | 2026-09-29 | unrelated history (no merge base) |
| B | `claude/ai-collab-tests` | #24 | 69 | 2026-08-02 | unrelated history (no merge base) |
| B | `claude/chat-api-requirements-d4ztox` | #112,#111,#108,#107,#106,#105,#101,#100,#99,#98,#97,#96,#95,#94,#93,#91,#90,#89 | 239 | 2026-09-15 | unrelated history (no merge base) |
| B | `claude/client-review-fixes` | #51,#49 | 97 | 2026-08-11 | unrelated history (no merge base) |
| B | `claude/code-scanning-security-hur004` | #92,#88,#87,#86,#84,#81,#80 | 238 | 2026-09-15 | unrelated history (no merge base) |
| B | `claude/code-split-jspdf` | #18 | 63 | 2026-07-29 | unrelated history (no merge base) |
| B | `claude/codeql-alerts-hur004` | #85 | 166 | 2026-09-01 | unrelated history (no merge base) |
| B | `claude/collab-disconnect-fix` | #27,#25 | 68 | 2026-08-02 | unrelated history (no merge base) |
| B | `claude/db-migration-and-verify` | #46 | 97 | 2026-08-10 | unrelated history (no merge base) |
| B | `claude/demo-server-limit` | #30 | 83 | 2026-08-04 | unrelated history (no merge base) |
| B | `claude/demo-session` | #29 | 84 | 2026-08-04 | unrelated history (no merge base) |
| B | `claude/dependabot-batch` | #52 | 102 | 2026-08-14 | unrelated history (no merge base) |
| B | `claude/deploy-express-server` | #12 | 49 | 2026-07-27 | unrelated history (no merge base) |
| B | `claude/enable-client-tests` | #15 | 59 | 2026-07-28 | unrelated history (no merge base) |
| B | `claude/exciting-cori-twonpn` | #140,#137,#135,#133,#128,#126,#116,#115,#114,#113 | 303 | 2026-10-01 | unrelated history (no merge base) |
| B | `claude/funny-wright-oau8dk` | #174,#173,#171,#169,#167,#166 | 392 | 2026-10-19 | unrelated history (no merge base) |
| B | `claude/global-heading-scale` | #14 | 55 | 2026-07-28 | unrelated history (no merge base) |
| B | `claude/home-page-display-vxmrwh` | #68,#65,#64,#63,#62,#56,#55,#54,#11,#10 | 134 | 2026-08-23 | unrelated history (no merge base) |
| B | `claude/homepage-hero-image-sfiaal` | #79 | 155 | 2026-08-31 | unrelated history (no merge base) |
| B | `claude/hopeful-ramanujan-8lt1no` | #134,#129,#124,#123,#119,#118 | 292 | 2026-09-27 | unrelated history (no merge base) |
| B | `claude/implement-todo-item-UspXU` | #76,#75,#69,#67,#9,#7,#6,#5,#4,#2 | 141 | 2026-08-30 | unrelated history (no merge base) |
| B | `claude/implement-todo-item-ZxcqX` | #3 | 22 | 2026-03-23 | unrelated history (no merge base) |
| B | `claude/login-2fa` | #32 | 87 | 2026-08-06 | unrelated history (no merge base) |
| B | `claude/pdf-export` | #17 | 58 | 2026-07-28 | unrelated history (no merge base) |
| B | `claude/prune-unused-deps` | #34,#33 | 86 | 2026-08-06 | unrelated history (no merge base) |
| B | `claude/readme-accuracy` | #50 | 97 | 2026-08-12 | unrelated history (no merge base) |
| B | `claude/render-deploy-config` | #26 | 77 | 2026-08-02 | unrelated history (no merge base) |
| B | `claude/review-fixes` | #47 | 98 | 2026-08-11 | unrelated history (no merge base) |
| B | `claude/s3-encrypted-backup` | #28 | 83 | 2026-08-03 | unrelated history (no merge base) |
| B | `claude/security-policy-ci` | #37 | 93 | 2026-08-08 | unrelated history (no merge base) |
| B | `claude/security-updates` | #36 | 90 | 2026-08-07 | unrelated history (no merge base) |
| B | `claude/sharing-activity-log` | #22 | 67 | 2026-07-31 | unrelated history (no merge base) |
| B | `claude/small-correctness-fixes` | #16 | 57 | 2026-07-28 | unrelated history (no merge base) |
| B | `claude/strip-dev-runtime-prod` | #19 | 63 | 2026-07-29 | unrelated history (no merge base) |
| B | `claude/sync-delete-clock-fix` | #21 | 68 | 2026-07-31 | unrelated history (no merge base) |
| B | `claude/sync-merge-tests` | #20 | 69 | 2026-07-31 | unrelated history (no merge base) |
| B | `claude/template-placeholders` | #23 | 67 | 2026-07-31 | unrelated history (no merge base) |
| B | `claude/template-selector-layout` | #13 | 49 | 2026-07-27 | unrelated history (no merge base) |
| C | `alert-autofix` | - | 174 | 2026-09-02 | unrelated history (no merge base) |
| C | `alert-autofix-11` | - | 174 | 2026-09-02 | unrelated history (no merge base) |
| C | `alert-autofix-12` | - | 174 | 2026-09-02 | unrelated history (no merge base) |
| C | `automation/pr-visualization` | - | 1 | 2026-12-03 |  |
| C | `dependabot/npm_and_yarn/production-655c99dda2` | #77 | 150 | 2026-08-30 | unrelated history (no merge base) |
| C | `fix/cookie-parse-import` | - | 143 | 2026-08-28 | unrelated history (no merge base) |
| C | `fix/region-probe-imds` | - | 1 | 2026-11-22 |  |
| C | `fix/security-audit-timeout` | - | 192 | 2026-09-04 | unrelated history (no merge base) |

## 4. Branches that need a decision or a check before anything is deleted

**Category C (8):**

| Branch | What it is | Proposed handling |
|---|---|---|
| `alert-autofix`, `-11`, `-12` | Identical tips (174 commits), unrelated history, last a merge of PR #87 | Tag as `archive/alert-autofix`, then delete the two duplicates; keep the tag. Content looks like it predates the current history. |
| `fix/cookie-parse-import`, `fix/security-audit-timeout` | Unrelated history; tips are merge commits of PRs #76 and #93 | Tag and archive. Not mergeable; check that PR #76/#93 content is in `main` first (their PRs are merged). |
| `dependabot/npm_and_yarn/production-655c99dda2` | PR #77 closed unmerged, unrelated history, dependency bumps from August | Tag and archive; `main` has moved far past those versions. |
| `automation/pr-visualization` | Bot branch the `pr-visualization.yml` workflow writes to (1 commit ahead, `docs/pr-snapshot.json`) | **Keep.** Deleting it breaks the workflow. It is not a development branch. |
| `fix/region-probe-imds` | 1 commit, a test change, no PR | Needs your call: open a PR or drop. Not verified whether `main` already covers it. |

**Category B with commits after the merged PR head (8): checked 2026-12-04.**

Method: for each extra non-merge commit after the merged PR's head, test whether it is reachable from the head of a *different merged PR* (these are stacked branches, so a later PR carries the earlier branch's commits). A patch-reverse-apply test against `main` was tried first and is inconclusive (`main` has moved on, nearly everything reads "diverged"), so it was not used.

| Branch | PR | Extra commits | Result |
|---|---|---|---|
| `claude/ai-collab-tests` | #24 | 1 | Inside another merged PR. Nothing to port. |
| `claude/code-scanning-security-hur004` | #92 | 29 | All 29 inside other merged PRs. Nothing to port. |
| `claude/db-migration-and-verify` | #46 | 1 | Inside another merged PR. Nothing to port. |
| `claude/demo-session` | #29 | 1 | Inside another merged PR. Nothing to port. |
| `claude/login-2fa` | #32 | 1 | Inside another merged PR. Nothing to port. |
| `claude/review-fixes` | #47 | 1 | Inside another merged PR. Nothing to port. |
| `claude/s3-encrypted-backup` | #28 | 1 | Inside another merged PR. Nothing to port. |
| `claude/implement-todo-item-UspXU` | #76 | 1 (`f61cdc6`, 2026-08-30) | **In no merged PR.** Superseded, not ported (below). |

`f61cdc6` ("collaboration in the workspace, presence, and shared-with-me") adds `CollaborationBar.tsx`, `components/SharedWithMe.tsx`, `ui/popover.tsx`, `useWorkspaceCollaboration.ts` and `pages/CollaborativeNote.tsx`; none of those five files exist on `main`. `main` has a different implementation of the same feature set: `pages/SharedWithMe.tsx`, `pages/SharedNoteView.tsx`, `hooks/useCollaboration.ts`, `hooks/useServerPresence.ts`, `PresenceIndicators.tsx` and `CollaboratorsPanel.tsx`, each with tests, and later PRs (#240 and others) built on them. Porting the older files would add a second, parallel collaboration UI, so I recommend archiving the commit (it stays reachable through the SHA in `docs/branch-backup-2026-12-04.txt`) rather than merging it. This is a judgement about code I compared by file names and the commit's stat, not a line-by-line review; your call.

**Result: 7 of 8 are safe to delete once a backup exists on GitHub. 1 (`claude/implement-todo-item-UspXU`) needs your decision.**

**Decisions recorded 2026-12-04:**

- `claude/implement-todo-item-UspXU` / `f61cdc6`: **archived, not ported**, as you decided. Its tip is `f61cdc6f2e84acbbd13a373425f37b92284bfe4a`, listed in `docs/branch-backup-2026-12-04.txt`. A `archive/` tag could not be pushed (tag pushes return HTTP 403 here), so the SHA plus GitHub's retention is the only record until someone pushes a tag from a machine with access.
- `fix/region-probe-imds` (`ebff580`, no PR): **already in `main`.** `git cherry` marks it as present and its patch-id equals `91a33e4` on `main` (`82c90fbfb6f5` for both), so it is the same change under another commit. Safe to delete after a backup exists.
- Side finding, not changed: that patch also edited an existing test, replacing `{ AWS_EC2_METADATA_DISABLED: "false" }` with a second `{ AWS_EC2_METADATA_DISABLED: "" }`. On `main`, `server/_core/startupChecks.test.ts` (test "asks the service with nothing set, and for empty and exactly false") therefore asserts the empty value twice and no longer exercises `"false"`, though its name says it does. The new comment in the same patch says this SDK treats `"false"` as off, which would explain the edit, but then the test name is wrong. Worth a follow-up PR (rename the test or restore the case), kept out of the consolidation.

**Unrelated-history branches: content check against `main`, 2026-12-04.** `fix/cookie-parse-import`, `fix/security-audit-timeout`, `alert-autofix*` and the dependabot branch share no ancestor with `main` (the PR merge commits of #76, #87 and #93 are not ancestors of `main` either, so history was re-rooted at some point). Merging is impossible, so I compared what each PR introduced against `main`'s files and code:

| PR | Branch | What it did | On `main` today |
|---|---|---|---|
| #76 (merged) | `claude/implement-todo-item-UspXU`, tip of `fix/cookie-parse-import` | Yjs CRDT replaces positional ops, 19 files | All 19 files exist; `shared/crdt.ts` and `yjs ^13.6.33` present. Covered. |
| #87 (merged) | `claude/code-scanning-security-hur004`, tip of `alert-autofix*` | Rate-limit express routes with recognised middleware, 7 files | All 7 exist; `express-rate-limit ^8.7.5`, `server/_core/apiRateLimit.ts` and `server/rateLimit.ts` present. Covered. |
| #93 (merged) | `claude/chat-api-requirements-d4ztox`, tip of `fix/security-audit-timeout` | `llm.ts` error names `BUILT_IN_FORGE_API_KEY` | `server/_core/llm.ts` throws exactly that message. Covered. |
| #77 (closed, never merged) | dependabot branch | Bumps `@aws-sdk/client-s3` to 3.1117, `@tanstack/react-query` to 5.102, `jose` to 6.2.10, `mysql2` to 3.24.2 | `main` is far past all four (3.1179, 5.108, 6.2.18, 3.24.6). Obsolete. |

Coverage was checked by file existence plus the specific identifying change, not by a line-by-line diff of every file; the tips of these branches also hold older history that was re-rooted, which I have not enumerated commit by commit. Conclusion: nothing from these six branches needs porting, and they can be archived (recorded by SHA) rather than merged.

`feat/ws-upgrade-url-clean` has no PR, but it is an ancestor of `main` (category A).

## 5. Decision needed: is the four-branch split what you want?

I can do it as asked, but it carries real cost for this repo. Options:

1. **Do it as specified** (`frontend`, `backend`, `architecture`, `cloud`, each a long-lived branch holding its own paths). Cost: `shared/`, `package.json`, the lockfile and `tsconfig.json` have no single owner; each branch needs the other three's files to build, so either every branch carries a full copy of the tree (then they are four copies of `main` that drift) or each carries only its paths (then none builds or tests alone). Every cross-cutting change becomes up to three PRs. Dependabot and CI would need re-pointing at four targets.
2. **Four branches that all contain the full tree**, with path ownership enforced by `CODEOWNERS` and path-filtered CI. Closest to the intent, keeps everything buildable, but they still diverge unless something merges them continuously.
3. **Keep `main` as the one integration branch**; use `frontend/*`, `backend/*`, `architecture/*`, `cloud/*` as a *naming convention* for short-lived topic branches, plus `CODEOWNERS` and labels. This cleans up the 192 branches and gives the structure without the drift. **This is my recommendation.**

## 6. Proposed execution plan (nothing below has been run)

1. Recovery refs. Decision: option 3 (keep `main`, `frontend/*` `backend/*` `architecture/*` `cloud/*` as topic-branch prefixes). Pushing `backup/*` tags was refused with HTTP 403 in this session, so `docs/branch-backup-2026-12-04.txt` records every branch tip SHA instead. Tags are still the better backup: create them from a machine with push access before any branch is deleted.
2. Resolve section 4: diff the 8 post-PR branches and `fix/region-probe-imds` against `main`; port anything missing by PR.
3. Decide section 5, then create the chosen structure via PRs (no force-push, no history rewrite).
4. Delete category A (143) and the verified category B branches **in small batches**, after step 1's tags exist and you approve the list. Keep `automation/pr-visualization`, `main` and the target branches.
5. Update `README.md`/`CLAUDE.md` with the branch policy, add `CODEOWNERS`, and (you, in GitHub settings) set the default branch and protection rules; I cannot read or change protection with this token.
6. Validate on each target: `pnpm check`, `pnpm test`, `pnpm build`, `pnpm test:e2e`, `scripts/smoke.sh`, and CI green.

## 7. Not done yet / not verified

- No merges, deletes, tags or pushes have been made. This file is uncommitted in the working tree of `feat/next-item18`.
- Section 3 categories come from git ancestry and PR state, not from reading every diff. Squash-merged content was inferred from PR state; the 8 exceptions above need a content check.
- Branch protection, default-branch settings and required checks could not be read (403).
- Build, test, deploy and migration validation (the checklist in the request) has not been run against any consolidated branch, because none exists.
- Items 4, 5, 8, 9 and 10 of your requested report (commits migrated, conflicts, deleted/archived, validation) will be filled in during execution; there is nothing to report for them yet.

## 8. Mermaid (proposed, option 3 shown; the four-target variant is the same with `main` replaced by the four)

```mermaid
flowchart LR
  A["143 branches already in main (A)"] --> M[main]
  B["40 squash-merged PR branches (B)"] --> M
  P["8 B branches with later commits: verify"] -.cherry-pick PR if missing.-> M
  C["6 unrelated-history branches"] --> T[archive tags only]
  R["fix/region-probe-imds"] -.decision.-> M
  V["automation/pr-visualization"] --> K[kept: bot branch]
  M --> F[frontend/* topics]
  M --> BE[backend/* topics]
  M --> AR[architecture/* topics]
  M --> CL[cloud/* topics]
```
