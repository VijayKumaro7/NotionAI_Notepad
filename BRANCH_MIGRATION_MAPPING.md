# Branch Migration Mapping

Generated 2026-12-04 from `origin` (195 remote heads: `main` plus 194 others). Read-only analysis; nothing has been migrated, deleted or created.

**How to read this.** *Destination* is the area a branch's own changes belong to, decided from the files it changed (not its name): `frontend/` = `client/`, `e2e/`, `vite.config.ts`, `playwright.config.ts`; `backend/` = `server/`, `drizzle/`, `patches/`; `architecture/` = `shared/` contracts, `docs/`, root `*.md`, and branches that touch only `package.json` / lockfile / config; `cloud/` = `.github/`, `deploy/`, `scripts/`, `render.yaml`, `netlify.toml`. Tests are counted with the code they test. The list of files comes from the merged PR's merge commit where there is one, else the branch diff. **Status** is about `main`, the one branch everything already lives on: *Merged* means the branch's changes are already in `main`. No four-branch migration has been done, so no row is "migrated" into a destination.

Status counts: Merged 185, Pending 5, Duplicate 2, Requires Manual Review 1, Archived 1. Destination counts: frontend/ 101, backend/ 70, architecture/ 14, cloud/ 8, Requires Manual Review 1. Mixed-purpose (a second area has at least 25% of the code files): 57.

| Original Branch | Destination Branch | Purpose | Commits | Status | Notes |
|---|---|---|---|---|---|
| `main` | (base) | The integration branch every other branch already merges into | 443 on main | Merged | Not migrated; stays. |
| `claude/codeql-alerts-hur004` | Requires Manual Review | fix(security): resolve the six open CodeQL alerts [#85] | 1 | Requires Manual Review | PR #85 merged, but its merge diff lists no files here; unverified. |
| `VijayKumaro7-patch-1` | architecture/ | Add files via upload [#1] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `automation/pr-visualization` | architecture/ | docs: refresh PR snapshot | 1 | Pending | Bot branch written by pr-visualization.yml; keep, do not migrate. |
| `claude/code-scanning-security-hur004` | architecture/ | Fix client address detection behind proxies [#80, #81, #84, #86, #87, #88, #92] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/readme-accuracy` | architecture/ | docs: correct the README where it did not match the repository [#50] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/remove-picomatch-ignore` | architecture/ | build: remove the picomatch audit ignore [#313] | 1 | Merged | Ancestor of main. |
| `claude/security-updates` | architecture/ | chore(deps): clear all 80 dependency vulnerabilities [#36] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/template-back-abandon` | architecture/ | Fix template preview Back button to properly abandon in-flight drafts [#285] | 1 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/development-01e3ec5298` | architecture/ | chore(deps-dev): Bump the development group with 2 updates [#218] | 1 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/development-ce3bbbcbe1` | architecture/ | build(deps-dev): Bump the development group across 1 directory with 4  [#345] | 1 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/production-31c4f6a973` | architecture/ | build(deps): Bump the production group with 9 updates [#315] | 1 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/production-655c99dda2` | architecture/ | chore(deps): Bump the production group across 1 directory with 4 updat [#77 (closed, unmerged)] | n/a | Pending | Unrelated history; PR #77 closed unmerged; versions on main are newer; archive awaits approval. |
| `feat/next-item13` | architecture/ | Keep a shared note's edit from splitting an emoji in half [#351] | 1 | Merged | Ancestor of main. |
| `fix/body-parser-lockfile` | architecture/ | Move body-parser to 2.4.0 to clear a high-severity advisory [#189] | 1 | Merged | Ancestor of main. |
| `fix/dompurify-audit` | architecture/ | Raise the dompurify override to 3.5.0 to clear the dependency audit [#357] | 1 | Merged | Ancestor of main. |
| `agent-page-loading-issues-5969` | backend/ (mixed: backend 1, cloud 1) | Troubleshooting page loading issues [#8] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `alert-autofix` | backend/ | Merge pull request #87 from VijayKumaro7/claude/code-scanning-security | n/a | Pending | Unrelated history; content of PR #87 verified on main; archive awaits approval. |
| `alert-autofix-11` | backend/ | Merge pull request #87 from VijayKumaro7/claude/code-scanning-security | n/a | Duplicate | Tip identical to alert-autofix. |
| `alert-autofix-12` | backend/ | Merge pull request #87 from VijayKumaro7/claude/code-scanning-security | n/a | Duplicate | Tip identical to alert-autofix. |
| `ccr-843c0353-x2ge1n` | backend/ (mixed: backend 2, cloud 1) | Refuse to issue a session when VITE_APP_ID is unset [#149, #150, #151, #152, #153, #155, #156, #158, #161, #162, #163, #164, #165, #168, #170, #172, #175, #177, #179, #182, #183, #187, #190] | 3 | Merged | Ancestor of main. |
| `claude/audit-ignore-picomatch` | backend/ | build: ignore GHSA-fc5q-39xc-vjpf in the audit gate until picomatch is [#304] | 1 | Merged | Ancestor of main. |
| `claude/collab-queue-only-updates` | backend/ (mixed: backend 4, frontend 2, cloud 1) | fix(collab): queue only document updates and release them under the se [#222] | 1 | Merged | Ancestor of main. |
| `claude/compassionate-hamilton-sjcjei` | backend/ | Security audit and fixes for all 11 findings (VULN-01 to VULN-11) [#234, #236, #243, #244, #246, #258, #260, #267, #269] | 4 | Merged | Ancestor of main. |
| `claude/db-migration-and-verify` | backend/ (mixed: backend 3, frontend 1) | fix: land in the workspace after a correct second-factor code [#46] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/demo-server-limit` | backend/ (mixed: backend 5, frontend 3, cloud 1) | feat: record demo deadlines per visitor, not just per browser [#30] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/escape-tags-in-html-export` | backend/ (mixed: backend 41, frontend 18, cloud 3) | fix(export): escape tags in the HTML export [#233] | 1 | Merged | Ancestor of main. |
| `claude/funny-wright-oau8dk` | backend/ (mixed: backend 2, cloud 1) | Redesign: editorial landing and login, quiet workspace [#166, #167, #169, #171, #173, #174] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/gitleaksignore-rotation-fixture` | backend/ | ci(security): dismiss the made-up JWT secret in the rotation tests [#270] | 1 | Merged | Ancestor of main. |
| `claude/home-page-display-vxmrwh` | backend/ (mixed: backend 2, frontend 1, cloud 1) | Redirect authenticated users to workspace instead of landing page [#10, #11, #54, #55, #56, #62, #63, #64, #65, #68] | 2 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/implement-todo-item-UspXU` | backend/ (mixed: backend 9, frontend 6, shared 2) | Implement server-side notes feature (resolves 3 TODO scaffolding comme [#2, #4, #5, #6, #7, #9, #67, #69, #75, #76] | 1 | Archived | Superseded by main's SharedWithMe/SharedNoteView/useCollaboration; user decision 2026-12-04. Tip f61cdc6 recorded. |
| `claude/login-2fa` | backend/ (mixed: backend 18, frontend 10, cloud 1) | feat: 30-minute demo session for signed-out visitors [#32] | 4 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/restore-into-existing-folder` | backend/ | fix(restore): file a restored note under a folder that exists [#237] | 1 | Merged | Ancestor of main. |
| `claude/restore-refreshes-editor` | backend/ (mixed: backend 4, frontend 3, cloud 1) | fix(restore): a restore refreshes the note that is open [#220] | 2 | Merged | Ancestor of main. |
| `claude/review-fixes` | backend/ | fix: review findings — nullable timestamps, TOTP replay race, client e [#47] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/s3-encrypted-backup` | backend/ (mixed: backend 4, frontend 3, cloud 1) | feat: encrypted cloud backup to S3 [#28] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/security-events-stdout` | backend/ | Log each security event as a JSON line on stdout as well as in the tab [#266] | 2 | Merged | Ancestor of main. |
| `claude/shortcuts-reach-the-editor` | backend/ (mixed: backend 4, frontend 3, cloud 1) | fix(shortcuts): every shortcut reaches the app from inside a text fiel [#225] | 1 | Merged | Ancestor of main. |
| `claude/storage-blocked-does-not-blank-the-app` | backend/ (mixed: backend 9, frontend 7, cloud 1) | fix(storage): a browser that blocks localStorage no longer blanks the  [#239] | 1 | Merged | Ancestor of main. |
| `claude/sync-delete-clock-fix` | backend/ (mixed: backend 3, frontend 2) | fix: tombstones carried the database clock, not the deleting device's [#21] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/tag-filter-follows-notes` | backend/ | fix(tags): deleting the last note with a tag ends its filter and drops [#265] | 1 | Merged | Ancestor of main. |
| `claude/two-factor-settings-test` | backend/ | Test the two-step verification settings panel [#292] | 1 | Merged | Ancestor of main. |
| `claude/upbeat-galileo-h2doxd` | backend/ | docs: refresh README screenshots and trim it to the essentials [#176, #178, #301, #303] | 2 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/cookie-2.0.2` | backend/ | build(deps): Bump cookie from 1.1.1 to 2.0.2 [#263] | 3 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/production-b0467ed569` | backend/ | build(deps): Bump the production group with 9 updates [#261] | 1 | Merged | Ancestor of main. |
| `feat/api-no-store` | backend/ | Mark every /api response no-store [#302] | 1 | Merged | Ancestor of main. |
| `feat/aws-checksum-check` | backend/ | Warn about AWS checksum settings the SDK ignores [#255] | 2 | Merged | Ancestor of main. |
| `feat/aws-config-file-check` | backend/ | Warn about an AWS_CONFIG_FILE the SDK cannot read [#248] | 1 | Merged | Ancestor of main. |
| `feat/aws-container-credentials-check` | backend/ | Warn about container credential settings the SDK refuses or fails on [#290] | 2 | Merged | Ancestor of main. |
| `feat/aws-defaults-mode-check` | backend/ | Warn when AWS_DEFAULTS_MODE would stop the server at the first backup [#293] | 1 | Merged | Ancestor of main. |
| `feat/aws-dualstack-check` | backend/ (mixed: backend 4, frontend 2, cloud 1) | Warn about AWS_USE_DUALSTACK_ENDPOINT: only exactly true turns it on,  [#235] | 2 | Merged | Ancestor of main. |
| `feat/aws-endpoint-url-check` | backend/ (mixed: backend 4, cloud 2) | Warn about AWS_ENDPOINT_URL: S3_ENDPOINT beats it, and alone it moves  [#231] | 2 | Merged | Ancestor of main. |
| `feat/aws-region-check` | backend/ | Warn when AWS_REGION is set to a region the backup client ignores [#208] | 4 | Merged | Ancestor of main. |
| `feat/aws-retry-check` | backend/ | Warn about AWS retry settings the SDK ignores or misreads [#272] | 2 | Merged | Ancestor of main. |
| `feat/aws-s3-us-east-1-check` | backend/ | Warn about AWS_S3_US_EAST_1_REGIONAL_ENDPOINT: the installed SDK never [#238] | 2 | Merged | Ancestor of main. |
| `feat/aws-use-fips-check` | backend/ | Warn about AWS_USE_FIPS_ENDPOINT: only exactly true turns it on, and i [#232] | 3 | Merged | Ancestor of main. |
| `feat/aws-web-identity-check` | backend/ | Warn about a web identity role the SDK would skip or fail on [#289] | 1 | Merged | Ancestor of main. |
| `feat/crash-log` | backend/ | Say why the process is dying, then die as Node would have [#295] | 1 | Merged | Ancestor of main. |
| `feat/db-pool-idle` | backend/ | Make the MySQL pool drop idle connections before anything else can [#307] | 1 | Merged | Ancestor of main. |
| `feat/forge-model-check` | backend/ (mixed: backend 3, cloud 2) | Warn when BUILT_IN_FORGE_MODEL is not a model id, or another provider' [#196] | 1 | Merged | Ancestor of main. |
| `feat/graceful-shutdown` | backend/ | Drain on SIGTERM instead of dying mid-request [#296] | 1 | Merged | Ancestor of main. |
| `feat/http-proxy-check` | backend/ | Warn when HTTP_PROXY / HTTPS_PROXY only reach part of the outbound tra [#221] | 2 | Merged | Ancestor of main. |
| `feat/keepalive-timeout` | backend/ | Keep idle connections open longer than a proxy will [#305] | 2 | Merged | Ancestor of main. |
| `feat/next-item14` | backend/ | Keep a saved chat's title from ending in half an emoji [#353] | 2 | Merged | Ancestor of main. |
| `feat/next-item17` | backend/ | Remove a new chat's conversation row when its turns cannot be stored [#356] | 3 | Merged | Ancestor of main. |
| `feat/next-item18` | architecture/ (own changes are docs; the branch diff also shows `server/chat*` and dependency files because it had merged `main` ahead of #356/#357) | Feat/next item18 [#358] | 5 | Merged | PR #358 merged (this report and the branch backup file).  |
| `feat/oauth-portal-url-check` | backend/ (mixed: backend 3, frontend 2, cloud 1) | Warn when VITE_OAUTH_PORTAL_URL cannot be turned into a sign-in link [#215] | 1 | Merged | Ancestor of main. |
| `feat/outbound-timeout` | backend/ | Give calls to Google, the email provider, reCAPTCHA and the notifier a [#308] | 1 | Merged | Ancestor of main. |
| `feat/outbound-tls-check` | backend/ | Warn about outbound TLS settings that disable or silently skip certifi [#294] | 1 | Merged | Ancestor of main. |
| `feat/owner-open-id-check` | backend/ (mixed: backend 2, cloud 1) | Warn when OWNER_OPEN_ID can match no account [#191] | 2 | Merged | Ancestor of main. |
| `feat/render-external-url-check` | backend/ (mixed: backend 3, cloud 1) | Warn when RENDER_EXTERNAL_URL is the origin in use and cannot work as  [#204] | 1 | Merged | Ancestor of main. |
| `feat/retention-steps` | backend/ | Keep the retention job's other steps running when one fails [#309] | 1 | Merged | Ancestor of main. |
| `feat/s3-timeout` | backend/ | Give S3 requests a connection and idle timeout [#324] | 1 | Merged | Ancestor of main. |
| `feat/static-cache-headers` | backend/ (mixed: backend 2, frontend 1) | Cache hashed build assets for a year and re-check the shell [#300] | 1 | Merged | Ancestor of main. |
| `feat/vite-credential-names-check` | backend/ (mixed: backend 3, cloud 1) | Warn when a VITE_-prefixed variable is named like a credential [#207] | 4 | Merged | Ancestor of main. |
| `feat/ws-join-failure` | backend/ | Close one socket, not the process, when joining a room fails [#310] | 1 | Merged | Ancestor of main. |
| `feat/ws-null-payload` | backend/ | Reject a frame whose payload is null before a handler reads it [#312] | 1 | Merged | Ancestor of main. |
| `feat/ws-ping` | backend/ (mixed: backend 2, cloud 1) | Ping collaboration sockets and drop the ones that stop answering [#306] | 1 | Merged | Ancestor of main. |
| `feat/ws-upgrade-url` | backend/ | Stop one malformed upgrade request from ending the server [#311] | 1 | Merged | Ancestor of main. |
| `feat/ws-upgrade-url-clean` | backend/ | Stop one malformed upgrade request from ending the server | n/a | Merged | Ancestor of main. |
| `fix/aws-test-probes-hermetic` | backend/ | test: keep the real-SDK probes from reading the machine's AWS files [#291] | 1 | Merged | Ancestor of main. |
| `fix/cookie-parse-import` | backend/ (mixed: backend 9, frontend 6, shared 2) | Merge pull request #76 from VijayKumaro7/claude/implement-todo-item-Us | n/a | Pending | Unrelated history; content of PR #76 verified on main; archive awaits approval. |
| `fix/follow-redirects-override` | backend/ (mixed: backend 2, cloud 1) | Pin follow-redirects to 1.16.1 or later to clear two high-severity adv [#185] | 1 | Merged | Ancestor of main. |
| `fix/imds-test-case` | backend/ | Test the metadata switch with "false" instead of the empty value twice [#359] | 1 | Merged | Ancestor of main. |
| `fix/region-probe-imds` | backend/ | Test: keep the region probe off the instance metadata service | 1 | Merged | Patch-id identical to 91a33e4 on main. |
| `fix/security-audit-timeout` | backend/ | Merge pull request #93 from VijayKumaro7/claude/chat-api-requirements- | n/a | Pending | Unrelated history; content of PR #93 verified on main; archive awaits approval. |
| `ccr-267c97b9-v3gdqn` | cloud/ | Add an nginx reverse-proxy config for self-hosting [#138] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/dependabot-batch` | cloud/ (mixed: cloud 2, backend 1) | chore(deps): take all eight Dependabot bumps, with the express 5 fix t [#52] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/deploy-express-server` | cloud/ (mixed: cloud 1, backend 1) | feat: make the Express server deployable to a managed Node host [#12] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/gitleaks-download-retry` | cloud/ | ci(security): retry the gitleaks download on a 5xx [#257] | 1 | Merged | Ancestor of main. |
| `claude/pending-invites-load-failed` | cloud/ (mixed: cloud 4, backend 3, frontend 2) | fix(sharing): a pending-invitations list that failed to load says so [#259] | 1 | Merged | Ancestor of main. |
| `claude/render-deploy-config` | cloud/ | chore: add a Render blueprint for deploying the server [#26] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/security-policy-ci` | cloud/ | ci: gate every pull request on a security policy and checks [#37] | 2 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `docs/branching-codeowners` | cloud/ (mixed: cloud 1, backend 1) | Add CODEOWNERS and the branch prefix policy [#360] | 1 | Merged | Ancestor of main. |
| `claude/active-sessions-test` | frontend/ | Test the signed-in devices list [#283] | 1 | Merged | Ancestor of main. |
| `claude/ai-collab-tests` | frontend/ (mixed: frontend 9, backend 3) | test: cover aiService and the collaboration WebSocket client [#24] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/ai-insert-cursor` | frontend/ (mixed: frontend 5, backend 4, cloud 1) | fix(assistant): insert at the cursor the editor reported, not the firs [#209] | 2 | Merged | Ancestor of main. |
| `claude/change-password-test` | frontend/ | Test the change-password form's guards [#287] | 1 | Merged | Ancestor of main. |
| `claude/chat-api-requirements-d4ztox` | frontend/ | Add conversational AI chat assistant [#89, #90, #91, #93, #94, #95, #96, #97, #98, #99, #100, #101, #105, #106, #107, #108, #111, #112] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/chat-switch-stale-reply` | frontend/ | AIChatBox no longer lets a stale saved-chat reply overwrite a newer on [#282] | 1 | Merged | Ancestor of main. |
| `claude/client-review-fixes` | frontend/ (mixed: frontend 11, backend 8) | fix: client review — init loop, 128KB encryption ceiling, and four mor [#49, #51] | 2 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/cloud-backup-list-load-error` | frontend/ (mixed: frontend 5, backend 2) | fix(backup): a failed load of cloud backups is not reported as none [#247] | 1 | Merged | Ancestor of main. |
| `claude/code-split-jspdf` | frontend/ | perf: load jsPDF on demand instead of in the main bundle [#18] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/collab-disconnect-fix` | frontend/ | fix: disconnecting from a collaboration room no longer reconnects [#25, #27] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/collab-hook-room-reset` | frontend/ | fix(collab): the collaboration hook clears everything that belongs to  [#223] | 1 | Merged | Ancestor of main. |
| `claude/collaborators-panel-load-errors` | frontend/ | fix(share): a share-link or people list that has not loaded is not rep [#245] | 1 | Merged | Ancestor of main. |
| `claude/demo-session` | frontend/ | feat: 30-minute demo session for signed-out visitors [#29] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/e2e-storage-blocked` | frontend/ | test(e2e): the app renders when the browser refuses site storage [#250] | 4 | Merged | Ancestor of main. |
| `claude/editor-undo-external-changes` | frontend/ | fix(editor): make a change the editor did not make an undo step of its [#206] | 3 | Merged | Ancestor of main. |
| `claude/enable-client-tests` | frontend/ | test: collect the client suite, which had never run [#15] | 3 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/encryption-key-test` | frontend/ | Test the encryption key panel [#288] | 1 | Merged | Ancestor of main. |
| `claude/exciting-cori-twonpn` | frontend/ | Make sessions revocable: add session store and audit log [#113, #114, #115, #116, #126, #128, #133, #135, #137, #140] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/funny-shannon-e3dmz1` | frontend/ (mixed: frontend 3, backend 3, cloud 1) | fix(deps): patch ip-address and dompurify advisories [#154, #184, #186, #188, #194, #199, #200, #201, #203, #205] | 1 | Merged | Ancestor of main. |
| `claude/global-heading-scale` | frontend/ | fix: heading sizes set by components were ignored app-wide [#14] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/homepage-hero-image-sfiaal` | frontend/ (mixed: frontend 2, backend 1) | Add HeroWorkspacePreview SVG component for landing page [#79] | 2 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/hopeful-ramanujan-8lt1no` | frontend/ | Add local-only mode for static deployments with no API [#118, #119, #123, #124, #129, #134] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/implement-todo-item-ZxcqX` | frontend/ | Implement filter and organize notes by tags [#3] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/info-06-recaptcha-warning` | frontend/ (mixed: frontend 4, cloud 2, backend 2) | Warn in production when no reCAPTCHA keys are set (INFO-06) [#253] | 3 | Merged | Ancestor of main. |
| `claude/key-import-atomic` | frontend/ (mixed: frontend 4, backend 3, cloud 1) | fix(key): importing a key re-seals the stores and stores the key in on [#216] | 1 | Merged | Ancestor of main. |
| `claude/line-markers-at-line-start` | frontend/ | fix(editor): heading, list and quote markers go at the start of the li [#226] | 1 | Merged | Ancestor of main. |
| `claude/orphaned-versions` | frontend/ | Sweep version history orphaned by earlier permanent deletes [#276] | 1 | Merged | Ancestor of main. |
| `claude/pdf-export` | frontend/ | feat: export notes to PDF [#17] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/permanent-delete-history` | frontend/ | fix(storage): permanently deleting a note also deletes its version his [#212] | 1 | Merged | Ancestor of main. |
| `claude/prune-unused-deps` | frontend/ | chore: remove unused dependencies and untouched UI primitives [#33, #34] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/recently-deleted-busy-race` | frontend/ | Recently Deleted no longer lets a race erase a restored note's history [#281] | 2 | Merged | Ancestor of main. |
| `claude/recently-deleted-test` | frontend/ | Test the account panel's deletion guards [#299] | 1 | Merged | Ancestor of main. |
| `claude/restore-bin-protection` | frontend/ | Restoring a backup no longer silently overwrites a newer bin entry [#275] | 1 | Merged | Ancestor of main. |
| `claude/restore-cross-store-split` | frontend/ | A restore no longer puts the same note id in both stores at once [#277] | 1 | Merged | Ancestor of main. |
| `claude/restore-reloads-bin` | frontend/ | fix(restore): reload the Recently Deleted list after restoring a backu [#227] | 1 | Merged | Ancestor of main. |
| `claude/search-clear-restores` | frontend/ | fix(search): emptying the search box ends the search [#214] | 1 | Merged | Ancestor of main. |
| `claude/search-no-results` | frontend/ | fix(search): a search with no matches no longer reloads the whole work [#213] | 1 | Merged | Ancestor of main. |
| `claude/session-storage-blocked` | frontend/ | fix(storage): a refused sessionStorage no longer blanks the workspace [#256] | 3 | Merged | Ancestor of main. |
| `claude/share-modal-stale-replies` | frontend/ | fix(share): ignore replies for a note that is no longer open and updat [#210] | 3 | Merged | Ancestor of main. |
| `claude/shared-with-me-load-error` | frontend/ (mixed: frontend 7, backend 4, cloud 1) | fix(shared): a failed load of invitations is not reported as none [#240] | 1 | Merged | Ancestor of main. |
| `claude/sharing-activity-log` | frontend/ (mixed: frontend 7, backend 3) | feat: sharing history and activity log [#22] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/sharp-archimedes-cvyw57` | frontend/ (mixed: frontend 7, backend 4, cloud 3) | docs: PR ↔ branch visualization and generator script [#197, #198, #230, #241] | 1 | Merged | Ancestor of main. |
| `claude/sharp-brahmagupta-n7ckwv` | frontend/ | Stop a sync-installed note re-entering the autosave debounce [#117, #125, #127, #130, #131, #132 (closed, unmerged), #136, #139, #141, #142, #143, #146, #147, #148, #249, #274, #280] | 4 | Merged | Ancestor of main. |
| `claude/sidebar-shows-live-title` | frontend/ | fix(sidebar): the open note's row shows the title as it is typed [#252] | 5 | Merged | Ancestor of main. |
| `claude/small-correctness-fixes` | frontend/ | fix: OAuth failures showed raw JSON; auth hook wrote storage during re [#16] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/strip-dev-runtime-prod` | frontend/ | perf: keep dev-only Vite plugins out of production builds [#19] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/sync-merge-tests` | frontend/ (mixed: frontend 3, backend 3) | test: cover the sync merge, which decides what gets deleted locally [#20] | 3 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/sync-reloads-bin` | frontend/ | fix(sync): list a note deleted on another device in Recently Deleted [#228] | 1 | Merged | Ancestor of main. |
| `claude/tag-list-refresh` | frontend/ | Refresh the tag list after a sync, an archive restore and a restore fr [#273] | 3 | Merged | Ancestor of main. |
| `claude/tags-refresh-on-restore-and-sync` | frontend/ (mixed: frontend 2, cloud 1, backend 1) | fix(tags): the tag list follows notes that arrive by sync, restore or  [#268] | 3 | Merged | Ancestor of main. |
| `claude/template-back-button-leak` | frontend/ | Back then Use Template no longer discards that template's own typed va [#278] | 1 | Merged | Ancestor of main. |
| `claude/template-draft-abandon-test` | frontend/ | Test that leaving a template preview drops a draft still running [#286] | 1 | Merged | Ancestor of main. |
| `claude/template-placeholders` | frontend/ | feat: fill in template placeholders before creating the note [#23] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/template-selector-layout` | frontend/ (mixed: frontend 3, backend 2, cloud 1) | fix: template picker text was oversized and misaligned [#13] | 1 | Merged | PR merged (squash/rebase); not an ancestor of main. Checked: tip equals merged PR head or its commits are inside another merged PR. |
| `claude/template-selector-leak` | frontend/ | Use Template from the grid no longer carries another template's blanks [#271] | 3 | Merged | Ancestor of main. |
| `claude/version-history-feedback` | frontend/ | fix(history): tie the preview to the selected version and report a res [#211] | 1 | Merged | Ancestor of main. |
| `claude/version-restore-busy` | frontend/ | Disable the version list while a restore is running [#279] | 1 | Merged | Ancestor of main. |
| `dependabot/github_actions/actions/dependency-review-action-5.0.1` | frontend/ (mixed: frontend 2, cloud 1) | build(deps): Bump actions/dependency-review-action from 5.0.0 to 5.0.1 [#343] | 1 | Merged | Ancestor of main. |
| `dependabot/npm_and_yarn/production-1029ef5006` | frontend/ (mixed: frontend 2, cloud 1) | build(deps): Bump the production group with 7 updates [#344] | 1 | Merged | Ancestor of main. |
| `feat/all-proxy-check` | frontend/ (mixed: frontend 4, backend 4, cloud 1) | Warn when ALL_PROXY is set: only axios reads it, and not every value w [#224] | 1 | Merged | Ancestor of main. |
| `feat/aws-credentials-file-check` | frontend/ (mixed: frontend 5, backend 4, cloud 1) | Warn about an AWS_SHARED_CREDENTIALS_FILE the SDK cannot read [#251] | 1 | Merged | Ancestor of main. |
| `feat/aws-default-region-check` | frontend/ | Warn when AWS_DEFAULT_REGION is set and the backup client ignores it [#284] | 1 | Merged | Ancestor of main. |
| `feat/aws-ec2-metadata-disabled-check` | frontend/ (mixed: frontend 7, backend 4, cloud 3) | Warn about AWS_EC2_METADATA_DISABLED values that read as off but disab [#242] | 2 | Merged | Ancestor of main. |
| `feat/aws-profile-check` | frontend/ (mixed: frontend 4, backend 4, cloud 1) | Warn when AWS_PROFILE makes the SDK ignore the AWS key pair [#219] | 1 | Merged | Ancestor of main. |
| `feat/collab-expiry-labels` | frontend/ | Say so when a note link's id is not a number, instead of a blank page [#338] | 1 | Merged | Ancestor of main. |
| `feat/collab-hold-room` | frontend/ (mixed: frontend 2, backend 2) | Hold an empty room until its last write has landed [#319] | 1 | Merged | Ancestor of main. |
| `feat/collab-save-retry` | frontend/ (mixed: frontend 2, backend 2) | Retry a failed collaboration save on its own [#318] | 1 | Merged | Ancestor of main. |
| `feat/deleted-list-race` | frontend/ | Refuse to restore a version into a different note, and drop a stale ve [#340] | 1 | Merged | Ancestor of main. |
| `feat/dialog-restore-focus` | frontend/ | Put focus back where it was when a dialog closes [#328] | 1 | Merged | Ancestor of main. |
| `feat/drop-failure` | frontend/ | Say so when a drag and drop move fails to save [#342] | 1 | Merged | Ancestor of main. |
| `feat/export-filename` | frontend/ | Name exported files with exportFilename, not the raw note title [#333] | 1 | Merged | Ancestor of main. |
| `feat/flush-on-page-hide` | frontend/ | Flush the autosave debounce when the page is hidden or goes away [#321] | 1 | Merged | Ancestor of main. |
| `feat/folder-keyboard` | frontend/ | Let a folder's name expand and collapse it, as its chevron does [#334] | 1 | Merged | Ancestor of main. |
| `feat/footer-singular` | frontend/ | Say 1 word and keep the editor footer on one line on a phone [#329] | 2 | Merged | Ancestor of main. |
| `feat/forge-api-key-check` | frontend/ (mixed: frontend 2, backend 2, cloud 1) | Warn when BUILT_IN_FORGE_API_KEY cannot be sent as a Bearer token [#195] | 3 | Merged | Ancestor of main. |
| `feat/forge-transcription-model-check` | frontend/ (mixed: frontend 7, backend 3, cloud 1) | Warn when BUILT_IN_FORGE_TRANSCRIPTION_MODEL is not a model id [#202] | 1 | Merged | Ancestor of main. |
| `feat/forgot-password-route` | frontend/ | Give the password-changed email's link a page to land on [#330] | 2 | Merged | Ancestor of main. |
| `feat/icon-button-names` | frontend/ | Name the icon-only buttons that had no accessible name [#327] | 1 | Merged | Ancestor of main. |
| `feat/input-labels` | frontend/ | Name the folder rename box and cancel an emptied rename on blur [#337] | 1 | Merged | Ancestor of main. |
| `feat/invite-reply-address` | frontend/ | Name the address that was invited, not the one typed since [#347] | 1 | Merged | Ancestor of main. |
| `feat/next-item10` | frontend/ (mixed: frontend 4, shared 2) | Remove imports and constants nothing reads [#352] | 1 | Merged | Ancestor of main. |
| `feat/next-item15` | frontend/ | Do not cut an emoji in half in a download's file name [#355] | 1 | Merged | Ancestor of main. |
| `feat/next-item9` | frontend/ (mixed: frontend 4, backend 3, shared 2) | Correct the body-size comment on the transcribe input [#354] | 1 | Merged | Ancestor of main. |
| `feat/no-proxy-check` | frontend/ | Warn about a NO_PROXY that cannot do what it looks like [#229] | 2 | Merged | Ancestor of main. |
| `feat/note-reorder` | frontend/ | Leave a reordered note where it was dropped [#349] | 1 | Merged | Ancestor of main. |
| `feat/offline-update-fold` | frontend/ | Fold updates queued offline into one, up to a size [#320] | 1 | Merged | Ancestor of main. |
| `feat/page-titles` | frontend/ | Give each page a title of its own [#331] | 1 | Merged | Ancestor of main. |
| `feat/persistent-storage` | frontend/ | Ask the browser to keep the notes' storage [#322] | 1 | Merged | Ancestor of main. |
| `feat/plurals` | frontend/ | Say 1 character, not 1 characters, in the chat box selection note [#336] | 1 | Merged | Ancestor of main. |
| `feat/problem-not-error` | frontend/ | Report a failed save as a message, not by replacing the workspace [#325] | 1 | Merged | Ancestor of main. |
| `feat/recently-deleted-labels` | frontend/ | Name the Recently Deleted permanent-delete button and fix "1 days" / " [#335] | 1 | Merged | Ancestor of main. |
| `feat/reorder-e2e` | frontend/ | Pin the reorder fix in real Chromium [#350] | 1 | Merged | Ancestor of main. |
| `feat/request-deadline` | frontend/ | Give API requests a deadline so a stalled one cannot wedge sync [#323] | 1 | Merged | Ancestor of main. |
| `feat/search-focus-x` | frontend/ | Drop a search or reload answer that a newer question has replaced [#339] | 1 | Merged | Ancestor of main. |
| `feat/share-activity-refresh` | frontend/ | Don't report a share created or revoked as failed when the log refresh [#346] | 1 | Merged | Ancestor of main. |
| `feat/shared-note-flush` | frontend/ | Save a locally shared note's last edit when the page is left [#341] | 2 | Merged | Ancestor of main. |
| `feat/sidebar-hover-focus` | frontend/ | Keep a sidebar row's buttons while the pointer is on it after focus le [#326] | 1 | Merged | Ancestor of main. |
| `feat/sync-too-large` | frontend/ | Say on this device that a note is too large to sync, instead of a vali [#332] | 1 | Merged | Ancestor of main. |
| `feat/tag-filter-reload-race` | frontend/ | Number the reload that ends a tag filter [#348] | 2 | Merged | Ancestor of main. |
| `feat/ws-client-reconnect` | frontend/ (mixed: frontend 2, backend 1, shared 1) | Keep the collaboration client reconnecting for minutes, with jitter [#314] | 1 | Merged | Ancestor of main. |
| `feat/ws-client-wake` | frontend/ | Reconnect the collaboration client when the network or the tab returns [#317] | 1 | Merged | Ancestor of main. |
