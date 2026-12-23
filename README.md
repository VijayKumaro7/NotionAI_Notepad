<div align="center">

# Notepad AI

**A local-first, AI-powered note-taking application built for privacy, speed, and collaboration.**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![tRPC](https://img.shields.io/badge/tRPC-v11-2596BE?style=flat-square&logo=trpc&logoColor=white)](https://trpc.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](LICENSE)

[Video](#video) · [Screenshots](#screenshots) · [Features](#features) · [Tech Stack](#tech-stack) · [Setup](#setup) · [Configuration](docs/CONFIGURATION.md) · [Security](SECURITY.md) · [Contributing](#contributing)

</div>

---

## Overview

Notepad AI is a full-stack, Notion-inspired note-taking application that keeps your data private by design. Notes are encrypted client-side with AES-GCM before ever touching storage — the server never sees plaintext content. Notes work with no server at all, sync between devices as opaque encrypted blobs when you sign in, and can be shared for real-time co-editing over WebSockets.

### Your privacy

Stored and synced notes are encrypted in your browser, and you hold the key. Some features need to read your text to work: the AI assistant, voice transcription and shared notes send it to the server. See [SECURITY.md](SECURITY.md) for details.

---

## Video

![A 45-second introduction to Notepad AI: writing a note, the AI assistant, encryption, co-editing, version history and exports](docs/media/notepad-ai-intro.webp)

> A promotional animation that plays silently on a loop; its interface is stylised. [Version with sound](docs/media/notepad-ai-intro.mp4). The screenshots below show the app itself.

---

## Screenshots

### Workspace

Folders, tags, the markdown editor and its formatting toolbar, version history and export — in both themes. The AI assistant and voice memo panels appear once you are signed in.

| Light                                                                                                                                                       | Dark                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Workspace in the light theme, showing the folder sidebar, a markdown note open in the editor with its formatting toolbar](docs/screenshots/workspace.png) | ![The same workspace in the dark theme](docs/screenshots/workspace-dark.png) |

### Real-time collaboration

A shared note open at its share link: permission level, live connection status, and who else is in the room.

![A shared note being edited, with an "Edit" permission badge, a "Live" connection indicator, a presence chip showing another participant, and a comments section below the note](docs/screenshots/collaboration.png)

### Landing page

![The marketing landing page, with the product headline, call-to-action buttons and a preview of the editor](docs/screenshots/landing.png)

> Captured from a local production build in local-only mode, which is why the
> header shows an **On this device** badge and a **Sign In** button.

---

## Features

### Core Editor

- **Rich-text block editor** — Notion-inspired writing experience with slash commands, formatting toolbar, and keyboard-driven flow
- **Template library** — Five built-in templates (Project Plan, Meeting Notes, Daily Journal, Research Notes, Blank), reachable from the workspace as well as the landing page, with live preview and custom naming
- **Fill in the blanks** — Each template's placeholders become a form; every blank is named for the role it fills, so the tech lead and the developer are separate fields rather than one shared `[Name]`
- **AI-drafted blanks** — Describe the note in a sentence and the assistant proposes values for the blanks it can support from what you wrote, leaving the rest empty rather than inventing names or dates
- **Version history** — Browse, diff, and restore any previous version of a note
- **Drag-and-drop reordering** — Reorder notes and folders with native HTML5 drag-and-drop
- **Command palette** — `Cmd/Ctrl + /` reaches new note, new folder, search, version history, share and theme from one list

### Accounts & Security

- **Several ways in** — Email and password, Google, or the OAuth portal, all through `/login`, which reports why a sign-in failed; optional reCAPTCHA guards email sign-in
- **Account management** — Change password, see every active session and end any of them, export all your data, or delete the account
- **Two-step verification** — Standard TOTP (RFC 6238) with a scannable QR code, so any authenticator app works; enforced server-side between the OAuth callback and the workspace
- **Single-use codes** — Each code is refused once it has been used, so one captured in flight cannot be replayed
- **Recovery codes** — Ten single-use codes, shown once and stored only as hashes
- **Rate-limited** — Five wrong codes buys a fifteen-minute lockout
- **Audit trail and quotas** — A security log that has no field for free text (so no passwords or tokens can end up in it), and per-account ceilings on stored notes and backups

### Privacy & Storage

- **Client-side AES-GCM encryption** — Notes are encrypted in the browser before being persisted; the server never receives raw content
- **Local-first architecture** — Fully functional offline; cloud sync is opt-in
- **Server-side persistence** — Optional database-backed storage via Drizzle ORM with ownership-guarded CRUD and soft-delete (30-day recovery window)
- **Recently deleted** — Restore soft-deleted notes from a dedicated trash view within 30 days
- **Encrypted sync** — Last-write-wins merge with per-note baselines; when two devices both edit, the older version is kept as its own note rather than overwritten, and the header says whether the last sync worked
- **Your key stays with you** — The key is generated per browser; move it to another device with a recovery phrase, which is checksummed before it is accepted. Nothing wrapped or escrowed goes to the server
- **Backup and restore** — Scheduled local archives (notes, folders, version history and the bin) that are periodically proved readable, a restore preview that shows what will change before it does, and optional encrypted S3 backups
- **Export everything** — A full archive of your data, with a manifest of anything it cannot hold

### AI Capabilities

- **Content generation** — Draft paragraphs, expand bullet points, and write summaries on demand
- **Smart rewriting** — Improve tone, clarity, and structure of existing content
- **Q&A over notes** — Ask questions about your notes and receive contextual answers
- **Chat with saved history** — A chat panel with quick actions (summarise, rewrite, explain, brainstorm, analyse, draft); saving a conversation is a switch, and with it off nothing is stored
- **Configurable provider** — Point the server at any compatible endpoint and model through its environment settings
- **Server-side by construction** — Every AI call goes through a rate-limited tRPC procedure, and the browser names an operation rather than sending prompts. No provider key reaches the client bundle, and the procedures are not an open relay to a paid model

### Collaboration

- **Real-time co-editing** — Concurrent edits reconciled automatically with operational transformation
- **Live cursors** — Color-coded cursor labels show exactly where collaborators are typing
- **Presence indicators** — Avatar row displaying who is currently viewing or editing
- **Permission levels** — Share by link or invite people by email as viewers or editors; a **Shared with me** page lists invitations and notes shared with you, and removing access ends a live session
- **Inline comments** — Threaded commenting anchored to specific content
- **Offline resilience** — Automatic reconnection with exponential backoff and message queuing

### Productivity

- **20+ keyboard shortcuts** — Across five categories: Navigation, Editing, Formatting, Search, and General
- **Voice memos** — Record audio directly in a note with automatic transcription
- **Dark / light mode** — Persistent theme preference stored in `localStorage`
- **Full-text search** — Instant search across all notes and folders

---

## Tech Stack

| Layer               | Technology                             |
| ------------------- | -------------------------------------- |
| **Frontend**        | React 19, TypeScript, Vite 7           |
| **UI**              | shadcn/ui, Tailwind CSS v4, Radix UI   |
| **Routing**         | Wouter                                 |
| **Server State**    | TanStack Query v5                      |
| **Backend**         | Node.js, Express, tRPC v11, TypeScript |
| **Database**        | Drizzle ORM (MySQL)                    |
| **Real-Time**       | WebSockets (native)                    |
| **AI**              | Configurable server-side LLM provider  |
| **Cloud backup**    | AWS SDK for S3 (optional)              |
| **Testing**         | Vitest, Testing Library, Playwright    |
| **Package Manager** | pnpm                                   |

---

## Project Structure

```
NotionAI_Notepad/
├── client/
│   ├── dev/          # Development-only tooling; never copied into a build
│   ├── public/       # Copied verbatim into dist/public by a build
│   └── src/
│       ├── _core/        # Auth hook (useAuth)
│       ├── components/   # UI components (editor, sidebar, modals, …)
│       │   └── ui/       # shadcn/ui primitives — only the ones the app imports
│       ├── contexts/     # React contexts (theme, …)
│       ├── hooks/        # useNotes, useCollaboration, useKeyboardShortcuts, …
│       ├── lib/          # storage + encryption, sync, collaboration, shortcuts
│       └── pages/        # NotesApp, Landing, Login, SharedNoteView, SharedWithMe, Privacy
├── server/
│   ├── _core/            # Express, tRPC context, OAuth, sessions, LLM, env
│   ├── db.ts             # Drizzle connection + query functions
│   ├── routers.ts        # tRPC routers (auth, account, ai, notes, collaboration, demo, backups)
│   ├── session.ts        # Session minting: the one place the 2FA check lives
│   ├── emailAuth.ts      # Email + password sign-in
│   ├── googleAuth.ts     # Google sign-in
│   ├── collab.ts         # WebSocket collaboration server
│   ├── chat.ts           # AI chat actions and saved conversations
│   ├── quota.ts          # Per-account storage ceilings
│   ├── securityLog.ts    # Account audit trail
│   ├── totp.ts           # TOTP, recovery codes, secret encryption
│   ├── twoFactor.ts      # Two-step verification rules
│   ├── rateLimit.ts      # In-memory attempt limiter
│   ├── demoLimit.ts      # Hashed per-visitor demo tracking
│   ├── voiceMemo.ts      # Voice transcription entry point
│   ├── templateDrafting.ts # AI drafting for template blanks
│   └── storage.ts        # Encrypted S3 backups
├── shared/               # Shared types and templates (client + server)
├── drizzle/              # Schema, relations, and generated migrations
├── e2e/                  # Real-browser tests (Playwright)
├── deploy/nginx/         # Reverse-proxy config for self-hosting
├── scripts/              # smoke.sh
├── .github/workflows/    # CI, security checks, PR visualization
├── docs/                 # CONFIGURATION.md, AUTH.md, screenshots, TODO
├── SECURITY.md           # Security policy and threat model
├── drizzle.config.ts
├── vite.config.ts
└── package.json
```

Where to start reading: `server/routers.ts` is the whole API surface in one
file and names every feature. Then `server/db.ts` for queries and
`server/_core/sdk.ts` for sessions. On the client, `App.tsx` → `pages/` →
`hooks/useNotes.ts` → `lib/storage.ts`.

---

## Setup

**Requirements:** Node.js 20.19+ or 22.12+, and pnpm 10 (`corepack enable` picks the version pinned in `package.json`).

```bash
git clone https://github.com/VijayKumaro7/NotionAI_Notepad.git
cd NotionAI_Notepad
pnpm install
pnpm dev        # client + server with hot reload (port 3000 unless PORT is set)
```

Notes work with no database at all. Sign-in, sync and sharing need a MySQL
database and environment variables; see [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md).

| Command                | What it does                                                  |
| ---------------------- | ------------------------------------------------------------- |
| `pnpm build` / `start` | Compile and serve the production build                        |
| `pnpm check` / `test`  | Type-check and run the test suite                             |
| `pnpm test:e2e`        | Real-browser tests against the built app (`pnpm build` first) |
| `pnpm format`          | Format everything with Prettier                               |
| `pnpm smoke`           | Boot the built server and check it serves                     |
| `pnpm db:push`         | Apply the schema to the database                              |

---

## Deployment

The app is a single Node process: `pnpm build` compiles the client to
`dist/public` and bundles the server to `dist/index.js`, and `pnpm start` serves
the API, the WebSocket collaboration endpoint, and the client bundle together.
Any host that runs Node works.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

On a managed host (Render, Railway, Fly, Cloud Run, a VM):

- **Build command** `pnpm install --frozen-lockfile && pnpm build`
- **Start command** `pnpm start`
- **Port** — the platform sets `PORT`; the server binds to exactly that and
  exits with an error if it is taken, rather than quietly moving to another port
  where health checks would never reach it.
- **Shutdown and caching** — the server drains in-flight requests on `SIGTERM`,
  logs why it is dying on a crash, and serves hashed build assets with a
  year-long cache while always re-checking the HTML shell.
- **Environment** — set the build-time variables before the first build; changing
  them afterwards needs a rebuild, not a restart.
- **Database** — provision MySQL and run `pnpm db:push` once against it.

### Behind your own reverse proxy

A managed platform already puts a proxy in front of the server. On a machine
you run yourself, `deploy/nginx/notepad.conf` is a ready nginx site: it
terminates TLS, redirects HTTP to HTTPS, forwards the WebSocket upgrade on
`/api/collaborate` with a long idle timeout, and raises the body limit to match
the server's 25mb. Copy it into `/etc/nginx/sites-available/`, replace the
domain and certificate paths, and run the Node process behind it.

The server trusts the proxy's `X-Forwarded-*` headers, so tell it how many
proxies sit in front of it (see `render.yaml` and the server's startup warnings).

### Render

`render.yaml` is a Blueprint: **New → Blueprint**, pick this repository, and fill
the values it marks `sync: false`. Provision MySQL elsewhere (Render's managed
database is PostgreSQL), apply the schema once with `pnpm db:push`, and add the
sign-in methods you want. Secrets are generated by Render or entered in its
dashboard, never committed.

> **Netlify is frontend-only.** `/api/*` returns 404 there, so the login page
> offers local-only mode instead (see **A note on static hosts**).

### Demo sessions

Signed-out visitors who pick a template get 30 minutes in the workspace before
being asked to sign in. The deadline is held in the browser, so clearing site
data or opening a private window resets it.

Setting the demo salt also records the deadline server-side against an HMAC
of the visitor's IP address and coarse browser family. **The address is never
stored** — only the hash, which cannot be reversed or matched without the salt —
and records are deleted 24 hours after the demo ends. The new `demoSessions`
table arrives with `pnpm db:push`.

That promise holds only while the salt cannot be guessed. An IPv4 address is one
of about four billion, and one core tries around half a million hashes a second,
so with a guessable salt anyone who can read the `demoSessions` table recovers
the addresses in hours. The server warns at startup if the salt is under 32
characters or plainly guessable, and if it is set with no database, where it
records nothing. Render generates a good one. Changing it only makes the server forget recorded deadlines, so visitors
get a fresh demo.

This is a deterrent rather than enforcement, and it is worth being clear about
why. People behind one office or mobile-carrier NAT share an address, so one
visitor's demo can use up a colleague's. A phone moving between networks gets a
new address and so a new demo. It stops the limit being sidestepped by reflex —
a private window — and not much more. Leave the salt unset to keep the limit
browser-only and record nothing.

### A note on static hosts

`netlify.toml` in this repo builds and publishes `dist/public` only. That is a
**frontend-only** deploy: `/api/*` returns 404, so sign-in, synced notes,
sharing, collaboration and every AI feature cannot work there.

The notepad itself can. Notes are written, encrypted and stored in the browser,
which needs nothing behind it, so a deploy with no API is not a broken app — it
is a smaller one. The login page checks whether the API answers and, when it
does not, says so and offers **local-only mode**: straight into the workspace,
no account, no thirty-minute demo clock, and a header badge reading "On this
device" because clearing site data is then the same as deleting the notes.
Signing in later, on a deploy that has a server, retires the mode and keeps
everything written in it.

Local-only mode is `client/src/lib/localMode.ts` and the notice is
`components/NoServerNotice.tsx`; the workspace route in `App.tsx` admits it
alongside a signed-in session and a running demo.

To have the whole app instead, run the server somewhere as above and replace the
`/api/*` rule in `netlify.toml` with a proxy to it (there is a template in the
file). Otherwise serve the whole app from the Node host and retire the static
site. Note that a proxy still leaves WebSocket collaboration to be routed
separately.

---

## Keyboard Shortcuts

Press `Cmd+?` (macOS) or `Ctrl+?` (Windows / Linux) to open the interactive shortcuts reference.

| Shortcut              | Action                    |
| --------------------- | ------------------------- |
| `Cmd + /`             | Command palette           |
| `Cmd + N`             | New note                  |
| `Cmd + F`             | Focus search              |
| `Cmd + S`             | Save note                 |
| `Cmd + H`             | Version history           |
| `Cmd + Shift + S`     | Share note                |
| `Cmd + B` / `I` / `U` | Bold / Italic / Underline |
| `Cmd + ?`             | Open shortcuts help       |

---

## Security

- All note content is **encrypted client-side** with AES-GCM before storage — no plaintext ever leaves the browser for locally stored notes
- Server-side notes are **ownership-guarded** at the query level — users can only read and modify their own data
- **Local-first by default** — the server is only involved when you choose to sync or collaborate
- The session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` over https
- Sessions are rows in the database behind a signed cookie, so each can be listed and revoked
- Every sign-in path ends in one place (`server/session.ts`), so the second factor guards all of them
- No third-party analytics, telemetry, or tracking; see the in-app **Privacy** page

### Two-step verification

Turn it on from **Security** in the workspace header. It is standard TOTP —
SHA-1, six digits, thirty-second step — so Google Authenticator, 1Password,
Authy and anything else that reads a setup key will work. Enrolment shows a QR
code, with the setup key underneath it for anything that will not scan.

How it fits into sign-in: the OAuth portal vouches for who you are, and if the
account has a **confirmed** enrolment the callback issues a _pending_ session
rather than a real one. That cookie cannot reach a single protected procedure,
so `/login` asks for the code before anything else happens.

Two things to know before deploying it:

- The `userTwoFactor` and `twoFactorRecoveryCodes` tables arrive with
  `pnpm db:push`. Until they exist the Security panel errors — this feature
  needs a database even though notes do not.
- Rotating the server's session secret invalidates every enrolment as well as
  every session.

**[`SECURITY.md`](SECURITY.md) is the source of truth** for the security model —
what is protected and how, the known limitations, and how to report a
vulnerability privately. It is deliberately not repeated here, so the two cannot
drift apart.

---

## Contributing

Contributions are welcome. Please follow these steps:

1. Fork the repository and create a topic branch named by area: `git checkout -b frontend/your-change` (`frontend/`, `backend/`, `architecture/` or `cloud/`, see [`docs/BRANCHING.md`](docs/BRANCHING.md))
2. Make your changes, keeping commits focused and messages clear (`feat:`, `fix:`, `chore:`)
3. Run `pnpm check && pnpm test` and ensure everything passes
4. Open a pull request with a clear description of what changed and why

For significant changes, open an issue first to discuss the approach.

### What runs on every pull request

Two workflows gate the merge, and both have to pass:

| Workflow       | Checks                                                |
| -------------- | ----------------------------------------------------- |
| `ci.yml`       | `pnpm check`, `pnpm test`, `pnpm build`, `pnpm smoke` |
| `security.yml` | `pnpm audit`, dependency review                       |

`pnpm smoke` is the last step of `ci.yml` and the only one that runs the server.
It boots the production build, asks for a page, an asset and a path that should
not exist, and checks it gets a real answer to each. It is there because an
express 5 upgrade once passed the type-check, the whole test suite and the build
while being unable to start at all — everything short of running the process
said it was fine. See `scripts/smoke.sh`.

The audit fails the run on a **critical or high** advisory. Moderate and low are
printed but do not block — a moderate advisory deep in someone else's dependency
would otherwise wedge every open pull request until an upstream fix appeared,
and a gate that blocks work it cannot help with is one people learn to switch
off. A weekly scheduled run is what keeps moderates from piling up quietly.

Dependency review is stricter in the one place it can afford to be: it blocks a
pull request that _introduces_ a vulnerable dependency, because that is a choice
the author can act on.

A third workflow, `pr-visualization.yml`, keeps `docs/PR_BRANCH_VISUALIZATION.md` in step with the repository's pull requests; it only touches documentation and opens its own pull request.

CI's `Browser tests` job builds the app, installs Chromium and runs `pnpm test:e2e` on every pull request and on pushes to `main`.

CodeQL also runs on every pull request, as `Analyze (javascript-typescript)`,
but from GitHub's **default setup** rather than from this repository's
workflows — the two configurations cannot coexist, and default setup was already
enabled.

Security policy, the intended security model, and how to report a vulnerability
privately: [`SECURITY.md`](SECURITY.md).

---

## Author

**Vijay Kumar** — [@VijayKumaro7](https://github.com/VijayKumaro7)

---

## License

Released under the [MIT License](LICENSE).
