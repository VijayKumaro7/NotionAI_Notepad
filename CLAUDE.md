# CLAUDE.md — NotionAI Notepad

This file provides guidance for Claude Code when working on this repository.

---

## Project Overview

NotionAI Notepad is a full-stack, local-first note-taking web application inspired by Notion. It features client-side AES-GCM encryption, AI-powered writing assistance, real-time collaboration over WebSockets, and server-side note persistence via tRPC + Drizzle ORM.

---

## Tech Stack

| Layer           | Technology                           |
| --------------- | ------------------------------------ |
| Frontend        | React 19, TypeScript, Vite 7         |
| UI              | shadcn/ui, Tailwind CSS v4, Radix UI |
| Routing         | Wouter                               |
| Backend         | Node.js, Express, tRPC v11           |
| Database ORM    | Drizzle ORM (MySQL)                  |
| Real-Time       | WebSockets (native)                  |
| State / Data    | TanStack Query v5                    |
| Package Manager | pnpm                                 |
| Testing         | Vitest                               |
| Formatting      | Prettier                             |

---

## Repository Structure

```
NotionAI_Notepad/
├── client/
│   ├── dev/             # Development-only tooling; never copied into a build
│   ├── public/          # Copied verbatim into dist/public — publish nothing else here
│   └── src/
│       ├── _core/       # Auth hook (useAuth)
│       ├── components/  # All UI components
│       │   └── ui/      # shadcn/ui primitives
│       ├── contexts/    # React contexts (theme, etc.)
│       ├── hooks/       # Custom hooks (useCollaboration, useKeyboardShortcuts, …)
│       ├── lib/         # Utilities: storage, encryption, collaboration, shortcuts, exports
│       ├── pages/       # Top-level pages (NotesApp, Landing, …)
│       └── main.tsx     # React entry point
├── server/
│   ├── _core/           # Express server, tRPC context, OAuth, LLM, voice, env
│   ├── db.ts            # Drizzle DB connection + CRUD queries
│   ├── routers.ts       # tRPC routers (notes, system, …)
│   └── storage.ts       # File/S3 storage helpers
├── shared/
│   ├── chat.ts          # Chat size limits, shared by the box and the procedure
│   ├── crdt.ts          # CRDT helpers for collaborative editing
│   ├── templates.ts     # Note templates + placeholder fill-in logic
│   └── _core/           # Shared core types
├── drizzle/
│   ├── schema.ts        # DB schema (users, notes, …)
│   └── relations.ts     # Drizzle relation definitions
├── deploy/nginx/        # Reverse-proxy config for self-hosting (not used on Render)
├── docs/                # Screenshots and the project TODO
├── drizzle.config.ts
├── vite.config.ts
├── vitest.config.ts
└── package.json
```

---

## Common Commands

```bash
# Install dependencies
pnpm install

# Start dev server (client + server with hot reload)
pnpm dev

# Type-check (no emit)
pnpm check

# Run all tests
pnpm test

# Format code
pnpm format

# Build for production
pnpm build

# Start production server
pnpm start

# Push DB schema + run migrations
pnpm db:push
```

---

## Development Guidelines

This file holds rules, not history. Put the story of a bug in the commit message.

### General

- **TypeScript everywhere**; no `any` without a comment saying why.
- **Keep it simple.** Three similar lines beat a premature abstraction.
- Comments only for non-obvious logic, one to three lines, stating the rule rather than its history.
- No error handling for impossible states.
- Check that a regression test fails without its fix.

### Frontend

- Components live in `client/src/components/`; `ui/` holds only the shadcn primitives the app imports (add with `npx shadcn@latest add <name>`).
- TanStack Query for server state, `useState`/`useReducer` for local state. Routing is Wouter.
- Use Tailwind v4 theme variables, not hardcoded colours. Animations use `animate-*` and `tw-animate-css`.
- Every rule in `index.css` belongs to a `@layer`, or it beats call-site utilities.
- `.btn-notion*` and `.input-notion` are complete controls; `Input`, `Textarea` and `SelectTrigger` use `variant="notion"` rather than a layered class.
- Headings in panels and dialogs need an explicit text size; the default is landing-page large.
- Full-height shells use `h-dvh`, not `h-screen`. Nothing in a dialog may be wider than the dialog. A row's name truncates (`min-w-0`) so its action buttons stay inside the sidebar.
- Icon-only buttons and unlabelled inputs need an `aria-label`. Hover-only controls show all the time where the device cannot hover (`canHover`), tracked live like `sidebarIsStatic`'s media query, not read once. There their buttons are at least 32px (`icon5`, `icon6`).
- Each page calls `usePageTitle`; never put a note title in `document.title`.
- Show a note's name with `noteTitle()` (also in exports); pluralise counts.
- Dates in titles and file names are local time (`lib/noteTitle.ts`), not `toISOString()`.
- A failed load must not read as an empty list: show loading, error with retry, then empty.
- A deployment with no API is a smaller app: check `serverUnreachable` before offering "Sign in" (`lib/localMode.ts`).
- Copy with `copyToClipboard` and report failure.
- `localStorage`/`sessionStorage` go through `lib/safeStorage.ts`; access can throw and blank the page.
- Revoke object URLs wherever the thing is discarded, including unmount.
- Label recordings with `mediaRecorder.mimeType` (Safari records mp4). Stop the recorder on unmount. Deleting a recording also abandons any transcription in flight for it.
- Firefox needs `dataTransfer.setData` in `dragstart`.
- Never cut a string inside a UTF-16 surrogate pair; cut chat text with `cutUnits` (`shared/chat.ts`).
- Shortcuts: labels go through `formatKeys`; every advertised shortcut must work, including inside text fields, which keep only delete-line, undo/redo and formatting.
- `Dialog` restores focus on close; keep that when changing it.
- A line prefix (heading, list, quote) on an empty first line goes on that line (`prefixLines`).
- Deleting a note offers Undo (`deleteNoteWithUndo`); `removeNote` resolves whether it happened. Undo's own restore call must catch its rejection (the note may already be gone from the bin).
- Tags are edited in `NoteTags` and cleaned by `lib/noteTags.ts` (no leading `#`, case-insensitive duplicates refused, server limits — `cleanTag`'s length cut never splits a surrogate pair). A pasted list that overflows the 50-tag limit says so; it does not silently drop the rest. Its remove button is padded to a 24px touch target, not just its 12px icon.
- Renaming a tag (`renameTag`) rewrites and pushes every note that has it (bin included) and merges into an existing tag; a new note's name is made unique within its folder, and a folder's among its siblings, on create, rename and move (`uniqueTitle`).
- A rename box's blur saves a non-empty typed name (like a folder's); it does not silently discard it.
- PDF export can only draw Windows-1252; replace other characters and warn.

### Async work and state

- A late reply (AI, transcription, search, fetch) is for a specific note or question: check it is still current before writing, and use the functional form of `updateCurrentNote`.
- Stop must abort **and** let go of the attempt (`lib/inFlight.ts`).
- Panels mounted across note switches take `noteId` as a required prop and reset on change.
- The note list answers one question (all, search, tag): writers take a `listQuestion` number, and refreshes use `reloadListView`. A new note or a whole-workspace load ends the filter.
- Reordering notes within a folder (`reorderNotesInFolder`, drag or Alt+Up/Alt+Down) refuses with a toast while a search or tag filter could be hiding a sibling, rather than renumbering only the visible ones.
- A follow-up read after an action must not report the action as failed.
- Only a failed startup sets `error` (replaces the page); later failures set `problem`.
- Editor selection and cursor come from the textarea, not `window.getSelection()` or `querySelector`.
- Restoring a version checks it belongs to the note.
- Deleting a folder moves its notes and subfolders up; write moves before deleting.
- The sidebar hands moved or reordered notes to `replaceNotes`, which also updates the open note's copy.
- A note or folder moves by drag or by its row's move list (`renderMoveControl`, `renderFolderMoveControl`), for touch and keyboard; both go through `moveNoteToNewFolder` / `moveFolder`, and a folder is never offered itself or its descendants. Closing a move list returns focus to its row (`refocus`). Alt+Up / Alt+Down on a focused note or folder row reorders it (`nudgeNote`, `nudgeFolder`), advertised in `lib/shortcuts.ts` as `reorder-item` so the Keyboard Shortcuts dialog lists it. The same two steps are "Up/Down one place" in the move lists, for touch (`stepNote`, `stepFolder`).
- Appending a note to a folder (`moveNoteToFolder`) must not average against a note list a search or tag filter has narrowed; past the end of what it was given, it orders by `Date.now()` instead, the same way a fresh note does.
- A folder numbers itself against its new siblings on a move too (`moveFolder`), not just on create or rename.
- Permanently deleting a note deletes its version history, only if it is still in the bin.

- **A held chord runs its shortcut once (`useKeyboardShortcuts`).** The hook ignores `event.repeat` after calling `preventDefault`, so holding Ctrl+N makes one note, not one per key repeat.

### Backend

- Endpoints are tRPC procedures in `server/routers.ts`; queries in `server/db.ts`; keep routers thin.
- Filter every note query by `userId` (from `ctx.user`); check `deletedAt`.
- Writes that must land together go in one transaction.
- Every sign-in path ends in `server/session.ts`, the one two-step verification gate.
- `Login.tsx`'s Cancel (sign in as someone else) is disabled while a code is still being verified, or its own late reply can land after Cancel has already moved the screen past the branch that would show it.
- Never reveal whether an email has an account (wording or timing).
- Invitations are to an address, accepted only by a verified match, spent and granted atomically.
- A new table with a user id must be handled in `deleteAccountData` (a test checks); S3 backups first, `users` last.
- A new user-owned data type goes in the export (`lib/dataExport.ts`) or `NOT_INCLUDED`.
- AI calls are server-side, `protectedProcedure`, rate limited. The client names operations; system prompts stay on the server. Never a `VITE_`-prefixed secret.
- Chat transcripts are stored in clear text, so keep "Save this chat" (`save: false` writes nothing).
- Security events go to the table and stdout (`securityLog.ts`); closed vocabularies only, and the line's keys are pinned by a test.
- Signed tokens carry an audience (`tokenAudience.ts`). Anything derived from `JWT_SECRET` that must survive rotation reads `secretsInOrder`.
- Calls to other servers take `outboundSignal()` (not AI, which carries the caller's signal). S3 keeps its timeouts; client requests keep `withDeadline`.
- `/api` is `no-store`; hashed assets are immutable and the HTML shell is `no-cache`.
- Keep `keepAliveTimeout` above the proxy's idle timeout, and graceful shutdown draining collaboration rooms.
- `void` promises and event listeners need their own `.catch`: an unhandled rejection ends the process. Parse `request.url` inside it.
- Each retention purge is its own `step()`.

### Database

- Schema in `drizzle/schema.ts`; run `pnpm db:push` after changing it (`drizzle-kit generate` + `migrate` in production).
- A migration adding a foreign key to existing data must clean up orphans first.
- Delete children before parents; insert parents first.
- A `DATABASE_URL` the driver refuses (e.g. `ssl=true`) is fatal; use `ssl=%7B%7D`. Keep the pool's idle timeout.

### Rate limits

- Counts live in the `rateLimits` table with hashed keys, falling back to memory if it fails. `check`/`reset` are async; each limiter needs a unique, never-renamed `name`.
- The per-address API and WebSocket handshake limits stay per process, before the body parsers.

### Encrypted sync

- The server stores opaque blobs; `lib/syncService.ts` holds encryption and merge.
- **Pull before pushing owed edits**, and filter out owed deletions.
- Record a baseline only when a push succeeds (including direct pushes); never lose the losing side of a conflict (`conflictCopy`).
- A failed push is remembered (`lib/syncState.ts`), not just logged.
- Persist the pending debounce locally (no push) before a sync; flush it on page hide and unmount; drop it when a note is deleted.
- A note installed by sync or restore must not re-arm the autosave; refresh the open note with `resolveOpenNote`.
- A restored note is pushed at once and filed in a folder that exists.
- Oversized notes are refused before the request (`MAX_SYNC_PAYLOAD_CHARS`).

### Encryption

- AES-GCM in the browser; note titles and bodies are encrypted in every store, including versions and the bin.
- Titles may predate encryption: return them unchanged if undecryptable. Undecryptable content is never written back.
- Set `isEncrypted` from what actually happened.
- A new device gets the key only through the recovery phrase; never send key material to the server.
- Key import re-encrypts local data and installs the key in one transaction; do all crypto before opening it. Reject a bad checksum.
- Decrypt batches concurrently (`bulkDecrypt.test.ts`). Profile before optimising.

### Backup and restore

- Read notes for export, backup or restore with `getAllNotesForExport` (flushes and throws).
- Show the restore plan first; keep newer local copies; date restored notes now; refresh the open note and the bin.
- An id must never be in both the active store and the bin.
- Backup scheduling counts notes from the store (`getNoteCount`), not the filtered list.
- A backup or verification time in the future counts as none (`lib/backupSchedule.ts`).
- A failed verification only counts as "broken" if it checked the newest backup (`describeBackupHealth`); otherwise it is unverified, not broken.
- Ask for persistent storage only after a real write.

### Collaboration

- Server: `server/_core/collaboration.ts`; client: `lib/collaborationClient.ts`, `hooks/useCollaboration.ts`; CRDT: `shared/crdt.ts`.
- Authorize on the server, and re-check open sockets. Client-supplied identity and roles are ignored.
- Validate that a payload is a non-null object before reading it.
- Only document updates queue offline (folded, paced under 60/s); close codes 4401/4403/4404 are not retried; `disconnect()` cancels pending reconnects.
- Keep a room until its edits are saved. Clear all room state in the hook's cleanup.

### Python chat service

Optional (`VITE_CHAT_API_URL`, `backend/`). Its prompts in `backend/services/prompts.py` mirror `ACTIONS` in `server/chat.ts`: change both. It saves chats and counts limits through `/api/internal/*` with `CHAT_SERVICE_SECRET`, which nginx must not expose. CI only builds and starts the image, so check changes by hand.

### Templates

- Placeholder tokens are unique within a template. Markdown link labels and checkboxes are not placeholders, in both reading and writing.
- Reset per-template state when switching templates.

### Testing

- Vitest, co-located with source; `pnpm test` must pass before committing. It is jsdom; `pnpm test:e2e` (after `pnpm build`) is real Chromium and is run by hand or in CI.
- `vitest.config.ts` needs its own React plugin; new test directories must be added to its include list.
- Wiring tests mock only `trpc` and `useAuth`, use unique ids rather than wiping IndexedDB, and wait for the mount sync (`sync.lastSyncedAt`) rather than calling their own.
- Assert ordering by logging calls. A debounce test must put something in the debounce.
- In e2e, poll `updatedAt` rather than row existence, scope locators to the clickable row, and use `/` as the readiness URL.

### Environment Variables

Create a git-ignored `.env` at the repo root (no template on purpose; see README, "Configuration"):

```env
BUILT_IN_FORGE_API_KEY=...            # AI; optional _URL, _MODEL, _TRANSCRIPTION_MODEL
DATABASE_URL=mysql://user:password@host:3306/dbname  # optional; without it notes stay in the browser
JWT_SECRET=...                        # needed for any sign-in
PORT=5000
NODE_ENV=development
```

Everything else is optional and gates one feature; `render.yaml` lists the full set. With a database, a missing `JWT_SECRET` or `VITE_APP_ID` stops the boot, as does a bad `PORT` or `DATABASE_URL`. Other mistakes are startup warnings in `server/_core/startupChecks.ts`: they never print values, and each new one needs a test.

---

## Key Features Reference

| Feature                            | Key Files                                                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Rich-text editor                   | `components/RichTextEditor.tsx`                                                                                         |
| AI chat assistant                  | `components/AIChatBox.tsx`, `server/chat.ts`, `shared/chat.ts`                                                          |
| In-chat assistant actions          | `components/AIChatBox.tsx` (`QUICK_ACTIONS`), `server/chat.ts` (`ACTIONS`)                                              |
| Cancelling a request in flight     | `lib/inFlight.ts`, and the Stop button in `AIChatBox.tsx`, `VoiceMemo.tsx`                                              |
| Saved chat conversations           | `server/db.ts`, `drizzle/schema.ts` (`chatConversations`, `chatMessages`)                                               |
| Sidebar / folders                  | `components/Sidebar.tsx`                                                                                                |
| Version history                    | `components/VersionHistory.tsx`, `lib/storage.ts` (`createNoteVersion`, `readVersionContent`)                           |
| Collaborative sharing              | `components/ShareModal.tsx`                                                                                             |
| Invitations to a note              | `server/collab.ts` (`inviteCollaborator`), `pages/SharedWithMe.tsx`, `drizzle/schema.ts`                                |
| Real-time collaboration            | `lib/collaboration.ts`, `lib/collaborationClient.ts`, `hooks/useCollaboration.ts`                                       |
| Live cursors                       | `components/LiveCursors.tsx`                                                                                            |
| Presence indicators                | `components/PresenceIndicators.tsx`                                                                                     |
| Keyboard shortcuts                 | `lib/shortcuts.ts`, `components/ShortcutsModal.tsx`, `hooks/useKeyboardShortcuts.ts`                                    |
| Command palette                    | `components/CommandPalette.tsx`, `pages/NotesApp.tsx` (`commandPaletteActions`)                                         |
| Template selection                 | `components/TemplateSelector.tsx`, `shared/templates.ts`                                                                |
| AI drafting of template blanks     | `server/templateDrafting.ts`, `server/routers.ts` (`templates.draftBlanks`)                                             |
| Recently deleted                   | `components/RecentlyDeleted.tsx`                                                                                        |
| Voice memos                        | `components/VoiceMemo.tsx`                                                                                              |
| Server-side notes                  | `server/db.ts`, `server/routers.ts`, `drizzle/schema.ts`                                                                |
| tRPC setup                         | `server/_core/trpc.ts`                                                                                                  |
| Login page                         | `pages/Login.tsx`                                                                                                       |
| Deploys with no server             | `lib/localMode.ts`, `components/NoServerNotice.tsx`, `components/DemoExpiredDialog.tsx`, `App.tsx`                      |
| Email + password sign-in           | `server/emailAuth.ts`, `server/password.ts`, `server/email.ts`, `components/EmailSignInForm.tsx`                        |
| Google sign-in                     | `server/googleAuth.ts`, `server/googleRoutes.ts`                                                                        |
| Robot check (reCAPTCHA)            | `server/recaptcha.ts`, `components/Recaptcha.tsx`                                                                       |
| Session minting (one 2FA gate)     | `server/session.ts`                                                                                                     |
| Account deletion                   | `components/AccountSettings.tsx`, `server/accountDeletion.ts`, `shared/account.ts`, `lib/localErasure.ts`               |
| Exporting everything               | `lib/dataExport.ts`, `components/AccountSettings.tsx`, `server/routers.ts` (`account.export`)                           |
| Sync, and saying whether it worked | `lib/syncState.ts`, `lib/syncService.ts`, `hooks/useNotes.ts`, `components/SyncIndicator.tsx`                           |
| Keeping both sides of a conflict   | `lib/syncBaselines.ts`, `lib/syncService.ts` (`mergeNotes`, `conflictCopy`), `components/ConflictNotice.tsx`            |
| Keeping the open editor in step    | `lib/openNote.ts`, `hooks/useNotes.ts` (`persistPendingLocally`, `runSync`)                                             |
| Carrying the key to another device | `lib/recoveryPhrase.ts`, `lib/keyImport.ts`, `lib/storage.ts` (`reEncryptLocalContent`), `components/EncryptionKey.tsx` |
| Two-step verification              | `server/totp.ts`, `server/twoFactor.ts`, `server/rateLimit.ts`, `components/TwoFactorSettings.tsx`                      |
| Session scopes                     | `server/_core/sdk.ts` (`full` vs `pending_2fa`)                                                                         |
| Real-browser smoke test            | `e2e/local-notes.spec.ts`, `e2e/helpers.ts`, `playwright.config.ts` (run with `pnpm test:e2e`)                          |
