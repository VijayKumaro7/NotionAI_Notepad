<div align="center">

# Notepad AI

**A private, AI-powered note-taking app inspired by Notion.**

![A 45-second introduction to Notepad AI: writing a note, the AI assistant, encryption, co-editing, version history and exports](docs/media/notepad-ai-intro.webp)

[Watch with sound](docs/media/notepad-ai-intro.mp4)

</div>

## What is it?

Notepad AI is a web app for writing and organising notes. Your notes are saved in your own browser and encrypted there, so you can start writing without an account. Sign in when you want to sync between devices, work with others or use the AI assistant.

## What you can do

- **Write** in a Markdown editor, starting from a blank page or a template
- **Organise** with folders, tags and search
- **Ask the AI** to summarise, rewrite, explain or brainstorm
- **Record** voice memos and turn them into text
- **Collaborate** on a shared note in real time
- **Go back** to earlier versions, or restore deleted notes within 30 days
- **Keep a copy** by exporting your notes or backing them up

## Your privacy

Stored and synced notes are encrypted in your browser, and you hold the key. Some features need to read your text to work: the AI assistant, voice transcription and shared notes send it to the server. See [SECURITY.md](SECURITY.md) for details.

## Tech stack

| Part            | Technology                                     |
| --------------- | ---------------------------------------------- |
| Frontend        | React 19, TypeScript, Vite                     |
| Styling and UI  | Tailwind CSS v4, shadcn/ui, Radix UI           |
| Routing         | Wouter                                         |
| Data fetching   | TanStack Query, tRPC                           |
| Backend         | Node.js, Express, tRPC                         |
| Database        | MySQL with Drizzle ORM                         |
| Real-time       | WebSockets, Yjs                                |
| Encryption      | Web Crypto API (AES-GCM)                       |
| Optional extras | Python and FastAPI (chat service), S3 (backup) |
| Testing         | Vitest, Testing Library, Playwright, pytest    |
| Package manager | pnpm                                           |

## Author

**Vijay Kumar** ([@VijayKumaro7](https://github.com/VijayKumaro7)). Released under the [MIT License](LICENSE).
